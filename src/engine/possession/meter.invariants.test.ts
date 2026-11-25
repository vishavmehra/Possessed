/**
 * Invariant audit (CLAUDE.md §15.2 "Possession Meter never decreases" / "thresholds fire exactly once"), gaps filled:
 * meter.test.ts checks monotonicity for hostile amounts but not threshold firing for them, and the reload path
 * (JSON -> parseMeterState) is only tested with one example. Here reloads happen at random points of a session.
 * See docs/_handoff/INVARIANT-AUDIT.md.
 */
import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { EVENT_WEIGHTS, POSSESSION_EVENTS, THRESHOLDS, advanceMeter, initialMeter, parseMeterState, type MeterState, type Threshold } from './meter'

/** one session step: a known event, a raw (possibly hostile) amount, or a simulated page reload */
const stepArb = fc.oneof(
  { weight: 4, arbitrary: fc.constantFrom(...POSSESSION_EVENTS).map((e) => ({ kind: 'amount' as const, amount: EVENT_WEIGHTS[e] })) },
  {
    weight: 2,
    arbitrary: fc
      .oneof(fc.integer({ min: -500, max: 500 }), fc.double(), fc.constantFrom(NaN, Infinity, -Infinity, 0.999, 1e9))
      .map((amount) => ({ kind: 'amount' as const, amount })),
  },
  { weight: 1, arbitrary: fc.constant({ kind: 'reload' as const }) },
)

const reload = (s: MeterState): MeterState => parseMeterState(JSON.parse(JSON.stringify(s)))

describe('possession meter invariants across reloads and hostile amounts', () => {
  it('value never decreases (including across reloads) and each threshold fires exactly once iff reached', () => {
    fc.assert(
      fc.property(fc.array(stepArb, { maxLength: 120 }), (steps) => {
        let s = initialMeter()
        const fired: Threshold[] = []
        for (const step of steps) {
          const prev = s.value
          if (step.kind === 'reload') s = reload(s)
          else {
            const r = advanceMeter(s, step.amount)
            fired.push(...r.fired)
            s = r.state
          }
          expect(s.value).toBeGreaterThanOrEqual(prev)
          expect(Number.isInteger(s.value)).toBe(true)
          expect(s.value).toBeLessThanOrEqual(100)
          expect(s.fired).toEqual(THRESHOLDS.filter((t) => s.value >= t))
        }
        for (const t of THRESHOLDS) expect(fired.filter((f) => f === t).length).toBe(s.value >= t ? 1 : 0)
        expect(fired).toEqual([...fired].sort((a, b) => a - b))
      }),
      { numRuns: 300 },
    )
  })

  it('a reload is a fixpoint: reloading twice changes nothing and never re-arms a fired threshold', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 100 }), fc.integer({ min: 1, max: 100 }), (start, inc) => {
        const s = advanceMeter(initialMeter(), start).state
        const once = reload(s)
        expect(reload(once)).toEqual(once)
        expect(once).toEqual(s)
        const after = advanceMeter(once, inc)
        for (const t of after.fired) expect(s.fired).not.toContain(t)
      }),
    )
  })
})
