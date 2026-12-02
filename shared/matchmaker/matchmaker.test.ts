import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { DEMO_CREATURES, DEMO_PRODUCTS } from '../../src/data/demoCrypt'
import { PERSONALITY_IDS } from '../schemas'
import type { Creature, Product } from '../schemas'
import {
  MAX_REASON_LENGTH,
  PAIRING_COUNT,
  colorHarmony,
  hexToHsl,
  scoreBuyer,
  scoreColor,
  scoreMaterial,
  scorePair,
  scorePersonality,
  scoreUseCase,
  suggestPairings,
  useCaseDomains,
} from './index'

/* ───────────── helpers ───────────── */

function deepFreeze<T>(o: T): T {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o)
    for (const v of Object.values(o as Record<string, unknown>)) deepFreeze(v)
  }
  return o
}

const clone = <T>(o: T): T => JSON.parse(JSON.stringify(o)) as T
const keyOf = (ids: readonly string[]): string => [...ids].sort().join('|')

function productByCreature(c: Creature): Product {
  const p = DEMO_PRODUCTS.find((x) => x.id === c.productId)
  if (!p) throw new Error(`no product for ${c.id}`)
  return p
}

function patchProduct(p: Product, patch: Partial<Product['identity']> & { category?: string }): Product {
  const q = clone(p)
  Object.assign(q.identity, patch)
  if (patch.category) q.category = patch.category
  return q
}

/* ───────────── example tests: 12 demo creatures ───────────── */

describe('suggestPairings: demo crypt', () => {
  it('has 12 demo creatures', () => {
    expect(DEMO_CREATURES).toHaveLength(12)
  })

  const result = suggestPairings(DEMO_CREATURES, DEMO_PRODUCTS)

  it('returns exactly 3 distinct pairings of distinct demo creatures', () => {
    expect(result.candidateCount).toBe(12)
    expect(result.insufficient).toBe(false)
    expect(result.pairings).toHaveLength(PAIRING_COUNT)
    expect(new Set(result.pairings.map((p) => keyOf(p.creatureIds))).size).toBe(3)
    for (const p of result.pairings) {
      expect(p.creatureIds[0]).not.toBe(p.creatureIds[1])
      expect(p.creatureIds[0] < p.creatureIds[1]).toBe(true)
    }
  })

  it('limits any creature to 2 of the 3 pairings and sorts by score', () => {
    const uses = new Map<string, number>()
    for (const p of result.pairings) for (const id of p.creatureIds) uses.set(id, (uses.get(id) ?? 0) + 1)
    expect(Math.max(...uses.values())).toBeLessThanOrEqual(2)
    const scores = result.pairings.map((p) => p.score)
    expect(scores).toEqual([...scores].sort((a, b) => b - a))
  })

  it('gives each pairing a specific reason naming both creatures', () => {
    for (const p of result.pairings) {
      const [x, y] = p.creatureIds.map((id) => DEMO_CREATURES.find((c) => c.id === id)!)
      expect(p.reason.length).toBeGreaterThan(20)
      expect(p.reason).toContain(x.name)
      expect(p.reason).toContain(y.name)
    }
  })

  it('does not simply pick same-category pairs', () => {
    for (const p of result.pairings) {
      const [x, y] = p.productIds.map((id) => DEMO_PRODUCTS.find((q) => q.id === id)!)
      const [cx, cy] = p.creatureIds.map((id) => DEMO_CREATURES.find((c) => c.id === id)!)
      expect(productByCreature(cx).id).toBe(x.id)
      expect(productByCreature(cy).id).toBe(y.id)
      expect(x.category).not.toBe(y.category)
    }
  })

  it('does not change the demo data', () => {
    const before = JSON.stringify([DEMO_CREATURES, DEMO_PRODUCTS])
    suggestPairings(DEMO_CREATURES, DEMO_PRODUCTS)
    expect(JSON.stringify([DEMO_CREATURES, DEMO_PRODUCTS])).toBe(before)
  })

  it('works on deep-frozen copies', () => {
    const cs = deepFreeze(clone(DEMO_CREATURES))
    const ps = deepFreeze(clone(DEMO_PRODUCTS))
    expect(suggestPairings(cs, ps)).toEqual(result)
  })

  it('is independent of input order', () => {
    const rc = [...DEMO_CREATURES].reverse()
    const rp = [...DEMO_PRODUCTS].reverse()
    expect(suggestPairings(rc, rp)).toEqual(result)
  })

  it('honours excludePairs in either order', () => {
    const [first] = result.pairings
    const [a, b] = first.creatureIds
    const next = suggestPairings(DEMO_CREATURES, DEMO_PRODUCTS, { excludePairs: [[b, a]] })
    expect(next.pairings).toHaveLength(3)
    expect(next.pairings.map((p) => keyOf(p.creatureIds))).not.toContain(keyOf([a, b]))
  })

  it('skips fusion creatures unless includeFusions is set', () => {
    const fused: Creature = { ...clone(DEMO_CREATURES[0]), id: 'fusion_1', isFusion: true, parentCreatureIds: [DEMO_CREATURES[0].id, DEMO_CREATURES[1].id] }
    const without = suggestPairings([...DEMO_CREATURES, fused], DEMO_PRODUCTS)
    expect(without.candidateCount).toBe(12)
    const withF = suggestPairings([...DEMO_CREATURES, fused], DEMO_PRODUCTS, { includeFusions: true })
    expect(withF.candidateCount).toBe(13)
  })
})

describe('suggestPairings: small inputs', () => {
  it('returns 3 pairings for exactly 3 candidates', () => {
    const cs = DEMO_CREATURES.slice(0, 3)
    const r = suggestPairings(cs, DEMO_PRODUCTS)
    expect(r.pairings).toHaveLength(3)
    expect(r.insufficient).toBe(false)
  })

  it('returns all possible pairs and flags insufficient below 3 candidates', () => {
    expect(suggestPairings([], DEMO_PRODUCTS)).toEqual({ pairings: [], candidateCount: 0, insufficient: true })
    expect(suggestPairings(DEMO_CREATURES.slice(0, 1), DEMO_PRODUCTS).pairings).toHaveLength(0)
    const two = suggestPairings(DEMO_CREATURES.slice(0, 2), DEMO_PRODUCTS)
    expect(two.pairings).toHaveLength(1)
    expect(two.insufficient).toBe(true)
  })

  it('drops creatures whose product is missing and de-duplicates creature ids', () => {
    const orphan: Creature = { ...clone(DEMO_CREATURES[0]), id: 'orphan', productId: 'nope' }
    const dup = clone(DEMO_CREATURES[1])
    const r = suggestPairings([orphan, DEMO_CREATURES[0], DEMO_CREATURES[1], dup], DEMO_PRODUCTS)
    expect(r.candidateCount).toBe(2)
  })
})

/* ───────────── scoring helpers ───────────── */

describe('scoring helpers', () => {
  const byName = (slug: string) => DEMO_PRODUCTS.find((p) => p.id === `demo_${slug}`)!
  const creatureOf = (slug: string) => DEMO_CREATURES.find((c) => c.productId === `demo_${slug}`)!

  it('rates food + drink use cases above same-domain use cases', () => {
    const ketchup = byName('sauce-boss')
    const can = byName('zap-can')
    expect(useCaseDomains(ketchup)).toContain('food')
    expect(useCaseDomains(can)).toContain('drink')
    expect(scoreUseCase(ketchup, can)).toBe(1)
    expect(scoreUseCase(ketchup, ketchup)).toBeLessThan(scoreUseCase(ketchup, can))
  })

  it('matches keywords at word starts only: no "run" in crunchy, no "eat" in great, no bare cream as beauty', () => {
    const mk = (name: string, category: string, likelyUse: string) => ({ ...byName('sauce-boss'), name, category, identity: { ...byName('sauce-boss').identity, category, likelyUse } })
    const snack = useCaseDomains(mk('Gloomies', 'Snack packet', 'A crunchy sour cream and onion snack.'))
    expect(snack).toContain('food')
    expect(snack).not.toContain('fitness')
    expect(snack).not.toContain('beauty')
    const forest = useCaseDomains(mk('x', 'Gift tin', 'A forest snapshot, made with great care.'))
    expect(forest).not.toContain('food')
    expect(useCaseDomains(mk('x', 'Thing', 'For a forest walk.'))).not.toContain('comfort')
    expect(useCaseDomains(mk('x', 'Mug', 'Patient mornings.'))).not.toContain('comfort')
    expect(useCaseDomains(mk('x', 'Shoe', 'For running and gym days.'))).toContain('fitness')
    expect(useCaseDomains(mk('x', 'Tin', 'A team mascot.'))).not.toContain('drink')
    expect(useCaseDomains(mk('x', 'Tin', 'Green tea, loose leaf.'))).toContain('drink')
  })

  it('scores shared buyer words above disjoint ones and handles missing buyers', () => {
    const a = patchProduct(byName('sauce-boss'), { targetBuyer: 'Gym-goers and streetwear fans.' })
    const b = patchProduct(byName('zap-can'), { targetBuyer: 'Streetwear fans and gamers.' })
    const c = patchProduct(byName('zap-can'), { targetBuyer: 'Retired accountants.' })
    const d = patchProduct(byName('zap-can'), { targetBuyer: undefined })
    expect(scoreBuyer(a, b)).toBeGreaterThan(scoreBuyer(a, c))
    expect(scoreBuyer(a, d)).toBeGreaterThan(0)
    expect(scoreBuyer(a, d)).toBeLessThan(1)
  })

  it('parses hex safely and scores colour harmony', () => {
    expect(hexToHsl('#nothex')).toBeUndefined()
    expect(hexToHsl('#FF0000')?.h).toBe(0)
    const red = patchProduct(byName('sauce-boss'), { colors: ['#FF0000'] })
    const red2 = patchProduct(byName('zap-can'), { colors: ['#FF1010'] })
    const cyan = patchProduct(byName('zap-can'), { colors: ['#00FFFF'] })
    const yellowGreen = patchProduct(byName('zap-can'), { colors: ['#BFFF00'] })
    const grey = patchProduct(byName('zap-can'), { colors: ['#808080'] })
    expect(colorHarmony(red, red2).kind).toBe('analogous')
    expect(colorHarmony(red, cyan).kind).toBe('complementary')
    expect(scoreColor(red, yellowGreen)).toBeLessThan(scoreColor(red, cyan))
    expect(scoreColor(red, grey)).toBe(0.5)
  })

  it('scores material contrast', () => {
    const a = patchProduct(byName('sauce-boss'), { material: 'Plastic' })
    const b = patchProduct(byName('zap-can'), { material: 'Aluminium' })
    expect(scoreMaterial(a, b)).toBe(1)
    expect(scoreMaterial(a, a)).toBe(0.4)
    expect(scoreMaterial(a, patchProduct(b, { material: undefined }))).toBe(0.5)
  })

  it('uses the chemistry table, symmetric, before slider contrast', () => {
    const diva = { ...creatureOf('sauce-boss'), personalityCardId: 'dramatic-diva' as const }
    const critic = { ...creatureOf('zap-can'), personalityCardId: 'savage-critic' as const }
    expect(scorePersonality(diva, critic)).toBe(1)
    expect(scorePersonality(critic, diva)).toBe(1)
    const same = { ...critic, id: 'other' }
    expect(scorePersonality(critic, same)).toBeLessThanOrEqual(0.6)
  })

  it('lowers the total when categories match', () => {
    const a = byName('sauce-boss')
    const b = byName('zap-can')
    const ca = creatureOf('sauce-boss')
    const cb = creatureOf('zap-can')
    const cross = scorePair({ a: ca, b: cb, productA: a, productB: b })
    const same = scorePair({ a: ca, b: cb, productA: a, productB: patchProduct(b, { category: a.category }) })
    expect(same).toBeLessThan(cross)
  })

  it('does not throw on missing optional data', () => {
    const bare = patchProduct(byName('sauce-boss'), { material: undefined, targetBuyer: undefined, colors: ['#000000'] })
    const cs = DEMO_CREATURES.slice(0, 4)
    const ps = DEMO_PRODUCTS.slice(0, 4).map((p) => patchProduct(p, { material: undefined, targetBuyer: undefined }))
    expect(() => suggestPairings(cs, [bare, ...ps])).not.toThrow()
  })
})

/* ───────────── property tests ───────────── */

const WORDS = ['Mug', 'Can', 'Shoe', 'Bottle', 'Lamp', 'Cream', 'Sauce', 'Bag', 'Phone', 'Toy', 'Gym', 'Tea'] as const
const USES = ['Drink coffee at home', 'Gym workout', 'Snack on fries', 'Travel bag for trips', 'Relax and nap', 'Skin cream', 'Charge a phone', 'Plain thing'] as const
const MATERIALS = ['Plastic', 'Glass', 'Aluminium', 'Ceramic', 'Canvas'] as const
const hex = fc.integer({ min: 0, max: 0xffffff }).map((n) => `#${n.toString(16).padStart(6, '0')}`)

interface Spec {
  word: (typeof WORDS)[number]
  use: (typeof USES)[number]
  material: (typeof MATERIALS)[number] | undefined
  buyer: string | undefined
  colors: string[]
  personality: (typeof PERSONALITY_IDS)[number]
  sliders: [number, number, number, number]
  isFusion: boolean
}

const specArb: fc.Arbitrary<Spec> = fc.record({
  word: fc.constantFrom(...WORDS),
  use: fc.constantFrom(...USES),
  material: fc.option(fc.constantFrom(...MATERIALS), { nil: undefined }),
  buyer: fc.option(fc.constantFrom('Gym fans', 'Home cooks and gym fans', 'Students', 'Travellers'), { nil: undefined }),
  colors: fc.array(hex, { minLength: 1, maxLength: 4 }),
  personality: fc.constantFrom(...PERSONALITY_IDS),
  sliders: fc.tuple(fc.integer({ min: 0, max: 100 }), fc.integer({ min: 0, max: 100 }), fc.integer({ min: 0, max: 100 }), fc.integer({ min: 0, max: 100 })),
  isFusion: fc.constant(false),
})

function build(specs: Spec[]): { creatures: Creature[]; products: Product[] } {
  const base = DEMO_PRODUCTS[0]
  const baseC = DEMO_CREATURES[0]
  const creatures: Creature[] = []
  const products: Product[] = []
  specs.forEach((s, i) => {
    const pid = `p${i}`
    const identity = { ...clone(base.identity), category: s.word, likelyUse: s.use, material: s.material, targetBuyer: s.buyer, colors: s.colors }
    products.push({ ...clone(base), id: pid, name: `${s.word} ${i}`, category: s.word, identity })
    creatures.push({
      ...clone(baseC),
      id: `c${i}`,
      productId: pid,
      name: `Creature ${i} ${s.word}`,
      personalityCardId: s.personality,
      sliders: { drama: s.sliders[0], sass: s.sliders[1], energy: s.sliders[2], spookiness: s.sliders[3] },
      isFusion: s.isFusion,
    })
  })
  return { creatures, products }
}

const manyArb = fc.array(specArb, { minLength: 3, maxLength: 9 }).map(build)
const anyArb = fc.array(specArb, { minLength: 0, maxLength: 9 }).map(build)

describe('suggestPairings: properties', () => {
  it('returns 3 distinct unordered pairs whenever there are at least 3 candidates', () => {
    fc.assert(
      fc.property(manyArb, ({ creatures, products }) => {
        const r = suggestPairings(creatures, products)
        expect(r.pairings).toHaveLength(3)
        expect(r.insufficient).toBe(false)
        expect(new Set(r.pairings.map((p) => keyOf(p.creatureIds))).size).toBe(3)
      }),
    )
  })

  it('never pairs a creature with itself and only uses known creatures', () => {
    fc.assert(
      fc.property(anyArb, ({ creatures, products }) => {
        const ids = new Set(creatures.map((c) => c.id))
        for (const p of suggestPairings(creatures, products).pairings) {
          expect(p.creatureIds[0]).not.toBe(p.creatureIds[1])
          expect(p.productIds[0]).not.toBe(p.productIds[1])
          for (const id of p.creatureIds) expect(ids.has(id)).toBe(true)
        }
      }),
    )
  })

  it('is deterministic and independent of input order', () => {
    fc.assert(
      fc.property(anyArb, ({ creatures, products }) => {
        const a = suggestPairings(creatures, products)
        expect(suggestPairings(clone(creatures), clone(products))).toEqual(a)
        expect(suggestPairings([...creatures].reverse(), [...products].reverse())).toEqual(a)
      }),
    )
  })

  it('does not mutate its inputs (deep-frozen inputs, snapshot equality)', () => {
    fc.assert(
      fc.property(anyArb, ({ creatures, products }) => {
        const snap = JSON.stringify({ creatures, products })
        const opts = deepFreeze({ excludePairs: [['c0', 'c1']] as ReadonlyArray<readonly [string, string]>, includeFusions: false })
        deepFreeze(creatures)
        deepFreeze(products)
        expect(() => suggestPairings(creatures, products, opts)).not.toThrow()
        expect(JSON.stringify({ creatures, products })).toBe(snap)
      }),
    )
  })

  it('gives every pairing a non-empty, specific, bounded reason and finite scores', () => {
    fc.assert(
      fc.property(anyArb, ({ creatures, products }) => {
        for (const p of suggestPairings(creatures, products).pairings) {
          const [x, y] = p.creatureIds.map((id) => creatures.find((c) => c.id === id)!)
          expect(p.reason.trim().length).toBeGreaterThan(0)
          expect(p.reason.length).toBeLessThanOrEqual(MAX_REASON_LENGTH)
          expect(p.reason).toContain(x.name)
          expect(p.reason).toContain(y.name)
          // specific: after the names there is at least one signal phrase
          expect(p.reason.split(':')[1]?.trim().length ?? 0).toBeGreaterThan(5)
          expect(Number.isFinite(p.score)).toBe(true)
          expect(p.score).toBeGreaterThanOrEqual(0)
          expect(p.score).toBeLessThanOrEqual(1)
          for (const v of Object.values(p.signals)) {
            expect(v).toBeGreaterThanOrEqual(0)
            expect(v).toBeLessThanOrEqual(1)
          }
        }
      }),
    )
  })

  it('respects excludePairs', () => {
    fc.assert(
      fc.property(manyArb, ({ creatures, products }) => {
        const first = suggestPairings(creatures, products).pairings[0]
        const [a, b] = first.creatureIds
        const r = suggestPairings(creatures, products, { excludePairs: [[b, a]] })
        expect(r.pairings.map((p) => keyOf(p.creatureIds))).not.toContain(keyOf([a, b]))
      }),
    )
  })
})
