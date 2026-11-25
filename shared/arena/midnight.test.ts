import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import {
  ARENA_MAX_SERVER_MSG_CHARS,
  ClientMsg,
  MIDNIGHT_COOLDOWN_MS,
  MIDNIGHT_DURATION_MS,
  MIDNIGHT_LEAD_MS,
  MIDNIGHT_MAX_AHEAD_MS,
  ServerMsg,
  encodeMsg,
  parseClientMsg,
  parseServerMsg,
  type ClientMsg as ClientMsgT,
  type MidnightMsg,
  type ServerMsg as ServerMsgT,
} from './protocol'
import { RoomEngine, type EngineTransport, type PeerRole } from './engine'
import { createRoom, applyEvent, type RoomState } from './room'
import { betterSample, clockSample, planStrike, strikeCooldownLeftMs, CLOCK_SAMPLE_MAX_RTT_MS } from './midnight'

const SEED = { seed: 20261128, numRuns: 200 }
const A = { id: 'creature-a', name: 'Ketch-Up' }
const B = { id: 'creature-b', name: 'Grandpa Mug' }
const TOKEN = 'host-token-0123456789abcdef'

/** The smallest transport that can run a room: records what each peer is sent. */
class Rig implements EngineTransport {
  now = 50_000
  engine: RoomEngine
  roles = new Map<string, PeerRole>()
  inbox = new Map<string, ServerMsgT[]>()
  persisted: RoomState[] = []
  constructor() {
    this.engine = new RoomEngine(createRoom({ code: 'ACD34', contestants: [A, B], roundMs: 60_000, hostToken: TOKEN }, this.now), this, () => this.now)
  }
  send(peerId: string, msg: ServerMsgT) {
    this.inbox.get(peerId)?.push(msg)
  }
  broadcast(msg: ServerMsgT) {
    for (const [id, role] of this.roles) if (role) this.inbox.get(id)?.push(msg)
  }
  setRole(peerId: string, role: 'host' | 'voter') {
    this.roles.set(peerId, role)
  }
  audience() {
    return [...this.roles.values()].filter((r) => r === 'voter').length
  }
  persist(s: RoomState) {
    this.persisted.push(s)
  }
  setAlarm() {}
  schedule() {}
  closePeer() {}
  expire() {}
  connect(id: string) {
    this.roles.set(id, null)
    this.inbox.set(id, [])
  }
  say(id: string, msg: ClientMsgT | string) {
    this.engine.receive(id, this.roles.get(id) ?? null, typeof msg === 'string' ? msg : encodeMsg(msg))
  }
  strikes(id: string): MidnightMsg[] {
    return (this.inbox.get(id) ?? []).filter((m): m is MidnightMsg => m.t === 'midnight')
  }
  errors(id: string) {
    return (this.inbox.get(id) ?? []).filter((m): m is Extract<ServerMsgT, { t: 'error' }> => m.t === 'error')
  }
}

const joined = (): Rig => {
  const r = new Rig()
  r.connect('host')
  r.say('host', { t: 'hello.host', hostToken: TOKEN })
  for (const id of ['p1', 'p2', 'p3']) {
    r.connect(id)
    r.say(id, { t: 'hello.voter', deviceId: `dev-${id}` })
  }
  return r
}

describe('Midnight Strike: protocol', () => {
  it('the client message is a bare `midnight` and round-trips through the parser', () => {
    expect(ClientMsg.safeParse({ t: 'midnight' }).success).toBe(true)
    const parsed = parseClientMsg(encodeMsg({ t: 'midnight' }))
    expect(parsed).toEqual({ ok: true, msg: { t: 'midnight' } })
  })

  it('the server message needs a timestamp, a counter and a bounded duration', () => {
    const ok = { t: 'midnight', n: 7, at: 1_700_000_000_000, durationMs: MIDNIGHT_DURATION_MS }
    expect(ServerMsg.safeParse(ok).success).toBe(true)
    const parsed = parseServerMsg(encodeMsg(ok as ServerMsgT))
    expect(parsed).toEqual({ ok: true, msg: ok })
    expect(ServerMsg.safeParse({ ...ok, durationMs: 0 }).success).toBe(false)
    expect(ServerMsg.safeParse({ ...ok, durationMs: 60_000 }).success).toBe(false)
    expect(ServerMsg.safeParse({ ...ok, n: -1 }).success).toBe(false)
    expect(ServerMsg.safeParse({ ...ok, n: 1.5 }).success).toBe(false)
    expect(ServerMsg.safeParse({ t: 'midnight' }).success).toBe(false)
  })

  it('stays far below the server frame cap and carries no identifying field', () => {
    const wire = encodeMsg({ t: 'midnight', n: 1, at: 1, durationMs: MIDNIGHT_DURATION_MS })
    expect(wire.length).toBeLessThan(ARENA_MAX_SERVER_MSG_CHARS / 20)
    expect(Object.keys(JSON.parse(wire)).sort()).toEqual(['at', 'durationMs', 'n', 't'])
  })

  it('a strike is "about one second", the lead is shorter than the cooldown, and the cooldown clears the strike', () => {
    expect(MIDNIGHT_DURATION_MS).toBeGreaterThanOrEqual(800)
    expect(MIDNIGHT_DURATION_MS).toBeLessThanOrEqual(1200)
    expect(MIDNIGHT_LEAD_MS + MIDNIGHT_DURATION_MS).toBeLessThan(MIDNIGHT_COOLDOWN_MS)
    expect(MIDNIGHT_LEAD_MS).toBeLessThan(MIDNIGHT_MAX_AHEAD_MS)
  })
})

describe('Midnight Strike: room logic', () => {
  it('the host strike reaches the host and every phone with the same server time, stamped ahead of the room clock', () => {
    const r = joined()
    const sentAt = r.now
    r.say('host', { t: 'midnight' })
    const got = ['host', 'p1', 'p2', 'p3'].map((id) => r.strikes(id))
    for (const list of got) expect(list).toHaveLength(1)
    const first = got[0]![0]!
    for (const list of got) expect(list[0]).toEqual(first)
    expect(first.at).toBe(sentAt + MIDNIGHT_LEAD_MS)
    expect(first.durationMs).toBe(MIDNIGHT_DURATION_MS)
  })

  it('only the host can strike; a phone gets not_host and nobody is struck', () => {
    const r = joined()
    r.say('p1', { t: 'midnight' })
    expect(r.errors('p1').map((e) => e.code)).toEqual(['not_host'])
    for (const id of ['host', 'p1', 'p2', 'p3']) expect(r.strikes(id)).toHaveLength(0)
  })

  it('a peer that never said hello cannot strike', () => {
    const r = joined()
    r.connect('stranger')
    r.say('stranger', { t: 'midnight' })
    expect(r.errors('stranger').map((e) => e.code)).toEqual(['not_host'])
    expect(r.strikes('host')).toHaveLength(0)
  })

  it('a second strike inside the cooldown is refused with rate_limited, and one after it is allowed with a new counter', () => {
    const r = joined()
    r.say('host', { t: 'midnight' })
    r.now += MIDNIGHT_COOLDOWN_MS - 1
    r.say('host', { t: 'midnight' })
    expect(r.strikes('p1')).toHaveLength(1)
    expect(r.errors('host').map((e) => e.code)).toEqual(['rate_limited'])
    r.now += 1
    r.say('host', { t: 'midnight' })
    const list = r.strikes('p1')
    expect(list).toHaveLength(2)
    expect(list[1]!.n).toBeGreaterThan(list[0]!.n)
  })

  it('a strike never changes the room state, a vote count or the persisted record', () => {
    const r = joined()
    r.say('host', { t: 'round.start' })
    r.say('p1', { t: 'vote', deviceId: 'dev-p1', side: 'A' })
    const before = r.engine.state
    const persisted = r.persisted.length
    r.say('host', { t: 'midnight' })
    expect(r.engine.state).toBe(before)
    expect(r.persisted).toHaveLength(persisted)
    expect(r.engine.view().round?.a).toBe(1)
  })

  it('works with no round running (a strike is a show, not a round event)', () => {
    const r = joined()
    expect(r.engine.view().status).toBe('waiting')
    r.say('host', { t: 'midnight' })
    expect(r.strikes('p2')).toHaveLength(1)
  })

  it('a phone that joins after the strike is not sent it', () => {
    const r = joined()
    r.say('host', { t: 'midnight' })
    r.connect('late')
    r.say('late', { t: 'hello.voter', deviceId: 'dev-late' })
    expect(r.strikes('late')).toHaveLength(0)
  })

  it('a restarted room (fresh engine, same clock) never reuses a counter an earlier engine handed out', () => {
    const first = joined()
    first.say('host', { t: 'midnight' })
    const n1 = first.strikes('p1')[0]!.n
    const second = new Rig()
    second.now = first.now + 10_000 // the room slept; the clock moved on
    second.connect('host')
    second.say('host', { t: 'hello.host', hostToken: TOKEN })
    second.say('host', { t: 'midnight' })
    expect(second.strikes('host')[0]!.n).toBeGreaterThan(n1)
  })

  it('applyEvent has no midnight event: a strike is transport-only', () => {
    // room.ts is untouched by Midnight Strike; settle on a fresh room returns the same state object
    const s = createRoom({ code: 'ACD34', contestants: [A, B], hostToken: TOKEN }, 1)
    expect(applyEvent(s, { type: 'settle' }, 2).state).toBe(s)
  })

  it('property: any number of host strikes at any spacing yields strictly increasing counters and never two inside the cooldown', () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 0, max: 12_000 }), { minLength: 1, maxLength: 25 }), (gaps) => {
        const r = joined()
        const sentAt: number[] = []
        for (const gap of gaps) {
          r.now += gap
          const before = r.strikes('p1').length
          r.say('host', { t: 'midnight' })
          if (r.strikes('p1').length > before) sentAt.push(r.now)
        }
        const list = r.strikes('p1')
        expect(list).toHaveLength(sentAt.length)
        for (let i = 1; i < list.length; i++) {
          expect(list[i]!.n).toBeGreaterThan(list[i - 1]!.n)
          expect(sentAt[i]! - sentAt[i - 1]!).toBeGreaterThanOrEqual(MIDNIGHT_COOLDOWN_MS)
        }
      }),
      SEED,
    )
  })
})

describe('Midnight Strike: clock sync from pong.serverNow', () => {
  it('a symmetric trip recovers the exact offset', () => {
    // phone clock is 3 s behind the server; 40 ms each way
    const offset = 3000
    const sent = 10_000
    const serverNow = sent + 40 + offset
    expect(clockSample(sent, sent + 80, serverNow)).toEqual({ offset, rtt: 80 })
  })

  it('refuses samples it cannot trust', () => {
    expect(clockSample(10, 5, 100)).toBeNull() // clock went backwards
    expect(clockSample(0, CLOCK_SAMPLE_MAX_RTT_MS + 1, 100)).toBeNull()
    expect(clockSample(0, Number.NaN, 100)).toBeNull()
    expect(clockSample(0, 10, Number.POSITIVE_INFINITY)).toBeNull()
  })

  it('betterSample keeps the lower round trip and takes the newer one on a tie', () => {
    const slow = { offset: 5, rtt: 200 }
    const fast = { offset: 9, rtt: 30 }
    expect(betterSample(null, slow)).toBe(slow)
    expect(betterSample(slow, fast)).toBe(fast)
    expect(betterSample(fast, slow)).toBe(fast)
    const tie = { offset: 11, rtt: 30 }
    expect(betterSample(fast, tie)).toBe(tie)
  })

  it('property: the measured offset is within half a round trip of the truth, whatever the path asymmetry', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: -3_600_000, max: 3_600_000 }), // true offset (phone clock error)
        fc.integer({ min: 0, max: 1500 }), // phone -> room
        fc.integer({ min: 0, max: 1500 }), // room -> phone
        fc.integer({ min: 1_000_000, max: 2_000_000 }),
        (offset, up, down, sent) => {
          const serverNow = sent + up + offset
          const s = clockSample(sent, sent + up + down, serverNow)
          expect(s).not.toBeNull()
          expect(Math.abs(s!.offset - offset)).toBeLessThanOrEqual(s!.rtt / 2 + 1e-9)
        },
      ),
      SEED,
    )
  })

  it('property: phones with different clocks and different latencies flip within the measurement error of each other', () => {
    fc.assert(
      fc.property(
        fc.array(fc.record({ skew: fc.integer({ min: -600_000, max: 600_000 }), up: fc.integer({ min: 5, max: 400 }), down: fc.integer({ min: 5, max: 400 }), jitter: fc.integer({ min: 0, max: 200 }) }), { minLength: 2, maxLength: 8 }),
        (phones) => {
          const serverStart = 5_000_000
          const at = serverStart + MIDNIGHT_LEAD_MS
          // every phone measured its offset earlier, then receives the strike `down + jitter` after the room sent it
          const flipsAtTrueServerTime = phones.map((p) => {
            const sent = 1_000_000
            const sample = clockSample(sent, sent + p.up + p.down, sent + p.up + p.skew)!
            const arrival = serverStart + p.down + p.jitter // true server time at arrival
            const localNow = arrival - p.skew
            const plan = planStrike({ at, durationMs: MIDNIGHT_DURATION_MS }, localNow, sample.offset)
            expect(plan).not.toBeNull()
            return arrival + plan!.delayMs // when this phone flips, on the true server clock (+ its own measurement error)
          })
          const spread = Math.max(...flipsAtTrueServerTime) - Math.min(...flipsAtTrueServerTime)
          // each phone's error is bounded by its half round trip (<= 400 ms here), so any two differ by < 800 ms; none flips before `at - 400`
          expect(spread).toBeLessThanOrEqual(800)
        },
      ),
      SEED,
    )
  })
})

describe('Midnight Strike: planStrike', () => {
  const msg = { at: 100_000, durationMs: 1000 }

  it('waits until `at` on the server clock, then holds for the full duration', () => {
    expect(planStrike(msg, 99_300, 0)).toEqual({ delayMs: 700, holdMs: 1000 })
    expect(planStrike(msg, 50_000, 49_300)).toEqual({ delayMs: 700, holdMs: 1000 }) // phone clock behind by 49.3 s
  })

  it('a strike that already began keeps only what is left of its window', () => {
    expect(planStrike(msg, 100_000, 0)).toEqual({ delayMs: 0, holdMs: 1000 })
    expect(planStrike(msg, 100_400, 0)).toEqual({ delayMs: 0, holdMs: 600 })
  })

  it('a strike whose window is over, or that is absurdly far away, is dropped', () => {
    expect(planStrike(msg, 101_000, 0)).toBeNull()
    expect(planStrike(msg, 250_000, 0)).toBeNull()
    expect(planStrike(msg, 100_000 - MIDNIGHT_MAX_AHEAD_MS - 1, 0)).toBeNull()
    expect(planStrike(msg, 100_000 - MIDNIGHT_MAX_AHEAD_MS, 0)).not.toBeNull()
    expect(planStrike(msg, Number.NaN, 0)).toBeNull()
  })

  it('property: a plan is never negative, never longer than the duration, and never planned after the window ended', () => {
    fc.assert(
      fc.property(fc.integer({ min: -10_000, max: 20_000 }), fc.integer({ min: -5000, max: 5000 }), fc.integer({ min: 100, max: 5000 }), (local, offset, dur) => {
        const m = { at: 10_000, durationMs: dur }
        const plan = planStrike(m, local, offset)
        const serverNow = local + offset
        if (plan === null) {
          expect(serverNow >= m.at + dur || m.at - serverNow > MIDNIGHT_MAX_AHEAD_MS).toBe(true)
          return
        }
        expect(plan.delayMs).toBeGreaterThanOrEqual(0)
        expect(plan.holdMs).toBeGreaterThan(0)
        expect(plan.holdMs).toBeLessThanOrEqual(dur)
        expect(serverNow + plan.delayMs + plan.holdMs).toBe(m.at + dur) // always ends together with everyone else
      }),
      SEED,
    )
  })
})

describe('Midnight Strike: host cooldown display', () => {
  it('counts down from the moment the room made the strike (at - lead), not from `at`', () => {
    const at = 100_000
    const made = at - MIDNIGHT_LEAD_MS
    expect(strikeCooldownLeftMs(null, made, MIDNIGHT_COOLDOWN_MS, MIDNIGHT_LEAD_MS)).toBe(0)
    expect(strikeCooldownLeftMs(at, made, MIDNIGHT_COOLDOWN_MS, MIDNIGHT_LEAD_MS)).toBe(MIDNIGHT_COOLDOWN_MS)
    expect(strikeCooldownLeftMs(at, made + MIDNIGHT_COOLDOWN_MS, MIDNIGHT_COOLDOWN_MS, MIDNIGHT_LEAD_MS)).toBe(0)
    expect(strikeCooldownLeftMs(at, made + 10 * MIDNIGHT_COOLDOWN_MS, MIDNIGHT_COOLDOWN_MS, MIDNIGHT_LEAD_MS)).toBe(0)
  })
})
