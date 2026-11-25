import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { dist, polylineLength, type Pt } from './geometry'
import { stitchMarks, stitchProgress, stitchesVisible, threadPath, threadVertices } from './seams'

const seamArb = fc
  .record({
    base: fc.double({ min: 0.2, max: 0.8, noNaN: true }),
    dys: fc.array(fc.double({ min: -0.08, max: 0.08, noNaN: true }), { minLength: 2, maxLength: 16 }),
  })
  .map(({ base, dys }): Pt[] => dys.map((dy, i) => ({ x: i / (dys.length - 1), y: base + dy })))
const sizeArb = fc.record({ w: fc.integer({ min: 100, max: 2000 }), h: fc.integer({ min: 100, max: 2000 }) })

/** arc-length position of the point on the polyline closest to p */
function arcPos(p: Pt, pts: Pt[]): number {
  let best = { d: Infinity, s: 0 }
  let acc = 0
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]
    const b = pts[i]
    const len = dist(a, b)
    const t = len ? Math.min(1, Math.max(0, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / (len * len))) : 0
    const q = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }
    const d = dist(p, q)
    if (d < best.d) best = { d, s: acc + t * len }
    acc += len
  }
  return best.s
}

describe('stitch marks', () => {
  it('sit on the seam at even arc-length spacing (± tolerance)', () => {
    fc.assert(
      fc.property(seamArb, sizeArb, fc.option(fc.integer({ min: 2, max: 40 }), { nil: undefined }), (seamNorm, size, count) => {
        const marks = stitchMarks(seamNorm, size, { count })
        const px = seamNorm.map((p) => ({ x: p.x * size.w, y: p.y * size.h }))
        const L = polylineLength(px)
        expect(marks.length).toBeGreaterThanOrEqual(1)
        if (count) expect(marks).toHaveLength(count)
        const gap = L / marks.length
        marks.forEach((m, i) => {
          expect(m.index).toBe(i)
          expect(m.s).toBeCloseTo((i + 0.5) * gap, 6)
          expect(m.t).toBeCloseTo(m.s / L, 9)
          expect(m.nx).toBeCloseTo(m.x / size.w, 9)
          // geometric check, independent of our own bookkeeping: project the mark back onto the seam
          expect(Math.abs(arcPos({ x: m.x, y: m.y }, px) - m.s)).toBeLessThan(1e-4 * L + 1e-6)
          if (i) expect(m.s - marks[i - 1].s).toBeCloseTo(gap, 6)
        })
      }),
      { numRuns: 100 },
    )
  }, 20_000)

  it('stitch direction is perpendicular to the seam (straight horizontal seam => vertical stitches)', () => {
    const marks = stitchMarks([{ x: 0, y: 0.5 }, { x: 1, y: 0.5 }], { w: 400, h: 400 }, { count: 8 })
    for (const m of marks) expect(Math.abs(Math.sin(m.angle))).toBeCloseTo(1, 9)
    expect(marks.every((m) => m.length > 0)).toBe(true)
  })

  it('spacing option controls the count; degenerate seams give no marks', () => {
    const line = [{ x: 0, y: 0.5 }, { x: 1, y: 0.5 }]
    expect(stitchMarks(line, { w: 1000, h: 1000 }, { spacing: 100 })).toHaveLength(10)
    expect(stitchMarks([{ x: 0.5, y: 0.5 }], { w: 100, h: 100 })).toEqual([])
    expect(stitchMarks([{ x: 0.5, y: 0.5 }, { x: 0.5, y: 0.5 }], { w: 100, h: 100 })).toEqual([])
  })
})

describe('sewing progress', () => {
  it('visible count is monotone in progress, 0 at start and `count` at the end', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 60 }), fc.double({ min: 0, max: 1, noNaN: true }), fc.double({ min: 0, max: 1, noNaN: true }), (n, a, b) => {
        const [lo, hi] = a <= b ? [a, b] : [b, a]
        expect(stitchesVisible(lo, n)).toBeLessThanOrEqual(stitchesVisible(hi, n))
        expect(stitchesVisible(0, n)).toBe(0)
        expect(stitchesVisible(1, n)).toBe(n)
        expect(stitchesVisible(hi, n)).toBeLessThanOrEqual(n)
      }),
      { numRuns: 300 },
    )
  })

  it('every stitch becomes visible exactly once while sweeping progress', () => {
    const n = 17
    let prev = 0
    for (let i = 0; i <= 1000; i++) {
      const v = stitchesVisible(i / 1000, n)
      expect(v).toBeGreaterThanOrEqual(prev)
      expect(v - prev).toBeLessThanOrEqual(1) // fine progress steps never skip a stitch
      prev = v
    }
    expect(prev).toBe(n)
  })

  it('progress is clamped; out-of-range / NaN input is safe', () => {
    expect(stitchesVisible(-5, 10)).toBe(0)
    expect(stitchesVisible(7, 10)).toBe(10)
    expect(stitchesVisible(NaN, 10)).toBe(0)
    expect(stitchesVisible(0.5, 0)).toBe(0)
  })

  it('per-stitch progress is in 0..1, monotone, and agrees with the visible count', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 30 }), fc.double({ min: 0, max: 1, noNaN: true }), (n, p) => {
        let done = 0
        for (let i = 0; i < n; i++) {
          const sp = stitchProgress(p, n, i)
          expect(sp).toBeGreaterThanOrEqual(0)
          expect(sp).toBeLessThanOrEqual(1)
          if (sp >= 1 - 1e-9) done++
        }
        expect(done).toBe(stitchesVisible(p, n))
      }),
    )
  })

  it('thread path: vertex count monotone, head on the path, full path at 1, nothing at 0', () => {
    const marks = stitchMarks([{ x: 0, y: 0.5 }, { x: 0.5, y: 0.55 }, { x: 1, y: 0.5 }], { w: 500, h: 500 }, { count: 9 })
    const all = threadVertices(marks)
    expect(all).toHaveLength(18)
    expect(threadPath(marks, 0).head).toBeNull()
    expect(threadPath(marks, 0).points.length).toBeLessThanOrEqual(1) // nothing to stroke yet
    expect(threadPath(marks, 1).points).toEqual(all)
    let prev = 0
    for (let i = 0; i <= 200; i++) {
      const { points, head } = threadPath(marks, i / 200)
      expect(points.length).toBeGreaterThanOrEqual(prev)
      prev = points.length
      if (i > 0) expect(head).not.toBeNull()
      expect(points.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))).toBe(true)
    }
    expect(threadPath([], 0.5)).toEqual({ points: [], head: null })
  })

  it('the thread zig-zags: successive crossings alternate sides of the seam', () => {
    const marks = stitchMarks([{ x: 0, y: 0.5 }, { x: 1, y: 0.5 }], { w: 400, h: 400 }, { count: 6 })
    const v = threadVertices(marks)
    // vertices 2i / 2i+1 are the ends of stitch i; the run between stitches stays on one side of the (horizontal) seam
    for (let i = 0; i < marks.length - 1; i++) {
      const sameSideEnd = v[2 * i + 1].y - 200
      const sameSideNext = v[2 * i + 2].y - 200
      expect(Math.sign(sameSideEnd)).toBe(Math.sign(sameSideNext))
    }
  })
})
