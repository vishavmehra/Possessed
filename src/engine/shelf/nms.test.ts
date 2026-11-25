import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { iou } from '@/engine/vision/synthetic'
import { rectMask, type ShelfRect } from './fakes'
import { maskStats } from './score'
import { NMS_DEFAULTS, compareCandidates, maskOverlap, rankCandidates, suppressDuplicates } from './nms'
import { SHELF_MAX_PRODUCTS, type ShelfCandidate } from './types'

const W = 32
const H = 24

function cand(id: string, r: ShelfRect, score: number): ShelfCandidate {
  const mask = rectMask(W, H, r)
  const stats = maskStats(mask)
  if (!stats.bbox) throw new Error('empty test rect')
  return {
    seed: { id, x: (r.x + r.w / 2) / W, y: (r.y + r.h / 2) / H, source: 'grid' },
    mask,
    stats: { ...stats, bbox: stats.bbox },
    score,
    breakdown: { solidity: 1, edgeFactor: 1, sizeFactor: 1, confidence: score },
  }
}

const rectArb = fc
  .record({ x: fc.integer({ min: 0, max: W - 1 }), y: fc.integer({ min: 0, max: H - 1 }), w: fc.integer({ min: 1, max: W }), h: fc.integer({ min: 1, max: H }) })
  .map((r) => ({ ...r, w: Math.min(r.w, W - r.x), h: Math.min(r.h, H - r.y) }))

const candsArb = fc
  .array(fc.tuple(rectArb, fc.double({ min: 0, max: 1, noNaN: true })), { maxLength: 10 })
  .map((xs) => xs.map(([r, s], i) => cand(`c${i}`, r, s)))

const ids = (cs: readonly ShelfCandidate[]) => cs.map((c) => c.seed.id)

describe('maskOverlap', () => {
  it('property: matches a full-image IoU and is symmetric', () => {
    fc.assert(
      fc.property(rectArb, rectArb, (a, b) => {
        const ca = cand('a', a, 1)
        const cb = cand('b', b, 1)
        const o = maskOverlap(ca, cb)
        expect(o.iou).toBeCloseTo(iou(ca.mask, cb.mask), 12)
        expect(maskOverlap(cb, ca)).toEqual(o)
        expect(o.containment).toBeGreaterThanOrEqual(o.iou)
        expect(o.containment).toBeLessThanOrEqual(1)
      }),
    )
  })

  it('refuses masks of different sizes', () => {
    const a = cand('a', { x: 0, y: 0, w: 4, h: 4 }, 1)
    const b = { ...a, mask: { ...a.mask, width: W + 1 } }
    expect(() => maskOverlap(a, b)).toThrow(/different sizes/)
  })
})

describe('suppressDuplicates', () => {
  it('score decides a nested conflict: a better-scoring part mask wins over its product (documented limitation)', () => {
    const bottle = cand('bottle', { x: 2, y: 2, w: 8, h: 20 }, 0.9)
    const again = cand('again', { x: 2, y: 3, w: 8, h: 19 }, 0.8)
    const label = cand('label', { x: 3, y: 10, w: 6, h: 5 }, 0.95)
    const other = cand('other', { x: 20, y: 2, w: 8, h: 20 }, 0.7)
    const r = suppressDuplicates([bottle, again, label, other])
    // containment = intersection / smaller area = 1, so the label (kept first) suppresses the bottle
    expect(ids(r.kept)).toEqual(['label', 'other'])
    expect(r.suppressed.map((s) => [s.candidate.seed.id, s.by])).toEqual([
      ['bottle', 'label'],
      ['again', 'label'],
    ])
  })

  it('with the bottle ranked first, the label and the near-duplicate go', () => {
    const bottle = cand('bottle', { x: 2, y: 2, w: 8, h: 20 }, 0.95)
    const again = cand('again', { x: 2, y: 3, w: 8, h: 19 }, 0.8)
    const label = cand('label', { x: 3, y: 10, w: 6, h: 5 }, 0.9)
    const r = suppressDuplicates([label, again, bottle])
    expect(ids(r.kept)).toEqual(['bottle'])
    expect(r.suppressed.every((s) => s.by === 'bottle')).toBe(true)
  })

  it('caps distinct products at four and reports the rest as over the cap', () => {
    const cs = Array.from({ length: 6 }, (_, i) => cand(`p${i}`, { x: i * 5, y: 0, w: 4, h: 10 }, 1 - i * 0.1))
    const r = suppressDuplicates(cs, { max: 99 })
    expect(ids(r.kept)).toEqual(['p0', 'p1', 'p2', 'p3'])
    expect(ids(r.overCap)).toEqual(['p4', 'p5'])
  })

  it('property: partition, cap, separation, ranking, order independence, idempotence', () => {
    fc.assert(
      fc.property(candsArb, fc.integer({ min: 0, max: 6 }), fc.integer(), (cands, max, salt) => {
        const r = suppressDuplicates(cands, { max })
        const all = [...ids(r.kept), ...r.suppressed.map((s) => s.candidate.seed.id), ...ids(r.overCap)]
        expect(all.sort()).toEqual(ids(cands).sort())
        expect(r.kept.length).toBeLessThanOrEqual(Math.min(max, SHELF_MAX_PRODUCTS))
        if (r.overCap.length > 0) expect(r.kept.length).toBe(Math.min(max, SHELF_MAX_PRODUCTS))
        const distinct = [...r.kept, ...r.overCap]
        for (let i = 0; i < distinct.length; i++) {
          for (let j = i + 1; j < distinct.length; j++) {
            const o = maskOverlap(distinct[i], distinct[j])
            expect(o.iou).toBeLessThan(NMS_DEFAULTS.iouThreshold)
            expect(o.containment).toBeLessThan(NMS_DEFAULTS.containmentThreshold)
          }
        }
        expect(ids(r.kept)).toEqual(ids(rankCandidates(r.kept)))
        for (const s of r.suppressed) {
          const by = distinct.find((d) => d.seed.id === s.by)
          expect(by).toBeDefined()
          if (!by) continue
          expect(compareCandidates(by, s.candidate)).toBeLessThan(0)
          expect(s.overlap.iou >= NMS_DEFAULTS.iouThreshold || s.overlap.containment >= NMS_DEFAULTS.containmentThreshold).toBe(true)
        }
        // order independence: a deterministic shuffle of the input gives the same result
        const shuffled = cands
          .map((c, i) => ({ c, k: Math.imul(i + 1, salt | 1) ^ (salt >>> 3) }))
          .sort((a, b) => a.k - b.k)
          .map((x) => x.c)
        const r2 = suppressDuplicates(shuffled, { max })
        expect(ids(r2.kept)).toEqual(ids(r.kept))
        expect(ids(r2.overCap)).toEqual(ids(r.overCap))
        // idempotence: survivors survive again
        expect(ids(suppressDuplicates(r.kept, { max }).kept)).toEqual(ids(r.kept))
      }),
    )
  })

  it('property: does not mutate its input', () => {
    fc.assert(
      fc.property(candsArb, (cands) => {
        const before = ids(cands)
        const frozen = Object.freeze(cands.slice())
        suppressDuplicates(frozen)
        expect(ids(frozen)).toEqual(before)
      }),
    )
  })
})
