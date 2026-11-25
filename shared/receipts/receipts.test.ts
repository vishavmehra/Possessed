import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { ProductFact, SPIRIT_MODES } from '../schemas'
import type { SpiritMode } from '../schemas'
import { fit } from '../offline/text'
import { RECEIPT_COPY, normalizeFactText, receiptFor, receiptLines } from './index'

const fact = (key: string, value: string, verified: boolean, source: ProductFact['source'] = verified ? 'visible_text' : 'model_inference'): ProductFact => ({
  key,
  value,
  source,
  confidence: verified ? 0.9 : 0.4,
  verified,
})

const FACTS: ProductFact[] = [
  fact('Material', 'Recycled plastic bottle', true),
  fact('Volume', '500 ml', true, 'user_provided'),
  fact('Flavour', 'Mango (probably)', false),
]

describe('receiptFor examples', () => {
  it('cites a verified fact the answer used, with its provenance', () => {
    const r = receiptFor(FACTS, ['Material: Recycled plastic bottle'], undefined, 'live')
    expect(r.facts).toEqual([{ key: 'Material', value: 'Recycled plastic bottle', source: 'visible_text', provenance: 'verified', index: 0 }])
    expect(r.covered).toBe(true)
    expect(r.unmatched).toEqual([])
    expect(r.rewritten).toBe(false)
    expect(r.live).toBe(true)
    expect(receiptLines(r)).toEqual(['Material: Recycled plastic bottle (verified)', 'Live spirit'])
  })

  it('marks a guessed fact as not verified', () => {
    const r = receiptFor(FACTS, ['flavour: mango probably'], undefined, 'offline')
    expect(r.facts[0].provenance).toBe('unverified')
    expect(receiptLines(r)).toEqual(['Flavour: Mango (probably) (not verified)', 'Offline spirit'])
  })

  it('matches on value or key, ignoring case, whitespace and punctuation', () => {
    expect(receiptFor(FACTS, ['  500   ML. '], undefined, 'cache').facts[0].index).toBe(1)
    expect(receiptFor(FACTS, ['MATERIAL!'], undefined, 'cache').facts[0].index).toBe(0)
  })

  it('does not guess: a partial or invented string matches nothing', () => {
    const r = receiptFor(FACTS, ['plastic', 'Vegan: yes', 'Recycled plastic'], undefined, 'live')
    expect(r.facts).toEqual([])
    expect(r.unmatched).toEqual(['plastic', 'Vegan: yes', 'Recycled plastic'])
    expect(r.covered).toBe(false)
  })

  it('matches a citation the offline spirit truncated with an ellipsis', () => {
    const long = fact('Ingredients', `${'Carbonated water, sugar, natural mango flavour, citric acid, '.repeat(6)}colour`, true)
    const cited = fit(`${long.key}: ${long.value}`, 200)
    expect(cited.endsWith('\u2026')).toBe(true)
    const r = receiptFor([...FACTS, long], [cited], undefined, 'offline')
    expect(r.facts.map((f) => f.index)).toEqual([3])
  })

  it('cites a fact once even when two strings point to it', () => {
    const r = receiptFor(FACTS, ['Volume: 500 ml', '500ml', '500 ml'], undefined, 'live')
    expect(r.facts.map((f) => f.index)).toEqual([1])
    expect(r.matches).toHaveLength(3)
    expect(r.unmatched).toEqual(['500ml'])
  })

  it('no match says the label does not cover it, and "logged" only when the caller confirms it', () => {
    const r = receiptFor(FACTS, [], undefined, 'live')
    expect(receiptLines(r)).toEqual(['Not on my label.', 'Live spirit'])
    expect(receiptLines(r, { questionLogged: true })).toEqual(['Not on my label. This question was logged anonymously.', 'Live spirit'])
    expect(receiptLines(receiptFor(FACTS, undefined, undefined, 'offline'))[0]).toBe(RECEIPT_COPY.noMatch)
  })

  it('reports a guardrail rewrite from the AskResponse object or a flag', () => {
    const r = receiptFor(FACTS, ['Volume: 500 ml'], { blocked: false, reasons: ['health_claim', 'health_claim'] }, 'live')
    expect(r.rewritten).toBe(true)
    expect(r.blocked).toBe(false)
    expect(r.reasons).toEqual(['health_claim'])
    expect(receiptLines(r)).toContain(RECEIPT_COPY.rewritten)
    expect(receiptFor(FACTS, [], true, 'live').rewritten).toBe(true)
    expect(receiptFor(FACTS, [], false, 'live').rewritten).toBe(false)
    expect(receiptFor(FACTS, [], null, 'live').rewritten).toBe(false)
  })

  it('a blocked line cites no fact', () => {
    const r = receiptFor(FACTS, ['Material: Recycled plastic bottle'], { blocked: true, reasons: ['medical_claim'] }, 'live')
    expect(r.blocked).toBe(true)
    expect(r.facts).toEqual([])
    expect(r.matches).toEqual([])
    expect(receiptLines(r)).toEqual(['Not on my label.', RECEIPT_COPY.rewritten, 'Live spirit'])
  })

  it('keeps Devanagari marks when normalising', () => {
    expect(normalizeFactText('मात्रा: ५०० मि.ली.')).toBe('मात्रा ५०० मि ली')
    const hi = fact('मात्रा', '५०० मि.ली.', true)
    expect(receiptFor([hi], ['मात्रा - ५०० मि ली'], undefined, 'live').facts).toHaveLength(1)
  })

  it('copy has no em dashes', () => {
    const all = [RECEIPT_COPY.verified, RECEIPT_COPY.unverified, RECEIPT_COPY.rewritten, RECEIPT_COPY.noMatch, RECEIPT_COPY.logged, ...Object.values(RECEIPT_COPY.mode)]
    for (const s of all) expect(s).not.toMatch(/[\u2013\u2014]/u)
  })
})

/* ---------- properties ---------- */

const text = fc.string({ minLength: 1, maxLength: 40 }).filter((s) => s.trim().length > 0)
const arbFact: fc.Arbitrary<ProductFact> = fc.record({
  key: text,
  value: text,
  source: fc.constantFrom('user_provided', 'visible_text', 'verified_reference', 'model_inference'),
  confidence: fc.double({ min: 0, max: 1, noNaN: true }),
  verified: fc.boolean(),
})
const arbFacts = fc.array(arbFact, { maxLength: 8 })
const arbMode = fc.constantFrom<SpiritMode>(...SPIRIT_MODES)
const arbGuard = fc.oneof(
  fc.constant(undefined),
  fc.boolean(),
  fc.record({ blocked: fc.boolean(), reasons: fc.array(fc.constantFrom('health_claim', 'price_claim', 'unsupported_fact'), { maxLength: 3 }) }),
)
/** supporting strings: a mix of real citations (with noise in case and punctuation) and arbitrary strings */
const arbCase = (facts: ProductFact[]) =>
  fc.tuple(
    fc.constant(facts),
    fc.array(
      facts.length === 0
        ? fc.string({ maxLength: 40 })
        : fc.oneof(
            fc.string({ maxLength: 40 }),
            fc.tuple(fc.nat({ max: facts.length - 1 }), fc.constantFrom(0, 1, 2), fc.boolean()).map(([i, form, upper]) => {
              const f = facts[i]
              const s = form === 0 ? `${f.key}: ${f.value}` : form === 1 ? f.value : f.key
              return upper ? ` ${s.toUpperCase()}!! ` : s
            }),
          ),
      { maxLength: 6 },
    ),
  )
const arbInput = arbFacts.chain(arbCase)

describe('receiptFor properties', () => {
  it('never cites a fact that is not in productFacts', () => {
    fc.assert(
      fc.property(arbInput, arbGuard, arbMode, ([facts, sup], g, mode) => {
        const r = receiptFor(facts, sup, g, mode)
        for (const f of r.facts) {
          const src = facts[f.index]
          expect(src).toBeDefined()
          expect(f.key).toBe(src.key)
          expect(f.value).toBe(src.value)
          expect(f.source).toBe(src.source)
        }
        expect(new Set(r.facts.map((f) => f.index)).size).toBe(r.facts.length)
      }),
    )
  })

  it('never shows an unverified fact as verified', () => {
    fc.assert(
      fc.property(arbInput, arbGuard, arbMode, ([facts, sup], g, mode) => {
        const r = receiptFor(facts, sup, g, mode)
        for (const m of r.matches) if (m.fact) expect(m.fact.provenance).toBe(facts[m.fact.index].verified ? 'verified' : 'unverified')
        for (const line of receiptLines(r)) {
          const shown = r.facts.find((f) => line.startsWith(`${f.key}: ${f.value} (`))
          if (shown && !facts[shown.index].verified) expect(line.endsWith('(not verified)')).toBe(true)
        }
      }),
    )
  })

  it('matched plus unmatched covers every supporting string exactly once (unless blocked)', () => {
    fc.assert(
      fc.property(arbInput, arbGuard, arbMode, ([facts, sup], g, mode) => {
        const r = receiptFor(facts, sup, g, mode)
        if (r.blocked) {
          expect(r.facts).toEqual([])
          expect(r.matches).toEqual([])
          return
        }
        expect(r.matches.map((m) => m.supporting)).toEqual(sup)
        expect(r.unmatched).toEqual(r.matches.filter((m) => m.fact === null).map((m) => m.supporting))
        expect(r.covered).toBe(r.facts.length > 0)
      }),
    )
  })

  it('a real citation always matches, whatever its case and punctuation', () => {
    fc.assert(
      fc.property(arbFacts.filter((f) => f.length > 0 && f.every((x) => normalizeFactText(x.key).length > 0)), fc.nat(), (facts, n) => {
        const f = facts[n % facts.length]
        const r = receiptFor(facts, [` ${f.key.toUpperCase()} :: ${f.value.toLowerCase()} `], undefined, 'live')
        // case folding of some scripts is not reversible, so compare through the normaliser
        if (normalizeFactText(` ${f.key.toUpperCase()} :: ${f.value.toLowerCase()} `) === normalizeFactText(`${f.key} ${f.value}`)) expect(r.covered).toBe(true)
      }),
    )
  })

  it('mode and live are reported honestly, and the mode line is always present', () => {
    fc.assert(
      fc.property(arbInput, arbGuard, arbMode, ([facts, sup], g, mode) => {
        const r = receiptFor(facts, sup, g, mode)
        expect(r.mode).toBe(mode)
        expect(r.live).toBe(mode === 'live')
        expect(receiptLines(r).at(-1)).toBe(RECEIPT_COPY.mode[mode])
      }),
    )
  })

  it('"logged" is never claimed unless the caller says so', () => {
    fc.assert(
      fc.property(arbInput, arbGuard, arbMode, ([facts, sup], g, mode) => {
        for (const line of receiptLines(receiptFor(facts, sup, g, mode))) expect(line).not.toContain(RECEIPT_COPY.logged)
      }),
    )
  })
})
