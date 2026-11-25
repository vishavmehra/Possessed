/**
 * RoomEngine: the transport-agnostic "server" of an Arena room. It owns the RoomState, parses messages,
 * enforces roles, rate limits peers, throttles tally broadcasts to 5 Hz and tells the transport what to do.
 * The Durable Object (worker/src/arena/ArenaRoom.ts) and the in-browser local host
 * (src/engine/arena/localHost.ts) are thin shells around this class, so both modes share one set of rules.
 *
 * Peers are opaque ids. A peer's role (null until it says hello) is stored by the transport (the DO keeps it in
 * the socket attachment so it survives hibernation); the engine reads it through `receive(peerId, role, raw)` and
 * announces changes through `EngineTransport.setRole`.
 */
import {
  MIDNIGHT_COOLDOWN_MS,
  MIDNIGHT_DURATION_MS,
  MIDNIGHT_LEAD_MS,
  parseClientMsg,
  type ArenaErrorCode,
  type RoomView,
  type ServerMsg,
} from './protocol'
import { applyEvent, nextAlarm, sideOf, tallyMsgOf, verifyHost, viewOf, type RoomEvent, type RoomState, type RoomStep } from './room'
import { initialThrottle, newBucket, planTally, takeToken, type Bucket, type ThrottleEvent, type TallyThrottle } from './throttle'

export type PeerRole = 'host' | 'voter' | null

/**
 * What the transport remembers about a peer besides its role. The Durable Object keeps both in the socket attachment,
 * so they survive hibernation (SECURITY-REVIEW findings 3 and 8). The local host passes nothing.
 */
export interface PeerContext {
  /** the device id this connection claimed earlier (stored after the engine called `setDevice`) */
  readonly device?: string
  /** opaque network-source key (salted IP hash from the Worker); caps accepted votes per source per round */
  readonly source?: string
}

export interface EngineTransport {
  /** deliver to one peer (a peer that is gone is silently ignored) */
  send(peerId: string, msg: ServerMsg): void
  /** deliver to every identified peer (host + voters) */
  broadcast(msg: ServerMsg): void
  /** remember the peer's role (called BEFORE the welcome is sent, so audience() already counts a new voter) */
  setRole(peerId: string, role: 'host' | 'voter'): void
  /** optional: remember the device id this peer is bound to, and hand it back as `PeerContext.device` */
  setDevice?(peerId: string, deviceId: string): void
  /** number of connected peers whose role is 'voter' */
  audience(): number
  persist(state: RoomState): void
  /** wake `alarm()` at this epoch-ms timestamp (replaces any previous alarm) */
  setAlarm(at: number): void
  /** one-shot timer; the engine never has more than one outstanding */
  schedule(delayMs: number, fn: () => void): void
  closePeer(peerId: string, code: number, reason: string): void
  /** the idle TTL passed: delete storage / close everything */
  expire(): void
}

export class RoomEngine {
  private st: RoomState
  private throttle: TallyThrottle = initialThrottle()
  private flushScheduled = false
  private seq = 0
  /** Midnight Strike bookkeeping. In memory only: a Durable Object wake-up forgets the cooldown, never a vote. */
  private strikeN = 0
  private lastStrikeAt = Number.NEGATIVE_INFINITY
  private lastAlarm = Number.NaN
  private buckets = new Map<string, Bucket>()
  /**
   * peer -> the device id that connection first claimed (hello.voter or its first vote). The transport stores the claim
   * (`setDevice`) and hands it back through `PeerContext.device`, so a Durable Object wake-up, when this map starts
   * empty, does not free the socket to claim a new phone. One connection can therefore only ever speak for ONE phone;
   * without this a single socket could stuff the ballot by putting a fresh device id in every vote frame.
   */
  private devices = new Map<string, string>()

  constructor(
    initial: RoomState,
    private readonly t: EngineTransport,
    private readonly clock: () => number,
  ) {
    this.st = initial
  }

  get state(): RoomState {
    return this.st
  }

  /** Full public view at the current time. */
  view(): RoomView {
    return viewOf(this.st, this.t.audience(), this.clock())
  }

  /** Handle one raw inbound frame from `peerId` whose stored role is `role` (and stored device/source, if any). */
  receive(peerId: string, role: PeerRole, raw: unknown, peer: PeerContext = {}): void {
    const now = this.clock()
    if (peer.device !== undefined && !this.devices.has(peerId)) this.devices.set(peerId, peer.device)

    const taken = takeToken(this.buckets.get(peerId) ?? newBucket(now), now)
    this.buckets.set(peerId, taken.bucket)
    if (!taken.allowed) {
      if (taken.warn) this.error(peerId, 'rate_limited', 'Slow down.')
      return
    }

    const parsed = parseClientMsg(raw)
    if (!parsed.ok) {
      this.error(peerId, parsed.error === 'too_large' ? 'too_large' : 'bad_message', 'Message rejected.')
      return
    }
    const msg = parsed.msg

    switch (msg.t) {
      case 'ping':
        this.t.send(peerId, { t: 'pong', serverNow: now })
        return

      case 'hello.host':
        if (!verifyHost(this.st, msg.hostToken)) {
          this.error(peerId, 'unauthorized', 'Wrong host token.')
          this.t.closePeer(peerId, 1008, 'unauthorized')
          return
        }
        this.settle()
        this.t.setRole(peerId, 'host')
        this.t.send(peerId, { t: 'welcome', role: 'host', room: this.view(), yourSide: null })
        this.arm()
        return

      case 'hello.voter': {
        const claimed = this.devices.get(peerId)
        if (claimed !== undefined && claimed !== msg.deviceId) {
          this.error(peerId, 'bad_state', 'This connection already belongs to another phone.')
          return
        }
        this.devices.set(peerId, msg.deviceId)
        if (claimed === undefined) this.t.setDevice?.(peerId, msg.deviceId)
        this.settle()
        this.t.setRole(peerId, 'voter')
        this.t.send(peerId, { t: 'welcome', role: 'voter', room: this.view(), yourSide: sideOf(this.st, msg.deviceId) })
        this.pushTally('dirty') // the audience count changed for everyone
        this.arm()
        return
      }

      case 'vote': {
        if (role !== 'voter') return this.error(peerId, 'unauthorized', 'Say hello as a voter first.')
        const device = this.devices.get(peerId) ?? msg.deviceId
        if (device !== msg.deviceId) {
          this.t.send(peerId, { t: 'ack', ok: false, reason: 'invalid_device', side: sideOf(this.st, device) })
          return
        }
        if (!this.devices.has(peerId)) this.t.setDevice?.(peerId, device)
        this.devices.set(peerId, device)
        return this.run(peerId, { type: 'vote', deviceId: device, side: msg.side, ...(peer.source !== undefined && { source: peer.source }) })
      }

      case 'round.start':
        if (role !== 'host') return this.error(peerId, 'not_host', 'Only the host can do that.')
        return this.run(peerId, { type: 'host.start', durationMs: msg.durationMs })

      case 'round.end':
        if (role !== 'host') return this.error(peerId, 'not_host', 'Only the host can do that.')
        return this.run(peerId, { type: 'host.end' })

      case 'midnight':
        if (role !== 'host') return this.error(peerId, 'not_host', 'Only the host can do that.')
        return this.strike(peerId, now)
    }
  }

  /** A peer disconnected. Never touches any vote; only the audience count changes. */
  leave(peerId: string, role: PeerRole): void {
    this.buckets.delete(peerId)
    this.devices.delete(peerId)
    if (role === 'voter') this.pushTally('dirty')
  }

  /** Alarm: close an overdue round / expire an idle room, then re-arm. */
  alarm(): void {
    this.lastAlarm = Number.NaN // a fired alarm is consumed: force a re-arm even if the time did not move
    this.run(null, { type: 'settle' })
  }

  /** Arm the alarm for a freshly (re)loaded state. */
  arm(): void {
    const at = nextAlarm(this.st)
    if (at !== this.lastAlarm) {
      this.lastAlarm = at
      this.t.setAlarm(at)
    }
  }

  /* ───────────────────────── internals ───────────────────────── */

  /** Close an overdue round. No-op (same state object) when nothing is overdue. */
  private settle(): void {
    const step = applyEvent(this.st, { type: 'settle' }, this.clock())
    if (step.state !== this.st) this.commit(step)
  }

  private run(peerId: string | null, event: RoomEvent): void {
    const step = applyEvent(this.st, event, this.clock())
    this.commit(step)
    if (peerId !== null) {
      if (step.error) this.error(peerId, step.error.code, step.error.message)
      if (step.ack) this.t.send(peerId, step.ack)
    }
    if (step.expired) this.t.expire()
  }

  private commit(step: RoomStep): void {
    this.st = step.state
    if (step.persist) this.t.persist(this.st)
    if (!step.expired) this.arm() // an expired room is being deleted: never re-arm, or the alarm would fire forever
    if (step.announce) {
      this.t.broadcast({ t: 'round', event: step.announce, room: this.view() })
      this.pushTally('force')
    } else if (step.dirty) {
      this.pushTally('dirty')
    }
  }

  /**
   * Midnight Strike: tell every identified peer (host included) to turn Cursed at `now + MIDNIGHT_LEAD_MS` on THIS clock.
   * It touches no vote, round or stored state, and one strike per cooldown keeps a held button from strobing the room.
   */
  private strike(peerId: string, now: number): void {
    if (now - this.lastStrikeAt < MIDNIGHT_COOLDOWN_MS) return this.error(peerId, 'rate_limited', 'Midnight is still gathering. Wait a few seconds.')
    this.lastStrikeAt = now
    this.strikeN = Math.max(this.strikeN + 1, now) // seeded from the clock, so a restarted room never repeats an old n
    this.t.broadcast({ t: 'midnight', n: this.strikeN, at: now + MIDNIGHT_LEAD_MS, durationMs: MIDNIGHT_DURATION_MS })
  }

  private pushTally(event: ThrottleEvent): void {
    const now = this.clock()
    const plan = planTally(this.throttle, event, now)
    this.throttle = plan.next
    if (plan.sendNow) {
      this.seq = Math.max(this.seq + 1, now)
      this.t.broadcast(tallyMsgOf(this.st, this.t.audience(), this.seq, now))
    }
    if (plan.flushAt !== null && !this.flushScheduled) {
      this.flushScheduled = true
      this.t.schedule(Math.max(0, plan.flushAt - now), () => {
        this.flushScheduled = false
        try {
          this.pushTally('flush')
        } catch {
          // This timer outlives the caller. If the transport was torn down meanwhile (a closed BroadcastChannel, a dead
          // socket pool) there is nobody left to tell; an uncaught throw here would only surface as a console error.
        }
      })
    }
  }

  private error(peerId: string, code: ArenaErrorCode, message: string): void {
    this.t.send(peerId, { t: 'error', code, message })
  }
}
