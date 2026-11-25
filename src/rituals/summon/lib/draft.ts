/**
 * The specimen draft: what the user is about to save. Pure (no DOM), unit-tested in draft.test.ts.
 * Rules (docs/_screens/summon.md AC16-24):
 * - every field carries an origin; a user edit wins forever (origin 'yours'), later spirit answers never overwrite it
 * - the brand is a guess until the user ticks "This is the brand"
 * - every ingested fact is verified:false; only an explicit per-fact confirmation sets verified:true
 * - the face anchor comes from the mask, must sit on the product, and must be confirmed before saving
 */
import { Creature, Product, ProductIdentity, type FaceAnchor, type ImageRef, type PersonalityId, type ProductFact } from '@shared/schemas'
import { buildVoiceConfig, defaultPersonalityForCategory, findClaimTerms, getPersonality } from '@shared/personalities'

export type Origin = 'measured' | 'guess' | 'offline' | 'yours'
export type SpiritMode = 'live' | 'cache' | 'offline'

export const FIELD_KEYS = ['productName', 'category', 'brand', 'material', 'likelyUse', 'targetBuyer'] as const
export type FieldKey = (typeof FIELD_KEYS)[number]
export const FIELD_MAX: Record<FieldKey, number> = { productName: 80, category: 60, brand: 80, material: 60, likelyUse: 200, targetBuyer: 200 }

export interface DraftField {
  value: string
  /** null = nothing known yet */
  origin: Origin | null
}

export interface DraftFact extends ProductFact {
  id: string
  /** model fact that contains a claim word (health, safety, price…): the user must look at it */
  needsConfirm: boolean
}

export interface Draft {
  fields: Record<FieldKey, DraftField>
  brandConfirmed: boolean
  visualDescription: string
  confidence: number
  /** measured from the cutout pixels */
  colors: string[]
  facts: DraftFact[]
  anchor: FaceAnchor
  anchorStatus: 'suggested' | 'adjusted' | 'confirmed'
  personalityId: PersonalityId
  personalityOrigin: 'spirit' | 'category' | 'yours'
  name: string
  nameEdited: boolean
  keepOriginal: boolean
  spirit: { mode: SpiritMode; fallbackReason?: string; manual: boolean } | null
}

export const MAX_FACTS = 30
export const FACT_KEY_MAX = 80
export const FACT_VALUE_MAX = 400

const emptyField = (): DraftField => ({ value: '', origin: null })
let factSeq = 0
const factId = () => `fact_${++factSeq}`

export function createDraft(measured: { colors: string[]; faceAnchor: FaceAnchor }): Draft {
  return {
    fields: Object.fromEntries(FIELD_KEYS.map((k) => [k, emptyField()])) as Record<FieldKey, DraftField>,
    brandConfirmed: false,
    visualDescription: '',
    confidence: 0,
    colors: measured.colors.slice(0, 6),
    facts: [],
    anchor: { ...measured.faceAnchor },
    anchorStatus: 'suggested',
    personalityId: defaultPersonalityForCategory(''),
    personalityOrigin: 'category',
    name: '',
    nameEdited: false,
    keepOriginal: true,
    spirit: null,
  }
}

const cap = (s: string | undefined, n: number) => (s ?? '').trim().slice(0, n)
export const capitalise = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1) : s)

/** Default creature name: the product name, else the capitalised category (a documented product decision). */
function defaultName(d: Draft): string {
  return cap(d.fields.productName.value || capitalise(d.fields.category.value), 60)
}

/** Fill the draft from a spirit answer. Fields the user already edited keep their value. Facts are re-ingested. */
export function applyIdentity(d: Draft, id: ProductIdentity, mode: SpiritMode, fallbackReason?: string, manual = false): Draft {
  const origin: Origin = mode === 'offline' ? 'offline' : 'guess'
  const incoming: Record<FieldKey, string | undefined> = {
    productName: id.productName,
    category: id.category,
    brand: id.brandGuess,
    material: id.material,
    likelyUse: id.likelyUse,
    targetBuyer: id.targetBuyer,
  }
  const fields = { ...d.fields }
  for (const k of FIELD_KEYS) {
    if (fields[k].origin === 'yours') continue
    const v = cap(incoming[k], FIELD_MAX[k])
    fields[k] = v ? { value: v, origin } : emptyField()
  }
  // user-typed and confirmed facts survive a new answer; model facts are replaced
  const kept = d.facts.filter((f) => f.source === 'user_provided' || f.verified)
  const facts = [...kept, ...ingestFacts(id.productFacts)].slice(0, MAX_FACTS)
  let next: Draft = {
    ...d,
    fields,
    brandConfirmed: fields.brand.origin === 'yours' ? d.brandConfirmed : false,
    visualDescription: cap(id.visualDescription, 500),
    confidence: id.confidence,
    facts,
    spirit: { mode, fallbackReason, manual },
  }
  if (d.personalityOrigin !== 'yours') {
    next =
      mode === 'offline'
        ? { ...next, personalityId: defaultPersonalityForCategory(fields.category.value), personalityOrigin: 'category' }
        : { ...next, personalityId: id.defaultPersonality, personalityOrigin: 'spirit' }
  }
  if (!d.nameEdited) next = { ...next, name: defaultName(next) }
  return next
}

export function editField(d: Draft, key: FieldKey, value: string): Draft {
  const v = value.slice(0, FIELD_MAX[key])
  let next: Draft = { ...d, fields: { ...d.fields, [key]: { value: v, origin: 'yours' } } }
  if (key === 'brand') next = { ...next, brandConfirmed: d.brandConfirmed && v.trim() !== '' }
  if (key === 'category' && d.personalityOrigin !== 'yours') {
    next = { ...next, personalityId: defaultPersonalityForCategory(v), personalityOrigin: 'category' }
  }
  if (!d.nameEdited && (key === 'productName' || key === 'category')) next = { ...next, name: defaultName(next) }
  return next
}

export const setBrandConfirmed = (d: Draft, on: boolean): Draft => ({ ...d, brandConfirmed: on && d.fields.brand.value.trim() !== '' })
export const setName = (d: Draft, name: string): Draft => ({ ...d, name: name.slice(0, 60), nameEdited: true })
export const setPersonality = (d: Draft, id: PersonalityId): Draft => ({ ...d, personalityId: id, personalityOrigin: 'yours' })
export const setKeepOriginal = (d: Draft, keep: boolean): Draft => ({ ...d, keepOriginal: keep })

/* ───────────── facts ───────────── */

export function ingestFacts(facts: readonly ProductFact[]): DraftFact[] {
  return facts.slice(0, MAX_FACTS).map((f) => ({
    ...f,
    key: f.key.slice(0, FACT_KEY_MAX),
    value: f.value.slice(0, FACT_VALUE_MAX),
    verified: false,
    id: factId(),
    needsConfirm: f.source !== 'user_provided' && findClaimTerms(`${f.key} ${f.value}`).length > 0,
  }))
}

export function factError(key: string, value: string): 'key' | 'value' | null {
  if (key.trim().length > FACT_KEY_MAX) return 'key'
  if (value.trim().length > FACT_VALUE_MAX) return 'value'
  return null
}

export function addFact(d: Draft, key: string, value: string): Draft {
  const k = key.trim()
  const v = value.trim()
  if (!k || !v || d.facts.length >= MAX_FACTS || factError(k, v)) return d
  const fact: DraftFact = { id: factId(), key: k, value: v, source: 'user_provided', confidence: 1, verified: false, needsConfirm: false }
  return { ...d, facts: [...d.facts, fact] }
}

export function removeFact(d: Draft, id: string): Draft {
  return { ...d, facts: d.facts.filter((f) => f.id !== id) }
}

/** The only path to verified:true. Un-ticking takes it back. */
export function confirmFact(d: Draft, id: string, on: boolean): Draft {
  return { ...d, facts: d.facts.map((f) => (f.id === id ? { ...f, verified: on } : f)) }
}

/* ───────────── face anchor ───────────── */

export type InsideFn = (nx: number, ny: number) => boolean

export const faceSize = (a: FaceAnchor) => {
  const w = a.width ?? a.scale
  return { w, h: a.height ?? w * 0.8 }
}

/** On the product = centre inside AND at least 60 % of a 5x5 sample of the face ellipse inside the mask. */
export function faceOnProduct(a: FaceAnchor, inside: InsideFn): boolean {
  if (!inside(a.x, a.y)) return false
  const { w, h } = faceSize(a)
  let total = 0
  let hit = 0
  for (let i = -2; i <= 2; i++) {
    for (let j = -2; j <= 2; j++) {
      const u = i / 2
      const v = j / 2
      if (u * u + v * v > 1) continue
      total++
      if (inside(a.x + (u * w) / 2, a.y + (v * h) / 2)) hit++
    }
  }
  return hit / total >= 0.6
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v))

/** Move or resize the face. Off-product moves are refused (the draft is returned unchanged with refused:true). */
export function moveAnchor(d: Draft, patch: { x?: number; y?: number; scale?: number }, inside: InsideFn): { draft: Draft; refused: boolean } {
  const cur = d.anchor
  const { w, h } = faceSize(cur)
  const ratio = w > 0 ? h / w : 0.8
  const scale = patch.scale === undefined ? cur.scale : Math.min(0.9, Math.max(0.08, patch.scale))
  const next: FaceAnchor = {
    ...cur,
    x: clamp01(patch.x ?? cur.x),
    y: clamp01(patch.y ?? cur.y),
    scale,
    width: scale,
    height: Math.min(1, scale * ratio),
  }
  if (!faceOnProduct(next, inside)) return { draft: d, refused: true }
  return { draft: { ...d, anchor: next, anchorStatus: 'adjusted' }, refused: false }
}

export const confirmAnchor = (d: Draft, inside: InsideFn): Draft =>
  faceOnProduct(d.anchor, inside) ? { ...d, anchorStatus: 'confirmed' } : d

/** "Adjust face": back to editing; the position is kept, the confirmation is withdrawn. */
export const unconfirmAnchor = (d: Draft): Draft => (d.anchorStatus === 'confirmed' ? { ...d, anchorStatus: 'adjusted' } : d)

/** "Adjust face" from the awake preview (suggested or confirmed): open the editor at the same position. */
export const editAnchor = (d: Draft): Draft => (d.anchorStatus === 'adjusted' ? d : { ...d, anchorStatus: 'adjusted' })

/**
 * Hit test in cutout space against the working mask: cutout (nx, ny) -> working pixels via the padded crop box.
 * The box may start outside the photo (negative origin); points off the photo are outside.
 */
export function makeInside(mask: { data: ArrayLike<number>; width: number; height: number }, box: { x: number; y: number; w: number; h: number }): InsideFn {
  return (nx, ny) => {
    const px = Math.floor(box.x + nx * box.w)
    const py = Math.floor(box.y + ny * box.h)
    if (px < 0 || py < 0 || px >= mask.width || py >= mask.height) return false
    return mask.data[py * mask.width + px]! > 0
  }
}

/* ───────────── readiness ───────────── */

export type Missing = 'accept' | 'spirit' | 'category' | 'face' | 'name'

export function firstMissing(d: Draft | null, opts: { accepted: boolean; identifying: boolean }): Missing | null {
  if (!d || !opts.accepted) return 'accept'
  if (opts.identifying) return 'spirit'
  if (!d.fields.category.value.trim()) return 'category'
  if (d.anchorStatus !== 'confirmed') return 'face'
  if (!d.name.trim()) return 'name'
  return null
}

/* ───────────── builders (parsed with the shared schemas) ───────────── */

export function toIdentity(d: Draft): ProductIdentity {
  const f = d.fields
  const opt = (s: string) => s.trim() || undefined
  return ProductIdentity.parse({
    category: f.category.value.trim(),
    brandGuess: opt(f.brand.value),
    productName: opt(f.productName.value),
    colors: d.colors.length ? d.colors : ['#808080'],
    material: opt(f.material.value),
    likelyUse: f.likelyUse.value.trim() || 'Not stated yet.',
    targetBuyer: opt(f.targetBuyer.value),
    visualDescription: d.visualDescription.trim() || `A ${f.category.value.trim()} photographed and isolated in Summon.`,
    productFacts: toFacts(d),
    confidence: d.confidence,
    faceAnchor: d.anchor,
    defaultPersonality: d.personalityId,
  })
}

/** Facts as stored. A ticked brand becomes a user fact (the only way a brand stops being a guess). */
export function toFacts(d: Draft): ProductFact[] {
  const facts: ProductFact[] = d.facts.map(({ key, value, source, confidence, verified }) => ({ key, value, source, confidence, verified }))
  const brand = d.fields.brand.value.trim()
  if (d.brandConfirmed && brand && facts.length < MAX_FACTS) facts.push({ key: 'Brand', value: brand, source: 'user_provided', confidence: 1, verified: true })
  return facts
}

export interface ProductRefs {
  id: string
  now: string
  cutout: ImageRef
  mask?: ImageRef
  original?: ImageRef
  size: { w: number; h: number }
  isDemo: boolean
}

export function buildProduct(d: Draft, r: ProductRefs): Product {
  const identity = toIdentity(d)
  return Product.parse({
    id: r.id,
    name: cap(d.fields.productName.value || capitalise(identity.category), 80),
    category: identity.category,
    original: r.original,
    cutout: r.cutout,
    mask: r.mask,
    cutoutSize: { w: Math.round(r.size.w), h: Math.round(r.size.h) },
    identity,
    facts: identity.productFacts,
    faceAnchor: d.anchor,
    isDemo: r.isDemo,
    createdAt: r.now,
    updatedAt: r.now,
  })
}

/** Same recipe as src/data/demoCrypt.ts toCreature, so summoned and demo creatures behave alike. */
export function buildCreature(d: Draft, r: { id: string; productId: string; now: string; accent: string; isDemo: boolean }): Creature {
  const preset = getPersonality(d.personalityId)
  return Creature.parse({
    id: r.id,
    productId: r.productId,
    name: d.name.trim().slice(0, 60),
    personalityCardId: d.personalityId,
    catchphrase: preset.catchphrases.en[0],
    sliders: { ...preset.sliders },
    voiceConfig: buildVoiceConfig(preset, preset.sliders, 'en', 'kokoro'),
    appearance: { eyeStyle: preset.animation.eyeStyle, mouthStyle: preset.animation.mouthStyle, accessories: [], accent: r.accent },
    isFusion: false,
    parentCreatureIds: [],
    cursedVariant: false,
    isDemo: r.isDemo,
    createdAt: r.now,
    updatedAt: r.now,
  })
}
