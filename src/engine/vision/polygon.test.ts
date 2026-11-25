import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { normalizePolygon, silhouettePolygon, simplifyClosed, traceOuterContour } from './polygon'
import { makeBottleScene, maskFromBlobs } from './synthetic'
import { createMask } from './types'

describe('silhouette polygon', () => {
  it('contour of a rectangle walks only boundary pixels and closes', () => {
    const m = maskFromBlobs(30, 30, [{ kind: 'rect', x: 5, y: 5, w: 12, h: 8 }])
    const c = traceOuterContour(m)
    expect(c.length).toBe(2 * (12 + 8) - 4)
    for (const p of c) {
      expect(m.data[p.y * 30 + p.x]).toBe(255)
      const onEdge = p.x === 5 || p.x === 16 || p.y === 5 || p.y === 12
      expect(onEdge).toBe(true)
    }
  })

  it('empty mask and single pixel are handled', () => {
    expect(traceOuterContour(createMask(10, 10))).toEqual([])
    const one = createMask(10, 10)
    one.data[55] = 255
    expect(traceOuterContour(one)).toEqual([{ x: 5, y: 5 }])
  })

  it('simplification stays under the point cap and inside the bounding box', () => {
    const s = makeBottleScene(480, 640)
    const poly = silhouettePolygon(s.truth, { maxPoints: 60 })
    expect(poly.length).toBeGreaterThanOrEqual(4)
    expect(poly.length).toBeLessThanOrEqual(60)
    for (const p of poly) {
      expect(p.x).toBeGreaterThanOrEqual(0)
      expect(p.x).toBeLessThanOrEqual(1)
      expect(p.y).toBeGreaterThanOrEqual(0)
      expect(p.y).toBeLessThanOrEqual(1)
    }
  })

  it('property: every simplified vertex is a vertex of the original contour', () => {
    fc.assert(
      fc.property(fc.integer({ min: 8, max: 30 }), fc.integer({ min: 8, max: 30 }), (rx, ry) => {
        const m = maskFromBlobs(100, 100, [{ kind: 'ellipse', cx: 50, cy: 50, rx, ry }])
        const c = traceOuterContour(m)
        const keys = new Set(c.map((p) => `${p.x},${p.y}`))
        for (const p of simplifyClosed(c, 1.5, 40)) expect(keys.has(`${p.x},${p.y}`)).toBe(true)
      }),
      { numRuns: 25 },
    )
  })

  it('normalizePolygon maps pixel centres into 0..1', () => {
    expect(normalizePolygon([{ x: 0, y: 0 }, { x: 9, y: 4 }], 10, 5)).toEqual([
      { x: 0.05, y: 0.1 },
      { x: 0.95, y: 0.9 },
    ])
  })
})
