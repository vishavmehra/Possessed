import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { TrailBuffer, trailDirections } from './trail'
import { approach, easeAmount } from '../shaders/midnightGrade'

const coord = fc.double({ min: -100, max: 100, noNaN: true, noDefaultInfinity: true })

describe('TrailBuffer', () => {
  it('reads back the last `capacity` samples oldest → newest, padding with the oldest', () => {
    fc.assert(
      fc.property(fc.integer({ min: 2, max: 40 }), fc.array(fc.tuple(coord, coord, coord), { minLength: 1, maxLength: 120 }), (cap, pts) => {
        const t = new TrailBuffer(cap)
        for (const [x, y, z] of pts) t.push(x, y, z)
        const out = new Float32Array(cap * 3)
        t.ordered(out)
        const kept = pts.slice(-cap)
        const pad = cap - kept.length
        for (let i = 0; i < cap; i++) {
          const [x, y, z] = kept[Math.max(0, i - pad)]
          expect([out[i * 3], out[i * 3 + 1], out[i * 3 + 2]]).toEqual([Math.fround(x), Math.fround(y), Math.fround(z)])
        }
        expect(t.length).toBe(Math.min(cap, pts.length))
      }),
    )
  })

  it('a target that stops collapses the trail to zero length; non-finite samples are ignored', () => {
    const t = new TrailBuffer(8)
    for (let i = 0; i < 8; i++) t.push(i, 0, 0)
    const out = new Float32Array(24)
    expect(t.ordered(out)).toBeCloseTo(7)
    t.push(Number.NaN, 0, 0)
    for (let i = 0; i < 8; i++) t.push(3, 3, 3)
    expect(t.ordered(out)).toBe(0)
    t.reset(1, 2, 3)
    expect(t.ordered(out)).toBe(0)
    expect(Array.from(out.slice(-3))).toEqual([1, 2, 3])
  })
})

describe('trailDirections', () => {
  it('every sample gets a unit direction; real segments keep theirs; pauses borrow a neighbour (no flips)', () => {
    const pt = fc.tuple(fc.integer({ min: -5, max: 5 }), fc.integer({ min: -5, max: 5 }), fc.integer({ min: -5, max: 5 }))
    fc.assert(
      fc.property(fc.array(pt, { minLength: 2, maxLength: 30 }), (pts) => {
        const n = pts.length
        const p = Float32Array.from(pts.flat())
        const out = new Float32Array(n * 3)
        trailDirections(p, n, out)
        for (let i = 0; i < n; i++) {
          const d = [out[i * 3], out[i * 3 + 1], out[i * 3 + 2]]
          expect(Math.hypot(d[0], d[1], d[2])).toBeCloseTo(1, 5)
          if (i < n - 1) {
            const s = [0, 1, 2].map((c) => p[i * 3 + 3 + c] - p[i * 3 + c])
            const l = Math.hypot(s[0], s[1], s[2])
            if (l > 0) s.forEach((v, c) => expect(d[c]).toBeCloseTo(v / l, 5))
          }
        }
      }),
    )
    // a pause in the middle copies the newer direction; a stationary trail is +X
    const out = new Float32Array(12)
    trailDirections(Float32Array.from([0, 0, 0, 1, 0, 0, 1, 0, 0, 1, 2, 0]), 4, out)
    expect(Array.from(out.slice(3, 6))).toEqual([0, 1, 0])
    trailDirections(new Float32Array(12), 4, out)
    expect(Array.from(out)).toEqual([1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0])
  })
})

describe('midnight easing', () => {
  it('approach moves monotonically toward the target and never overshoots', () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 1, noNaN: true }), fc.constantFrom(0, 1), fc.double({ min: 0, max: 0.5, noNaN: true }), (cur, target, dt) => {
        const next = approach(cur, target, dt, 1)
        expect(Math.abs(target - next)).toBeLessThanOrEqual(Math.abs(target - cur) + 1e-12)
        expect(next).toBeGreaterThanOrEqual(Math.min(cur, target))
        expect(next).toBeLessThanOrEqual(Math.max(cur, target))
      }),
    )
    // ~1 s to fully switch at 60 fps; seconds = 0 (reduced motion) is instant
    let v = 0
    for (let i = 0; i < 61; i++) v = approach(v, 1, 1 / 60, 1)
    expect(v).toBe(1)
    expect(approach(0.3, 1, 1 / 60, 0)).toBe(1)
    expect([easeAmount(-1), easeAmount(0.5), easeAmount(2)]).toEqual([0, 0.5, 1])
  })
})
