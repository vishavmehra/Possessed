import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { layoutStitches, seamPathToLocal } from './seam'
import type { Vec3 } from './bolt'

const coord = fc.double({ min: -5, max: 5, noNaN: true, noDefaultInfinity: true })
const path3 = fc.array(fc.tuple(coord, coord, coord) as fc.Arbitrary<Vec3>, { minLength: 2, maxLength: 12 })
const path2 = fc.array(fc.tuple(coord, coord, fc.constant(0)) as fc.Arbitrary<Vec3>, { minLength: 2, maxLength: 12 })
const spacing = fc.double({ min: 0.05, max: 3, noNaN: true })

const distToPath = (p: Vec3, path: readonly Vec3[]) => {
  let best = Infinity
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i]
    const b = path[i + 1]
    const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
    const ap = [p[0] - a[0], p[1] - a[1], p[2] - a[2]]
    const l2 = ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2
    const h = l2 > 0 ? Math.min(1, Math.max(0, (ap[0] * ab[0] + ap[1] * ab[1] + ap[2] * ab[2]) / l2)) : 0
    best = Math.min(best, Math.hypot(ap[0] - ab[0] * h, ap[1] - ab[1] * h, ap[2] - ab[2] * h))
  }
  return best
}

describe('layoutStitches', () => {
  it('spaces stitches evenly along the path, on the path, with orthonormal frames', () => {
    fc.assert(
      fc.property(fc.oneof(path3, path2), spacing, (path, sp) => {
        const L = layoutStitches(path, sp)
        if (L.length === 0) {
          // a zero-length path (all points equal) lays no stitches. Do not `return expect(...)`: fast-check fails a property
          // whose predicate returns false, and the matcher's return value is not a boolean pass flag
          expect(L.count).toBe(0)
          return
        }
        expect(L.count).toBe(Math.max(1, Math.floor(L.length / sp)))
        expect(L.spacing * L.count).toBeCloseTo(L.length, 6)
        if (L.length >= sp) {
          expect(L.spacing).toBeGreaterThanOrEqual(sp - 1e-9)
          expect(L.spacing).toBeLessThan(2 * sp)
        }
        for (let i = 0; i < L.count; i++) {
          const c: Vec3 = [L.centers[i * 3], L.centers[i * 3 + 1], L.centers[i * 3 + 2]]
          expect(distToPath(c, path)).toBeLessThan(1e-4)
          // arc-length spacing between consecutive stitches is exactly `spacing`
          if (i > 0) expect((L.t[i] - L.t[i - 1]) * L.length).toBeCloseTo(L.spacing, 4)
          const tg = [L.tangents[i * 3], L.tangents[i * 3 + 1], L.tangents[i * 3 + 2]]
          const sd = [L.sides[i * 3], L.sides[i * 3 + 1], L.sides[i * 3 + 2]]
          expect(Math.hypot(tg[0], tg[1], tg[2])).toBeCloseTo(1, 4)
          expect(Math.hypot(sd[0], sd[1], sd[2])).toBeCloseTo(1, 4)
          expect(tg[0] * sd[0] + tg[1] * sd[1] + tg[2] * sd[2]).toBeCloseTo(0, 4)
        }
        expect(L.t[0]).toBeCloseTo(0.5 / L.count, 6)
      }),
      { numRuns: 200 },
    )
  })

  it('2D seams get side vectors inside the plane', () => {
    const L = layoutStitches(
      [
        [0, 0, 0],
        [2, 0, 0],
        [2, 1, 0],
      ],
      0.25,
    )
    expect(L.count).toBe(12)
    for (let i = 0; i < L.count; i++) expect(L.sides[i * 3 + 2]).toBeCloseTo(0, 6)
  })

  it('degenerate input yields no stitches', () => {
    expect(layoutStitches([[1, 1, 1]], 0.1).count).toBe(0)
    expect(
      layoutStitches(
        [
          [1, 1, 1],
          [1, 1, 1],
        ],
        0.1,
      ).count,
    ).toBe(0)
    expect(layoutStitches([[0, 0, 0], [1, 0, 0]], 0).count).toBe(0)
  })
})

describe('seamPathToLocal', () => {
  const norm = fc.double({ min: 0, max: 1, noNaN: true })
  it('maps the normalised (y-down) frame onto a centred y-up plane, inside its bounds', () => {
    fc.assert(
      fc.property(fc.array(fc.record({ x: norm, y: norm }), { minLength: 2, maxLength: 64 }), fc.double({ min: 0.1, max: 10, noNaN: true }), fc.double({ min: 0.1, max: 10, noNaN: true }), (pts, w, h) => {
        const out = seamPathToLocal(pts, [w, h])
        expect(out).toHaveLength(pts.length)
        out.forEach(([x, y, z], i) => {
          expect(Math.abs(x)).toBeLessThanOrEqual(w / 2 + 1e-9)
          expect(Math.abs(y)).toBeLessThanOrEqual(h / 2 + 1e-9)
          expect(z).toBe(0)
          // y down → y up: a lower point in the image is lower in 3D
          if (i > 0 && pts[i].y > pts[i - 1].y) expect(y).toBeLessThanOrEqual(out[i - 1][1])
        })
      }),
    )
  })
  it('corners land on the frame corners; garbage is dropped or clamped', () => {
    expect(seamPathToLocal([{ x: 0, y: 0 }, { x: 1, y: 1 }], [2, 4])).toEqual([[-1, 2, 0], [1, -2, 0]])
    expect(seamPathToLocal([{ x: Number.NaN, y: 0 }, { x: 2, y: -1 }], [2, 2])).toEqual([[1, 1, 0]])
  })
})
