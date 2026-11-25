import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import type { FusionCutPlan } from '@shared/schemas'
import { FusionCutPlan as FusionCutPlanSchema } from '@shared/schemas'
import {
  FusionGeometryError,
  LIMITS,
  applyAffine,
  defaultCutPlan,
  planToRegions,
  resolveCutPlan,
  validateCutPlan,
} from './cutPlan'
import { area, isClosedPolygon, isFinitePoly, orientation, selfIntersects, type Pt } from './geometry'

/* ───────────── arbitraries ───────────── */

const transform = fc.record({
  x: fc.double({ min: -0.1, max: 0.1, noNaN: true }),
  y: fc.double({ min: -0.1, max: 0.1, noNaN: true }),
  scale: fc.double({ min: 0.7, max: 1.4, noNaN: true }),
  rotation: fc.double({ min: -0.3, max: 0.3, noNaN: true }),
})

/** a plan the engine must accept: monotone seam hugging the declared proportion, horizontal or vertical */
const validPlan: fc.Arbitrary<FusionCutPlan> = fc
  .record({
    pBefore: fc.double({ min: 0.3, max: 0.7, noNaN: true }),
    dys: fc.array(fc.double({ min: -0.07, max: 0.07, noNaN: true }), { minLength: 2, maxLength: 12 }),
    x0: fc.double({ min: 0, max: 0.05, noNaN: true }),
    x1: fc.double({ min: 0.95, max: 1, noNaN: true }),
    vertical: fc.boolean(),
    reversed: fc.boolean(),
    aBefore: fc.boolean(),
    tA: transform,
    tB: transform,
  })
  .map(({ pBefore, dys, x0, x1, vertical, reversed, aBefore, tA, tB }) => {
    let seam = dys.map((dy, i) => {
      const t = x0 + ((x1 - x0) * i) / (dys.length - 1)
      const v = Math.min(0.95, Math.max(0.05, pBefore + dy))
      return vertical ? { x: v, y: t } : { x: t, y: v }
    })
    if (reversed) seam = seam.reverse()
    const names = vertical ? (aBefore ? ['left', 'right'] : ['right', 'left']) : aBefore ? ['top', 'bottom'] : ['bottom', 'top']
    return {
      version: 1 as const,
      sourceA: { region: names[0], proportion: aBefore ? pBefore : 1 - pBefore, transform: tA },
      sourceB: { region: names[1], proportion: aBefore ? 1 - pBefore : pBefore, transform: tB },
      seamPath: seam,
    }
  })

const size = fc.record({ w: fc.integer({ min: 64, max: 2400 }), h: fc.integer({ min: 64, max: 2400 }) })

const good = (): FusionCutPlan => ({
  version: 1,
  sourceA: { region: 'top', proportion: 0.4, transform: { x: 0, y: 0, scale: 1, rotation: 0 } },
  sourceB: { region: 'bottom', proportion: 0.6, transform: { x: 0, y: 0, scale: 1, rotation: 0 } },
  seamPath: [{ x: 0, y: 0.4 }, { x: 0.5, y: 0.45 }, { x: 1, y: 0.4 }],
})

/* ───────────── valid plans ───────────── */

// heavy fast-check properties: the box is shared with other projects, so the 5 s default flakes under load
describe('valid plans', { timeout: 30_000 }, () => {
  it('generated plans satisfy the schema and are accepted', () => {
    fc.assert(
      fc.property(validPlan, (plan) => {
        expect(FusionCutPlanSchema.safeParse(plan).success).toBe(true)
        const v = validateCutPlan(plan)
        expect(v.errors).toEqual([])
        expect(v.ok).toBe(true)
      }),
      { numRuns: 300 },
    )
  })

  it('regions are closed, non-empty, non-self-intersecting, finite, tile the canvas and share one winding', () => {
    fc.assert(
      fc.property(validPlan, size, size, (plan, sa, sb) => {
        const L = planToRegions(plan, sa, sb)
        const { w, h } = L.size
        expect(w).toBeGreaterThanOrEqual(1)
        expect(h).toBeGreaterThanOrEqual(1)
        expect(Math.max(w, h)).toBeLessThanOrEqual(1536)
        for (const poly of [L.regionA, L.regionB]) {
          expect(isFinitePoly(poly)).toBe(true)
          expect(isClosedPolygon(poly)).toBe(true)
          expect(area(poly)).toBeGreaterThan(1e-6 * w * h)
          expect(area(poly)).toBeGreaterThanOrEqual(LIMITS.minRegionArea * w * h - 1e-6)
          expect(selfIntersects(poly)).toBe(false)
          for (const p of poly) {
            expect(p.x).toBeGreaterThanOrEqual(-1e-6)
            expect(p.x).toBeLessThanOrEqual(w + 1e-6)
            expect(p.y).toBeGreaterThanOrEqual(-1e-6)
            expect(p.y).toBeLessThanOrEqual(h + 1e-6)
          }
        }
        // the two regions partition the canvas
        expect(area(L.regionA) + area(L.regionB)).toBeCloseTo(w * h, 3)
        expect(orientation(L.regionA)).toBe(orientation(L.regionB))
        // clip polygons used for drawing are finite and closed too
        for (const layer of L.layers) {
          expect(isClosedPolygon(layer.clip)).toBe(true)
          expect(Object.values(layer.transform).every(Number.isFinite)).toBe(true)
        }
        // seam reaches both borders along its long axis
        const first = L.seamNorm[0]
        const last = L.seamNorm[L.seamNorm.length - 1]
        const axis = L.orientation === 'horizontal' ? 'x' : 'y'
        expect(first[axis]).toBeCloseTo(0, 9)
        expect(last[axis]).toBeCloseTo(1, 9)
      }),
      { numRuns: 300 },
    )
  })

  it('the underlay really extends under the seam (more area than its own region)', () => {
    fc.assert(
      fc.property(validPlan, size, size, (plan, sa, sb) => {
        const L = planToRegions(plan, sa, sb)
        const before = L.aIsBefore ? L.regionA : L.regionB
        expect(area(L.layers[0].clip)).toBeGreaterThanOrEqual(area(before) - 1e-6)
        expect(L.layers[0].src).toBe(L.aIsBefore ? 'A' : 'B')
      }),
    )
  })

  it('identity transforms map a source corner to a finite point and keep unit aspect', () => {
    const L = planToRegions(good(), { w: 400, h: 1000 }, { w: 900, h: 700 })
    for (const layer of L.layers) {
      const p = applyAffine(layer.transform, { x: 0, y: 0 })
      expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true)
      expect(layer.transform.a).toBeCloseTo(layer.transform.d)
      expect(layer.transform.b).toBeCloseTo(0)
    }
    expect(L.orientation).toBe('horizontal')
    expect(L.aIsBefore).toBe(true)
  })

  it('region hints decide which source is the top / left part', () => {
    const p = good()
    p.sourceA.region = 'body'
    p.sourceB.region = 'cap'
    p.sourceA.proportion = 0.6
    p.sourceB.proportion = 0.4
    const L = planToRegions(p, { w: 500, h: 500 }, { w: 500, h: 500 })
    expect(L.aIsBefore).toBe(false)
    expect(L.layers[0].src).toBe('B')
  })
})

/* ───────────── invalid plans ───────────── */

const mutators: Array<[string, (p: FusionCutPlan) => unknown]> = [
  ['NaN seam point', (p) => ({ ...p, seamPath: [{ x: NaN, y: 0.4 }, ...p.seamPath.slice(1)] })],
  ['Infinity transform', (p) => ({ ...p, sourceA: { ...p.sourceA, transform: { ...p.sourceA.transform, x: Infinity } } })],
  ['single-point seam', (p) => ({ ...p, seamPath: [p.seamPath[0]] })],
  ['out of range seam coordinate', (p) => ({ ...p, seamPath: [{ x: 0, y: 1.4 }, { x: 1, y: 0.4 }] })],
  ['collapsed seam', (p) => ({ ...p, seamPath: [{ x: 0.5, y: 0.5 }, { x: 0.5, y: 0.5 }, { x: 0.5, y: 0.5 }] })],
  ['short seam', (p) => ({ ...p, seamPath: [{ x: 0.4, y: 0.5 }, { x: 0.6, y: 0.5 }] })],
  ['proportions do not sum to 1', (p) => ({ ...p, sourceA: { ...p.sourceA, proportion: 0.2 }, sourceB: { ...p.sourceB, proportion: 0.2 } })],
  ['seam disagrees with proportion', (p) => ({ ...p, sourceA: { ...p.sourceA, proportion: 0.85 }, sourceB: { ...p.sourceB, proportion: 0.15 } })],
  ['scale too small', (p) => ({ ...p, sourceB: { ...p.sourceB, transform: { ...p.sourceB.transform, scale: 0.05 } } })],
  ['scale too big', (p) => ({ ...p, sourceB: { ...p.sourceB, transform: { ...p.sourceB.transform, scale: 3.9 } } })],
  ['offset out of bounds', (p) => ({ ...p, sourceA: { ...p.sourceA, transform: { ...p.sourceA.transform, y: 0.9 } } })],
  ['rotation too large', (p) => ({ ...p, sourceA: { ...p.sourceA, transform: { ...p.sourceA.transform, rotation: 2.5 } } })],
  [
    'self-crossing seam',
    (p) => ({
      ...p,
      seamPath: [{ x: 0, y: 0.3 }, { x: 0.8, y: 0.3 }, { x: 0.8, y: 0.6 }, { x: 0.2, y: 0.6 }, { x: 0.2, y: 0.45 }, { x: 1, y: 0.45 }],
      sourceA: { ...p.sourceA, proportion: 0.4 },
    }),
  ],
  ['wrong version', (p) => ({ ...p, version: 2 })],
]

describe('invalid plans', () => {
  it.each(mutators)('rejects: %s', (_name, mutate) => {
    const bad = mutate(good())
    const v = validateCutPlan(bad)
    expect(v.ok).toBe(false)
    expect(v.errors.length).toBeGreaterThan(0)
  })

  it.each(mutators)('falls back deterministically and the fallback renders: %s', (_name, mutate) => {
    const bad = mutate(good())
    const r = resolveCutPlan(bad, { name: 'Ketchup', size: { w: 400, h: 900 } }, { name: 'Mug', size: { w: 800, h: 700 } })
    expect(r.fallback).toBe(true)
    expect(r.errors.length).toBeGreaterThan(0)
    expect(validateCutPlan(r.plan).ok).toBe(true)
    const L = planToRegions(r.plan, { w: 400, h: 900 }, { w: 800, h: 700 })
    expect(isClosedPolygon(L.regionA) && isClosedPolygon(L.regionB)).toBe(true)
    // same bad input -> same fallback
    expect(resolveCutPlan(bad, { name: 'Ketchup', size: { w: 400, h: 900 } }, { name: 'Mug', size: { w: 800, h: 700 } }).plan).toEqual(r.plan)
  })

  it('garbage input is rejected without throwing', () => {
    for (const junk of [null, undefined, 42, 'plan', [], {}, { version: 1 }]) {
      const v = validateCutPlan(junk)
      expect(v.ok).toBe(false)
      expect(v.errors.length).toBeGreaterThan(0)
    }
  })

  it('random corruption of a valid plan is always rejected or still geometrically valid (never throws)', () => {
    fc.assert(
      fc.property(validPlan, fc.double({ min: -50, max: 50 }), fc.integer({ min: 0, max: 11 }), (plan, junk, which) => {
        const seam = plan.seamPath.map((p) => ({ ...p }))
        const i = which % seam.length
        seam[i] = which % 2 ? { x: junk, y: seam[i].y } : { x: seam[i].x, y: junk }
        const v = validateCutPlan({ ...plan, seamPath: seam })
        if (v.ok) expect(() => planToRegions({ ...plan, seamPath: seam }, { w: 300, h: 300 }, { w: 300, h: 300 })).not.toThrow()
        else expect(v.errors.length).toBeGreaterThan(0)
      }),
      { numRuns: 200 },
    )
  })

  it('planToRegions throws FusionGeometryError for an invalid plan or size', () => {
    expect(() => planToRegions({ ...good(), seamPath: [{ x: 0.5, y: 0.5 }, { x: 0.5, y: 0.5 }] }, { w: 100, h: 100 }, { w: 100, h: 100 })).toThrow(FusionGeometryError)
    expect(() => planToRegions(good(), { w: 0, h: 100 }, { w: 100, h: 100 })).toThrow(FusionGeometryError)
    expect(() => planToRegions(good(), { w: NaN, h: 100 }, { w: 100, h: 100 })).toThrow(FusionGeometryError)
  })

  it('a valid plan is passed through untouched', () => {
    const r = resolveCutPlan(good(), {}, {})
    expect(r.fallback).toBe(false)
    expect(r.plan).toEqual(good())
  })
})

/* ───────────── deterministic default ───────────── */

describe('defaultCutPlan', () => {
  const src = fc.record({ name: fc.option(fc.string({ maxLength: 30 }), { nil: undefined }), size: fc.option(size, { nil: undefined }) })

  it('is deterministic', () => {
    fc.assert(
      fc.property(src, src, fc.boolean(), (a, b, torn) => {
        expect(JSON.stringify(defaultCutPlan(a, b, { torn }))).toBe(JSON.stringify(defaultCutPlan(a, b, { torn })))
      }),
    )
  })

  it('is always a valid plan (smooth and torn), for any names / sizes', () => {
    fc.assert(
      fc.property(src, src, size, size, fc.boolean(), (a, b, sa, sb, torn) => {
        const plan = defaultCutPlan(a, b, { torn })
        expect(FusionCutPlanSchema.safeParse(plan).success).toBe(true)
        expect(validateCutPlan(plan)).toEqual({ ok: true, errors: [] })
        const L = planToRegions(plan, sa, sb, torn ? { smooth: 0, samples: 96 } : {})
        expect(isClosedPolygon(L.regionA) && isClosedPolygon(L.regionB)).toBe(true)
        expect(selfIntersects(L.regionA) || selfIntersects(L.regionB)).toBe(false)
      }),
      { numRuns: 200 },
    )
  })

  it('keeps A on top and B on the bottom, seam spanning the whole width', () => {
    const plan = defaultCutPlan({ name: 'a' }, { name: 'b' })
    expect(plan.sourceA.region).toBe('top')
    expect(plan.sourceB.region).toBe('bottom')
    const xs = plan.seamPath.map((p) => p.x)
    expect(xs[0]).toBe(0)
    expect(xs[xs.length - 1]).toBe(1)
    const ys = plan.seamPath.map((p: Pt) => p.y)
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(0.001) // wavy, not a ruler line
    expect(plan.seamPath.length).toBeLessThanOrEqual(64)
  })

  it('different pairs get different seams (it is a seeded wave, not a constant)', () => {
    expect(defaultCutPlan({ name: 'a' }, { name: 'b' }).seamPath).not.toEqual(defaultCutPlan({ name: 'c' }, { name: 'd' }).seamPath)
  })
})
