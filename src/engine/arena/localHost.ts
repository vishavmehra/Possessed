/**
 * LocalRoomHost: the Haunted Arena "server" running inside the HOST TAB, reachable by other tabs of the same browser
 * over BroadcastChannel. It wraps the very same RoomEngine as the Durable Object, so rules (one vote per phone per
 * round, late votes rejected, 5 Hz tally, winner at timer end) are identical. Used when the Worker is not running.
 * Limits (shown in the UI as "LOCAL MODE"): same browser profile / same machine only; closing the host tab pauses the room
 * (state is kept in localStorage and a reload resumes it).
 */
import { RoomEngine, type EngineTransport, type PeerRole } from '@shared/arena/engine'
import { encodeMsg, generateRoomCode, parseServerMsg, type ClientMsg, type CreateRoomRequest, type ServerMsg } from '@shared/arena/protocol'
import { createRoom, parseRoomState, verifyHost, type RoomState } from '@shared/arena/room'
import { channelName, randomId, type ArenaLink, type LinkHandlers, type LocalEnvelope } from './links'

const SELF = 'self'
const PEER_TTL_MS = 8000
const SWEEP_MS = 2000
const stateKey = (code: string) => `possessed.arena.local.${code}`

export interface LocalHostDeps {
  now?: () => number
  rand?: () => number
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null
}

function defaultStorage(): LocalHostDeps['storage'] {
  try {
    return localStorage
  } catch {
    return null
  }
}

export class LocalRoomHost {
  readonly code: string
  private readonly engine: RoomEngine
  private readonly ch: BroadcastChannel
  private readonly peers = new Map<string, { role: PeerRole; seen: number }>()
  private selfHandlers: LinkHandlers | null = null
  private alarmTimer: ReturnType<typeof setTimeout> | undefined
  private readonly sweepTimer: ReturnType<typeof setInterval>
  private readonly scheduleTimers = new Set<ReturnType<typeof setTimeout>>()
  private disposed = false

  private constructor(
    state: RoomState,
    private readonly deps: Required<Pick<LocalHostDeps, 'now'>> & { storage: LocalHostDeps['storage'] },
  ) {
    this.code = state.code
    this.ch = new BroadcastChannel(channelName(state.code))
    this.engine = new RoomEngine(state, this.transport(), deps.now)
    this.ch.onmessage = (e: MessageEvent<LocalEnvelope>) => this.onEnvelope(e.data)
    this.sweepTimer = setInterval(() => this.sweep(), SWEEP_MS)
    this.engine.arm()
  }

  /** Opens a brand new local room. Returns the host token the self-link needs for its hello. */
  static create(req: CreateRoomRequest, deps: LocalHostDeps = {}): { host: LocalRoomHost; hostToken: string } {
    const now = deps.now ?? Date.now
    const hostToken = randomId().replace(/-/g, '') // 32 hex chars
    const state = createRoom({ code: generateRoomCode(deps.rand ?? Math.random), contestants: req.contestants, roundMs: req.roundMs, hostToken }, now())
    const storage = deps.storage === undefined ? defaultStorage() : deps.storage
    try {
      storage?.setItem(stateKey(state.code), JSON.stringify(state))
    } catch {
      /* quota / blocked: the room still works, it just cannot be resumed after a reload */
    }
    return { host: new LocalRoomHost(state, { now, storage }), hostToken }
  }

  /** Reload recovery. null if nothing stored, corrupt, or the token does not match. */
  static resume(code: string, hostToken: string, deps: LocalHostDeps = {}): LocalRoomHost | null {
    const storage = deps.storage === undefined ? defaultStorage() : deps.storage
    let state: RoomState | null = null
    try {
      const raw = storage?.getItem(stateKey(code))
      state = raw ? parseRoomState(JSON.parse(raw)) : null
    } catch {
      state = null
    }
    if (!state || state.code !== code || !verifyHost(state, hostToken)) return null
    return new LocalRoomHost(state, { now: deps.now ?? Date.now, storage })
  }

  /** The host tab's own in-process link (no channel hop). Say hello.host through it like any socket. */
  connectSelf(hello: ClientMsg, h: LinkHandlers): ArenaLink {
    this.selfHandlers = h
    h.onStatus('connecting')
    this.peers.set(SELF, { role: null, seen: this.deps.now() })
    const deliver = (msg: ClientMsg) => this.engine.receive(SELF, this.peers.get(SELF)?.role ?? null, encodeMsg(msg))
    queueMicrotask(() => {
      if (this.disposed || this.selfHandlers !== h) return
      deliver(hello)
      h.onStatus('open')
    })
    return {
      send: (msg) => {
        if (this.disposed || this.selfHandlers !== h) return false
        deliver(msg)
        return true
      },
      close: () => {
        if (this.selfHandlers === h) this.selfHandlers = null
        this.peers.delete(SELF)
        h.onStatus('closed')
      },
    }
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    clearTimeout(this.alarmTimer)
    clearInterval(this.sweepTimer)
    for (const t of this.scheduleTimers) clearTimeout(t)
    this.scheduleTimers.clear()
    this.ch.close()
    this.selfHandlers = null
  }

  /** Forget the room entirely (explicit "new match" / expiry). */
  destroy(): void {
    this.dispose()
    try {
      this.deps.storage?.removeItem(stateKey(this.code))
    } catch {
      /* ignore */
    }
  }

  /* ───────────── internals ───────────── */

  private onEnvelope(d: LocalEnvelope): void {
    if (this.disposed || !d) return
    if (d.k === 'bye') {
      const p = this.peers.get(d.from)
      if (p) {
        this.peers.delete(d.from)
        this.engine.leave(d.from, p.role)
      }
      return
    }
    if (d.k !== 'c2s' || typeof d.from !== 'string' || d.from === SELF) return
    const p = this.peers.get(d.from) ?? { role: null as PeerRole, seen: 0 }
    p.seen = this.deps.now()
    this.peers.set(d.from, p)
    this.engine.receive(d.from, p.role, d.raw)
  }

  private sweep(): void {
    const now = this.deps.now()
    for (const [id, p] of this.peers) {
      if (id !== SELF && now - p.seen > PEER_TTL_MS) {
        this.peers.delete(id)
        this.engine.leave(id, p.role)
      }
    }
  }

  private toSelf(msg: ServerMsg): void {
    const h = this.selfHandlers
    if (!h) return
    // round-trip through the wire parser so the host tab sees exactly what a remote client would
    const parsed = parseServerMsg(encodeMsg(msg))
    if (parsed.ok) queueMicrotask(() => h.onMessage(parsed.msg))
  }

  private transport(): EngineTransport {
    return {
      send: (peerId, msg) => {
        if (this.disposed) return
        if (peerId === SELF) this.toSelf(msg)
        else this.ch.postMessage({ k: 's2c', to: peerId, raw: encodeMsg(msg) } satisfies LocalEnvelope)
      },
      broadcast: (msg) => {
        if (this.disposed) return
        if (this.peers.get(SELF)?.role) this.toSelf(msg)
        this.ch.postMessage({ k: 's2c', to: '*', raw: encodeMsg(msg) } satisfies LocalEnvelope)
      },
      setRole: (peerId, role) => {
        const p = this.peers.get(peerId)
        if (p) p.role = role
      },
      audience: () => {
        const now = this.deps.now()
        let n = 0
        for (const [id, p] of this.peers) if (id !== SELF && p.role === 'voter' && now - p.seen <= PEER_TTL_MS) n++
        return n
      },
      persist: (s) => {
        try {
          this.deps.storage?.setItem(stateKey(this.code), JSON.stringify(s))
        } catch {
          /* ignore */
        }
      },
      setAlarm: (at) => {
        clearTimeout(this.alarmTimer)
        this.alarmTimer = setTimeout(() => this.engine.alarm(), Math.min(2 ** 31 - 1, Math.max(0, at - this.deps.now())))
      },
      schedule: (ms, fn) => {
        if (this.disposed) return
        const t = setTimeout(() => {
          this.scheduleTimers.delete(t)
          if (this.disposed) return
          fn()
        }, ms)
        this.scheduleTimers.add(t)
      },
      closePeer: () => {},
      expire: () => this.destroy(),
    }
  }
}
