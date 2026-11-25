import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import {
  castVote,
  closeRound,
  createArena,
  currentRound,
  currentTally,
  hashDevice,
  matchResult,
  openRound,
  roundResult,
  type ArenaTally,
} from './tally'

const A = 'creature-a'
const B = 'creature-b'
const fresh = () => createArena('ROOM42', [A, B])
const open = (s = fresh()) => openRound(s, 1000)
const vote = (s: ArenaTally, device: string, who: string, now = 1001) => castVote(s, device, who, now)

describe('arena tally — basics', () => {
  it('accepts a vote and counts it', () => {
    const r = vote(open(), 'phone-1', A)
    expect(r.ok).toBe(true)
    expect(currentTally(r.state)).toMatchObject({ counts: { [A]: 1, [B]: 0 }, total: 1, winner: A, tie: false, status: 'open' })
  })

  it('rejects: no round, duplicate (even a changed mind), closed round, past endsAt, unknown contestant, bad device', () => {
    expect(vote(fresh(), 'p', A)).toMatchObject({ ok: false, reason: 'no_open_round' })
    const s1 = vote(open(), 'p', A).state
    expect(vote(s1, 'p', A)).toMatchObject({ ok: false, reason: 'duplicate' })
    expect(vote(s1, 'p', B)).toMatchObject({ ok: false, reason: 'duplicate' })
    expect(vote(closeRound(s1, 2000), 'q', A)).toMatchObject({ ok: false, reason: 'round_closed' })
    const timed = openRound(fresh(), 0, 1000)
    expect(vote(timed, 'q', A, 999).ok).toBe(true)
    expect(vote(timed, 'q', A, 1000)).toMatchObject({ ok: false, reason: 'round_closed' })
    expect(vote(open(), 'p', 'creature-z')).toMatchObject({ ok: false, reason: 'unknown_contestant' })
    for (const dev of ['', 'x'.repeat(129), 7, null, undefined]) {
      expect(castVote(open(), dev, A, 1001)).toMatchObject({ ok: false, reason: 'invalid_device' })
    }
    expect(castVote(open(), 'p', undefined, 1001)).toMatchObject({ ok: false, reason: 'unknown_contestant' })
  })

  it('rejected votes return the very same state object (no mutation, no drift)', () => {
    const s = vote(open(), 'p', A).state
    expect(vote(s, 'p', B).state).toBe(s)
  })

  it('the same device may vote again in the next round', () => {
    let s = vote(open(), 'p', A).state
    s = openRound(s, 3000)
    expect(vote(s, 'p', B, 3001).ok).toBe(true)
    expect(s.rounds).toHaveLength(2)
    expect(s.rounds[0].status).toBe('closed') // opening a round closes the previous one
  })

  it('device ids are salted per room and never stored raw', () => {
    expect(hashDevice('p', 'ROOM1')).not.toBe(hashDevice('p', 'ROOM2'))
    expect(hashDevice('p', 'ROOM1')).toBe(hashDevice('p', 'ROOM1'))
    expect(JSON.stringify(vote(open(), 'secret-device-id', A).state)).not.toContain('secret-device-id')
  })

  it('winner and tie handling, per round and per match', () => {
    let s = open()
    expect(roundResult(s, currentRound(s)!)).toMatchObject({ winner: null, tie: true, total: 0 })
    s = vote(s, 'p1', A).state
    s = vote(s, 'p2', B).state
    expect(currentTally(s)).toMatchObject({ winner: null, tie: true, total: 2 }) // 1-1 tie
    s = vote(s, 'p3', B).state
    expect(currentTally(s).winner).toBe(B)
    s = closeRound(s, 2000)
    expect(matchResult(s)).toMatchObject({ roundsWon: { [A]: 0, [B]: 1 }, winner: B, tie: false })
    // round 2 goes to A with more votes -> rounds level 1-1, total votes decide
    s = openRound(s, 3000)
    for (const d of ['q1', 'q2', 'q3', 'q4']) s = vote(s, d, A, 3001).state
    s = closeRound(s, 4000)
    expect(matchResult(s)).toMatchObject({ roundsWon: { [A]: 1, [B]: 1 }, votes: { [A]: 5, [B]: 2 }, winner: A })
    // dead level on rounds and votes -> tie
    expect(matchResult(closeRound(open(), 1))).toMatchObject({ winner: null, tie: true })
  })

  it('an open round does not count toward the match result', () => {
    const s = vote(open(), 'p', A).state
    expect(matchResult(s)).toMatchObject({ roundsWon: { [A]: 0, [B]: 0 }, winner: null })
  })

  it('needs two distinct contestants', () => {
    expect(() => createArena('r', ['x', 'x'])).toThrow()
  })
})

// --- property test against a reference model ----------------------------------------------------------
type Action =
  | { t: 'vote'; dev: number; who: 'A' | 'B' | 'bad' }
  | { t: 'open' }
  | { t: 'close' }
  | { t: 'openTimed'; ms: number }
  | { t: 'badDevice' }

const action: fc.Arbitrary<Action> = fc.oneof(
  { weight: 12, arbitrary: fc.record({ t: fc.constant('vote' as const), dev: fc.integer({ min: 0, max: 6 }), who: fc.constantFrom('A' as const, 'B' as const, 'bad' as const) }) },
  { weight: 2, arbitrary: fc.constant({ t: 'open' as const }) },
  { weight: 2, arbitrary: fc.constant({ t: 'close' as const }) },
  { weight: 1, arbitrary: fc.record({ t: fc.constant('openTimed' as const), ms: fc.integer({ min: 1, max: 50 }) }) },
  { weight: 1, arbitrary: fc.constant({ t: 'badDevice' as const }) },
)

describe('arena tally — properties', () => {
  it('tally == accepted votes; one accepted vote per device per round; rejected votes change nothing', () => {
    fc.assert(
      fc.property(fc.array(action, { maxLength: 120 }), (actions) => {
        let s = fresh()
        let now = 0
        // reference model: per round, device -> contestant, plus whether the model thinks it is votable
        const model: Array<{ votes: Map<number, string>; open: boolean; endsAt?: number }> = []
        let accepted = 0
        const acceptedByRound: number[] = []

        for (const a of actions) {
          now += 1
          if (a.t === 'open' || a.t === 'openTimed') {
            const last = model[model.length - 1]
            if (last) last.open = false
            s = openRound(s, now, a.t === 'openTimed' ? a.ms : undefined)
            model.push({ votes: new Map(), open: true, endsAt: a.t === 'openTimed' ? now + a.ms : undefined })
            acceptedByRound.push(0)
          } else if (a.t === 'close') {
            s = closeRound(s, now)
            const last = model[model.length - 1]
            if (last) last.open = false
          } else if (a.t === 'badDevice') {
            const before = s
            const r = castVote(s, '', A, now)
            expect(r).toMatchObject({ ok: false })
            expect(r.state).toBe(before)
          } else {
            const who = a.who === 'A' ? A : a.who === 'B' ? B : 'nobody'
            const cur = model[model.length - 1]
            const expectOk =
              !!cur && cur.open && (cur.endsAt === undefined || now < cur.endsAt) && a.who !== 'bad' && !cur.votes.has(a.dev)
            const before = s
            const r = castVote(s, `device-raw-${a.dev}`, who, now)
            expect(r.ok).toBe(expectOk)
            if (r.ok) {
              cur!.votes.set(a.dev, who)
              accepted++
              acceptedByRound[acceptedByRound.length - 1]++
              s = r.state
            } else {
              expect(r.state).toBe(before)
            }
          }

          // invariants after EVERY step
          expect(s.rounds.filter((r) => r.status === 'open').length).toBeLessThanOrEqual(1)
          s.rounds.forEach((round, i) => {
            const res = roundResult(s, round)
            expect(res.total).toBe(model[i].votes.size) // tally == accepted votes in that round
            expect(res.total).toBe(Object.keys(round.votes).length)
            expect(res.counts[A] + res.counts[B]).toBe(res.total)
            expect(res.counts[A]).toBe([...model[i].votes.values()].filter((v) => v === A).length)
            // winner is strictly the larger side, tie iff equal
            if (res.counts[A] === res.counts[B]) expect(res).toMatchObject({ winner: null, tie: true })
            else expect(res.winner).toBe(res.counts[A] > res.counts[B] ? A : B)
          })
        }

        // totals across the whole match equal the number of accepted votes
        const all = s.rounds.reduce((n, r) => n + roundResult(s, r).total, 0)
        expect(all).toBe(accepted)
        expect(acceptedByRound.reduce((x, y) => x + y, 0)).toBe(accepted)
        // serialisable + raw ids never leak
        expect(JSON.parse(JSON.stringify(s))).toEqual(s)
        expect(JSON.stringify(s)).not.toContain('device-raw-')
      }),
      { numRuns: 300 },
    )
  })
})
