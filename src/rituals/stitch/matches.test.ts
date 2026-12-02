import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import type { Creature, Product } from '@shared/schemas'
import { PERSONALITY_LIST } from '@shared/personalities'
import { DEMO_CREATURES, DEMO_PRODUCTS } from '@/data/demoCrypt'
import { MATCH_COPY, SIGNAL_LABEL, humanise, reasonParts, suggestFor, topSignals } from './matches'
import { hasDash, kindOf, type SourceStatus, type Specimen } from './model'

const products = new Map(DEMO_PRODUCTS.map((p) => [p.id, p]))
const SHELF: Specimen[] = DEMO_CREATURES.map((c) => ({ creature: c, product: products.get(c.productId) as Product, kind: kindOf(c) }))
const ready = (): SourceStatus => 'ready'

describe('suggestFor', () => {
  it('gives three distinct pairs of distinct demo creatures with a reason that drops the name prefix', () => {
    const s = suggestFor(SHELF, ready)
    expect(s).toHaveLength(3)
    expect(new Set(s.map((x) => x.key)).size).toBe(3)
    for (const x of s) {
      expect(x.a.creature.id).not.toBe(x.b.creature.id)
      expect(x.a.product.id).not.toBe(x.b.product.id)
      expect(x.reason.length).toBeGreaterThan(0)
      expect(x.reason.startsWith(x.a.creature.name)).toBe(false)
      expect(x.fullReason).toContain(x.a.creature.name)
      expect(x.fullReason).toContain(x.b.creature.name)
      expect(x.demo).toBe(true)
      expect(x.signals).toHaveLength(2)
      expect(x.score).toBeGreaterThanOrEqual(0)
      expect(x.score).toBeLessThanOrEqual(1)
      for (const p of PERSONALITY_LIST) expect(x.reason).not.toContain(p.id)
    }
  })

  it('with one creature already on the table, every suggestion includes it', () => {
    const anchor = SHELF[SHELF.length - 1].creature.id
    const s = suggestFor(SHELF, ready, anchor)
    expect(s).toHaveLength(3)
    for (const x of s) expect([x.a.creature.id, x.b.creature.id]).toContain(anchor)
    // an anchor that cannot be placed (missing cutout) falls back to the shelf's top pairs
    const gone = SHELF[SHELF.length - 1].product.id
    expect(suggestFor(SHELF, (pid) => (pid === gone ? 'missing' : 'ready'), anchor)).toHaveLength(3)
  })

  it('leaves out creatures whose cutout is missing', () => {
    const gone = SHELF[0].product.id
    const s = suggestFor(SHELF, (pid) => (pid === gone ? 'missing' : 'ready'))
    expect(s).toHaveLength(3)
    for (const x of s) expect([x.a.product.id, x.b.product.id]).not.toContain(gone)
  })

  it('leaves out pairs already fused and pairs that share a product', () => {
    const first = suggestFor(SHELF, ready)[0]
    const fusion: Specimen = {
      ...first.a,
      creature: { ...first.a.creature, id: 'creature_fused', isFusion: true, isDemo: false, parentCreatureIds: [first.b.creature.id, first.a.creature.id] },
      kind: 'fused',
    }
    const twin: Specimen = { ...first.a, creature: { ...first.a.creature, id: 'creature_twin' } }
    const s = suggestFor([...SHELF, fusion, twin], ready)
    expect(s.map((x) => x.key)).not.toContain(first.key)
    for (const x of s) expect(x.a.product.id).not.toBe(x.b.product.id)
    expect(s.some((x) => x.a.creature.isFusion || x.b.creature.isFusion)).toBe(false)
  })

  it('invents nothing for a short shelf', () => {
    expect(suggestFor([], ready)).toEqual([])
    expect(suggestFor(SHELF.slice(0, 1), ready)).toEqual([])
    expect(suggestFor(SHELF.slice(0, 2), ready)).toHaveLength(1)
  })

  it('is deterministic and independent of shelf order', () => {
    fc.assert(
      fc.property(fc.shuffledSubarray(SHELF, { minLength: SHELF.length, maxLength: SHELF.length }), (shuffled) => {
        expect(suggestFor(shuffled, ready).map((x) => x.key)).toEqual(suggestFor(SHELF, ready).map((x) => x.key))
      }),
      { numRuns: 30 },
    )
  })

  it('never mutates the shelf', () => {
    const before = JSON.stringify(SHELF)
    suggestFor(SHELF, ready)
    expect(JSON.stringify(SHELF)).toBe(before)
  })
})

describe('helpers', () => {
  it('humanises personality ids', () => {
    const p = PERSONALITY_LIST[0]
    expect(humanise(`${p.id} meets ${p.id}`)).toBe(`${p.name} meets ${p.name}`)
  })

  it('cites the same two signals as the reason (highest weighted first)', () => {
    expect(topSignals({ useCase: 1, buyer: 0, color: 0, material: 1, personality: 0.5 })).toEqual(['useCase', 'personality'])
  })

  it('splits hex colours out of a reason and keeps the text whole', () => {
    fc.assert(
      fc.property(fc.string(), (t) => {
        const r = `${t} #A1B2C3 and #00ff00 ${t}`
        const parts = reasonParts(r)
        expect(parts.map((p) => p.text).join('')).toBe(r)
        expect(parts.filter((p) => p.hex).map((p) => p.hex)).toEqual(expect.arrayContaining(['#A1B2C3', '#00ff00']))
      }),
    )
  })

  it('copy has no em or en dashes', () => {
    for (const v of [...Object.values(MATCH_COPY), ...Object.values(SIGNAL_LABEL)]) expect(hasDash(v)).toBe(false)
  })
})

// keep the fixtures typed against the real schema
const _typed: Creature[] = DEMO_CREATURES
void _typed
