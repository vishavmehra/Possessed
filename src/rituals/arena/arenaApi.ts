/**
 * Haunted Arena: browser-side access to the cloud room service (worker/src/arena) and the host's saved session.
 * Everything here is plain functions with injectable fetch / storage so it is unit-testable in Node.
 *
 * Cloud service (Spirit Router, Durable Object per room), after the Vite / Pages `/api` rewrite:
 *   POST /api/arena/new          -> 201 { code, hostToken }
 *   GET  /api/arena/:code        -> 200 { room } | 404 NOT_FOUND
 *   GET  /api/arena/:code/ws     -> WebSocket (see shared/arena/protocol.ts)
 * Any other answer (503 not configured, 5xx, proxy error, timeout, HTML) means "cloud arena unavailable" and the
 * screens fall back to LOCAL MODE, saying so.
 */
import { z } from 'zod'
import { ARENA_ROOM_TTL_MS, CreateRoomRequest, CreateRoomResponse, RoomCode, RoomView, encodeMsg } from '@shared/arena/protocol'
import { channelName, type LocalEnvelope } from '@/engine/arena/links'

export const ARENA_API = '/api/arena'
const TIMEOUT_MS = 4000

export interface ApiOptions {
  fetchImpl?: typeof fetch
  timeoutMs?: number
  base?: string
}

async function request(path: string, init: RequestInit, o: ApiOptions): Promise<{ status: number; json: unknown } | null> {
  const doFetch = o.fetchImpl ?? ((i: RequestInfo | URL, n?: RequestInit) => fetch(i, n))
  const ac = new AbortController()
  const timer = setTimeout(() => ac.abort(), o.timeoutMs ?? TIMEOUT_MS)
  try {
    const res = await doFetch(`${o.base ?? ARENA_API}${path}`, { ...init, signal: ac.signal })
    let json: unknown = null
    try {
      json = await res.json()
    } catch {
      /* not JSON (proxy error page, SPA fallback): the status alone decides */
    }
    return { status: res.status, json }
  } catch {
    return null // network error or timeout
  } finally {
    clearTimeout(timer)
  }
}

/* ───────────────────────── create ───────────────────────── */

export type CreateOutcome =
  | { ok: true; code: string; hostToken: string }
  | { ok: false; reason: 'unavailable' | 'rate_limited' | 'invalid'; message: string }

export async function createCloudRoom(req: CreateRoomRequest, o: ApiOptions = {}): Promise<CreateOutcome> {
  const r = await request('/new', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(req) }, o)
  if (!r) return { ok: false, reason: 'unavailable', message: 'The arena service did not answer.' }
  if (r.status === 201) {
    const parsed = CreateRoomResponse.safeParse(r.json)
    if (parsed.success) return { ok: true, ...parsed.data }
    return { ok: false, reason: 'unavailable', message: 'The arena service sent an answer we could not read.' }
  }
  if (r.status === 429) return { ok: false, reason: 'rate_limited', message: 'Too many arenas opened from this address. Try again in a few minutes.' }
  if (r.status === 400 || r.status === 422) return { ok: false, reason: 'invalid', message: 'The arena service refused these contestants.' }
  return { ok: false, reason: 'unavailable', message: r.status === 503 ? 'The realtime arena service is not switched on.' : 'The arena service is not reachable.' }
}

/* ───────────────────────── probe ───────────────────────── */

export type ProbeOutcome = { state: 'live'; room: RoomView } | { state: 'missing' } | { state: 'unreachable' }

const NotFoundBody = z.object({ error: z.object({ code: z.literal('NOT_FOUND') }) })

/** Does the cloud know this room? `missing` is only claimed for a real NOT_FOUND envelope from our own Worker. */
export async function probeCloudRoom(code: string, o: ApiOptions = {}): Promise<ProbeOutcome> {
  if (!RoomCode.safeParse(code).success) return { state: 'missing' }
  const r = await request(`/${code}`, { method: 'GET' }, o)
  if (!r) return { state: 'unreachable' }
  if (r.status === 200) {
    const parsed = z.object({ room: RoomView }).safeParse(r.json)
    return parsed.success ? { state: 'live', room: parsed.data.room } : { state: 'unreachable' }
  }
  if (r.status === 404 && NotFoundBody.safeParse(r.json).success) return { state: 'missing' }
  return { state: 'unreachable' }
}

/* ───────────────────────── urls ───────────────────────── */

export function wsUrl(code: string, loc: Pick<Location, 'protocol' | 'host'> = location, base = ARENA_API): string {
  return `${loc.protocol === 'https:' ? 'wss:' : 'ws:'}//${loc.host}${base}/${code}/ws`
}

/** What a phone opens (the QR / link). The page is a bare route, `/arena/:code`. */
export function voteUrl(code: string, origin: string = location.origin): string {
  return `${origin.replace(/\/+$/, '')}/arena/${code}`
}

/* ───────────────────────── host session (reload recovery) ───────────────────────── */

const SESSION_KEY = 'possessed.arena.host.v1'

export const HostSession = z.object({
  v: z.literal(1),
  mode: z.enum(['cloud', 'local']),
  code: RoomCode,
  /** the host's secret for THIS room; it never leaves this browser except in the host hello to the same room */
  hostToken: z.string().min(16).max(64),
  /** who is fighting and for how long, so a cloud room that cannot be reached can be re-opened in local mode */
  req: CreateRoomRequest.optional(),
  savedAt: z.number(),
})
export type HostSession = z.infer<typeof HostSession>
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

function defaultStore(): Store | null {
  try {
    return localStorage
  } catch {
    return null
  }
}

export function saveHostSession(s: Omit<HostSession, 'v' | 'savedAt'>, now = Date.now(), store: Store | null = defaultStore()): void {
  try {
    store?.setItem(SESSION_KEY, JSON.stringify({ v: 1, savedAt: now, ...s } satisfies HostSession))
  } catch {
    /* blocked storage: the arena works, it just cannot be resumed after a reload */
  }
}

export function loadHostSession(now = Date.now(), store: Store | null = defaultStore()): HostSession | null {
  try {
    const raw = store?.getItem(SESSION_KEY)
    if (!raw) return null
    const parsed = HostSession.safeParse(JSON.parse(raw))
    if (!parsed.success || now - parsed.data.savedAt > ARENA_ROOM_TTL_MS) {
      store?.removeItem(SESSION_KEY)
      return null
    }
    return parsed.data
  } catch {
    return null
  }
}

export function clearHostSession(store: Store | null = defaultStore()): void {
  try {
    store?.removeItem(SESSION_KEY)
  } catch {
    /* ignore */
  }
}

/* ───────────────────────── closing a local room ───────────────────────── */

export const ROOM_CLOSED_MESSAGE = 'The host closed this arena.'

/**
 * Tell the phones of a LOCAL arena (other tabs of this browser) that the host closed it: the protocol's own
 * `room_gone` error, sent over the room's channel just before the host stops answering. Cloud rooms have no close
 * endpoint yet (request: the Durable Object should broadcast `room_gone` on close). Returns whether a message was sent.
 */
export function announceRoomClosed(code: string, Channel: typeof BroadcastChannel | null = typeof BroadcastChannel === 'undefined' ? null : BroadcastChannel): boolean {
  if (!Channel) return false
  try {
    const ch = new Channel(channelName(code))
    ch.postMessage({ k: 's2c', to: '*', raw: encodeMsg({ t: 'error', code: 'room_gone', message: ROOM_CLOSED_MESSAGE }) } satisfies LocalEnvelope)
    ch.close()
    return true
  } catch {
    return false
  }
}