import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { ARENA_MAX_ROUNDS, ARENA_MAX_VOTES_PER_ROUND, ARENA_ROOM_TTL_MS, ARENA_TALLY_INTERVAL_MS, type Side } from './protocol'
import {
  applyEvent,
  createRoom,
  currentRoundView,
  nextAlarm,
  parseRoomState,
  sideOf,
  statusOf,
  tallyMsgOf,
  verifyHost,
  viewOf,
  type RoomEvent,
  type RoomState,
} from './room'
import { BUCKET_CAPACITY, initialThrottle, newBucket, planTally, takeToken, type TallyThrottle } from './throttle'

const A = { id: 'creature-a', name: 'Ketch-Up' }
const B = { id: 'creature-b', name: 'Grandpa Mug' }
const TOKEN = 'host-token-0123456789abcdef'
const fresh = (roundMs?: number) => createRoom({ code: 'ACD34', contestants: [A, B], roundMs, hostToken: TOKEN }, 1000)
const step = (s: RoomState, e: RoomEvent, now: number) => applyEvent(s, e, now)
const started = (s = fresh(), now = 1000) => step(s, { type: 'host.start' }, now).state
const vote = (s: RoomState, deviceId: string, side: Side, now: number) => step(s, { type: 'vote', deviceId, side }, now)

describe('room: lifecycle', () => {
  it('starts waiting, with the default 60 s round', () => {
    const s = fresh()
    expect(statusOf(s)).toBe('waiting')
    expect(s.roundMs).toBe(60_000)
    expect(viewOf(s, 0, 1000)).toMatchObject({ status: 'waiting', round: null, audience: 0 })
  })

  it('host.start opens a 60 s round and announces it', () => {
    const r = step(fresh(), { type: 'host.start' }, 5000)
    expect(r.announce).toBe('started')
    expect(r.persist).toBe(true)
    expect(currentRoundView(r.state)).toMatchObject({ index: 0, status: 'open', openedAt: 5000, endsAt: 65_000 })
    expect(statusOf(r.state)).toBe('active')
    expect(nextAlarm(r.state)).toBe(65_000)
  })

  it('a custom duration wins over the room default', () => {
    const r = step(fresh(), { type: 'host.start', durationMs: 20_000 }, 0)
    expect(currentRoundView(r.state)?.endsAt).toBe(20_000)
  })

  it('cannot start while a round is open; error, state untouched', () => {
    const s = started()
    const r = step(s, { type: 'host.start' }, 2000)
    expect(r.error?.code).toBe('bad_state')
    expect(r.state).toBe(s)
    expect(r.announce).toBeNull()
  })

  it('host.end closes the round and announces it; ending twice is an error', () => {
    const s = started()
    const r = step(s, { type: 'host.end' }, 3000)
    expect(r.announce).toBe('ended')
    expect(statusOf(r.state)).toBe('finished')
    expect(step(r.state, { type: 'host.end' }, 3100).error?.code).toBe('bad_state')
  })

  it('the alarm (settle) closes an overdue round exactly at endsAt', () => {
    const s = started(fresh(), 1000) // ends 61000
    const early = step(s, { type: 'settle' }, 60_999)
    expect(early.announce).toBeNull()
    expect(statusOf(early.state)).toBe('active')
    const late = step(s, { type: 'settle' }, 99_999)
    expect(late.announce).toBe('ended')
    expect(currentRoundView(late.state)).toMatchObject({ status: 'closed' })
    expect(late.state.tally.rounds[0].closedAt).toBe(61_000)
    // settling again is a no-op
    expect(step(late.state, { type: 'settle' }, 100_000).announce).toBeNull()
  })

  it('supports consecutive rounds, up to the cap', () => {
    let s = fresh()
    for (let i = 0; i < ARENA_MAX_ROUNDS; i++) {
      s = step(s, { type: 'host.start', durationMs: 10_000 }, i * 100_000).state
      s = step(s, { type: 'host.end' }, i * 100_000 + 10).state
    }
    expect(s.tally.rounds).toHaveLength(ARENA_MAX_ROUNDS)
    const r = step(s, { type: 'host.start' }, 9_000_000)
    expect(r.error?.code).toBe('too_many_rounds')
    expect(r.state.tally.rounds).toHaveLength(ARENA_MAX_ROUNDS)
  })

  it('an idle room expires after the TTL, but never while a round is open', () => {
    const s = fresh()
    expect(step(s, { type: 'settle' }, 1000 + ARENA_ROOM_TTL_MS - 1).expired).toBe(false)
    expect(step(s, { type: 'settle' }, 1000 + ARENA_ROOM_TTL_MS).expired).toBe(true)
    expect(nextAlarm(s)).toBe(1000 + ARENA_ROOM_TTL_MS)
    const open = started(fresh(), 1000)
    expect(step(open, { type: 'settle' }, 1000 + 30_000).expired).toBe(false)
  })
})

describe('room: host auth + persistence', () => {
  it('verifies the host token without storing it', () => {
    const s = fresh()
    expect(verifyHost(s, TOKEN)).toBe(true)
    expect(verifyHost(s, TOKEN + 'x')).toBe(false)
    expect(verifyHost(s, undefined)).toBe(false)
    expect(JSON.stringify(s)).not.toContain(TOKEN)
  })

  it('state survives a JSON round trip; corrupt / mismatched state is rejected', () => {
    let s = started()
    s = vote(s, 'phone-1', 'A', 1100).state
    s = vote(s, 'phone-2', 'B', 1200).state
    const back = parseRoomState(JSON.parse(JSON.stringify(s)))
    expect(back).toEqual(s)
    expect(parseRoomState(null)).toBeNull()
    expect(parseRoomState({ ...s, code: 'nope' })).toBeNull()
    expect(parseRoomState({ ...s, tally: { ...s.tally, contestants: ['x', 'y'] } })).toBeNull()
    expect(parseRoomState({ ...s, v: 2 })).toBeNull()
  })

  it('raw device ids never appear in state or views', () => {
    let s = started()
    s = vote(s, 'super-secret-phone-id', 'A', 1100).state
    expect(JSON.stringify(s)).not.toContain('super-secret-phone-id')
    expect(JSON.stringify(viewOf(s, 1, 1200))).not.toContain('super-secret-phone-id')
    expect(JSON.stringify(tallyMsgOf(s, 1, 1, 1200))).not.toContain('super-secret-phone-id')
  })
})

describe('room: voting', () => {
  it('counts an accepted vote and acks with the side', () => {
    const r = vote(started(), 'phone-1', 'B', 2000)
    expect(r.ack).toEqual({ t: 'ack', ok: true, side: 'B' })
    expect(r.dirty).toBe(true)
    expect(currentRoundView(r.state)).toMatchObject({ a: 0, b: 1, total: 1, winner: 'B', tie: false })
  })

  it('one vote per device per round: a changed mind is a duplicate that reports the ORIGINAL side', () => {
    let s = vote(started(), 'phone-1', 'A', 2000).state
    const r = vote(s, 'phone-1', 'B', 2100)
    expect(r.ack).toEqual({ t: 'ack', ok: false, reason: 'duplicate', side: 'A' })
    expect(r.dirty).toBe(false)
    expect(r.persist).toBe(false)
    expect(r.state).toBe(s)
    s = r.state
    expect(currentRoundView(s)).toMatchObject({ a: 1, b: 0 })
  })

  it('the same device may vote again in the next round', () => {
    let s = vote(started(), 'phone-1', 'A', 2000).state
    s = step(s, { type: 'host.end' }, 3000).state
    s = step(s, { type: 'host.start' }, 4000).state
    expect(vote(s, 'phone-1', 'B', 4100).ack?.ok).toBe(true)
  })

  it('late votes are rejected: after endsAt even before the alarm ran, and after host.end', () => {
    const s = started(fresh(), 1000) // ends 61000
    const late = vote(s, 'phone-1', 'A', 61_000)
    expect(late.ack).toMatchObject({ ok: false, reason: 'round_closed' })
    expect(late.announce).toBe('ended') // the vote noticed the overdue round and closed it
    expect(currentRoundView(late.state)).toMatchObject({ status: 'closed', total: 0 })
    const ended = step(started(), { type: 'host.end' }, 2000).state
    expect(vote(ended, 'phone-2', 'A', 2001).ack).toMatchObject({ ok: false, reason: 'round_closed' })
  })

  it('voting with no round, or with a hostile device id, is rejected without touching state', () => {
    const noRound = vote(fresh(), 'phone-1', 'A', 2000)
    expect(noRound.ack).toMatchObject({ ok: false, reason: 'no_open_round' })
    const open = started()
    expect(vote(open, 'x'.repeat(500), 'A', 2000).ack).toMatchObject({ ok: false, reason: 'invalid_device' })
    expect(vote(open, 'phone', 'C' as Side, 2000).ack).toMatchObject({ ok: false, reason: 'unknown_contestant' })
  })

  it('caps votes per round (storage bound) and reports capacity', () => {
    let s = started()
    for (let i = 0; i < ARENA_MAX_VOTES_PER_ROUND; i++) s = vote(s, `p${i}`, i % 2 ? 'A' : 'B', 1500).state
    expect(currentRoundView(s)?.total).toBe(ARENA_MAX_VOTES_PER_ROUND)
    const over = vote(s, 'one-too-many', 'A', 1600)
    expect(over.ack).toMatchObject({ ok: false, reason: 'capacity' })
    expect(over.state).toBe(s)
  })

  it('sideOf tells a reconnecting phone what it already voted', () => {
    let s = started()
    expect(sideOf(s, 'phone-1')).toBeNull()
    s = vote(s, 'phone-1', 'B', 1500).state
    expect(sideOf(s, 'phone-1')).toBe('B')
    expect(sideOf(s, 'phone-2')).toBeNull()
    expect(sideOf(s, 42)).toBeNull()
    s = step(s, { type: 'host.end' }, 2000).state
    expect(sideOf(s, 'phone-1')).toBe('B') // still visible on the results screen
    s = step(s, { type: 'host.start' }, 3000).state
    expect(sideOf(s, 'phone-1')).toBeNull() // fresh round
  })

  it('winner and match standing', () => {
    let s = started()
    s = vote(s, 'p1', 'A', 1100).state
    s = vote(s, 'p2', 'A', 1100).state
    s = vote(s, 'p3', 'B', 1100).state
    s = step(s, { type: 'host.end' }, 2000).state
    expect(viewOf(s, 0, 2000)).toMatchObject({
      status: 'finished',
      round: { a: 2, b: 1, winner: 'A', tie: false, status: 'closed' },
      match: { rounds: 1, winsA: 1, winsB: 0, votesA: 2, votesB: 1, winner: 'A', tie: false },
    })
  })
})

/* ───────────────────────── model-based properties ───────────────────────── */

type Op =
  | { k: 'vote'; dev: number; side: Side; dt: number }
  | { k: 'start'; dt: number }
  | { k: 'end'; dt: number }
  | { k: 'settle'; dt: number }

const opArb: fc.Arbitrary<Op> = fc.oneof(
  { weight: 12, arbitrary: fc.record({ k: fc.constant('vote' as const), dev: fc.integer({ min: 0, max: 14 }), side: fc.constantFrom<Side>('A', 'B'), dt: fc.integer({ min: 0, max: 4000 }) }) },
  { weight: 2, arbitrary: fc.record({ k: fc.constant('start' as const), dt: fc.integer({ min: 0, max: 4000 }) }) },
  { weight: 2, arbitrary: fc.record({ k: fc.constant('end' as const), dt: fc.integer({ min: 0, max: 4000 }) }) },
  { weight: 2, arbitrary: fc.record({ k: fc.constant('settle' as const), dt: fc.integer({ min: 0, max: 30_000 }) }) },
)

describe('room: properties (CLAUDE.md §15.2, docs/18 §11.2)', () => {
  it('tally == accepted votes; one accepted vote per device per round; no vote lands after endsAt', () => {
    fc.assert(
      fc.property(fc.array(opArb, { maxLength: 80 }), (ops) => {
        let s = fresh(15_000)
        let now = 1000
        // model: round index -> device -> side, only for ACCEPTED votes
        const model = new Map<number, Map<number, Side>>()
        for (const op of ops) {
          now += op.dt
          const event: RoomEvent =
            op.k === 'vote' ? { type: 'vote', deviceId: `phone-${op.dev}`, side: op.side } : op.k === 'start' ? { type: 'host.start' } : op.k === 'end' ? { type: 'host.end' } : { type: 'settle' }
          const r = step(s, event, now)
          if (op.k === 'vote') {
            const round = r.state.tally.rounds.at(-1)
            if (r.ack?.ok) {
              expect(round).toBeDefined()
              expect(round!.status).toBe('open')
              expect(round!.endsAt === undefined || now < round!.endsAt).toBe(true) // never accepted late
              const m = model.get(round!.index) ?? new Map<number, Side>()
              expect(m.has(op.dev)).toBe(false) // never accepted twice
              m.set(op.dev, op.side)
              model.set(round!.index, m)
            } else {
              expect(r.state.tally).toEqual(applyEvent(s, { type: 'settle' }, now).state.tally) // rejected votes change nothing
            }
          }
          s = r.state
          // invariants after every step
          for (const round of s.tally.rounds) {
            const m = model.get(round.index) ?? new Map<number, Side>()
            const view = currentRoundViewFor(s, round.index)
            expect(Object.keys(round.votes).length).toBe(m.size)
            expect(view.total).toBe(m.size)
            expect(view.a).toBe([...m.values()].filter((x) => x === 'A').length)
            expect(view.b).toBe([...m.values()].filter((x) => x === 'B').length)
            expect(view.a + view.b).toBe(view.total)
          }
          expect(s.tally.rounds.filter((x) => x.status === 'open').length).toBeLessThanOrEqual(1)
          expect(statusOf(s)).toBe(viewOf(s, 0, now).status)
        }
      }),
      { numRuns: 200 },
    )
  })

  it('applyEvent never mutates its input state', () => {
    fc.assert(
      fc.property(fc.array(opArb, { maxLength: 40 }), (ops) => {
        let s = fresh()
        let now = 1000
        for (const op of ops) {
          now += op.dt
          const snapshot = JSON.stringify(s)
          const event: RoomEvent =
            op.k === 'vote' ? { type: 'vote', deviceId: `phone-${op.dev}`, side: op.side } : op.k === 'start' ? { type: 'host.start' } : op.k === 'end' ? { type: 'host.end' } : { type: 'settle' }
          const next = step(s, event, now).state
          expect(JSON.stringify(s)).toBe(snapshot) // the input was not mutated
          s = next
        }
        expect(parseRoomState(JSON.parse(JSON.stringify(s)))).toEqual(s)
      }),
      { numRuns: 100 },
    )
  })
})

function currentRoundViewFor(s: RoomState, index: number) {
  const copy: RoomState = { ...s, tally: { ...s.tally, rounds: s.tally.rounds.slice(0, index + 1) } }
  return currentRoundView(copy)!
}

/* ───────────────────────── 5 Hz throttle ───────────────────────── */

describe('tally throttle (5 Hz)', () => {
  it('the first dirty sends immediately (leading edge); a second one inside 200 ms is deferred to the trailing edge', () => {
    const p1 = planTally(initialThrottle(), 'dirty', 1000)
    expect(p1).toMatchObject({ sendNow: true, flushAt: null })
    const p2 = planTally(p1.next, 'dirty', 1050)
    expect(p2).toMatchObject({ sendNow: false, flushAt: 1000 + ARENA_TALLY_INTERVAL_MS })
    expect(planTally(p2.next, 'flush', 1200)).toMatchObject({ sendNow: true, flushAt: null })
  })

  it('flush with nothing pending is a no-op; force always sends', () => {
    const t = planTally(initialThrottle(), 'dirty', 1000).next
    expect(planTally(t, 'flush', 5000).sendNow).toBe(false)
    expect(planTally(t, 'force', 1001)).toMatchObject({ sendNow: true, next: { lastSentAt: 1001, pending: false } })
  })

  it('an early flush re-arms instead of sending', () => {
    const t: TallyThrottle = { lastSentAt: 1000, pending: true }
    const p = planTally(t, 'flush', 1100)
    expect(p).toMatchObject({ sendNow: false, flushAt: 1200 })
  })

  it('PROPERTY: sends are >= 200 ms apart (<= 5 per second), every change is eventually covered, never more sends than changes', () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 0, max: 400 }), { minLength: 1, maxLength: 120 }), (gaps) => {
        // discrete-event simulation: dirty events at cumulative times, flush timers fire when due
        const times: number[] = []
        gaps.reduce((acc, g) => (times.push(acc + g), acc + g), 0)
        let t = initialThrottle()
        const sends: number[] = []
        let timer: number | null = null
        const flushUntil = (limit: number) => {
          while (timer !== null && timer <= limit) {
            const at = timer
            timer = null
            const p = planTally(t, 'flush', at)
            t = p.next
            if (p.sendNow) sends.push(at)
            if (p.flushAt !== null) timer = p.flushAt
          }
        }
        for (const now of times) {
          flushUntil(now)
          const p = planTally(t, 'dirty', now)
          t = p.next
          if (p.sendNow) sends.push(now)
          if (p.flushAt !== null && timer === null) timer = p.flushAt
        }
        flushUntil(Number.POSITIVE_INFINITY)
        for (let i = 1; i < sends.length; i++) expect(sends[i] - sends[i - 1]).toBeGreaterThanOrEqual(ARENA_TALLY_INTERVAL_MS)
        // any window of 1000 ms holds at most 5 sends
        for (let i = 0; i + 5 < sends.length; i++) expect(sends[i + 5] - sends[i]).toBeGreaterThanOrEqual(1000)
        expect(sends.length).toBeLessThanOrEqual(times.length)
        expect(t.pending).toBe(false)
        expect(sends.at(-1)!).toBeGreaterThanOrEqual(times.at(-1)!) // the last change is covered by a send at/after it
      }),
      { numRuns: 300 },
    )
  })
})

describe('token bucket', () => {
  it('allows a burst up to capacity then throttles, warning at most once per second', () => {
    let b = newBucket(0)
    let allowed = 0
    let warnings = 0
    for (let i = 0; i < 100; i++) {
      const r = takeToken(b, 0)
      b = r.bucket
      if (r.allowed) allowed++
      if (r.warn) warnings++
    }
    expect(allowed).toBe(BUCKET_CAPACITY)
    expect(warnings).toBe(1)
    expect(takeToken(b, 1500).allowed).toBe(true) // refilled
  })
})
