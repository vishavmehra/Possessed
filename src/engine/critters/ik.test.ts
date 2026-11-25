import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { solveTwoBone, twoBone } from './ik'

const coord = fc.double({ min: -1e4, max: 1e4, noNaN: true })
const bone = fc.double({ min: 0.5, max: 500, noNaN: true })
const bend = fc.constantFrom(1, -1)

describe('solveTwoBone', () => {
  it('never produces NaN, keeps both bone lengths and never reaches past the leg', () => {
    fc.assert(
      fc.property(coord, coord, coord, coord, bone, bone, bend, (hx, hy, tx, ty, a, b, s) => {
        const r = solveTwoBone(hx, hy, tx, ty, a, b, s, twoBone())
        for (const v of [r.kx, r.ky, r.ex, r.ey]) expect(Number.isFinite(v)).toBe(true)
        const tol = 1e-9 * (Math.abs(hx) + Math.abs(hy) + Math.abs(tx) + Math.abs(ty) + a + b + 1) * 100
        expect(Math.abs(Math.hypot(r.kx - hx, r.ky - hy) - a)).toBeLessThan(tol)
        expect(Math.abs(Math.hypot(r.ex - r.kx, r.ey - r.ky) - b)).toBeLessThan(tol)
        expect(Math.hypot(r.ex - hx, r.ey - hy)).toBeLessThanOrEqual(a + b + tol)
      }),
      { numRuns: 2000 },
    )
  })

  it('touches every target inside its reach, with the knee on the requested side', () => {
    fc.assert(
      fc.property(coord, coord, bone, bone, bend, fc.double({ min: 0.02, max: 0.98, noNaN: true }), fc.double({ min: -Math.PI, max: Math.PI, noNaN: true }), (hx, hy, a, b, s, f, ang) => {
        const lo = Math.abs(a - b)
        const d = lo + (a + b - lo) * f
        const tx = hx + Math.cos(ang) * d
        const ty = hy + Math.sin(ang) * d
        const r = solveTwoBone(hx, hy, tx, ty, a, b, s, twoBone())
        const tol = 1e-7 * (Math.abs(hx) + Math.abs(hy) + a + b + 1)
        expect(r.reached).toBe(true)
        expect(Math.hypot(r.ex - tx, r.ey - ty)).toBeLessThan(tol)
        const cross = (tx - hx) * (r.ky - hy) - (ty - hy) * (r.kx - hx)
        if (Math.abs(cross) > tol * (a + b)) expect(Math.sign(cross)).toBe(s)
      }),
      { numRuns: 1000 },
    )
  })

  it('is defined for a target exactly on the hip', () => {
    const r = solveTwoBone(3, 4, 3, 4, 10, 6, 1, twoBone())
    expect([r.kx, r.ky, r.ex, r.ey].every(Number.isFinite)).toBe(true)
    expect(r.reached).toBe(false)
  })
})
