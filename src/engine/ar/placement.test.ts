import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { PLACEMENT_LIMITS, computePassthroughLayout, computePlacement, fitScale, resolvePlacement } from './placement'
import { DEFAULT_PLACEMENT } from './types'

describe('resolvePlacement', () => {
  it('defaults and clamps', () => {
    expect(resolvePlacement()).toEqual(DEFAULT_PLACEMENT)
    const r = resolvePlacement({ scale: 99, offsetX: -99, offsetY: 99, lift: -5, tiltDeg: 500 })
    expect(r.scale).toBe(PLACEMENT_LIMITS.scale.max)
    expect(r.offsetX).toBe(PLACEMENT_LIMITS.offset.min)
    expect(r.offsetY).toBe(PLACEMENT_LIMITS.offset.max)
    expect(r.lift).toBe(PLACEMENT_LIMITS.lift.min)
    expect(r.tiltDeg).toBe(PLACEMENT_LIMITS.tiltDeg.max)
  })
  it('property: every field is finite and inside its limits, even for NaN/Infinity input', () => {
    fc.assert(
      fc.property(fc.double(), fc.double(), fc.double(), fc.double(), fc.double(), (a, b, c, d, e) => {
        const r = resolvePlacement({ scale: a, offsetX: b, offsetY: c, lift: d, tiltDeg: e })
        for (const v of Object.values(r)) expect(Number.isFinite(v)).toBe(true)
        expect(r.scale).toBeGreaterThanOrEqual(PLACEMENT_LIMITS.scale.min)
        expect(r.scale).toBeLessThanOrEqual(PLACEMENT_LIMITS.scale.max)
        expect(r.tiltDeg).toBeLessThanOrEqual(PLACEMENT_LIMITS.tiltDeg.max)
      }),
    )
  })
})

describe('computePlacement', () => {
  it('a flat overlay is centred on the label at offset 0 (origin is the creature bottom-centre)', () => {
    const t = computePlacement({ ...DEFAULT_PLACEMENT, scale: 0.8, lift: 0 }, 2) // creature is twice as wide as tall
    expect(t.scale).toBe(0.8)
    expect(t.position[0]).toBe(0)
    expect(t.position[1]).toBeCloseTo(-0.2, 9) // creature height 0.4 -> bottom edge 0.2 below centre
    expect(t.rotationX).toBe(0)
  })
  it('lift sits the creature off the packaging; tilt pops its top edge toward the viewer', () => {
    const t = computePlacement({ ...DEFAULT_PLACEMENT, lift: 0.1, tiltDeg: 30 }, 1)
    expect(t.position[2]).toBe(0.1)
    expect(t.rotationX).toBeCloseTo(Math.PI / 6, 9)
  })
  it('survives a degenerate aspect', () => {
    expect(Number.isFinite(computePlacement(DEFAULT_PLACEMENT, 0).position[1])).toBe(true)
  })
})

describe('computePassthroughLayout (screen overlay, explicitly NOT anchored)', () => {
  it('stands the creature in front of the lens, low in the frame, within the view', () => {
    const l = computePassthroughLayout(45, 0.5, 390 / 844)
    expect(l.position[2]).toBeLessThan(0)
    expect(l.position[1]).toBeLessThan(0)
    const viewH = 2 * 2 * Math.tan((45 * Math.PI) / 360)
    const viewW = viewH * (390 / 844)
    expect(l.scale).toBeLessThanOrEqual(viewW * 0.8 + 1e-9) // never wider than 80% of the view
    expect(l.scale / 0.5).toBeLessThanOrEqual(viewH * 0.52 + 1e-9)
  })
})

describe('fitScale', () => {
  it('a wide creature is limited by width, a tall narrow one by height', () => {
    expect(fitScale(2, 0.75)).toBeCloseTo(0.9, 9) // wide: width cap
    expect(fitScale(0.44, 0.75)).toBeCloseTo((1.15 / 0.75) * 0.44, 9) // tall bottle on a 3:4 label ~ 0.67
  })
  it('property: the fitted creature never exceeds the width or height budget (unless clamped to the minimum)', () => {
    fc.assert(
      fc.property(fc.double({ min: 0.2, max: 4, noNaN: true }), fc.double({ min: 0.3, max: 3, noNaN: true }), (ca, ta) => {
        const s = fitScale(ca, ta)
        expect(s).toBeGreaterThanOrEqual(PLACEMENT_LIMITS.scale.min)
        expect(s).toBeLessThanOrEqual(0.9 + 1e-9)
        const heightInTargetHeights = (s / ca) * ta // creature height / target height
        if (s > PLACEMENT_LIMITS.scale.min + 1e-9) expect(heightInTargetHeights).toBeLessThanOrEqual(1.15 + 1e-9)
      }),
    )
  })
  it('bad aspects fall back to 1 instead of NaN', () => {
    expect(Number.isFinite(fitScale(0, 0))).toBe(true)
    expect(Number.isFinite(fitScale(NaN, -1))).toBe(true)
  })
})
