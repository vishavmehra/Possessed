/**
 * POSSESSED Spirit Router: the ONLY boundary to cloud AI. Cloudflare Worker module.
 *
 *   POST /identify /speak /fuse /script /ask   validated, rate-limited, cached, guardrailed AI tasks
 *   POST /whispers                             anonymous shopper question log
 *   GET  /whispers?productId=                  list (bearer token required in production)
 *   GET  /health                               which providers are configured (booleans only)
 *   /arena/*                                   Haunted Arena rooms (Durable Object + WebSocket), see src/arena
 *   /auth/*                                    optional Google sign-in (D1 sessions), see src/auth
 *
 * Every response says how it was produced: header `x-spirit-mode: live | cache | offline` and `meta.mode`.
 * See worker/README.md (run, secrets, deploy) and docs/_handoff/SPIRIT.md.
 */
import { CONTRACT_VERSION, HealthResponse, SPIRIT_TASKS, WhisperLogRequest } from '../../shared/schemas'
import type { SpiritMeta, SpiritTask, Whisper } from '../../shared/schemas'
import { scrubForStorage } from '../../shared/whispers/scrub'
import { handleArena } from './arena'
import { handleAuth } from './auth'
import { KvCache, MemoryLru } from './cache'
import type { CacheStore } from './cache'
import { BODY_LIMITS, loadConfig, RATE_LIMITS } from './config'
import type { Config, RateClass, RateSpec } from './config'
import type { Env, ExecutionContext } from './env'
import { SpiritError } from './errors'
import { corsHeaders, errorResponse, isOriginAllowed, jsonResponse, readJsonBody, zodDetails } from './http'
import { consoleLogger } from './log'
import type { Logger } from './log'
import { runTask } from './pipeline'
import type { RunContext } from './pipeline'
import { createAnthropic } from './providers/anthropic'
import { createGemini } from './providers/gemini'
import type { FetchLike } from './providers/types'
import { clientIp, KvBuckets, MemoryBuckets, RateLimiter } from './ratelimit'
import type { BucketStore } from './ratelimit'
import { PROMPT_VERSIONS, TASKS } from './tasks'
import { KvWhispers, MemoryWhispers, safeEqual } from './whispers'
import type { WhisperStore } from './whispers'

export interface HandlerDeps {
  fetchImpl?: FetchLike
  now?: () => number
  sleep?: (ms: number) => Promise<void>
  /** override the stores (tests); by default KV when SPIRIT_KV is bound, else per-isolate memory */
  cache?: CacheStore
  buckets?: BucketStore
  whispers?: WhisperStore
  log?: Logger
}

const TASK_SET = new Set<string>(SPIRIT_TASKS)

/** base64 payload sanity: right alphabet and the magic bytes of the claimed image type */
function checkImage(imageBase64: string, mimeType: string): void {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(imageBase64)) {
    throw new SpiritError('INVALID_INPUT', 'imageBase64 must be raw base64 (no data: URL prefix, no whitespace)')
  }
  const head = atob(imageBase64.slice(0, 16))
  const b = (i: number) => head.charCodeAt(i)
  const ok =
    mimeType === 'image/jpeg'
      ? b(0) === 0xff && b(1) === 0xd8 && b(2) === 0xff
      : mimeType === 'image/png'
        ? b(0) === 0x89 && head.slice(1, 4) === 'PNG'
        : head.slice(0, 4) === 'RIFF' && head.slice(8, 12) === 'WEBP'
  if (!ok) throw new SpiritError('INVALID_INPUT', 'Image bytes do not match the declared mimeType')
}

export function createSpiritHandler(deps: HandlerDeps = {}) {
  const now = deps.now ?? Date.now
  const fetchImpl: FetchLike = deps.fetchImpl ?? ((input, init) => fetch(input, init))
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  const log = deps.log ?? consoleLogger
  // per-isolate fallbacks, created once per handler
  const memCache = new MemoryLru(500, now)
  const memBuckets = new MemoryBuckets()
  const memWhispers = new MemoryWhispers()

  return async function handle(req: Request, env: Env, ctx?: ExecutionContext): Promise<Response> {
    const started = now()
    const requestId = crypto.randomUUID()
    const url = new URL(req.url)
    const path = url.pathname.replace(/^\/api(?=\/)/, '').replace(/\/+$/, '') || '/'
    const cfg = loadConfig(env)
    const origin = req.headers.get('origin')
    const originOk = origin ? isOriginAllowed(origin, url, cfg.allowedOrigins, cfg.production) : true
    const cors = corsHeaders(origin, originOk)
    const entry = { event: 'spirit_request' as const, requestId, route: `${req.method} ${path}` }
    const finish = (res: Response, extra: Partial<Parameters<Logger>[0]> = {}): Response => {
      log({ ...entry, status: res.status, latencyMs: now() - started, ...extra })
      return res
    }

    const cache: CacheStore = deps.cache ?? (env.SPIRIT_KV ? new KvCache(env.SPIRIT_KV) : memCache)
    const buckets: BucketStore = deps.buckets ?? (env.SPIRIT_KV ? new KvBuckets(env.SPIRIT_KV) : memBuckets)
    const whispers: WhisperStore = deps.whispers ?? (env.SPIRIT_KV ? new KvWhispers(env.SPIRIT_KV) : memWhispers)
    const limiter = new RateLimiter(buckets, now, cfg.rateSalt)
    const defer = (p: Promise<unknown>) => (ctx ? ctx.waitUntil(p) : void p.catch(() => undefined))

    const limit = async (klass: RateClass) => {
      if (!cfg.rateLimitEnabled) return
      const d = await limiter.check(clientIp(req), klass, RATE_LIMITS[klass])
      if (!d.allowed) throw new SpiritError('RATE_LIMITED', 'Too many requests. Please slow down.', { headers: { 'retry-after': String(d.retryAfterSec) } })
    }

    try {
      if (origin && !originOk) throw new SpiritError('FORBIDDEN', 'Origin not allowed')
      if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })

      /* Haunted Arena (Durable Object rooms + WebSockets): owned by worker/src/arena, see docs/_handoff/ARENA.md */
      if (path === '/arena' || path.startsWith('/arena/')) return finish(await handleArena(req, env, path, cors))

      /* optional Google sign-in (D1 users + sessions): owned by worker/src/auth, see docs/_handoff/AUTH.md */
      if (path === '/auth' || path.startsWith('/auth/')) {
        const rateLimit = cfg.rateLimitEnabled ? (klass: string, spec: RateSpec) => limiter.check(clientIp(req), klass, spec) : undefined
        const a = await handleAuth(req, env, path, url, { cors, requestId, now, fetchImpl, rateLimit })
        return finish(a.res, a.errorCode ? { errorCode: a.errorCode } : {})
      }

      /* health */
      if (path === '/health') {
        if (req.method !== 'GET') throw new SpiritError('METHOD_NOT_ALLOWED', 'Use GET', { headers: { allow: 'GET, OPTIONS' } })
        const body: HealthResponse = {
          ok: true,
          service: 'spirit-router',
          contractVersion: CONTRACT_VERSION,
          mode: cfg.configured.gemini || cfg.configured.anthropic ? 'live' : 'offline',
          providers: { gemini: cfg.configured.gemini, anthropic: cfg.configured.anthropic },
          storage: { cache: cache.kind, rateLimit: buckets.kind, whispers: whispers.kind },
          whispersReadProtected: !!cfg.whispersReadToken,
          promptVersions: PROMPT_VERSIONS,
        }
        return finish(jsonResponse(body, 200, { ...cors, 'x-request-id': requestId }))
      }

      /* whispers */
      if (path === '/whispers') {
        if (req.method === 'POST') return finish(await postWhisper(req, cfg, whispers, limit, requestId, cors, now))
        if (req.method === 'GET') return finish(await getWhispers(req, url, cfg, whispers, limit, requestId, cors))
        throw new SpiritError('METHOD_NOT_ALLOWED', 'Use GET or POST', { headers: { allow: 'GET, POST, OPTIONS' } })
      }

      /* AI tasks */
      const name = path.slice(1)
      if (!TASK_SET.has(name)) throw new SpiritError('NOT_FOUND', 'Unknown route')
      if (req.method !== 'POST') throw new SpiritError('METHOD_NOT_ALLOWED', 'Use POST', { headers: { allow: 'POST, OPTIONS' } })
      const task = name as SpiritTask
      const def = TASKS[task]

      await limit(task)
      const body = await readJsonBody(req, task === 'identify' ? BODY_LIMITS.identify : BODY_LIMITS.default)
      const parsed = def.requestSchema.safeParse(body)
      if (!parsed.success) throw new SpiritError('INVALID_INPUT', 'Request does not match the schema', { details: zodDetails(parsed.error.issues) })
      if (task === 'identify') checkImage(parsed.data.imageBase64, parsed.data.mimeType)

      const rc: RunContext = {
        config: cfg,
        providers: {
          ...(cfg.keys.gemini ? { gemini: createGemini(cfg.keys.gemini, fetchImpl, { thinkingLevel: cfg.geminiThinkingLevel }) } : {}),
          ...(cfg.keys.anthropic ? { anthropic: createAnthropic(cfg.keys.anthropic, fetchImpl, { effort: cfg.anthropicEffort }) } : {}),
        },
        cache,
        now,
        sleep,
        defer,
      }
      const outcome = await runTask(def, parsed.data, rc)
      const meta: SpiritMeta = { requestId, latencyMs: now() - started, ...outcome.meta }
      const headers: Record<string, string> = { ...cors, 'x-request-id': requestId, 'x-spirit-mode': meta.mode }
      if (meta.fallbackReason) headers['x-spirit-fallback'] = meta.fallbackReason
      return finish(jsonResponse({ ok: true, data: outcome.data, meta }, 200, headers), {
        task,
        mode: meta.mode,
        provider: meta.provider,
        model: meta.model,
        cached: meta.cached,
        attempts: meta.attempts,
        fallbackReason: meta.fallbackReason,
        promptVersion: meta.promptVersion,
        inputTokens: outcome.usage.inputTokens,
        outputTokens: outcome.usage.outputTokens,
        guardrailBlocked: meta.guardrail?.blocked,
        guardrailReasons: meta.guardrail?.reasons,
      })
    } catch (e) {
      const err = e instanceof SpiritError ? e : new SpiritError('INTERNAL_ERROR', 'Something went wrong in the spirit realm')
      return finish(errorResponse(err, requestId, cors), { errorCode: err.code })
    }
  }
}

async function postWhisper(
  req: Request,
  cfg: Config,
  store: WhisperStore,
  limit: (k: RateClass) => Promise<void>,
  requestId: string,
  cors: Record<string, string>,
  now: () => number,
): Promise<Response> {
  await limit('whisper_post')
  const body = await readJsonBody(req, BODY_LIMITS.whisper)
  const p = WhisperLogRequest.safeParse(body)
  if (!p.success) throw new SpiritError('INVALID_INPUT', 'Request does not match the schema', { details: zodDetails(p.error.issues) })
  const question = scrubForStorage(p.data.question, 500).text
  if (!question) throw new SpiritError('INVALID_INPUT', 'Question is empty after cleaning')
  const answer = p.data.answer ? scrubForStorage(p.data.answer, 600).text : undefined
  const whisper: Whisper = {
    id: `w_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
    productId: p.data.productId,
    question,
    ...(answer ? { answer } : {}),
    language: p.data.language,
    ...(p.data.topicId ? { topicId: p.data.topicId } : {}),
    isDemo: false,
    createdAt: new Date(now()).toISOString(),
  }
  await store.add(whisper, cfg.whisperRetentionDays * 86_400)
  const meta: SpiritMeta = { requestId, mode: 'live', latencyMs: 0, cached: false }
  return jsonResponse({ ok: true, data: { stored: true, id: whisper.id }, meta }, 200, { ...cors, 'x-request-id': requestId })
}

async function getWhispers(
  req: Request,
  url: URL,
  cfg: Config,
  store: WhisperStore,
  limit: (k: RateClass) => Promise<void>,
  requestId: string,
  cors: Record<string, string>,
): Promise<Response> {
  await limit('whisper_get')
  if (cfg.whispersReadToken) {
    const auth = req.headers.get('authorization') ?? ''
    const given = auth.toLowerCase().startsWith('bearer ') ? auth.slice(7).trim() : ''
    if (!given || !safeEqual(given, cfg.whispersReadToken)) {
      throw new SpiritError('UNAUTHENTICATED', 'A valid bearer token is required to read whispers', { headers: { 'www-authenticate': 'Bearer' } })
    }
  } else if (cfg.production) {
    throw new SpiritError('FORBIDDEN', 'Reading whispers is disabled until WHISPERS_READ_TOKEN is configured')
  }
  const productId = url.searchParams.get('productId') ?? ''
  if (!productId || productId.length > 80) throw new SpiritError('INVALID_INPUT', 'productId is required (max 80 chars)')
  const n = Number(url.searchParams.get('limit') ?? 50)
  const lim = Number.isFinite(n) ? Math.min(50, Math.max(1, Math.trunc(n))) : 50
  const { whispers, truncated } = await store.list(productId, lim)
  const meta: SpiritMeta = { requestId, mode: 'live', latencyMs: 0, cached: false }
  return jsonResponse(
    { ok: true, data: { productId, whispers, count: whispers.length, truncated }, meta },
    200,
    { ...cors, 'x-request-id': requestId },
  )
}

const handler = createSpiritHandler()

/** the Durable Object class must be exported from the Worker entry module (wrangler binds it by name) */
export { ArenaRoom } from './arena'

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    return handler(request, env, ctx)
  },
}
