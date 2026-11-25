import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { HOOK_STYLES, REEL_FORMATS } from '../schemas'
import { mulberry32 } from '../offline/rng'
import {
  COMBINATIONS,
  METRIC_NOTE,
  combinationKey,
  emptyState,
  isKnownCombination,
  mergeStates,
  parseState,
  posterior,
  recommendNext,
  recordOutcome,
  sampleBeta,
  summarize,
  totals,
  type OutcomeBatch,
  type ReelsLearnState,
} from './index'

/* ───────────── arbitraries ───────────── */

const comboArb = fc.record({ format: fc.constantFrom(...REEL_FORMATS), hookStyle: fc.constantFrom(...HOOK_STYLES) })

const batchArb: fc.Arbitrary<OutcomeBatch> = fc
  .tuple(comboArb, fc.integer({ min: 0, max: 500 }), fc.double({ min: 0, max: 1, noNaN: true }), fc.constantFrom('local', 'phone', 'tab-2'))
  .map(([c, impressions, frac, replicaId]) => ({ ...c, impressions, clicks: Math.floor(impressions * frac), replicaId }))

const stateArb: fc.Arbitrary<ReelsLearnState> = fc
  .array(batchArb, { maxLength: 20 })
  .map((batches) => batches.reduce(recordOutcome, emptyState()))

const seedArb = fc.integer({ min: 0, max: 0xffffffff })

const SALES_WORDS = /\b(sale|sales|sold|sell|purchase|purchases|purchased|buy|buys|bought|revenue|order|orders|conversion|conversions)\b/i

/* ───────────── properties ───────────── */

describe('reelsLearn properties', () => {
  it('posterior parameters never decrease when outcomes are recorded', () => {
    fc.assert(
      fc.property(stateArb, batchArb, (state, batch) => {
        const next = recordOutcome(state, batch)
        for (const c of COMBINATIONS) {
          const before = posterior(state, c)
          const after = posterior(next, c)
          expect(after.alpha).toBeGreaterThanOrEqual(before.alpha)
          expect(after.beta).toBeGreaterThanOrEqual(before.beta)
        }
      }),
    )
  })

  it('posterior parameters never decrease when states are merged', () => {
    fc.assert(
      fc.property(stateArb, stateArb, (a, b) => {
        const m = mergeStates(a, b)
        for (const c of COMBINATIONS) {
          for (const src of [a, b]) {
            expect(posterior(m, c).alpha).toBeGreaterThanOrEqual(posterior(src, c).alpha)
            expect(posterior(m, c).beta).toBeGreaterThanOrEqual(posterior(src, c).beta)
          }
        }
      }),
    )
  })

  it('recommendation is always a known combination', () => {
    fc.assert(
      fc.property(stateArb, seedArb, fc.integer({ min: 0, max: 1000 }), (state, seed, minImpressions) => {
        const rec = recommendNext(state, mulberry32(seed), { minImpressions })
        expect(isKnownCombination(rec)).toBe(true)
        expect(rec.key).toBe(combinationKey(rec))
        expect(rec.sampledClickRate).toBeGreaterThanOrEqual(0)
        expect(rec.sampledClickRate).toBeLessThanOrEqual(1)
      }),
    )
  })

  it('recommendation is a known combination even with a degenerate random source', () => {
    for (const r of [() => 0, () => 0.999999, () => 1, () => Number.NaN, () => -3]) {
      const rec = recommendNext(emptyState(), r)
      expect(isKnownCombination(rec)).toBe(true)
    }
  })

  it('same seed and same state give the same pick', () => {
    fc.assert(
      fc.property(stateArb, seedArb, (state, seed) => {
        const roundTripped = parseState(JSON.parse(JSON.stringify(state)))
        expect(recommendNext(state, mulberry32(seed))).toEqual(recommendNext(roundTripped, mulberry32(seed)))
      }),
    )
  })

  it("more successes never lower a combination's expected rate", () => {
    fc.assert(
      fc.property(stateArb, comboArb, fc.integer({ min: 0, max: 500 }), fc.nat(), fc.nat(), (state, c, impressions, x, y) => {
        const lo = Math.min(x, y) % (impressions + 1)
        const hi = Math.max(lo, Math.max(x, y) % (impressions + 1))
        const fewer = recordOutcome(state, { ...c, impressions, clicks: lo })
        const more = recordOutcome(state, { ...c, impressions, clicks: hi })
        const rate = (s: ReelsLearnState) => summarize(s).find((r) => r.key === combinationKey(c))!.expectedClickRate
        expect(rate(more)).toBeGreaterThanOrEqual(rate(fewer))
      }),
    )
  })

  it('merge is commutative, associative and idempotent, with identical JSON', () => {
    fc.assert(
      fc.property(stateArb, stateArb, stateArb, (a, b, c) => {
        expect(JSON.stringify(mergeStates(a, b))).toBe(JSON.stringify(mergeStates(b, a)))
        expect(JSON.stringify(mergeStates(mergeStates(a, b), c))).toBe(JSON.stringify(mergeStates(a, mergeStates(b, c))))
        expect(JSON.stringify(mergeStates(a, a))).toBe(JSON.stringify(parseState(a)))
      }),
    )
  })

  it('state survives a JSON round trip unchanged', () => {
    fc.assert(
      fc.property(stateArb, (state) => {
        expect(parseState(JSON.parse(JSON.stringify(state)))).toEqual(state)
      }),
    )
  })

  it('no generated text describes clicks as sales', () => {
    fc.assert(
      fc.property(stateArb, seedArb, fc.integer({ min: 0, max: 300 }), (state, seed, minImpressions) => {
        const texts = [
          recommendNext(state, mulberry32(seed), { minImpressions }).reason,
          ...summarize(state, { minImpressions }).map((s) => s.summary),
          METRIC_NOTE,
        ]
        for (const t of texts) expect(t).not.toMatch(SALES_WORDS)
      }),
    )
  })
})

/* ───────────── examples ───────────── */

describe('reelsLearn examples', () => {
  it('covers every format x hook combination', () => {
    expect(COMBINATIONS).toHaveLength(REEL_FORMATS.length * HOOK_STYLES.length)
    expect(new Set(COMBINATIONS.map(combinationKey)).size).toBe(COMBINATIONS.length)
  })

  it('reports insufficient data until the threshold is reached', () => {
    const c = { format: 'roast_battle', hookStyle: 'question' } as const
    let s = recordOutcome(emptyState(), { ...c, impressions: 49, clicks: 5 })
    const before = summarize(s, { minImpressions: 50 }).find((r) => r.key === 'roast_battle:question')!
    expect(before.status).toBe('insufficient-data')
    expect(before.summary).toMatch(/insufficient data/)
    expect(recommendNext(s, mulberry32(1), { minImpressions: 50 }).status).toBe('insufficient-data')
    expect(recommendNext(s, mulberry32(1), { minImpressions: 50 }).reason).toMatch(/^Insufficient data/)

    s = recordOutcome(s, { ...c, impressions: 1, clicks: 0 })
    const after = summarize(s, { minImpressions: 50 }).find((r) => r.key === 'roast_battle:question')!
    expect(after.status).toBe('ok')
    expect(after.summary).toContain('5 clicks from 50 impressions')
    expect(recommendNext(s, mulberry32(1), { minImpressions: 50 }).status).toBe('ok')
  })

  it('computes the Beta posterior from counts and the prior', () => {
    const c = { format: 'launch_teaser', hookStyle: 'shock' } as const
    const s = recordOutcome(emptyState(), { ...c, impressions: 10, clicks: 3 })
    expect(posterior(s, c)).toEqual({ alpha: 4, beta: 8 })
    expect(posterior(s, c, { priorAlpha: 2, priorBeta: 5 })).toEqual({ alpha: 5, beta: 12 })
  })

  it('sums replicas and does not double-count a repeated merge', () => {
    const c = { format: 'customer_qa', hookStyle: 'joke' } as const
    const laptop = recordOutcome(emptyState(), { ...c, impressions: 100, clicks: 10, replicaId: 'laptop' })
    const phone = recordOutcome(emptyState(), { ...c, impressions: 40, clicks: 4, replicaId: 'phone' })
    const m = mergeStates(mergeStates(laptop, phone), phone)
    expect(totals(m, c)).toEqual({ impressions: 140, clicks: 14 })
  })

  it('Thompson sampling mostly picks a clearly better combination', () => {
    let s = emptyState()
    for (const c of COMBINATIONS) s = recordOutcome(s, { ...c, impressions: 1000, clicks: 20 })
    s = recordOutcome(s, { format: 'fusion_birth', hookStyle: 'joke', impressions: 1000, clicks: 200 })
    const rng = mulberry32(42)
    let wins = 0
    for (let i = 0; i < 200; i++) if (recommendNext(s, rng).key === 'fusion_birth:joke') wins++
    expect(wins).toBeGreaterThan(190)
  })

  it('sampleBeta has roughly the right mean', () => {
    const rng = mulberry32(7)
    for (const [a, b] of [[0.5, 0.5], [2, 8], [30, 10]] as const) {
      let sum = 0
      const n = 4000
      for (let i = 0; i < n; i++) sum += sampleBeta(a, b, rng)
      expect(Math.abs(sum / n - a / (a + b))).toBeLessThan(0.02)
    }
  })

  it('rejects invalid batches and invalid JSON', () => {
    const c = { format: 'roast_battle', hookStyle: 'shock' } as const
    expect(() => recordOutcome(emptyState(), { ...c, impressions: 3, clicks: 4 })).toThrow()
    expect(() => recordOutcome(emptyState(), { ...c, impressions: -1, clicks: 0 })).toThrow()
    expect(() => recordOutcome(emptyState(), { ...c, impressions: 1.5, clicks: 0 })).toThrow()
    expect(() => recordOutcome(emptyState(), { ...c, impressions: 1, clicks: 0, replicaId: '' })).toThrow()
    expect(() => recordOutcome(emptyState(), { format: 'nope', hookStyle: 'shock' } as unknown as OutcomeBatch)).toThrow()
    expect(() => parseState({ version: 1, arms: { 'nope:shock': { local: { impressions: 1, clicks: 0 } } } })).toThrow()
    expect(() => parseState({ version: 1, arms: { 'roast_battle:shock': { local: { impressions: 1, clicks: 2 } } } })).toThrow()
    expect(() => parseState({ version: 2, arms: {} })).toThrow()
    expect(() => recommendNext(emptyState(), mulberry32(1), { minImpressions: -1 })).toThrow()
    expect(() => recommendNext(emptyState(), mulberry32(1), { priorAlpha: 0 })).toThrow()
  })

  it('does not mutate its inputs', () => {
    const s = recordOutcome(emptyState(), { format: 'roast_battle', hookStyle: 'joke', impressions: 5, clicks: 1 })
    const snapshot = JSON.stringify(s)
    recordOutcome(s, { format: 'roast_battle', hookStyle: 'joke', impressions: 5, clicks: 1 })
    mergeStates(s, s)
    recommendNext(s, mulberry32(3))
    expect(JSON.stringify(s)).toBe(snapshot)
  })
})
