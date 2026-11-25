import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import type { Emotion } from '@shared/schemas'
import type { RoomView } from '@shared/arena/protocol'
import { LocalRoomHost } from '@/engine/arena/localHost'
import { createLocalVoterLink } from '@/engine/arena/links'
import { PERSONALITY_IDS } from '@shared/schemas'
import { announceRoomClosed, ROOM_CLOSED_MESSAGE } from './arenaApi'
import { arenaLine, arenaMoods, isDeadHeat, isSilent, leaderOf, linePool, MIN_VOTES_FOR_RUNAWAY } from './arenaMoods'
import { clientReducer, initialClient, matchOverLine, standingLine } from './arenaState'
import { roundEpoch } from './useMoodLine'

type Round = NonNullable<RoomView['round']>
const round = (over: Partial<Round> = {}): Round => ({
  index: 0,
  status: 'open',
  openedAt: 1,
  endsAt: 60_001,
  a: 0,
  b: 0,
  total: 0,
  winner: null,
  tie: true,
  ...over,
})
const room = (r: Round | null) => ({ round: r })
const closed = (a: number, b: number): Round => round({ status: 'closed', a, b, total: a + b, winner: a === b ? null : a > b ? 'A' : 'B', tie: a === b })

describe('a round nobody voted in agrees with itself', () => {
  it('is silent, not a dead heat, and neither creature is furious', () => {
    const r = closed(0, 0)
    expect(isSilent(r)).toBe(true)
    expect(isDeadHeat(r)).toBe(false)
    expect(arenaMoods(room(r))).toEqual({ a: 'idle', b: 'idle' })
  })

  it('a level round WITH votes is still a dead heat (both furious)', () => {
    const r = closed(2, 2)
    expect(isSilent(r)).toBe(false)
    expect(isDeadHeat(r)).toBe(true)
    expect(arenaMoods(room(r))).toEqual({ a: 'anger', b: 'anger' })
  })

  it('an open round is never silent or a dead heat', () => {
    expect(isSilent(round())).toBe(false)
    expect(isDeadHeat(round({ a: 1, b: 1, total: 2 }))).toBe(false)
  })

  it('property: a closed round with total 0 is idle for any shape of the other fields', () => {
    fc.assert(
      fc.property(fc.constantFrom('A', 'B', null), fc.boolean(), (winner, tie) => {
        const r = round({ status: 'closed', total: 0, winner, tie })
        expect(arenaMoods(room(r))).toEqual({ a: 'idle', b: 'idle' })
      }),
    )
  })

  it('silence lines never mention a vote count or the opponent', () => {
    const pool = linePool('idle', { opponent: 'Zapzilla', silent: true })
    expect(pool.length).toBeGreaterThan(0)
    for (const l of pool) expect(l).not.toContain('Zapzilla')
  })
})

describe('runaway moods need votes behind them', () => {
  it('property: with fewer than the minimum votes no creature laughs or is shocked', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: MIN_VOTES_FOR_RUNAWAY - 1 }), fc.integer({ min: 0, max: MIN_VOTES_FOR_RUNAWAY - 1 }), fc.constantFrom<'open' | 'closed'>('open', 'closed'), (a, b, status) => {
        fc.pre(a + b < MIN_VOTES_FOR_RUNAWAY)
        const r = round({ status, a, b, total: a + b, winner: a === b ? null : a > b ? 'A' : 'B', tie: a === b })
        const m = arenaMoods(room(r))
        const banned: Emotion[] = ['laugh', 'shock']
        expect(banned).not.toContain(m.a)
        expect(banned).not.toContain(m.b)
      }),
    )
  })

  it('a clear lead on enough votes can still laugh', () => {
    expect(arenaMoods(room(round({ a: 9, b: 0, total: 9 })))).toEqual({ a: 'laugh', b: 'shock' })
  })
})

describe('speech bubble lines', () => {
  const emotions: Emotion[] = ['idle', 'happy', 'anger', 'smug', 'laugh', 'fear', 'shock', 'sadness']
  it('some lines talk about the opponent, by name, and the name is trimmed to a sane length', () => {
    const lines = emotions.flatMap((e) => linePool(e, { opponent: 'Zapzilla', silent: false }))
    expect(lines.some((l) => l.includes('Zapzilla'))).toBe(true)
    const long = linePool('smug', { opponent: 'X'.repeat(200), silent: false }).join(' ')
    expect(long).not.toContain('X'.repeat(30))
    expect(long).not.toContain('{opponent}')
  })

  it('property: any seed gives a non-empty line without an unfilled slot', () => {
    fc.assert(
      fc.property(fc.constantFrom(...emotions), fc.integer({ min: -1000, max: 1000 }), fc.boolean(), (e, seed, silent) => {
        const line = arenaLine(e, seed, { opponent: 'Madame Squeez', silent })
        expect(line.length).toBeGreaterThan(0)
        expect(line).not.toMatch(/[{}]/)
      }),
    )
  })

  it('the epoch changes when the round closes or the lead changes hands, and not on an extra vote', () => {
    const e1 = roundEpoch(round({ a: 2, b: 1, total: 3 }))
    expect(roundEpoch(round({ a: 3, b: 1, total: 4 }))).toBe(e1)
    expect(roundEpoch(round({ a: 2, b: 3, total: 5 }))).not.toBe(e1)
    expect(roundEpoch(closed(2, 1))).not.toBe(e1)
    expect(leaderOf(round({ a: 2, b: 2 }))).toBeNull()
  })
})

describe('personality-keyed lines', () => {
  it('a known personality speaks its own lines first, with the opponent filled in', () => {
    const pool = linePool('smug', { opponent: 'Zapzilla', silent: false, personality: 'dramatic-diva' })
    const generic = linePool('smug', { opponent: 'Zapzilla', silent: false })
    expect(pool).not.toEqual(generic)
    for (const l of pool) expect(l).not.toMatch(/[{}]/)
  })

  it('every personality has a silence line and lines for every runaway emotion', () => {
    for (const p of PERSONALITY_IDS) {
      expect(linePool('laugh', { opponent: 'Zap', silent: false, personality: p }).length).toBeGreaterThanOrEqual(2)
      expect(linePool('idle', { opponent: 'Zap', silent: true, personality: p }).length).toBeGreaterThanOrEqual(2)
    }
  })

  it('an unknown personality falls back to the generic pool', () => {
    expect(linePool('smug', { opponent: 'Zap', silent: false, personality: null })).toEqual(linePool('smug', { opponent: 'Zap', silent: false }))
  })
})

describe('standing copy', () => {
  const m = (winsA: number, winsB: number, votesA: number, votesB: number) => ({ rounds: winsA + winsB, winsA, winsB, votesA, votesB })
  it('says nothing before the second round', () => {
    expect(standingLine({ rounds: 1, winsA: 1, winsB: 0, votesA: 3, votesB: 0 }, 'A1', 'B1')).toBeNull()
  })
  it('rounds decide first', () => {
    expect(standingLine(m(2, 1, 4, 9), 'Squeez', 'Zap')).toBe('Squeez leads the match.')
  })
  it('level rounds say that votes broke the tie', () => {
    expect(standingLine(m(1, 1, 3, 5), 'Squeez', 'Zap')).toBe('Level on rounds. Zap leads on votes.')
    expect(standingLine(m(1, 1, 4, 4), 'Squeez', 'Zap')).toBe('The match is level.')
  })
  it('match over names the winner and how', () => {
    expect(matchOverLine(m(2, 1, 4, 9), 'Squeez', 'Zap')).toBe('Squeez wins the match, 2 to 1 in rounds.')
    expect(matchOverLine(m(1, 1, 3, 5), 'Squeez', 'Zap')).toContain('Zap wins the match on votes, 5 to 3')
    expect(matchOverLine(m(1, 1, 4, 4), 'Squeez', 'Zap')).toBe('The match ends level, 1 to 1 in rounds.')
  })
})

describe('closing a local arena tells the phones', () => {
  it('a voter tab receives room_gone and the reducer records it', async () => {
    const memory = new Map<string, string>()
    const storage = { getItem: (k: string) => memory.get(k) ?? null, setItem: (k: string, v: string) => void memory.set(k, v), removeItem: (k: string) => void memory.delete(k) }
    const { host } = LocalRoomHost.create({ contestants: [{ id: 'a', name: 'Squeez' }, { id: 'b', name: 'Zap' }], roundMs: 30_000 }, { storage })
    let st = initialClient
    const link = createLocalVoterLink(host.code, { t: 'hello.voter', deviceId: 'device-x' }, {
      onMessage: (m) => void (st = clientReducer(st, { type: 'msg', msg: m, now: Date.now() })),
      onStatus: (status) => void (st = clientReducer(st, { type: 'status', status })),
    })
    try {
      const t0 = Date.now()
      while (st.view === null) {
        if (Date.now() - t0 > 3000) throw new Error('voter was never welcomed')
        await new Promise((r) => setTimeout(r, 10))
      }
      expect(announceRoomClosed(host.code)).toBe(true)
      const t1 = Date.now()
      while (st.error === null) {
        if (Date.now() - t1 > 3000) throw new Error('room_gone never arrived')
        await new Promise((r) => setTimeout(r, 10))
      }
      expect(st.error).toEqual({ code: 'room_gone', message: ROOM_CLOSED_MESSAGE })
    } finally {
      link.close()
      host.destroy()
    }
  })

  it('announceRoomClosed without BroadcastChannel is a quiet no-op', () => {
    expect(announceRoomClosed('ABCD', null)).toBe(false)
  })
})
