/**
 * Invariant audit (CLAUDE.md §15.2 "Fusion produces closed, non-empty geometry"), gap filled here:
 * cutPlan.test.ts generates its own plans and runFusion.test.ts tolerates a silent collage fallback, so nothing checked
 * that the OFFLINE plan generator (shared/offline/fuse buildCutPlan, the Spirit Router fallback path) is itself always
 * accepted and always yields closed, non-empty regions. See docs/_handoff/INVARIANT-AUDIT.md.
 */
import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { FusionCutPlan as FusionCutPlanSchema } from '@shared/schemas'
import { buildCutPlan, defaultCutHint, type CutHint } from '@shared/offline/fuse'
import { LIMITS, planToRegions, resolveCutPlan, validateCutPlan } from './cutPlan'
import { area, isClosedPolygon, isFinitePoly, orientation, selfIntersects } from './geometry'

const hintArb: fc.Arbitrary<CutHint> = fc.record({
  aRegion: fc.constantFrom<CutHint['aRegion']>('top', 'bottom', 'left', 'right'),
  // includes out-of-range shares: buildCutPlan documents that it clamps to 0.3..0.7
  proportionA: fc.double({ min: -1, max: 2, noNaN: true }),
})
const seedArb = fc.string({ maxLength: 24 })
const sizeArb = fc.record({ w: fc.integer({ min: 64, max: 2400 }), h: fc.integer({ min: 64, max: 2400 }) })

describe('offline cut plan invariants (buildCutPlan -> planToRegions)', { timeout: 60_000 }, () => {
  it('any hint + seed: schema-valid, accepted by validateCutPlan, no fallback', () => {
    fc.assert(
      fc.property(fc.oneof(hintArb, seedArb.map(defaultCutHint)), seedArb, (hint, seed) => {
        const plan = buildCutPlan(hint, seed)
        expect(FusionCutPlanSchema.safeParse(plan).success).toBe(true)
        expect(validateCutPlan(plan).errors).toEqual([])
        const r = resolveCutPlan(plan, { name: 'A' }, { name: 'B' })
        expect(r.fallback).toBe(false)
        expect(r.plan).toEqual(plan)
      }),
      { numRuns: 300 },
    )
  })

  it('regions are closed, non-empty, simple, finite, same winding and tile the canvas', () => {
    fc.assert(
      fc.property(hintArb, seedArb, sizeArb, sizeArb, (hint, seed, sa, sb) => {
        const L = planToRegions(buildCutPlan(hint, seed), sa, sb)
        const { w, h } = L.size
        for (const poly of [L.regionA, L.regionB]) {
          expect(poly.length).toBeGreaterThanOrEqual(3)
          expect(isFinitePoly(poly)).toBe(true)
          expect(isClosedPolygon(poly)).toBe(true)
          expect(selfIntersects(poly)).toBe(false)
          expect(area(poly)).toBeGreaterThanOrEqual(LIMITS.minRegionArea * w * h - 1e-6)
        }
        expect(area(L.regionA) + area(L.regionB)).toBeCloseTo(w * h, 3)
        expect(orientation(L.regionA)).toBe(orientation(L.regionB))
        for (const layer of L.layers) expect(isClosedPolygon(layer.clip)).toBe(true)
      }),
      { numRuns: 200 },
    )
  })

  it('is deterministic for the same hint and seed', () => {
    fc.assert(
      fc.property(hintArb, seedArb, (hint, seed) => {
        expect(buildCutPlan(hint, seed)).toEqual(buildCutPlan(hint, seed))
      }),
      { numRuns: 100 },
    )
  })
})
