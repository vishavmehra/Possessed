/**
 * Spirit client: the one way the browser talks to the Spirit Router (`/api/*`, see worker/src/index.ts).
 *
 *   const { data, mode, latencyMs } = await spirit.speak(req, { signal })
 *
 * - Every request is validated with shared/schemas.ts BEFORE it leaves the browser (typed SpiritError on bad input).
 * - Every response is validated; an invalid / unreachable / slow / failing router never throws at the screen:
 *   the deterministic offline spirit (shared/offline) answers instead and the result says so:
 *       mode: 'live'    fresh provider answer
 *       mode: 'cache'   a previously generated live answer (router KV/LRU cache or this client's short memo)
 *       mode: 'offline' in-browser offline spirit  -> screens MUST label it ("offline spirit", never "AI")
 * - Offline output also goes through the deterministic guardrails (checkText).
 * - No secrets here: keys live in the Worker only. The base URL is the only configuration.
 */
import { useSyncExternalStore } from 'react'
import type { z } from 'zod'
import { canonicalJson } from '@shared/cacheKey'
import { offlineSpirit } from '@shared/offline/index'
import { guardAsk, guardFuse, guardScript, guardSpeak } from '@shared/offline/guarded'
import type { Guarded } from '@shared/offline/guarded'
import {
  AskRequest,
  AskResponse,
  CONTRACT_VERSION,
  FuseRequest,
  FuseResponse,
  HealthResponse,
  IdentifyRequest,
  ProductIdentity,
  ReelScript,
  ScriptRequest,
  SPIRIT_TASK_BUDGET_MS,
  SpeakRequest,
  SpeakResponse,
  SpiritErrorBody,
  spiritEnvelope,
  WhisperListResponse,
  WhisperLogRequest,
  WhisperLogResponse,
} from '@shared/schemas'
import type { SpiritErrorCode, SpiritMeta, SpiritMode, SpiritTask } from '@shared/schemas'
import type { OfflineIdentifyInput } from '@shared/offline/index'

/* ───────────────────────── public types ───────────────────────── */

export interface SpiritResult<T> {
  data: T
  mode: SpiritMode
  latencyMs: number
  /** why the offline spirit answered instead of the router (only when mode === 'offline') */
  fallbackReason?: string
  requestId?: string
  provider?: string
  model?: string
  /** set when the guardrails rewrote or blocked part of the text (docs/16 §14) */
  guardrail?: { blocked: boolean; reasons: string[] }
  /** seconds to wait before the router will accept more requests (only after a 429) */
  retryAfterSec?: number
}

export interface SpiritCallOptions {
  signal?: AbortSignal
  /** override the per-call network timeout (ms) */
  timeoutMs?: number
  /** skip the network entirely and answer from the offline spirit */
  offlineOnly?: boolean
}

export type SpiritClientErrorCode = SpiritErrorCode | 'ABORTED'

/** Thrown only for caller mistakes (INVALID_INPUT) and caller cancellation (ABORTED). Network trouble never throws. */
export class SpiritError extends Error {
  readonly code: SpiritClientErrorCode
  readonly details?: Array<{ path: string; message: string }>
  constructor(code: SpiritClientErrorCode, message: string, details?: Array<{ path: string; message: string }>) {
    super(message)
    this.name = 'SpiritError'
    this.code = code
    this.details = details
  }
}

export interface SpiritStatus {
  /** mode of the most recent call (null before the first call) */
  lastMode: SpiritMode | null
  lastFallbackReason: string | null
  /** false after the router failed/was unreachable; true after a successful call; null = unknown */
  routerReachable: boolean | null
  at: number
}

/* ───────────────────────── status store (for the "offline spirit" badge) ───────────────────────── */

let status: SpiritStatus = { lastMode: null, lastFallbackReason: null, routerReachable: null, at: 0 }
const listeners = new Set<() => void>()
const setStatus = (next: Partial<SpiritStatus>) => {
  status = { ...status, ...next, at: Date.now() }
  listeners.forEach((l) => l())
}
export const getSpiritStatus = (): SpiritStatus => status
export function subscribeSpiritStatus(fn: () => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}
/** React hook: re-renders when the latest Spirit mode changes. Show a visible badge when `lastMode === 'offline'`. */
export function useSpiritStatus(): SpiritStatus {
  return useSyncExternalStore(subscribeSpiritStatus, getSpiritStatus, getSpiritStatus)
}

/* ───────────────────────── task table ───────────────────────── */

interface Spec<Req, Res> {
  route: string
  task: SpiritTask
  req: z.ZodType<Req>
  res: z.ZodType<Res>
  offline: (req: Req) => Res
  guard?: (res: Res, req: Req) => Guarded<Res>
  /** short in-memory memo of live answers (never for identify: large image payloads) */
  memo: boolean
}

const SPECS = {
  identify: {
    route: 'identify',
    task: 'identify',
    req: IdentifyRequest,
    res: ProductIdentity,
    offline: (r: IdentifyRequest) => offlineSpirit.identify({ hint: r.hint, category: r.category, colors: r.colors }),
    memo: false,
  } satisfies Spec<IdentifyRequest, ProductIdentity>,
  speak: {
    route: 'speak',
    task: 'speak',
    req: SpeakRequest,
    res: SpeakResponse,
    offline: offlineSpirit.speak,
    guard: guardSpeak,
    memo: false, // conversational: history makes every request unique anyway
  } satisfies Spec<SpeakRequest, SpeakResponse>,
  fuse: {
    route: 'fuse',
    task: 'fuse',
    req: FuseRequest,
    res: FuseResponse,
    offline: offlineSpirit.fuse,
    guard: guardFuse,
    memo: true,
  } satisfies Spec<FuseRequest, FuseResponse>,
  script: {
    route: 'script',
    task: 'script',
    req: ScriptRequest,
    res: ReelScript,
    offline: offlineSpirit.script,
    guard: guardScript,
    memo: true,
  } satisfies Spec<ScriptRequest, ReelScript>,
  ask: {
    route: 'ask',
    task: 'ask',
    req: AskRequest,
    res: AskResponse,
    offline: offlineSpirit.ask,
    guard: guardAsk,
    memo: true,
  } satisfies Spec<AskRequest, AskResponse>,
}

/* ───────────────────────── client ───────────────────────── */

/**
 * Where the Worker lives. Dev: '/api' (Vite proxies it to `wrangler dev` on :8787). Production on a host that cannot
 * route /api to the Worker (Vercel, Render static, Pages without a route): build with VITE_SPIRIT_URL set to the deployed
 * Worker origin (a public URL, never a key) and add the site origin to the Worker's ALLOWED_ORIGINS.
 */
const DEFAULT_BASE: string = (import.meta.env?.VITE_SPIRIT_URL as string | undefined)?.trim() || '/api'

export interface SpiritClientOptions {
  /** default: VITE_SPIRIT_URL when the build sets it, else '/api' */
  baseUrl?: string
  fetchImpl?: typeof fetch
  now?: () => number
  /** ms to skip the network after the router failed (avoids waiting out a timeout on every call). Default 20000. */
  breakerMs?: number
  /** extra ms added to the router's own per-task budget before the client gives up. Default 3000. */
  graceMs?: number
}

const MEMO_TTL_MS = 10 * 60_000
const MEMO_MAX = 60

export function createSpiritClient(opts: SpiritClientOptions = {}) {
  const base = (opts.baseUrl ?? DEFAULT_BASE).replace(/\/+$/, '')
  const doFetch: typeof fetch = opts.fetchImpl ?? ((i, init) => fetch(i, init))
  const now = opts.now ?? Date.now
  const breakerMs = opts.breakerMs ?? 20_000
  const graceMs = opts.graceMs ?? 3000
  let breakerUntil = 0
  const memo = new Map<string, { at: number; value: SpiritResult<unknown> }>()

  const trip = () => {
    breakerUntil = now() + breakerMs
    setStatus({ routerReachable: false })
  }

  /** fetch JSON with a timeout; resolves to a tagged result, never rejects except on caller abort */
  async function request(
    method: 'GET' | 'POST',
    path: string,
    body: unknown,
    timeoutMs: number,
    signal: AbortSignal | undefined,
    headers: Record<string, string> = {},
  ): Promise<{ kind: 'ok'; res: Response; json: unknown } | { kind: 'fail'; reason: string; status?: number; retryAfterSec?: number; json?: unknown }> {
    if (signal?.aborted) throw new SpiritError('ABORTED', 'Request was cancelled')
    const ac = new AbortController()
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      ac.abort()
    }, timeoutMs)
    const onAbort = () => ac.abort()
    signal?.addEventListener('abort', onAbort)
    try {
      const res = await doFetch(`${base}${path}`, {
        method,
        headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), accept: 'application/json', ...headers },
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: ac.signal,
        credentials: 'omit',
      })
      let json: unknown
      try {
        json = await res.json()
      } catch {
        json = undefined
      }
      if (!res.ok) {
        const retryAfter = Number(res.headers.get('retry-after'))
        return { kind: 'fail', reason: res.status === 429 ? 'rate_limited' : `http_${res.status}`, status: res.status, retryAfterSec: Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : undefined, json }
      }
      if (json === undefined) return { kind: 'fail', reason: 'invalid_response', status: res.status }
      return { kind: 'ok', res, json }
    } catch {
      if (signal?.aborted) throw new SpiritError('ABORTED', 'Request was cancelled')
      return { kind: 'fail', reason: timedOut ? 'timeout' : 'network' }
    } finally {
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
    }
  }

  async function call<Req, Res>(spec: Spec<Req, Res>, input: unknown, o: SpiritCallOptions = {}): Promise<SpiritResult<Res>> {
    const parsed = spec.req.safeParse(input)
    if (!parsed.success) {
      throw new SpiritError(
        'INVALID_INPUT',
        `Invalid ${spec.task} request`,
        parsed.error.issues.slice(0, 10).map((i) => ({ path: i.path.map(String).join('.') || '(root)', message: i.message })),
      )
    }
    const req = parsed.data
    const started = now()
    if (o.signal?.aborted) throw new SpiritError('ABORTED', 'Request was cancelled')

    const offline = (fallbackReason: string, extra: Partial<SpiritResult<Res>> = {}): SpiritResult<Res> => {
      const out = spec.offline(req)
      const g = spec.guard ? spec.guard(out, req) : ({ data: out } as Guarded<Res>)
      const result: SpiritResult<Res> = {
        data: spec.res.parse(g.data),
        mode: 'offline',
        latencyMs: now() - started,
        fallbackReason,
        provider: 'offline',
        ...(g.guardrail ? { guardrail: g.guardrail } : {}),
        ...extra,
      }
      setStatus({ lastMode: 'offline', lastFallbackReason: fallbackReason })
      return result
    }

    if (o.offlineOnly) return offline('offline_only')

    let memoKey: string | undefined
    if (spec.memo) {
      memoKey = `${spec.task}:${canonicalJson(req)}`
      const hit = memo.get(memoKey)
      if (hit && now() - hit.at < MEMO_TTL_MS) {
        memo.delete(memoKey)
        memo.set(memoKey, hit)
        setStatus({ lastMode: 'cache', lastFallbackReason: null })
        return { ...(hit.value as SpiritResult<Res>), mode: 'cache', latencyMs: now() - started }
      }
    }

    if (now() < breakerUntil) return offline('router_unreachable')

    const budget = SPIRIT_TASK_BUDGET_MS[spec.task].total + graceMs
    const r = await request('POST', `/${spec.route}`, req, o.timeoutMs ?? budget, o.signal)
    if (r.kind === 'fail') {
      if (r.reason === 'network' || r.reason === 'timeout' || r.reason === 'invalid_response' || (r.status ?? 0) >= 500 || r.status === 404) trip()
      const err = SpiritErrorBody.safeParse(r.json)
      return offline(err.success ? err.data.error.code.toLowerCase() : r.reason, r.retryAfterSec ? { retryAfterSec: r.retryAfterSec } : {})
    }

    const env = spiritEnvelope(spec.res).safeParse(r.json)
    if (!env.success) {
      trip()
      return offline('invalid_response')
    }
    const meta: SpiritMeta = env.data.meta
    const result: SpiritResult<Res> = {
      data: env.data.data,
      mode: meta.mode,
      latencyMs: now() - started,
      requestId: meta.requestId,
      provider: meta.provider,
      model: meta.model,
      ...(meta.fallbackReason ? { fallbackReason: meta.fallbackReason } : {}),
      ...(meta.guardrail ? { guardrail: meta.guardrail } : {}),
    }
    setStatus({ lastMode: meta.mode, lastFallbackReason: meta.fallbackReason ?? null, routerReachable: true })
    if (memoKey && meta.mode === 'live') {
      memo.set(memoKey, { at: now(), value: result })
      while (memo.size > MEMO_MAX) memo.delete(memo.keys().next().value as string)
    }
    return result
  }

  let healthMemo: { at: number; value: SpiritResult<HealthResponse> } | undefined

  return {
    /** crop of the product (<= 512 px, base64) -> ProductIdentity. Offline fallback only knows hint/category/colors. */
    identify: (req: IdentifyRequest, o?: SpiritCallOptions) => call(SPECS.identify, req, o),
    /** manual identity (no image, no network): the user typed what the product is. Always mode 'offline'. */
    identifyManual: (input: OfflineIdentifyInput) => {
      const started = now()
      const data = ProductIdentity.parse(offlineSpirit.identify(input))
      setStatus({ lastMode: 'offline', lastFallbackReason: 'manual' })
      return { data, mode: 'offline', latencyMs: now() - started, fallbackReason: 'manual', provider: 'offline' } satisfies SpiritResult<ProductIdentity>
    },
    speak: (req: SpeakRequest, o?: SpiritCallOptions) => call(SPECS.speak, req, o),
    fuse: (req: FuseRequest, o?: SpiritCallOptions) => call(SPECS.fuse, req, o),
    script: (req: ScriptRequest, o?: SpiritCallOptions) => call(SPECS.script, req, o),
    ask: (req: AskRequest, o?: SpiritCallOptions) => call(SPECS.ask, req, o),

    /**
     * Log an anonymous shopper question to the router. When unreachable it returns `stored:false` (mode 'offline'):
     * the caller keeps its local Dexie copy either way and must not claim the router has the record.
     */
    async logWhisper(req: WhisperLogRequest, o: SpiritCallOptions = {}): Promise<SpiritResult<WhisperLogResponse>> {
      const p = WhisperLogRequest.safeParse(req)
      if (!p.success) throw new SpiritError('INVALID_INPUT', 'Invalid whisper', p.error.issues.slice(0, 10).map((i) => ({ path: i.path.map(String).join('.'), message: i.message })))
      const started = now()
      if (!o.offlineOnly && now() >= breakerUntil) {
        const r = await request('POST', '/whispers', p.data, o.timeoutMs ?? 8000, o.signal)
        if (r.kind === 'ok') {
          const env = spiritEnvelope(WhisperLogResponse).safeParse(r.json)
          if (env.success) return { data: env.data.data, mode: 'live', latencyMs: now() - started, requestId: env.data.meta.requestId }
        } else if (r.reason === 'network' || r.reason === 'timeout' || (r.status ?? 0) >= 500) trip()
      }
      return { data: { stored: false }, mode: 'offline', latencyMs: now() - started, fallbackReason: now() < breakerUntil ? 'router_unreachable' : 'log_failed' }
    },

    /** Brand dashboard: whispers stored on the router (needs the bearer token in production). Empty + offline when unreachable. */
    async listWhispers(productId: string, o: SpiritCallOptions & { token?: string; limit?: number } = {}): Promise<SpiritResult<WhisperListResponse>> {
      const started = now()
      const empty: WhisperListResponse = { productId, whispers: [], count: 0, truncated: false }
      if (!o.offlineOnly && now() >= breakerUntil) {
        const q = `?productId=${encodeURIComponent(productId)}${o.limit ? `&limit=${o.limit}` : ''}`
        const r = await request('GET', `/whispers${q}`, undefined, o.timeoutMs ?? 8000, o.signal, o.token ? { authorization: `Bearer ${o.token}` } : {})
        if (r.kind === 'ok') {
          const env = spiritEnvelope(WhisperListResponse).safeParse(r.json)
          if (env.success) return { data: env.data.data, mode: 'live', latencyMs: now() - started, requestId: env.data.meta.requestId }
        } else if (r.reason === 'network' || r.reason === 'timeout' || (r.status ?? 0) >= 500) trip()
        return { data: empty, mode: 'offline', latencyMs: now() - started, fallbackReason: r.kind === 'fail' ? r.reason : 'invalid_response' }
      }
      return { data: empty, mode: 'offline', latencyMs: now() - started, fallbackReason: o.offlineOnly ? 'offline_only' : 'router_unreachable' }
    },

    /** Router health: which providers are configured (booleans). Memoised 15 s. Unreachable => ok:false + mode 'offline'. */
    async health(o: SpiritCallOptions & { force?: boolean } = {}): Promise<SpiritResult<HealthResponse>> {
      if (!o.force && healthMemo && now() - healthMemo.at < 15_000) return healthMemo.value
      const started = now()
      const r = await request('GET', '/health', undefined, o.timeoutMs ?? 5000, o.signal)
      let result: SpiritResult<HealthResponse>
      const parsed = r.kind === 'ok' ? HealthResponse.safeParse(r.json) : undefined
      if (parsed?.success) {
        if (breakerUntil) breakerUntil = 0
        setStatus({ routerReachable: true })
        result = { data: parsed.data, mode: parsed.data.mode === 'live' ? 'live' : 'offline', latencyMs: now() - started, ...(parsed.data.mode === 'offline' ? { fallbackReason: 'no_provider' } : {}) }
      } else {
        trip()
        result = {
          data: {
            ok: false,
            service: 'offline-spirit',
            contractVersion: CONTRACT_VERSION,
            mode: 'offline',
            providers: { gemini: false, anthropic: false },
            storage: { cache: 'memory', rateLimit: 'memory', whispers: 'memory' },
            whispersReadProtected: false,
            promptVersions: {},
          },
          mode: 'offline',
          latencyMs: now() - started,
          fallbackReason: r.kind === 'fail' ? r.reason : 'invalid_response',
        }
      }
      healthMemo = { at: now(), value: result }
      return result
    },

    /** forget the unreachable-router breaker (e.g. after the user taps "retry") */
    resetBreaker: () => {
      breakerUntil = 0
      healthMemo = undefined
    },
  }
}

/** the app-wide client: `import { spirit } from '@/services/spirit'` */
export const spirit = createSpiritClient()
export type SpiritClient = ReturnType<typeof createSpiritClient>
