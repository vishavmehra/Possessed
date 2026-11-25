import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { GRID_LIMITS, gridSeeds, seedToPixel, tapSeeds } from './seeds'
import { SHELF_MAX_PRODUCTS } from './types'

describe('gridSeeds', () => {
  it('defaults to an 8 x 3 row-major grid inside the margin', () => {
    const s = gridSeeds()
    expect(s).toHaveLength(24)
    expect(s[0]).toMatchObject({ id: 'g0-0', source: 'grid' })
    expect(s[23].id).toBe('g2-7')
    expect(s[0].x).toBeCloseTo(0.06 + (0.5 / 8) * 0.88)
  })

  it('clamps invalid options instead of throwing', () => {
    expect(gridSeeds({ cols: 0, rows: Number.NaN, margin: -1 })).toHaveLength(1)
    expect(gridSeeds({ cols: 99, rows: 99 })).toHaveLength(GRID_LIMITS.maxCells ** 2)
  })

  it('property: count, bounds, unique ids, determinism', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 12 }), fc.integer({ min: 1, max: 12 }), fc.double({ min: 0, max: 0.4, noNaN: true }), (cols, rows, margin) => {
        const s = gridSeeds({ cols, rows, margin })
        expect(s).toHaveLength(cols * rows)
        expect(new Set(s.map((x) => x.id)).size).toBe(s.length)
        for (const p of s) {
          expect(p.x).toBeGreaterThanOrEqual(margin - 1e-12)
          expect(p.x).toBeLessThanOrEqual(1 - margin + 1e-12)
          expect(p.y).toBeGreaterThanOrEqual(margin - 1e-12)
          expect(p.y).toBeLessThanOrEqual(1 - margin + 1e-12)
        }
        expect(gridSeeds({ cols, rows, margin })).toEqual(s)
      }),
    )
  })
})

describe('tapSeeds', () => {
  it('drops taps outside the photo and double taps, keeps original indices', () => {
    const s = tapSeeds([
      { x: 0.2, y: 0.5 },
      { x: 1.2, y: 0.5 },
      { x: 0.205, y: 0.5 },
      { x: 0.6, y: 0.4 },
      { x: Number.NaN, y: 0.1 },
    ])
    expect(s.map((t) => t.id)).toEqual(['t0', 't3'])
    expect(s.every((t) => t.source === 'tap')).toBe(true)
  })

  it('caps at four even when asked for more', () => {
    const taps = Array.from({ length: 9 }, (_, i) => ({ x: i / 10, y: 0.5 }))
    expect(tapSeeds(taps, { max: 10 })).toHaveLength(SHELF_MAX_PRODUCTS)
  })

  it('property: bounded, separated, ordered subsequence of the input', () => {
    const tap = fc.record({ x: fc.double({ min: -0.5, max: 1.5, noNaN: false }), y: fc.double({ min: -0.5, max: 1.5, noNaN: false }) })
    fc.assert(
      fc.property(fc.array(tap, { maxLength: 20 }), fc.double({ min: 0, max: 0.3, noNaN: true }), (taps, minDistance) => {
        const s = tapSeeds(taps, { minDistance })
        expect(s.length).toBeLessThanOrEqual(SHELF_MAX_PRODUCTS)
        const idx = s.map((t) => Number(t.id.slice(1)))
        expect(idx).toEqual([...idx].sort((a, b) => a - b))
        for (const [k, t] of s.entries()) {
          expect(t.x).toBeGreaterThanOrEqual(0)
          expect(t.x).toBeLessThanOrEqual(1)
          expect(t.y).toBeGreaterThanOrEqual(0)
          expect(t.y).toBeLessThanOrEqual(1)
          expect({ x: t.x, y: t.y }).toEqual({ x: taps[idx[k]].x, y: taps[idx[k]].y })
          for (const u of s.slice(0, k)) expect(Math.hypot(u.x - t.x, u.y - t.y)).toBeGreaterThanOrEqual(minDistance)
        }
      }),
    )
  })
})

describe('seedToPixel', () => {
  it('property: always a valid pixel', () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 1, noNaN: true }), fc.double({ min: 0, max: 1, noNaN: true }), fc.integer({ min: 1, max: 4000 }), fc.integer({ min: 1, max: 4000 }), (x, y, w, h) => {
        const p = seedToPixel({ x, y }, w, h)
        expect(Number.isInteger(p.x) && p.x >= 0 && p.x < w).toBe(true)
        expect(Number.isInteger(p.y) && p.y >= 0 && p.y < h).toBe(true)
      }),
    )
  })
})
