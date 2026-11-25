import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import type { RoundView } from '@shared/arena/protocol'
import { moodsFor, reactionLine, ROUT } from './mood'

const round = (a: number, b: number, status: 'open' | 'closed' = 'open'): Pick<RoundView, 'a' | 'b' | 'total' | 'status' | 'winner' | 'tie' | 'index' | 'openedAt'> => ({
  index: 0,
  openedAt: 0,
  status,
  a,
  b,
  total: a + b,
  winner: a === b ? null : a > b ? 'A' : 'B',
  tie: a === b,
})
const room = (r: ReturnType<typeof round> | null) => ({ round: r })

describe('arena mood by vote share', () => {
  it('no room / no round / no votes: idle', () => {
    expect(moodsFor(null)).toEqual({ a: 'idle', b: 'idle' })
    expect(moodsFor(room(null))).toEqual({ a: 'idle', b: 'idle' })
    expect(moodsFor(room(round(0, 0)))).toEqual({ a: 'idle', b: 'idle' })
  })

  it('close contest: both furious', () => {
    expect(moodsFor(room(round(5, 5)))).toEqual({ a: 'anger', b: 'anger' })
    expect(moodsFor(room(round(11, 9)))).toEqual({ a: 'anger', b: 'anger' })
  })

  it('a clear lead is smug, the trailer panics; a rout is laughing vs shocked (either side)', () => {
    expect(moodsFor(room(round(7, 3)))).toEqual({ a: 'smug', b: 'fear' })
    expect(moodsFor(room(round(1, 9)))).toEqual({ a: 'shock', b: 'laugh' })
    expect(moodsFor(room(round(2, 8)))).toEqual({ a: 'fear', b: 'smug' })
    expect(moodsFor(room(round(Math.ceil(ROUT * 100), 100 - Math.ceil(ROUT * 100))))).toEqual({ a: 'laugh', b: 'shock' })
  })

  it('closed round: winner gloats (smug if it was a squeaker), loser sulks, a tie is furious', () => {
    expect(moodsFor(room(round(9, 2, 'closed')))).toEqual({ a: 'laugh', b: 'sadness' })
    expect(moodsFor(room(round(3, 4, 'closed')))).toEqual({ a: 'sadness', b: 'smug' })
    expect(moodsFor(room(round(4, 4, 'closed')))).toEqual({ a: 'anger', b: 'anger' })
  })

  it('PROPERTY: never throws, is mirror-symmetric, and never reads or changes the tally', () => {
    fc.assert(
      fc.property(fc.nat(500), fc.nat(500), fc.constantFrom<'open' | 'closed'>('open', 'closed'), (a, b, status) => {
        const r = round(a, b, status)
        const before = JSON.stringify(r)
        const m = moodsFor(room(r))
        const mirrored = moodsFor(room(round(b, a, status)))
        expect(m.a).toBe(mirrored.b)
        expect(m.b).toBe(mirrored.a)
        expect(JSON.stringify(r)).toBe(before) // the input (the tally) is untouched
      }),
    )
  })

  it('reaction lines are deterministic, non-empty, and safe for any seed', () => {
    expect(reactionLine('smug', 3)).toBe(reactionLine('smug', 3))
    for (const seed of [0, 1, -7, 1e9, 3.7]) expect(reactionLine('fear', seed).length).toBeGreaterThan(0)
    expect(reactionLine('recoil', 1).length).toBeGreaterThan(0) // emotions without a pool fall back to idle lines
  })
})
