import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { area, isClosedPolygon, orientation, pointInPolygon, selfIntersects } from './geometry'
import { convexHull, traceOutline } from './outline'

const GW = 40
const GH = 56

function mask(rects: Array<[number, number, number, number]>) {
  const a = new Uint8Array(GW * GH)
  for (const [x0, y0, x1, y1] of rects) for (let y = y0; y < Math.min(GH, y1); y++) for (let x = x0; x < Math.min(GW, x1); x++) a[y * GW + x] = 255
  return a
}

const rect = fc
  .record({ x0: fc.integer({ min: 0, max: GW - 3 }), y0: fc.integer({ min: 0, max: GH - 3 }), w: fc.integer({ min: 1, max: GW }), h: fc.integer({ min: 1, max: GH }) })
  .map(({ x0, y0, w, h }): [number, number, number, number] => [x0, y0, x0 + w, y0 + h])

describe('traceOutline', { timeout: 30_000 }, () => {
  it('always returns a closed, non-empty, simple, in-range, clockwise polygon for any non-empty mask', () => {
    fc.assert(
      fc.property(fc.array(rect, { minLength: 1, maxLength: 6 }), (rects) => {
        const poly = traceOutline(mask(rects), GW, GH)
        expect(poly.length).toBeGreaterThanOrEqual(3)
        expect(isClosedPolygon(poly)).toBe(true)
        expect(selfIntersects(poly)).toBe(false)
        expect(area(poly)).toBeGreaterThan(0)
        expect(orientation(poly)).toBe(1)
        for (const p of poly) {
          expect(p.x).toBeGreaterThanOrEqual(0)
          expect(p.x).toBeLessThanOrEqual(1)
          expect(p.y).toBeGreaterThanOrEqual(0)
          expect(p.y).toBeLessThanOrEqual(1)
        }
      }),
      { numRuns: 300 },
    )
  })

  it('follows the largest blob: its interior is inside the polygon, a far-away speck is not', () => {
    const poly = traceOutline(mask([[4, 6, 30, 40], [37, 52, 38, 53]]), GW, GH)
    expect(pointInPolygon({ x: 17 / GW, y: 23 / GH }, poly)).toBe(true)
    expect(pointInPolygon({ x: 37.5 / GW, y: 52.5 / GH }, poly)).toBe(false)
    // a plain rectangle: polygon area ~ rectangle area (boundary-centre polygon is at most one cell inset)
    const real = (26 / GW) * (34 / GH)
    expect(area(poly)).toBeGreaterThan(real * 0.85)
    expect(area(poly)).toBeLessThanOrEqual(real)
  })

  it('handles an L shape (concave) without turning it into its hull', () => {
    const poly = traceOutline(mask([[4, 4, 12, 50], [4, 42, 34, 50]]), GW, GH)
    expect(pointInPolygon({ x: 30 / GW, y: 10 / GH }, poly)).toBe(false) // the empty corner of the L
    expect(pointInPolygon({ x: 8 / GW, y: 25 / GH }, poly)).toBe(true)
  })

  it('single pixel, empty and degenerate grids', () => {
    const one = traceOutline(mask([[10, 10, 11, 11]]), GW, GH)
    expect(isClosedPolygon(one)).toBe(true)
    expect(area(one)).toBeGreaterThan(0)
    expect(traceOutline(new Uint8Array(GW * GH), GW, GH)).toEqual([])
    expect(traceOutline([], 0, 0)).toEqual([])
  })

  it('respects the alpha threshold (faint pixels are not part of the silhouette)', () => {
    const a = new Uint8Array(GW * GH)
    for (let y = 10; y < 20; y++) for (let x = 10; x < 20; x++) a[y * GW + x] = 255
    for (let y = 30; y < 50; y++) for (let x = 5; x < 35; x++) a[y * GW + x] = 5 // below threshold: bigger but invisible
    const poly = traceOutline(a, GW, GH)
    expect(pointInPolygon({ x: 15 / GW, y: 15 / GH }, poly)).toBe(true)
    expect(pointInPolygon({ x: 20 / GW, y: 40 / GH }, poly)).toBe(false)
  })
})

describe('convexHull', () => {
  it('hull of random points is simple, clockwise and contains every point', () => {
    fc.assert(
      // domain = grid-cell corners (what traceOutline feeds it): multiples of 1/64. Denormal-scale doubles make segmentsIntersect's epsilon meaningless.
      fc.property(fc.array(fc.record({ x: fc.integer({ min: 0, max: 64 }).map((n) => n / 64), y: fc.integer({ min: 0, max: 64 }).map((n) => n / 64) }), { minLength: 3, maxLength: 40 }), (pts) => {
        const hull = convexHull(pts)
        if (hull.length < 3 || area(hull) < 1e-6) return // collinear input
        expect(selfIntersects(hull)).toBe(false)
        expect(orientation(hull)).toBe(1)
        for (const p of pts) {
          const inside = pointInPolygon(p, hull) || hull.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < 1e-9) || hull.some((q, i) => {
            const r = hull[(i + 1) % hull.length]
            return Math.abs((r.x - q.x) * (p.y - q.y) - (r.y - q.y) * (p.x - q.x)) < 1e-9
          })
          expect(inside).toBe(true)
        }
      }),
    )
  })
})
