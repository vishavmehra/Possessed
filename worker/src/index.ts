/**
 * POSSESSED Spirit Router: the ONLY boundary to cloud AI. Cloudflare Worker module.
 *
 *   POST /identify /speak /fuse /script /ask   validated, rate-limited, cached, guardrailed AI tasks
 *   POST /whispers                             anonymous shopper question log
 *   GET  /whispers?productId=                  list (bearer token required in production, except the public Demo Crypt products)
 *   GET  /health                               which providers are configured (booleans only)
 *   /arena/*                                   Haunted Arena rooms (Durable Object + WebSocket), see src/arena
 *   /auth/*                                    optional Google sign-in + judge sign-in (D1 sessions), see src/auth
 *   /judge/pack                                the Judge's Lab pack (R2), judge sessions only, see src/auth
 *   /reels/*                                   shareable reels (R2 videos + KV attention counters), see src/reels
 *   /publish/*                                 published creatures for other phones (R2 only), see src/publish
 *
 * Every response says how it was produced: header `x-spirit-mode: live | cache | offline` and `meta.mode`.
 * See worker/README.md (run, secrets, deploy) and docs/_handoff/SPIRIT.md.
 */
import { CONTRACT_VERSION, SPIRIT_TASKS, Whisper, WhisperLogRequest } from '../../shared/schemas'
import type { HealthResponse, SpiritMeta, SpiritTask } from '../../shared/schemas'
import { isPublicDemoProductId } from '../../shared/whispers/publicDemo'
import { scrubForStorage } from '../../shared/whispers/scrub'
import { handleArena } from './arena'
import { handleAuth, handleJudgePack } from './auth'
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
import { createNebius } from './providers/nebius'
import type { FetchLike } from './providers/types'
import { ProviderError } from './providers/types'
import type { Provider } from './providers/types'
import { clientIp, DailyCallBudget, KvBuckets, MemoryBuckets, RateLimiter } from './ratelimit'
import type { BucketStore } from './ratelimit'
import { handlePublish } from './publish'
import { handleReels, memoryKv } from './reels'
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
  /** store for the global daily provider-call counter (tests); default KV when bound, else per-isolate memory */
  callCounters?: BucketStore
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
  // own small store so the day counter is never evicted by per-IP buckets
  const memCounters = new MemoryBuckets(64)
  const memReelCounters = memoryKv()
  // newest public whispers per Demo Crypt product (at most 12 entries), so a crowd watching the wall costs one KV list per product per TTL
  const publicReads: PublicReads = { memo: new Map(), now }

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
    const buckets: BucketStore = deps.buckets ?? (env.SPIRIT_KV ? new KvBuckets(env.SPIRIT_KV, memBuckets) : memBuckets)
    const whispers: WhisperStore = deps.whispers ?? (env.SPIRIT_KV ? new KvWhispers(env.SPIRIT_KV, memWhispers) : memWhispers)
    const limiter = new RateLimiter(buckets, now, cfg.rateSalt)
    // Whisper reads (the Live wall polls) are limited per isolate only: a KV write per read would spend the KV write
    // quota (about 1,000 a day on the free plan) on reads, and the reads themselves are cheap KV gets.
    const readLimiter = new RateLimiter(deps.buckets ?? memBuckets, now, cfg.rateSalt)
    const dailyCalls = new DailyCallBudget(deps.callCounters ?? (env.SPIRIT_KV ? new KvBuckets(env.SPIRIT_KV, memCounters) : memCounters), now)
    const defer = (p: Promise<unknown>) => (ctx ? ctx.waitUntil(p) : void p.catch(() => undefined))

    const limit = async (klass: RateClass) => {
      if (!cfg.rateLimitEnabled) return
      const d = await (klass === 'whisper_get' ? readLimiter : limiter).check(clientIp(req), klass, RATE_LIMITS[klass])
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
      if (path === '/judge/pack') {
        const rateLimit = cfg.rateLimitEnabled ? (klass: string, spec: RateSpec) => limiter.check(clientIp(req), klass, spec) : undefined
        return finish(await handleJudgePack(req, env, url, { cors, requestId, now, rateLimit }))
      }

      /* shareable reels (R2 + KV counters): owned by worker/src/reels, see docs/_handoff/SHARE.md */
      if (path === '/reels' || path.startsWith('/reels/')) {
        const rateLimit = cfg.rateLimitEnabled ? (klass: string, spec: RateSpec) => limiter.check(clientIp(req), klass, spec) : undefined
        return finish(await handleReels(req, env, path, url, { cors, requestId, now, rateLimit, kv: env.SPIRIT_KV ?? memReelCounters }))
      }

      /* published creatures (R2 only; the shared limiter is the only KV write): owned by worker/src/publish */
      if (path === '/publish' || path.startsWith('/publish/')) {
        const rateLimit = cfg.rateLimitEnabled ? (klass: string, spec: RateSpec) => limiter.check(clientIp(req), klass, spec) : undefined
        return finish(await handlePublish(req, env, path, { cors, requestId, now, rateLimit }))
      }

      /* health */
      if (path === '/health') {
        if (req.method !== 'GET') throw new SpiritError('METHOD_NOT_ALLOWED', 'Use GET', { headers: { allow: 'GET, OPTIONS' } })
        // booleans only, never a key. nebius is optional in HealthResponse so older Workers still parse.
        const providers = { gemini: cfg.configured.gemini, anthropic: cfg.configured.anthropic, nebius: cfg.configured.nebius }
        const body: HealthResponse = {
          ok: true,
          service: 'spirit-router',
          contractVersion: CONTRACT_VERSION,
          mode: cfg.configured.gemini || cfg.configured.anthropic || cfg.configured.nebius ? 'live' : 'offline',
          providers,
          storage: { cache: cache.kind, rateLimit: buckets.kind, whispers: whispers.kind },
          whispersReadProtected: !!cfg.whispersReadToken,
          promptVersions: PROMPT_VERSIONS,
        }
        return finish(jsonResponse(body, 200, { ...cors, 'x-request-id': requestId }))
      }

      /* whispers */
      if (path === '/whispers') {
        if (req.method === 'POST') {
          const limitProduct = async (productId: string) => {
            if (!cfg.rateLimitEnabled) return
            const d = await limiter.checkKey(productId, 'whisper_product', RATE_LIMITS.whisper_product)
            if (!d.allowed) throw new SpiritError('RATE_LIMITED', 'Too many questions for this product right now. Please try later.', { headers: { 'retry-after': String(d.retryAfterSec) } })
          }
          return finish(await postWhisper(req, cfg, whispers, limit, limitProduct, requestId, cors, now, publicReads))
        }
        if (req.method === 'GET') return finish(await getWhispers(req, url, cfg, whispers, limit, requestId, cors, publicReads))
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

      /* cost guard (security review finding 6): every real provider call, retries and repairs included, spends one
         unit of this address's daily allowance and of the global daily budget. A refusal or a broken counter store
         fails closed: the pipeline moves on and ends in the labelled offline spirit. */
      let callsRefused = false
      let realCalls = 0
      const allowCall = async (): Promise<boolean> => {
        if (cfg.rateLimitEnabled) {
          const d = await limiter.check(clientIp(req), 'ai_call', RATE_LIMITS.ai_call).catch(() => null)
          if (!d?.allowed) return false
        }
        return dailyCalls.take(cfg.dailyCallBudget)
      }
      const metered = (p: Provider): Provider => ({
        id: p.id,
        generate: async (model, input) => {
          if (!(await allowCall())) {
            callsRefused = true
            throw new ProviderError('rate_limited', { label: 'call_budget' })
          }
          realCalls++
          return p.generate(model, input)
        },
      })
      const rc: RunContext = {
        config: cfg,
        providers: {
          ...(cfg.keys.gemini ? { gemini: metered(createGemini(cfg.keys.gemini, fetchImpl, { thinkingLevel: cfg.geminiThinkingLevel })) } : {}),
          ...(cfg.keys.anthropic ? { anthropic: metered(createAnthropic(cfg.keys.anthropic, fetchImpl, { effort: cfg.anthropicEffort })) } : {}),
          ...(cfg.keys.nebius ? { nebius: metered(createNebius(cfg.keys.nebius, fetchImpl)) } : {}),
        },
        cache,
        now,
        sleep,
        defer,
      }
      const outcome = await runTask(def, parsed.data, rc)
      // the pipeline only sees a provider refusal: name the real reason and count only calls that went out
      const budgetMeta = callsRefused && outcome.meta.mode === 'offline' ? { fallbackReason: 'budget_exceeded', attempts: realCalls } : {}
      const meta: SpiritMeta = { requestId, latencyMs: now() - started, ...outcome.meta, ...budgetMeta }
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
  limitProduct: (productId: string) => Promise<void>,
  requestId: string,
  cors: Record<string, string>,
  now: () => number,
  reads: PublicReads,
): Promise<Response> {
  await limit('whisper_post')
  const body = await readJsonBody(req, BODY_LIMITS.whisper)
  const p = WhisperLogRequest.safeParse(body)
  if (!p.success) throw new SpiritError('INVALID_INPUT', 'Request does not match the schema', { details: zodDetails(p.error.issues) })
  const question = scrubForStorage(p.data.question, 500).text
  if (!question) throw new SpiritError('INVALID_INPUT', 'Question is empty after cleaning')
  // finding 5: writes per product are capped across all addresses
  await limitProduct(p.data.productId)
  // finding 5: `answer` is accepted by the contract but never stored; the Worker cannot vouch that the creature said it
  const whisper: Whisper = {
    id: `w_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
    productId: p.data.productId,
    question,
    language: p.data.language,
    ...(p.data.topicId ? { topicId: p.data.topicId } : {}),
    isDemo: false,
    createdAt: new Date(now()).toISOString(),
  }
  await store.add(whisper, cfg.whisperRetentionDays * 86_400)
  reads.memo.delete(whisper.productId) // a question just asked on a demo creature shows on the next poll, not after the TTL
  const meta: SpiritMeta = { requestId, mode: 'live', latencyMs: 0, cached: false }
  return jsonResponse({ ok: true, data: { stored: true, id: whisper.id }, meta }, 200, { ...cors, 'x-request-id': requestId })
}

/** how long a public read of one Demo Crypt product is reused, and the most rows one such read fetches */
const PUBLIC_READ_TTL_MS = 15_000
const PUBLIC_READ_ROWS = 50

interface PublicReads {
  memo: Map<string, { until: number; whispers: Whisper[]; truncated: boolean }>
  now: () => number
}

/**
 * The shape a PUBLIC read returns: the contract fields of a whisper and nothing else (no `answer`; any other key a
 * stored row might carry is dropped by the schema), with the question scrubbed once more. Stored rows never hold an
 * IP, user agent or token (see whispers.ts); this makes sure a public read could not leak one either.
 */
function toPublicWhisper(raw: unknown): Whisper | null {
  const p = Whisper.safeParse(raw)
  if (!p.success) return null
  const { answer: _answer, ...w } = p.data
  const question = scrubForStorage(w.question, 500).text
  return question ? { ...w, question } : null
}

async function getWhispers(
  req: Request,
  url: URL,
  cfg: Config,
  store: WhisperStore,
  limit: (k: RateClass) => Promise<void>,
  requestId: string,
  cors: Record<string, string>,
  reads: PublicReads,
): Promise<Response> {
  const productId = url.searchParams.get('productId') ?? ''
  // The Demo Crypt products are public by design (anyone can watch questions arrive on the wall). Every other product
  // keeps the bearer-token rule, so a real brand's whispers stay private.
  const open = isPublicDemoProductId(productId)
  const memo = open ? reads.memo.get(productId) : undefined
  const fresh = memo !== undefined && memo.until > reads.now()
  // the per-address limit guards KV work, and a read answered from the memo does none
  if (!fresh) await limit('whisper_get')
  if (!open) {
    if (cfg.whispersReadToken) {
      const auth = req.headers.get('authorization') ?? ''
      const given = auth.toLowerCase().startsWith('bearer ') ? auth.slice(7).trim() : ''
      if (!given || !safeEqual(given, cfg.whispersReadToken)) {
        throw new SpiritError('UNAUTHENTICATED', 'A valid bearer token is required to read whispers', { headers: { 'www-authenticate': 'Bearer' } })
      }
    } else if (cfg.production) {
      throw new SpiritError('FORBIDDEN', 'Reading whispers is disabled until WHISPERS_READ_TOKEN is configured')
    }
  }
  if (!productId || productId.length > 80) throw new SpiritError('INVALID_INPUT', 'productId is required (max 80 chars)')
  const n = Number(url.searchParams.get('limit') ?? 50)
  const lim = Number.isFinite(n) ? Math.min(50, Math.max(1, Math.trunc(n))) : 50
  let whispers: Whisper[]
  let truncated: boolean
  if (open) {
    let entry = fresh ? memo : undefined
    if (!entry) {
      const listed = await store.list(productId, PUBLIC_READ_ROWS)
      entry = { until: reads.now() + PUBLIC_READ_TTL_MS, whispers: listed.whispers.flatMap((w) => toPublicWhisper(w) ?? []), truncated: listed.truncated }
      reads.memo.set(productId, entry)
    }
    whispers = entry.whispers.slice(0, lim)
    truncated = entry.truncated || entry.whispers.length > lim
  } else {
    ;({ whispers, truncated } = await store.list(productId, lim))
  }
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
