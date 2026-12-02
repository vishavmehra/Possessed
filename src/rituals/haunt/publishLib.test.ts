import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { DEMO_CREATURES, DEMO_PRODUCTS } from '@/data/demoCrypt'
import { Creature, PUBLISH_MAX_FACTS, Product, PublishedCreature } from '@shared/schemas'
import type { Product as ProductT, ProductFact } from '@shared/schemas'
import { PUBLISH_PRIVACY_NOTE, buildPublishInput, shareableFacts, snapshotToSubject } from './publishLib'

const baseProduct = DEMO_PRODUCTS.find((p) => p.id === 'demo_sauce-boss')!
const baseCreature = DEMO_CREATURES.find((c) => c.id === 'demo_creature_sauce-boss')!

const fact = (key: string, verified: boolean): ProductFact => ({ key, value: `${key} value`, source: verified ? 'visible_text' : 'model_inference', confidence: 0.8, verified })
const product = (facts: ProductFact[]): ProductT => ({
  ...baseProduct,
  id: 'prod_local1',
  isDemo: false,
  original: { kind: 'blob', blobId: 'blob_secret_original' },
  cutout: { kind: 'blob', blobId: 'blob_cutout' },
  trackingTarget: { kind: 'blob', blobId: 'blob_target' },
  brandId: 'brand_private',
  facts,
  identity: { ...baseProduct.identity, productFacts: [] },
})
const creature = { ...baseCreature, id: 'creature_local1', productId: 'prod_local1', isDemo: false }

describe('buildPublishInput', () => {
  it('carries exactly the public fields and nothing that identifies the device, photo or brand', () => {
    const input = buildPublishInput(creature, product([fact('Net weight', true)]), ['Net weight'])
    const text = JSON.stringify(input)
    for (const secret of ['blob_secret_original', 'blob_cutout', 'blob_target', 'brand_private', 'creature_local1', baseProduct.identity.visualDescription]) {
      expect(text).not.toContain(secret)
    }
    expect(Object.keys(input).sort()).toEqual(['appearance', 'catchphrase', 'cursedVariant', 'name', 'personalityCardId', 'product', 'productId', 'sliders', 'voiceConfig'].sort())
    expect(Object.keys(input.product).sort()).toEqual(['category', 'colors', 'cutoutSize', 'faceAnchor', 'facts', 'name'])
  })

  it('shares only the facts the owner ticked', () => {
    const p = product([fact('Net weight', true), fact('Ingredients', true), fact('Vegan', true)])
    expect(buildPublishInput(creature, p, ['Ingredients']).product.facts.map((f) => f.key)).toEqual(['Ingredients'])
    expect(buildPublishInput(creature, p, []).product.facts).toEqual([])
  })

  it('matches ticked keys regardless of case and spacing', () => {
    expect(buildPublishInput(creature, product([fact('Net weight', true)]), ['  net WEIGHT ']).product.facts).toHaveLength(1)
  })

  it('never shares an unverified fact, even when it is ticked', () => {
    const p = product([fact('Vegan', false), fact('Net weight', true)])
    const facts = buildPublishInput(creature, p, ['Vegan', 'Net weight']).product.facts
    expect(facts.map((f) => f.key)).toEqual(['Net weight'])
    expect(shareableFacts(p).every((f) => f.verified)).toBe(true)
  })

  it('uses the size of the re-encoded picture when given', () => {
    expect(buildPublishInput(creature, product([]), [], { w: 640, h: 480 }).product.cutoutSize).toEqual({ w: 640, h: 480 })
  })

  it('never exceeds the fact limit and never leaks an unverified fact (property)', () => {
    fc.assert(
      fc.property(
        fc.array(fc.tuple(fc.string({ minLength: 1, maxLength: 20 }), fc.boolean()), { maxLength: 40 }),
        fc.array(fc.string({ maxLength: 20 }), { maxLength: 40 }),
        (rows, ticks) => {
          const p = product(rows.map(([k, v]) => fact(k.replace(/\s+/g, '') || 'k', v)))
          const out = buildPublishInput(creature, p, ticks).product.facts
          expect(out.length).toBeLessThanOrEqual(PUBLISH_MAX_FACTS)
          expect(out.every((f) => f.verified)).toBe(true)
        },
      ),
    )
  })
})

describe('snapshotToSubject', () => {
  const pc = PublishedCreature.parse({
    ...buildPublishInput(creature, product([fact('Net weight', true)]), ['Net weight']),
    id: 'AbCdEfGhIjKlMnOpQrStUv',
    createdAt: '2026-12-01T10:00:00.000Z',
    image: { contentType: 'image/png', bytes: 1234 },
  })

  it('produces a Creature and a Product that satisfy the app schemas', () => {
    const s = snapshotToSubject(pc, 'blob:http://x/1')
    expect(Creature.safeParse(s.creature).success).toBe(true)
    expect(Product.safeParse(s.product).success).toBe(true)
    expect(s.creature.id).toBe(pc.id)
    expect(s.creature.productId).toBe(s.product.id)
    expect(s.product.cutout).toEqual({ kind: 'url', url: 'blob:http://x/1' })
  })

  it('is a real creature, not demo data, and answers only from the published facts', () => {
    const s = snapshotToSubject(pc, 'blob:x')
    expect(s.creature.isDemo).toBe(false)
    expect(s.product.isDemo).toBe(false)
    expect(s.product.facts.map((f) => f.key)).toEqual(['Net weight'])
    expect(s.product.identity.productFacts).toEqual(s.product.facts)
    expect(s.product.original).toBeUndefined()
    expect(s.product.trackingTarget).toBeUndefined()
    expect(s.product.brandId).toBeUndefined()
  })

  it('keeps the owner product id so shopper questions reach the owner Whispers', () => {
    expect(snapshotToSubject(pc, 'blob:x').product.id).toBe('prod_local1')
  })

  it('refuses to aim shopper questions at a public Demo Crypt product', () => {
    const s = snapshotToSubject({ ...pc, productId: 'demo_sauce-boss' }, 'blob:x')
    expect(s.product.id).toBe(`pub_${pc.id}`)
    expect(s.creature.productId).toBe(`pub_${pc.id}`)
  })
})

describe('privacy note', () => {
  it('is one line and names what stays private', () => {
    expect(PUBLISH_PRIVACY_NOTE).not.toContain('\n')
    expect(PUBLISH_PRIVACY_NOTE).toMatch(/cut-out picture/)
    expect(PUBLISH_PRIVACY_NOTE).toMatch(/Never your camera photo/)
    expect(PUBLISH_PRIVACY_NOTE).not.toContain('—')
  })
})
