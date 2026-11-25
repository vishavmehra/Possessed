import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { ARENA_TALLY_INTERVAL_MS, ARENA_ROOM_TTL_MS, encodeMsg, mergeTally, type ClientMsg, type RoomView, type ServerMsg } from './protocol'
import { RoomEngine, type EngineTransport, type PeerRole } from './engine'
import { createRoom, type RoomState } from './room'
import { BUCKET_CAPACITY } from './throttle'

const A = { id: 'creature-a', name: 'Ketch-Up' }
const B = { id: 'creature-b', name: 'Grandpa Mug' }
const TOKEN = 'host-token-0123456789abcdef'

/** In-memory transport + deterministic clock/timers: the whole room, no sockets. */
class Harness implements EngineTransport {
  now = 10_000
  engine: RoomEngine
  roles = new Map<string, PeerRole>()
  inbox = new Map<string, ServerMsg[]>()
  persisted: RoomState[] = []
  alarmAt: number | null = null
  timers: Array<{ at: number; fn: () => void }> = []
  closed: string[] = []
  expired = false

  constructor(roundMs = 60_000) {
    const state = createRoom({ code: 'ACD34', contestants: [A, B], roundMs, hostToken: TOKEN }, this.now)
    this.engine = new RoomEngine(state, this, () => this.now)
  }

  /* EngineTransport */
  send(peerId: string, msg: ServerMsg) {
    this.inbox.get(peerId)?.push(msg)
  }
  broadcast(msg: ServerMsg) {
    for (const [id, role] of this.roles) if (role) this.inbox.get(id)?.push(msg)
  }
  setRole(peerId: string, role: 'host' | 'voter') {
    this.roles.set(peerId, role)
  }
  audience() {
    return [...this.roles.values()].filter((r) => r === 'voter').length
  }
  persist(state: RoomState) {
    this.persisted.push(state)
  }
  setAlarm(at: number) {
    this.alarmAt = at
  }
  schedule(delayMs: number, fn: () => void) {
    this.timers.push({ at: this.now + delayMs, fn })
  }
  closePeer(peerId: string) {
    this.closed.push(peerId)
  }
  expire() {
    this.expired = true
  }

  /* test driver */
  connect(id: string) {
    this.roles.set(id, null)
    this.inbox.set(id, [])
  }
  say(id: string, msg: ClientMsg | string) {
    this.engine.receive(id, this.roles.get(id) ?? null, typeof msg === 'string' ? msg : encodeMsg(msg))
  }
  advance(ms: number) {
    const target = this.now + ms
    for (;;) {
      const due = this.timers.filter((t) => t.at <= target).sort((a, b) => a.at - b.at)[0]
      const alarmDue = this.alarmAt !== null && this.alarmAt <= target
      if (!due && !alarmDue) break
      if (due && (!alarmDue || due.at <= this.alarmAt!)) {
        this.timers = this.timers.filter((t) => t !== due)
        this.now = Math.max(this.now, due.at)
        due.fn()
      } else {
        this.now = Math.max(this.now, this.alarmAt!)
        this.alarmAt = null
        this.engine.alarm()
      }
    }
    this.now = target
  }
  leave(id: string) {
    const role = this.roles.get(id) ?? null
    this.roles.delete(id)
    this.engine.leave(id, role)
  }
  of<T extends ServerMsg['t']>(id: string, t: T) {
    return (this.inbox.get(id) ?? []).filter((m): m is Extract<ServerMsg, { t: T }> => m.t === t)
  }
  lastView(id: string): RoomView {
    // fold welcome / round / tally into the view a real client would hold
    let view: RoomView | null = null
    for (const m of this.inbox.get(id) ?? []) {
      if (m.t === 'welcome' || m.t === 'round') view = m.room
      else if (m.t === 'tally' && view) view = mergeTally(view, m)
    }
    if (!view) throw new Error('no view for ' + id)
    return view
  }
}

const hostJoins = (h: Harness, id = 'host') => {
  h.connect(id)
  h.say(id, { t: 'hello.host', hostToken: TOKEN })
}
const voterJoins = (h: Harness, id: string, deviceId = `dev-${id}`) => {
  h.connect(id)
  h.say(id, { t: 'hello.voter', deviceId })
}

describe('RoomEngine: handshake + roles', () => {
  it('welcomes the host with the room view; a wrong token is refused and the socket closed', () => {
    const h = new Harness()
    hostJoins(h)
    expect(h.of('host', 'welcome')[0]).toMatchObject({ role: 'host', room: { code: 'ACD34', status: 'waiting' } })
    h.connect('mallory')
    h.say('mallory', { t: 'hello.host', hostToken: 'not-the-token-not-the-token' })
    expect(h.of('mallory', 'error')[0].code).toBe('unauthorized')
    expect(h.closed).toContain('mallory')
    expect(h.roles.get('mallory')).toBeNull()
  })

  it('only the host can start / end rounds; voters get not_host, unidentified peers cannot vote', () => {
    const h = new Harness()
    hostJoins(h)
    voterJoins(h, 'v1')
    h.say('v1', { t: 'round.start' })
    expect(h.of('v1', 'error').map((e) => e.code)).toEqual(['not_host'])
    h.connect('anon')
    h.say('anon', { t: 'vote', deviceId: 'x', side: 'A' })
    expect(h.of('anon', 'error')[0].code).toBe('unauthorized')
    h.say('host', { t: 'vote', deviceId: 'x', side: 'A' })
    expect(h.of('host', 'error').at(-1)!.code).toBe('unauthorized') // host cannot stuff the ballot
    expect(h.engine.state.tally.rounds).toHaveLength(0)
  })

  it('answers ping, rejects garbage and oversize frames without crashing or changing state', () => {
    const h = new Harness()
    voterJoins(h, 'v1')
    h.say('v1', { t: 'ping' })
    expect(h.of('v1', 'pong')).toHaveLength(1)
    h.say('v1', '{nope')
    h.say('v1', 'x'.repeat(5000))
    h.say('v1', JSON.stringify({ t: 'vote', deviceId: 'a', side: 'Z' }))
    expect(h.of('v1', 'error').map((e) => e.code)).toEqual(['bad_message', 'too_large', 'bad_message'])
    expect(h.engine.state.tally.rounds).toHaveLength(0)
  })

  it('rate limits a flooding peer and warns at most about once', () => {
    const h = new Harness()
    voterJoins(h, 'v1')
    for (let i = 0; i < BUCKET_CAPACITY * 3; i++) h.say('v1', { t: 'ping' })
    const pongs = h.of('v1', 'pong').length
    expect(pongs).toBeLessThanOrEqual(BUCKET_CAPACITY)
    expect(h.of('v1', 'error').filter((e) => e.code === 'rate_limited').length).toBeLessThanOrEqual(1)
    h.now += 3000 // refilled
    h.say('v1', { t: 'ping' })
    expect(h.of('v1', 'pong').length).toBe(pongs + 1)
  })
})

describe('RoomEngine: a full round', () => {
  it('host starts -> phones vote -> timer ends the round -> winner announced, with persistence and the alarm armed', () => {
    const h = new Harness()
    hostJoins(h)
    voterJoins(h, 'v1')
    voterJoins(h, 'v2')
    voterJoins(h, 'v3')

    h.say('host', { t: 'round.start' })
    const started = h.of('v1', 'round').at(-1)!
    expect(started.event).toBe('started')
    expect(started.room.round).toMatchObject({ status: 'open', endsAt: h.now + 60_000 })
    expect(h.alarmAt).toBe(h.now + 60_000)

    h.say('v1', { t: 'vote', deviceId: 'dev-v1', side: 'A' })
    h.say('v2', { t: 'vote', deviceId: 'dev-v2', side: 'A' })
    h.say('v3', { t: 'vote', deviceId: 'dev-v3', side: 'B' })
    expect(h.of('v1', 'ack')[0]).toMatchObject({ ok: true, side: 'A' })
    expect(h.of('v3', 'ack')[0]).toMatchObject({ ok: true, side: 'B' })

    h.advance(60_000) // the alarm closes it
    const ended = h.of('host', 'round').at(-1)!
    expect(ended.event).toBe('ended')
    expect(ended.room).toMatchObject({ status: 'finished', round: { a: 2, b: 1, winner: 'A', status: 'closed' }, match: { winner: 'A', rounds: 1 } })
    expect(h.persisted.length).toBeGreaterThan(0)
    expect(h.persisted.at(-1)!.tally.rounds[0].status).toBe('closed')

    // a late vote after the end is refused and changes nothing
    voterJoins(h, 'v4', 'dev-never')
    h.say('v4', { t: 'vote', deviceId: 'dev-never', side: 'B' })
    expect(h.of('v4', 'ack').at(-1)).toMatchObject({ ok: false, reason: 'round_closed' })
    expect(h.engine.state.tally.rounds[0].votes).toEqual(h.persisted.at(-1)!.tally.rounds[0].votes)
  })

  it('a duplicate vote (even for the other side) is refused with the original side', () => {
    const h = new Harness()
    hostJoins(h)
    voterJoins(h, 'v1')
    h.say('host', { t: 'round.start' })
    h.say('v1', { t: 'vote', deviceId: 'dev-v1', side: 'A' })
    h.say('v1', { t: 'vote', deviceId: 'dev-v1', side: 'B' })
    expect(h.of('v1', 'ack').map((a) => [a.ok, a.reason, a.side])).toEqual([
      [true, undefined, 'A'],
      [false, 'duplicate', 'A'],
    ])
    expect(h.engine.view().round).toMatchObject({ a: 1, b: 0 })
  })

  it('a phone that reconnects mid-round is told what it already voted (and a new phone sees null)', () => {
    const h = new Harness()
    hostJoins(h)
    voterJoins(h, 'v1', 'phone-x')
    h.say('host', { t: 'round.start' })
    h.say('v1', { t: 'vote', deviceId: 'phone-x', side: 'B' })
    h.leave('v1')
    voterJoins(h, 'v1b', 'phone-x') // same device, new socket
    expect(h.of('v1b', 'welcome')[0].yourSide).toBe('B')
    voterJoins(h, 'v9', 'phone-9')
    expect(h.of('v9', 'welcome')[0].yourSide).toBeNull()
  })

  it('host can end early; ending or starting out of order gives bad_state, not a crash', () => {
    const h = new Harness()
    hostJoins(h)
    h.say('host', { t: 'round.end' })
    expect(h.of('host', 'error').at(-1)!.code).toBe('bad_state')
    h.say('host', { t: 'round.start', durationMs: 20_000 })
    h.say('host', { t: 'round.start' })
    expect(h.of('host', 'error').at(-1)!.code).toBe('bad_state')
    h.advance(5_000)
    h.say('host', { t: 'round.end' })
    expect(h.engine.view().status).toBe('finished')
    expect(h.alarmAt).toBe(h.engine.state.lastActivityAt + ARENA_ROOM_TTL_MS) // back to the idle-expiry alarm
  })

  it('expires an idle room via the alarm', () => {
    const h = new Harness()
    hostJoins(h)
    h.advance(ARENA_ROOM_TTL_MS + 1)
    expect(h.expired).toBe(true)
  })
})

describe('RoomEngine: audience + disconnects (docs/18 §11.2)', () => {
  it('audience counts connected voters and drops when one leaves; the tally is untouched by a disconnect', () => {
    const h = new Harness()
    hostJoins(h)
    voterJoins(h, 'v1')
    voterJoins(h, 'v2')
    h.say('host', { t: 'round.start' })
    h.say('v1', { t: 'vote', deviceId: 'dev-v1', side: 'A' })
    h.advance(ARENA_TALLY_INTERVAL_MS)
    expect(h.lastView('host').audience).toBe(2)
    const before = JSON.stringify(h.engine.state.tally)
    h.leave('v1')
    h.advance(ARENA_TALLY_INTERVAL_MS)
    expect(h.lastView('host').audience).toBe(1)
    expect(JSON.stringify(h.engine.state.tally)).toBe(before)
    expect(h.lastView('host').round).toMatchObject({ a: 1, b: 0, total: 1 }) // the vote stays counted
    // reconnecting does not create a second vote
    voterJoins(h, 'v1b', 'dev-v1')
    h.say('v1b', { t: 'vote', deviceId: 'dev-v1', side: 'A' })
    expect(h.of('v1b', 'ack').at(-1)).toMatchObject({ ok: false, reason: 'duplicate' })
    expect(h.engine.view().round).toMatchObject({ total: 1 })
  })

  it('host disconnecting does not end the round (the alarm still does)', () => {
    const h = new Harness()
    hostJoins(h)
    h.say('host', { t: 'round.start', durationMs: 15_000 })
    h.leave('host')
    expect(h.engine.view().status).toBe('active')
    h.advance(15_000)
    expect(h.engine.view().status).toBe('finished')
  })
})

describe('RoomEngine: 5 Hz broadcast throttle', () => {
  it('a burst of 200 votes in one tick produces a leading tally plus ONE trailing tally, not 200', () => {
    const h = new Harness()
    hostJoins(h)
    h.say('host', { t: 'round.start' })
    const before = h.of('host', 'tally').length
    // fresh engine per phone id so the per-peer rate limiter does not interfere
    for (let i = 0; i < 200; i++) {
      voterJoins(h, `v${i}`, `dev-${i}`)
      h.say(`v${i}`, { t: 'vote', deviceId: `dev-${i}`, side: i % 3 === 0 ? 'B' : 'A' })
    }
    h.advance(ARENA_TALLY_INTERVAL_MS)
    const tallies = h.of('host', 'tally').slice(before)
    expect(tallies.length).toBeLessThanOrEqual(3)
    expect(tallies.at(-1)!.round).toMatchObject({ total: 200, a: 133, b: 67 })
    for (let i = 1; i < tallies.length; i++) expect(tallies[i].seq).toBeGreaterThan(tallies[i - 1].seq)
  })

  it('over several seconds of continuous voting, the host never receives more than 5 tallies per second', () => {
    const h = new Harness()
    hostJoins(h)
    h.say('host', { t: 'round.start' })
    const arrival: number[] = []
    const orig = h.send.bind(h)
    const origB = h.broadcast.bind(h)
    h.send = (id, m) => orig(id, m)
    h.broadcast = (m) => {
      if (m.t === 'tally') arrival.push(h.now)
      origB(m)
    }
    for (let i = 0; i < 100; i++) {
      voterJoins(h, `v${i}`, `dev-${i}`)
      h.say(`v${i}`, { t: 'vote', deviceId: `dev-${i}`, side: 'A' })
      h.advance(37) // ~27 votes / second
    }
    h.advance(1000)
    for (let i = 0; i + 5 < arrival.length; i++) expect(arrival[i + 5] - arrival[i]).toBeGreaterThanOrEqual(1000)
    expect(h.lastView('host').round).toMatchObject({ total: 100 })
  })

  it('round start / end are never throttled', () => {
    const h = new Harness()
    hostJoins(h)
    h.say('host', { t: 'round.start' })
    h.say('host', { t: 'round.end' })
    h.say('host', { t: 'round.start' })
    expect(h.of('host', 'round').map((r) => r.event)).toEqual(['started', 'ended', 'started'])
    expect(h.of('host', 'tally').length).toBeGreaterThanOrEqual(3)
  })
})

describe('RoomEngine: consistency across clients', () => {
  it('after any sequence of phones joining / voting / leaving, every connected client converges on the same view', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.oneof(
            fc.record({ k: fc.constant('join' as const), p: fc.integer({ min: 0, max: 7 }) }),
            fc.record({ k: fc.constant('vote' as const), p: fc.integer({ min: 0, max: 7 }), side: fc.constantFrom<'A' | 'B'>('A', 'B') }),
            fc.record({ k: fc.constant('leave' as const), p: fc.integer({ min: 0, max: 7 }) }),
            fc.record({ k: fc.constant('start' as const) }),
            fc.record({ k: fc.constant('end' as const) }),
            fc.record({ k: fc.constant('wait' as const), ms: fc.integer({ min: 0, max: 2000 }) }),
          ),
          { maxLength: 60 },
        ),
        (ops) => {
          const h = new Harness(20_000)
          hostJoins(h)
          const live = new Set<number>()
          let gen = 0
          const id = (p: number) => `p${p}-${gen}`
          for (const op of ops) {
            if (op.k === 'join' && !live.has(op.p)) {
              gen++
              live.add(op.p)
              voterJoins(h, id(op.p), `dev-${op.p}`)
              ;(h as unknown as { cur: Map<number, string> }).cur ??= new Map()
              ;(h as unknown as { cur: Map<number, string> }).cur.set(op.p, id(op.p))
            } else if (op.k === 'vote' && live.has(op.p)) {
              const cur = (h as unknown as { cur: Map<number, string> }).cur.get(op.p)!
              h.say(cur, { t: 'vote', deviceId: `dev-${op.p}`, side: op.side })
            } else if (op.k === 'leave' && live.has(op.p)) {
              const cur = (h as unknown as { cur: Map<number, string> }).cur.get(op.p)!
              live.delete(op.p)
              h.leave(cur)
            } else if (op.k === 'start') h.say('host', { t: 'round.start' })
            else if (op.k === 'end') h.say('host', { t: 'round.end' })
            else if (op.k === 'wait') h.advance(op.ms)
          }
          h.advance(ARENA_TALLY_INTERVAL_MS * 2)
          const truth = h.engine.view()
          const clients = ['host', ...[...live].map((p) => (h as unknown as { cur: Map<number, string> }).cur.get(p)!)]
          for (const c of clients) {
            const v = h.lastView(c)
            expect(v.round).toEqual(truth.round)
            expect(v.status).toBe(truth.status)
            expect(v.audience).toBe(truth.audience)
          }
          // the tally always equals the accepted votes held in state
          const round = h.engine.state.tally.rounds.at(-1)
          if (round) expect(truth.round!.total).toBe(Object.keys(round.votes).length)
        },
      ),
      { numRuns: 120 },
    )
  })
})

describe('RoomEngine: one connection speaks for one phone (server-validated)', () => {
  const started = () => {
    const h = new Harness(20_000)
    hostJoins(h)
    h.say('host', { t: 'round.start' })
    return h
  }
  const votesIn = (h: Harness) => h.engine.view().round!.total

  it('a socket cannot stuff the ballot by putting a fresh device id in every vote frame', () => {
    const h = started()
    voterJoins(h, 'p1', 'dev-1')
    h.say('p1', { t: 'vote', deviceId: 'dev-1', side: 'A' })
    for (let i = 0; i < 15; i++) h.say('p1', { t: 'vote', deviceId: `forged-${i}`, side: 'B' })
    const acks = h.of('p1', 'ack')
    expect(acks[0]).toMatchObject({ ok: true, side: 'A' })
    for (const a of acks.slice(1)) expect(a).toMatchObject({ ok: false, reason: 'invalid_device', side: 'A' })
    expect(votesIn(h)).toBe(1)
    expect(h.engine.view().round).toMatchObject({ a: 1, b: 0 })
  })

  it('a second hello on the same socket under another device id is refused and the role stays', () => {
    const h = started()
    voterJoins(h, 'p1', 'dev-1')
    h.say('p1', { t: 'hello.voter', deviceId: 'dev-2' })
    expect(h.of('p1', 'error').at(-1)).toMatchObject({ code: 'bad_state' })
    h.say('p1', { t: 'vote', deviceId: 'dev-2', side: 'B' })
    expect(h.of('p1', 'ack').at(-1)).toMatchObject({ ok: false, reason: 'invalid_device' })
    expect(votesIn(h)).toBe(0)
    // the same phone saying hello again (a reconnect on a reused peer) is fine
    h.say('p1', { t: 'hello.voter', deviceId: 'dev-1' })
    h.say('p1', { t: 'vote', deviceId: 'dev-1', side: 'B' })
    expect(h.of('p1', 'ack').at(-1)).toMatchObject({ ok: true, side: 'B' })
  })

  it('after a Durable Object wake-up (fresh engine, same persisted state) the first vote re-binds the socket, later mismatches are refused', () => {
    const h = started()
    voterJoins(h, 'p1', 'dev-1')
    h.engine = new RoomEngine(h.engine.state, h, () => h.now) // hibernation: in-memory bindings are gone, the socket role is not
    h.say('p1', { t: 'vote', deviceId: 'dev-1', side: 'A' })
    h.say('p1', { t: 'vote', deviceId: 'dev-9', side: 'A' })
    expect(h.of('p1', 'ack').map((a) => a.ok)).toEqual([true, false])
    expect(votesIn(h)).toBe(1)
  })

  it('a leaving peer releases its binding; the same phone can vote from a new connection but only once per round', () => {
    const h = started()
    voterJoins(h, 'p1', 'dev-1')
    h.say('p1', { t: 'vote', deviceId: 'dev-1', side: 'A' })
    h.leave('p1')
    voterJoins(h, 'p2', 'dev-1')
    expect(h.of('p2', 'welcome')[0].yourSide).toBe('A')
    h.say('p2', { t: 'vote', deviceId: 'dev-1', side: 'B' })
    expect(h.of('p2', 'ack')[0]).toMatchObject({ ok: false, reason: 'duplicate', side: 'A' })
    expect(votesIn(h)).toBe(1)
  })
})

describe('RoomEngine: model-checked rounds (docs/18 section 11.2)', () => {
  type Op =
    | { k: 'join'; p: number }
    | { k: 'vote'; p: number; claim: number; side: 'A' | 'B' }
    | { k: 'leave'; p: number }
    | { k: 'start' }
    | { k: 'end' }
    | { k: 'wait'; ms: number }

  const ops = fc.array(
    fc.oneof(
      fc.record({ k: fc.constant('join' as const), p: fc.integer({ min: 0, max: 5 }) }),
      // `claim` lets a peer lie about which phone it is; the server must ignore the lie
      fc.record({ k: fc.constant('vote' as const), p: fc.integer({ min: 0, max: 5 }), claim: fc.integer({ min: 0, max: 5 }), side: fc.constantFrom<'A' | 'B'>('A', 'B') }),
      fc.record({ k: fc.constant('leave' as const), p: fc.integer({ min: 0, max: 5 }) }),
      fc.record({ k: fc.constant('start' as const) }),
      fc.record({ k: fc.constant('end' as const) }),
      fc.record({ k: fc.constant('wait' as const), ms: fc.integer({ min: 0, max: 14_000 }) }),
    ),
    { maxLength: 70 },
  ) as fc.Arbitrary<Op[]>

  it('tally == accepted votes, disconnects add nothing, and the winner announced at the end equals the model winner', () => {
    fc.assert(
      fc.property(ops, (list) => {
        const h = new Harness(10_000)
        hostJoins(h)
        const peers = new Map<number, string>() // phone -> its live connection id
        let gen = 0
        // model: round index -> accepted votes per side (counted from OK acks only) and the phones that were accepted
        const model = new Map<number, { a: number; b: number; devices: Set<string> }>()
        const roundIdx = () => h.engine.state.tally.rounds.length - 1

        for (const op of list) {
          if (op.k === 'join' && !peers.has(op.p)) {
            const id = `c${op.p}-${++gen}`
            peers.set(op.p, id)
            voterJoins(h, id, `dev-${op.p}`)
          } else if (op.k === 'vote' && peers.has(op.p)) {
            const id = peers.get(op.p)!
            const idx = roundIdx()
            const before = h.of(id, 'ack').length
            h.say(id, { t: 'vote', deviceId: `dev-${op.claim}`, side: op.side })
            const ack = h.of(id, 'ack')[before]
            if (ack?.ok) {
              const m = model.get(idx) ?? { a: 0, b: 0, devices: new Set<string>() }
              m[op.side === 'A' ? 'a' : 'b']++
              expect(m.devices.has(`dev-${op.p}`)).toBe(false) // never accepted twice for one phone in one round
              expect(op.claim).toBe(op.p) // a vote under somebody else's device id is never accepted
              m.devices.add(`dev-${op.p}`)
              model.set(idx, m)
            }
          } else if (op.k === 'leave' && peers.has(op.p)) {
            const total = h.engine.view().round?.total ?? 0
            h.leave(peers.get(op.p)!)
            peers.delete(op.p)
            expect(h.engine.view().round?.total ?? 0).toBe(total) // a disconnect adds and removes no vote
          } else if (op.k === 'start') h.say('host', { t: 'round.start' })
          else if (op.k === 'end') h.say('host', { t: 'round.end' })
          else if (op.k === 'wait') h.advance(op.ms)
        }
        h.advance(20_000) // let the timer close whatever is still open

        // every announced end carries the right numbers and the right winner
        for (const ev of h.of('host', 'round').filter((r) => r.event === 'ended')) {
          const r = ev.room.round!
          const m = model.get(r.index) ?? { a: 0, b: 0 }
          expect({ a: r.a, b: r.b, total: r.total }).toEqual({ a: m.a, b: m.b, total: m.a + m.b })
          expect(r.winner).toBe(m.a === m.b ? null : m.a > m.b ? 'A' : 'B')
          expect(r.tie).toBe(m.a === m.b)
        }
        // and state agrees with the model for every round that ever took a vote
        for (const r of h.engine.state.tally.rounds) {
          const m = model.get(r.index)
          expect(Object.keys(r.votes).length).toBe(m ? m.a + m.b : 0)
        }
      }),
      { numRuns: 300 },
    )
  })
})

describe('RoomEngine: a torn-down transport', () => {
  it('a throttled tally that fires after the transport died does not throw out of the timer', () => {
    const h = new Harness(20_000)
    hostJoins(h)
    voterJoins(h, 'p1')
    h.say('host', { t: 'round.start' })
    h.say('p1', { t: 'vote', deviceId: 'dev-p1', side: 'A' })
    h.say('p1', { t: 'vote', deviceId: 'dev-p1', side: 'B' }) // dirty again inside 200 ms: a trailing flush is now scheduled
    expect(h.timers.length).toBeGreaterThan(0)
    h.broadcast = () => {
      throw new Error('BroadcastChannel is closed')
    }
    expect(() => h.advance(ARENA_TALLY_INTERVAL_MS * 2)).not.toThrow()
  })
})
