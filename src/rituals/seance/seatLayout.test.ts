import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { CARD_TOP, SEAT_W, TRIO_X, cardGapCqw, emptySlots, feetY, leanFor, popSide, popSpan, seatLayout, visibleEmptySlots } from './seatLayout'

const ids = (n: number): string[] => Array.from({ length: n }, (_, i) => `c${i}`)

describe('seatLayout: arc symmetry and the centred trio', () => {
  it('feet height is symmetric about the table centre', () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 50, noNaN: true }), (d) => {
        expect(feetY(50 - d)).toBeCloseTo(feetY(50 + d), 9)
      }),
    )
  })

  it('the trio is centred and its end seats sit lower than the middle by the same amount', () => {
    const p = seatLayout(ids(3), null)
    expect(p.map((s) => s.x)).toEqual([...TRIO_X])
    expect(p[0]!.x + p[2]!.x).toBe(100)
    expect(p[1]!.x).toBe(50)
    expect(p[0]!.y).toBeCloseTo(p[2]!.y, 9)
    expect(p[0]!.y).toBeGreaterThan(p[1]!.y)
  })

  it('draws no empty chair beside a centred trio, and the usual empties otherwise', () => {
    expect(visibleEmptySlots(3)).toEqual([])
    for (const n of [0, 1, 2, 4]) expect(visibleEmptySlots(n)).toEqual(emptySlots(n))
  })
})

describe('reaction stickers hang outside the figure', () => {
  it('the inner edge is outside the seat core (middle half) and the sticker stays on the stage, for every table size and side', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 4 }), fc.integer({ min: 820, max: 2400 }), (n, stageW) => {
        for (const p of seatLayout(ids(n), null)) {
          const side = popSide(p.align, p.x)
          const span = popSpan(p, side, stageW)
          // the product label, face and eyes live in the middle half of the seat box
          if (side === 'right') expect(span.l).toBeGreaterThan(p.x + p.w / 4)
          else expect(span.r).toBeLessThan(p.x - p.w / 4)
          expect(span.l).toBeGreaterThanOrEqual(0)
          expect(span.r).toBeLessThanOrEqual(100)
        }
      }),
    )
  })

  it('edge seats hang their sticker toward the table, never off the stage', () => {
    const four = seatLayout(ids(4), null)
    expect(popSide(four[0]!.align, four[0]!.x)).toBe('right')
    expect(popSide(four[3]!.align, four[3]!.x)).toBe('left')
    expect(SEAT_W).toBe(24)
  })
})

describe('leanFor', () => {
  it('stays within -1..1, is 0 for nobody and for the centre, and is odd about the centre', () => {
    expect(leanFor(null)).toBe(0)
    expect(leanFor(50)).toBe(0)
    fc.assert(
      fc.property(fc.double({ min: -200, max: 300, noNaN: true }), (x) => {
        const v = leanFor(x)
        expect(v).toBeGreaterThanOrEqual(-1)
        expect(v).toBeLessThanOrEqual(1)
        expect(leanFor(100 - x)).toBeCloseTo(-v, 9)
      }),
    )
  })
})

describe('seatLayout: the place-card row', () => {
  it('every card top lands on one row of the stage, below the feet, whatever the seat', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 4 }), (n) => {
        for (const p of seatLayout(ids(n), null)) {
          const topPct = p.y + cardGapCqw(p.y) / 0.625
          expect(topPct).toBeCloseTo(Math.max(CARD_TOP, p.y + 0.6 / 0.625), 6)
          expect(topPct).toBeGreaterThan(p.y)
        }
      }),
    )
  })
})
