import { describe, expect, it } from 'vitest'
import { Creature, Product, type ProductIdentity } from '@shared/schemas'
import {
  addFact,
  applyIdentity,
  buildCreature,
  buildProduct,
  confirmAnchor,
  confirmFact,
  createDraft,
  editField,
  faceOnProduct,
  firstMissing,
  makeInside,
  MAX_FACTS,
  moveAnchor,
  setBrandConfirmed,
  setName,
  setPersonality,
  toFacts,
  unconfirmAnchor,
  editAnchor,
} from './draft'
import * as copyModule from './copy'

const anchor = { x: 0.5, y: 0.5, scale: 0.3, width: 0.3, height: 0.2, confidence: 0.9 }
const base = () => createDraft({ colors: ['#cc2222', '#eeeeee'], faceAnchor: anchor })

const identity = (over: Partial<ProductIdentity> = {}): ProductIdentity => ({
  category: 'ketchup bottle',
  brandGuess: 'Saucy Co',
  productName: 'Tomato Ketchup',
  colors: ['#ff0000'],
  material: 'plastic',
  likelyUse: 'Condiment',
  targetBuyer: 'Families',
  visualDescription: 'A red squeeze bottle.',
  productFacts: [
    { key: 'Volume', value: '500 ml', source: 'visible_text', confidence: 0.9, verified: true },
    { key: 'Health', value: 'Boosts immunity', source: 'model_inference', confidence: 0.4, verified: true },
  ],
  confidence: 0.8,
  faceAnchor: { x: 0.1, y: 0.1, scale: 0.2 },
  defaultPersonality: 'dramatic-diva',
  ...over,
})

/** 100x100 mask with a filled square [20,80) in both axes; cutout box = the whole image */
const square = () => {
  const data = new Uint8Array(100 * 100)
  for (let y = 20; y < 80; y++) for (let x = 20; x < 80; x++) data[y * 100 + x] = 255
  return makeInside({ data, width: 100, height: 100 }, { x: 0, y: 0, w: 100, h: 100 })
}

describe('identity draft', () => {
  it('fills fields with origin tags, forces facts unverified, flags claim words', () => {
    const d = applyIdentity(base(), identity(), 'live')
    expect(d.fields.category).toEqual({ value: 'ketchup bottle', origin: 'guess' })
    expect(d.fields.brand.origin).toBe('guess')
    expect(d.brandConfirmed).toBe(false)
    expect(d.facts.every((f) => f.verified === false)).toBe(true)
    expect(d.facts.find((f) => f.key === 'Health')?.needsConfirm).toBe(true)
    expect(d.personalityId).toBe('dramatic-diva')
    expect(d.name).toBe('Tomato Ketchup')
  })

  it('offline answers are tagged offline and choose the personality from the category', () => {
    const d = applyIdentity(base(), identity({ defaultPersonality: 'gym-bro' }), 'offline', 'network')
    expect(d.fields.category.origin).toBe('offline')
    expect(d.spirit).toEqual({ mode: 'offline', fallbackReason: 'network', manual: false })
    expect(d.personalityOrigin).toBe('category')
  })

  it('a user edit wins over every later spirit answer', () => {
    let d = editField(base(), 'category', 'hot sauce')
    d = applyIdentity(d, identity(), 'live')
    expect(d.fields.category).toEqual({ value: 'hot sauce', origin: 'yours' })
    d = applyIdentity(d, identity({ category: 'mug' }), 'live')
    expect(d.fields.category.value).toBe('hot sauce')
  })

  it('editing the category recomputes the personality until the user picks one', () => {
    let d = editField(base(), 'category', 'coffee mug')
    expect(d.personalityId).toBe('sleepy-grandpa')
    d = setPersonality(d, 'grumpy-pirate')
    d = editField(d, 'category', 'energy drink')
    expect(d.personalityId).toBe('grumpy-pirate')
  })

  it('the brand is never confirmed by the model; only the tick makes it a user fact', () => {
    let d = applyIdentity(base(), identity(), 'live')
    expect(toFacts(d).some((f) => f.key === 'Brand')).toBe(false)
    d = setBrandConfirmed(d, true)
    expect(toFacts(d).find((f) => f.key === 'Brand')).toMatchObject({ value: 'Saucy Co', verified: true, source: 'user_provided' })
    d = editField(d, 'brand', '')
    expect(d.brandConfirmed).toBe(false)
  })

  it('a typed name stops following the product name', () => {
    let d = setName(base(), 'Madame Squeez')
    d = applyIdentity(d, identity(), 'live')
    expect(d.name).toBe('Madame Squeez')
  })
})

describe('facts', () => {
  it('confirm flips only that fact, caps hold', () => {
    let d = applyIdentity(base(), identity(), 'live')
    const id = d.facts[0]!.id
    d = confirmFact(d, id, true)
    expect(d.facts.map((f) => f.verified)).toEqual([true, false])
    d = addFact(d, 'x'.repeat(81), 'v')
    expect(d.facts).toHaveLength(2)
    for (let i = 0; i < 40; i++) d = addFact(d, `k${i}`, 'v')
    expect(d.facts).toHaveLength(MAX_FACTS)
    expect(d.facts.at(-1)).toMatchObject({ source: 'user_provided', verified: false })
  })

  it('keeps user and confirmed facts when the spirit answers again', () => {
    let d = applyIdentity(base(), identity(), 'live')
    d = addFact(d, 'Size', 'Large')
    d = confirmFact(d, d.facts[0]!.id, true)
    d = applyIdentity(d, identity({ productFacts: [] }), 'live')
    expect(d.facts.map((f) => f.key).sort()).toEqual(['Size', 'Volume'])
  })
})

describe('face anchor', () => {
  const inside = square()
  it('accepts a face on the product and refuses one off it', () => {
    expect(faceOnProduct(anchor, inside)).toBe(true)
    expect(faceOnProduct({ ...anchor, x: 0.1, y: 0.1 }, inside)).toBe(false)
    const d = base()
    expect(moveAnchor(d, { x: 0.05 }, inside).refused).toBe(true)
    const ok = moveAnchor(d, { x: 0.45, scale: 0.2 }, inside)
    expect(ok.refused).toBe(false)
    expect(ok.draft.anchor).toMatchObject({ x: 0.45, scale: 0.2, width: 0.2 })
    expect(ok.draft.anchorStatus).toBe('adjusted')
    expect(confirmAnchor(ok.draft, inside).anchorStatus).toBe('confirmed')
  })

  it('adjusting a confirmed face withdraws the confirmation and keeps the position', () => {
    const c = confirmAnchor(moveAnchor(base(), { x: 0.45 }, inside).draft, inside)
    const u = unconfirmAnchor(c)
    expect(u.anchorStatus).toBe('adjusted')
    expect(u.anchor).toEqual(c.anchor)
    expect(firstMissing(u, { accepted: true, identifying: false })).not.toBeNull()
    expect(unconfirmAnchor(base()).anchorStatus).toBe('suggested')
  })

  it('adjusting from the awake preview opens the editor without moving the face or confirming it', () => {
    for (const d of [base(), confirmAnchor(base(), inside)]) {
      const e = editAnchor(d)
      expect(e.anchorStatus).toBe('adjusted')
      expect(e.anchor).toEqual(d.anchor)
      expect(firstMissing(e, { accepted: true, identifying: false })).not.toBeNull()
      expect(editAnchor(e)).toBe(e)
    }
  })

  it('maps through a padded crop box with a negative origin', () => {
    const data = new Uint8Array(10 * 10)
    data[0] = 255 // only pixel (0,0) is product
    const f = makeInside({ data, width: 10, height: 10 }, { x: -10, y: -10, w: 20, h: 20 })
    expect(f(0.5, 0.5)).toBe(true) // -> pixel (0,0)
    expect(f(0.1, 0.1)).toBe(false) // -> off the photo
  })
})

describe('readiness and builders', () => {
  it('names the first missing step', () => {
    const d = base()
    expect(firstMissing(null, { accepted: false, identifying: false })).toBe('accept')
    expect(firstMissing(d, { accepted: true, identifying: true })).toBe('spirit')
    expect(firstMissing(d, { accepted: true, identifying: false })).toBe('category')
    const named = applyIdentity(d, identity(), 'live')
    expect(firstMissing(named, { accepted: true, identifying: false })).toBe('face')
    const ready = confirmAnchor(named, square())
    expect(firstMissing(ready, { accepted: true, identifying: false })).toBe(null)
    expect(firstMissing(setName(ready, '  '), { accepted: true, identifying: false })).toBe('name')
  })

  it('builds schema-valid product and creature with the confirmed anchor and blob refs', () => {
    let d = applyIdentity(base(), identity(), 'live')
    d = editField(d, 'category', 'hot sauce')
    d = confirmAnchor(d, square())
    const p = buildProduct(d, { id: 'product_1', now: '2026-01-01T00:00:00.000Z', cutout: { kind: 'blob', blobId: 'b1' }, size: { w: 300, h: 600 }, isDemo: false })
    expect(Product.parse(p)).toBeTruthy()
    expect(p.identity.category).toBe('hot sauce')
    expect(p.faceAnchor).toEqual(d.anchor)
    expect(p.identity.faceAnchor).toEqual(d.anchor)
    expect(p.facts.every((f) => !f.verified)).toBe(true)
    expect(p.identity.colors).toEqual(['#cc2222', '#eeeeee'])
    const c = buildCreature(d, { id: 'creature_1', productId: p.id, now: p.createdAt, accent: '#cc2222', isDemo: true })
    expect(Creature.parse(c)).toBeTruthy()
    expect(c).toMatchObject({ isDemo: true, personalityCardId: 'dramatic-diva', isFusion: false, cursedVariant: false })
  })
})

describe('copy', () => {
  it('has no em dash and no undefined', () => {
    const strings: string[] = []
    const walk = (v: unknown): void => {
      if (typeof v === 'string') strings.push(v)
      else if (typeof v === 'function') strings.push(String((v as (...a: unknown[]) => unknown)(7, 'x')))
      else if (v && typeof v === 'object') Object.values(v).forEach(walk)
    }
    walk(copyModule.copy)
    walk(copyModule.originText)
    walk(copyModule.factSourceText)
    strings.push(copyModule.fallbackText('webgl_unavailable'), copyModule.spiritReasonText('http_500'))
    for (const s of strings) {
      expect(s).not.toContain('—')
      expect(s).not.toContain('undefined')
    }
  })
})
