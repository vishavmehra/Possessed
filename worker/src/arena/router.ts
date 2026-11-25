/**
 * Haunted Arena HTTP/WebSocket entry, called by worker/src/index.ts for every `/arena...` path.
 *
 *   POST /arena/new            { contestants:[{id,name,accent?},{...}], roundMs? } -> 201 { code, hostToken }
 *   GET  /arena/:code          -> 200 { room: RoomView }  | 404
 *   GET  /arena/:code/ws       WebSocket upgrade, then the protocol in shared/arena/protocol.ts
 *
 * Errors are thrown as SpiritError so index.ts renders its standard error envelope (the browser client treats any
 * non-201 from /arena/new as "cloud arena unavailable" and falls back to in-browser local mode).
 * The Origin check and CORS headers are index.ts's (it already rejects disallowed origins before routing).
 */
import { CreateRoomRequest, generateRoomCode, normalizeRoomCode } from '../../../shared/arena/protocol'
import { SpiritError } from '../errors'
import { jsonResponse, readJsonBody, zodDetails } from '../http'
import type { RateSpec } from '../config'
import { clientIp, hashIp, MemoryBuckets, RateLimiter, type BucketDecision } from '../ratelimit'
import { ARENA_SOURCE_HEADER } from './ArenaRoom'
import type { ArenaEnv } from './cf'

const MAX_CREATE_BODY_BYTES = 2048
const CREATE_LIMIT = 10 // rooms
const CREATE_WINDOW_MS = 10 * 60_000
const MAX_CODE_ATTEMPTS = 6

/** per-isolate sliding window. ponytail: not shared across isolates; move to a rate-limit DO / KV if room spam matters. */
const createLog = new Map<string, number[]>()

export function allowCreate(ip: string, now: number, log = createLog): boolean {
  const recent = (log.get(ip) ?? []).filter((t) => now - t < CREATE_WINDOW_MS)
  if (recent.length >= CREATE_LIMIT) {
    log.set(ip, recent)
    return false
  }
  recent.push(now)
  log.set(ip, recent)
  if (log.size > 5000) for (const [k, v] of log) if (v.every((t) => now - t >= CREATE_WINDOW_MS)) log.delete(k)
  return true
}

const randomUnit = () => crypto.getRandomValues(new Uint32Array(1))[0] / 4_294_967_296

function newHostToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24))
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') // 32 url-safe chars
}

const INTERNAL = 'https://arena.internal'

/**
 * Per-address token buckets for the arena routes (SECURITY-REVIEW finding 10). view and ws allow a burst of 60 so a
 * classroom or party behind one NAT can join together, then 1 per second; that makes scanning the ~8M room codes
 * from one address impractical.
 */
export const ARENA_RATE_LIMITS = {
  arena_new: { capacity: 10, refillPerSec: 10 / 600 },
  arena_view: { capacity: 60, refillPerSec: 1 },
  arena_ws: { capacity: 60, refillPerSec: 1 },
} as const satisfies Record<string, RateSpec>
export type ArenaRateClass = keyof typeof ARENA_RATE_LIMITS

export interface ArenaDeps {
  /**
   * The Worker's shared limiter (the same shape index.ts already gives the auth routes). Without it the router uses
   * its own in-memory buckets, which count per isolate only.
   */
  rateLimit?: (klass: string, spec: RateSpec) => Promise<BucketDecision>
}

/** the same fallback worker/src/config.ts uses for RATE_LIMIT_SALT */
const DEFAULT_SALT = 'possessed-spirit'
const localBuckets = new MemoryBuckets()
const saltOf = (env: ArenaEnv) => env.RATE_LIMIT_SALT?.trim() || DEFAULT_SALT

function limiterFor(req: Request, env: ArenaEnv, deps: ArenaDeps): ((klass: ArenaRateClass) => Promise<void>) | null {
  const disabled = (env.RATE_LIMIT_ENABLED ?? 'true').toLowerCase() === 'false'
  const check = deps.rateLimit ?? (disabled ? null : (klass: string, spec: RateSpec) => new RateLimiter(localBuckets, Date.now, saltOf(env)).check(clientIp(req), klass, spec))
  if (!check) return null
  return async (klass) => {
    const d = await check(klass, ARENA_RATE_LIMITS[klass])
    if (!d.allowed) throw new SpiritError('RATE_LIMITED', 'Too many requests. Please slow down.', { headers: { 'retry-after': String(d.retryAfterSec) } })
  }
}

/** salted hash of the caller address, domain-separated from the rate-limit bucket ids; the raw IP never reaches the room */
const sourceOf = (req: Request, env: ArenaEnv) => hashIp(clientIp(req), `arena|${saltOf(env)}`)

export async function handleArena(req: Request, env: ArenaEnv, path: string, cors: Record<string, string> = {}, deps: ArenaDeps = {}): Promise<Response> {
  const ns = env.ARENA_ROOM
  if (!ns) throw new SpiritError('PROVIDER_UNAVAILABLE', 'The Haunted Arena realtime service is not configured on this Worker (ARENA_ROOM binding missing).')

  const parts = path.split('/').filter(Boolean) // ['arena', ...]
  const limit = limiterFor(req, env, deps)

  if (parts[1] === 'new') {
    if (req.method !== 'POST') throw new SpiritError('METHOD_NOT_ALLOWED', 'Use POST', { headers: { allow: 'POST, OPTIONS' } })
    await limit?.('arena_new')
    if (!allowCreate(clientIp(req), Date.now())) throw new SpiritError('RATE_LIMITED', 'Too many arenas opened from this address. Try again in a few minutes.', { headers: { 'retry-after': '120' } })
    const parsed = CreateRoomRequest.safeParse(await readJsonBody(req, MAX_CREATE_BODY_BYTES))
    if (!parsed.success) throw new SpiritError('INVALID_INPUT', 'Request does not match the schema', { details: zodDetails(parsed.error.issues) })

    const hostToken = newHostToken()
    for (let i = 0; i < MAX_CODE_ATTEMPTS; i++) {
      const code = generateRoomCode(randomUnit)
      const res = await ns.get(ns.idFromName(code)).fetch(`${INTERNAL}/init`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code, hostToken, contestants: parsed.data.contestants, roundMs: parsed.data.roundMs }),
      })
      if (res.status === 201) return jsonResponse({ code, hostToken }, 201, cors)
      if (res.status !== 409) throw new SpiritError('INTERNAL_ERROR', 'Could not open the arena')
    }
    throw new SpiritError('INTERNAL_ERROR', 'Could not find a free room code. Try again.')
  }

  const code = normalizeRoomCode(parts[1])
  if (!code) throw new SpiritError('NOT_FOUND', 'Unknown arena')
  const stub = ns.get(ns.idFromName(code))

  if (parts.length === 2) {
    if (req.method !== 'GET') throw new SpiritError('METHOD_NOT_ALLOWED', 'Use GET', { headers: { allow: 'GET, OPTIONS' } })
    await limit?.('arena_view')
    const res = await stub.fetch(`${INTERNAL}/view`)
    if (res.status === 404) throw new SpiritError('NOT_FOUND', 'No such arena. Check the room code.')
    if (!res.ok) throw new SpiritError('INTERNAL_ERROR', 'Arena unavailable')
    return jsonResponse(await res.json(), 200, cors)
  }

  if (parts.length === 3 && parts[2] === 'ws') {
    if (req.method !== 'GET' || req.headers.get('upgrade')?.toLowerCase() !== 'websocket') throw new SpiritError('INVALID_INPUT', 'Expected a WebSocket upgrade')
    await limit?.('arena_ws')
    // rebuild the headers so a client-sent source header can never reach the room (finding 3)
    const headers = new Headers(req.headers)
    headers.set(ARENA_SOURCE_HEADER, await sourceOf(req, env))
    return stub.fetch(new Request(`${INTERNAL}/ws`, { method: 'GET', headers }))
  }

  throw new SpiritError('NOT_FOUND', 'Unknown arena route')
}
