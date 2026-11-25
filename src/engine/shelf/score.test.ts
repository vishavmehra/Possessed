import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { createMask } from '@/engine/vision/types'
import { maskArea, maskBBox } from '@/engine/vision/mask'
import { maskFromBlobs } from '@/engine/vision/synthetic'
import { rectMask } from './fakes'
import { maskStats, scoreMask } from './score'
import type { ShelfSeed } from './types'

const seed = (x: number, y: number, source: ShelfSeed['source'] = 'grid'): ShelfSeed => ({ id: 's', x, y, source })

describe('maskStats', () => {
  it('property: agrees with the vision helpers', () => {
    fc.assert(
      fc.property(
        fc.array(fc.record({ cx: fc.integer({ min: 0, max: 40 }), cy: fc.integer({ min: 0, max: 30 }), rx: fc.integer({ min: 1, max: 15 }), ry: fc.integer({ min: 1, max: 15 }) }), { maxLength: 4 }),
        (blobs) => {
          const m = maskFromBlobs(40, 30, blobs.map((b) => ({ kind: 'ellipse' as const, ...b })))
          const s = maskStats(m)
          expect(s.area).toBe(maskArea(m))
          expect(s.bbox).toEqual(maskBBox(m))
          expect(s.areaFraction).toBeCloseTo(maskArea(m) / 1200)
        },
      ),
    )
  })
})

describe('scoreMask', () => {
  it('rejects empty, tiny, shelf-sized and off-seed masks with a reason', () => {
    expect(scoreMask(createMask(100, 100), seed(0.5, 0.5))).toMatchObject({ ok: false, reason: 'empty' })
    expect(scoreMask(rectMask(100, 100, { x: 50, y: 50, w: 3, h: 3 }), seed(0.51, 0.51))).toMatchObject({ ok: false, reason: 'too-small' })
    expect(scoreMask(createMask(100, 100, 255), seed(0.5, 0.5))).toMatchObject({ ok: false, reason: 'too-large' })
    expect(scoreMask(rectMask(100, 100, { x: 10, y: 10, w: 20, h: 20 }), seed(0.8, 0.8))).toMatchObject({ ok: false, reason: 'seed-outside' })
    // 70% of the photo, under the tap limit, but reaching three edges: the wall behind the products
    expect(scoreMask(rectMask(100, 100, { x: 0, y: 30, w: 100, h: 70 }), seed(0.5, 0.6, 'tap'))).toMatchObject({ ok: false, reason: 'background' })
    // a close-up product reaching top and bottom is still a product
    expect(scoreMask(rectMask(100, 100, { x: 30, y: 0, w: 30, h: 100 }), seed(0.4, 0.5, 'tap')).ok).toBe(true)
  })

  it('a tap may select a larger region than a grid seed', () => {
    const half = rectMask(100, 100, { x: 20, y: 0, w: 60, h: 100 })
    expect(scoreMask(half, seed(0.5, 0.5, 'grid')).ok).toBe(false)
    expect(scoreMask(half, seed(0.5, 0.5, 'tap')).ok).toBe(true)
  })

  it('prefers a compact product over a ragged spill of the same area', () => {
    const box = rectMask(100, 100, { x: 30, y: 30, w: 20, h: 20 })
    const ragged = maskFromBlobs(100, 100, [
      { kind: 'rect', x: 30, y: 30, w: 40, h: 4 },
      { kind: 'rect', x: 30, y: 30, w: 4, h: 60 },
    ])
    const a = scoreMask(box, seed(0.4, 0.4))
    const b = scoreMask(ragged, seed(0.31, 0.31))
    expect(a.ok && b.ok).toBe(true)
    if (a.ok && b.ok) expect(a.score).toBeGreaterThan(b.score)
  })

  it('penalises touching the image edge and low confidence', () => {
    const inner = scoreMask(rectMask(100, 100, { x: 20, y: 20, w: 20, h: 20 }), seed(0.3, 0.3))
    const edge = scoreMask(rectMask(100, 100, { x: 0, y: 20, w: 20, h: 20 }), seed(0.1, 0.3))
    const unsure = scoreMask(rectMask(100, 100, { x: 20, y: 20, w: 20, h: 20 }), seed(0.3, 0.3), 0.4)
    if (!inner.ok || !edge.ok || !unsure.ok) throw new Error('expected ok')
    expect(edge.score).toBeLessThan(inner.score)
    expect(unsure.score).toBeCloseTo(inner.score * 0.4)
  })

  it('property: ok results are in [0,1], finite, cover the seed and are deterministic', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 47 }),
        fc.integer({ min: 0, max: 31 }),
        fc.integer({ min: 1, max: 48 }),
        fc.integer({ min: 1, max: 32 }),
        fc.double({ min: 0, max: 1, noNaN: true }),
        fc.double({ min: 0, max: 1, noNaN: true }),
        fc.option(fc.double({ min: -1, max: 2, noNaN: true }), { nil: undefined }),
        fc.constantFrom<'tap' | 'grid'>('tap', 'grid'),
        (x, y, w, h, sx, sy, conf, source) => {
          const m = rectMask(48, 32, { x, y, w, h })
          const s = seed(sx, sy, source)
          const r = scoreMask(m, s, conf)
          expect(scoreMask(m, s, conf)).toEqual(r)
          if (!r.ok) return
          expect(Number.isFinite(r.score)).toBe(true)
          expect(r.score).toBeGreaterThanOrEqual(0)
          expect(r.score).toBeLessThanOrEqual(1)
          for (const v of Object.values(r.breakdown)) expect(v >= 0 && v <= 1).toBe(true)
          // seed within tolerance (1 px at this size) of the rectangle
          const px = Math.min(47, Math.floor(sx * 48))
          const py = Math.min(31, Math.floor(sy * 32))
          expect(px >= x - 1 && px <= x + w && py >= y - 1 && py <= y + h).toBe(true)
        },
      ),
    )
  })
})
