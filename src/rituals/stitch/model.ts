/**
 * Stitch screen model: pure slot rules, step mapping, copy and the result view-model (no React, no DOM).
 * The pipeline itself lives in @/engine/fusion (runFusion + persistFusion); this file only decides what the
 * screen may do and what it says.
 */
import type { Creature, Product } from '@shared/schemas'
import type { FusionErrorCode, FusionProgress, FusionResult, FusionSpiritInfo } from '@/engine/fusion/runFusion'

/* ───────────── slots ───────────── */

export type SlotId = 'A' | 'B'
export type Slots = Record<SlotId, string | null>
export const EMPTY_SLOTS: Slots = { A: null, B: null }
export const otherSlot = (s: SlotId): SlotId => (s === 'A' ? 'B' : 'A')

export type SourceStatus = 'checking' | 'ready' | 'missing'
export type SpecimenKind = 'demo' | 'mine' | 'fused'

export interface Specimen {
  creature: Creature
  product: Product
  kind: SpecimenKind
}

export const kindOf = (c: Creature): SpecimenKind => (c.isFusion ? 'fused' : c.isDemo ? 'demo' : 'mine')

/** why a placement was refused (slots are left unchanged) */
export type Refusal = 'same' | 'missing' | 'unknown' | 'busy'

export interface PlaceCtx {
  productOf: (creatureId: string) => string | undefined
  status: (creatureId: string) => SourceStatus | undefined
  busy?: boolean
}

/** Put `id` on `slot` (replacing what was there). Same creature or same product on both slots is refused. */
export function placeInSlot(slots: Slots, slot: SlotId, id: string, ctx: PlaceCtx): { slots: Slots; refusal?: Refusal } {
  if (ctx.busy) return { slots, refusal: 'busy' }
  const productId = ctx.productOf(id)
  if (!productId) return { slots, refusal: 'unknown' }
  if (ctx.status(id) === 'missing') return { slots, refusal: 'missing' }
  const o = slots[otherSlot(slot)]
  if (o && (o === id || ctx.productOf(o) === productId)) return { slots, refusal: 'same' }
  if (slots[slot] === id) return { slots }
  return { slots: { ...slots, [slot]: id } }
}

/** A tap on a shelf row: first empty slot, else replace B (the newest choice). */
export const tapTarget = (s: Slots): SlotId => (!s.A ? 'A' : !s.B ? 'B' : 'B')
export const swapSlots = (s: Slots): Slots => ({ A: s.B, B: s.A })
export const clearSlot = (s: Slots, slot: SlotId): Slots => ({ ...s, [slot]: null })

/* ───────────── run phases ───────────── */

export const STEPS = [
  'Asking the spirit for a concept',
  'Drawing the cut',
  'Joining the halves',
  'Saving to the Crypt',
] as const

/** activeStep after a real FusionProgress event (never advanced by a timer) */
export function stepAfter(e: FusionProgress): number {
  switch (e.stage) {
    case 'concept':
    case 'cutPlan':
      return 1
    case 'validate':
      return 2
    case 'combine':
    case 'creature':
      return 2
  }
}

export type FailCode = Exclude<FusionErrorCode, 'cancelled'> | 'persist_failed'

export type Phase =
  | { kind: 'idle' }
  | { kind: 'fusing'; step: number }
  | { kind: 'revealed' }
  | { kind: 'failed'; code: FailCode; reasons: string[] }

/** the cinematic beats, in order (data-stitch-phase + announcements) */
export const BEATS = ['lever', 'power', 'clamp', 'converge', 'hold', 'strike', 'merge', 'sew', 'burst', 'wake'] as const
export type Beat = (typeof BEATS)[number]

/* ───────────── copy (no em or en dashes: copy.test) ───────────── */

export const COPY = {
  title: 'Operating Table',
  lede: 'Two souls in. One creature that should not exist.',
  empty: 'Bring two souls to the operating table.',
  emptyHint: 'Drag a creature from the shelf onto a slot, tap a row to place it, or open a slot to choose.',
  shelfEmpty: 'Two objects. One questionable experiment.',
  shelfEmptyHint: 'The shelf needs at least two creatures. Summon one, or open the Crypt.',
  cryptLoading: 'Opening the Crypt…',
  cryptError: 'The Crypt could not be opened.',
  tableLoading: 'Warming the operating table…',
  tableUnavailable: 'The 3D table is unavailable on this device. The fusion still works.',
  cta: 'Stitch them together',
  sealing: 'Sealing the specimen…',
  ctaBusy: 'Stitching…',
  needTwo: 'Choose two creatures first.',
  needOne: 'Choose a second creature.',
  same: 'A soul cannot be stitched to itself. Pick a different creature.',
  busy: 'The table is busy.',
  checking: 'Still reading the cutouts.',
  missingCutout: 'Cutout missing',
  unknown: 'That creature is not in the Crypt any more.',
  skip: 'Skip to the reveal',
  cancel: 'Cancel the experiment',
  cancelled: 'Experiment cancelled.',
  blendNote: 'Both souls will be blended. The spirit decides the cut.',
  fictional: 'Fictional proposal',
  priceLabel: 'Price band (generated, not a quote)',
  priceUnsafe: 'Tier not stated',
  offlineNote: 'Written by the offline spirit, not the AI. It follows the same brand-safety rules.',
  softened: 'Wording softened',
  planFallback: 'The cut plan failed validation, so the lab used a deterministic split. Your creature is still saved.',
  collage: 'Joined as a torn-paper collage.',
  fromDemo: 'From demo specimens',
  openStudio: 'Open in the Possession Studio',
  rename: 'Rename',
  another: 'Stitch another pair',
  reel: 'Create a reel',
  codex: 'Open the Codex',
  dataSafe: 'Both source creatures are untouched.',
  retry: 'Try again',
  englishOnly: 'Concept text is written in English.',
} as const

export const missingFor = (slot: SlotId) => `Slot ${slot} is missing its cutout.`
export const placedLine = (name: string, slot: SlotId) => `${name} placed in slot ${slot}.`
export const pairLine = (a: string, b: string) => `${a} placed in slot A and ${b} in slot B.`
export const savedLine = (name: string) => `Saved to the Crypt: ${name}`

export const BEAT_LINES: Record<Beat, string> = {
  lever: 'The lever is pulled.',
  power: 'The table powers up.',
  clamp: 'Clamps engaged.',
  converge: 'The two souls are drawn together.',
  hold: 'The spirit is working on the concept.',
  strike: 'Lightning strikes.',
  merge: 'The halves are meeting.',
  sew: 'The seam is being stitched.',
  burst: 'The seam is shut.',
  wake: 'The creature is waking.',
}
export const wokeLine = (name: string) => `${name} has woken. Fictional proposal ready.`

export function failureCopy(code: FailCode): { title: string; whatFailed: string } {
  switch (code) {
    case 'concept_failed':
      return { title: 'The spirit lost the thread.', whatFailed: 'No concept came back.' }
    case 'compose_failed':
    case 'invalid_result':
      return { title: 'The stitch failed.', whatFailed: 'The halves would not join.' }
    case 'missing_asset':
    case 'mismatch':
      return { title: 'A specimen file is missing.', whatFailed: 'One of the cutouts could not be read.' }
    case 'same_creature':
      return { title: 'A soul cannot be stitched to itself.', whatFailed: 'Pick a different creature.' }
    case 'persist_failed':
      return { title: 'The fusion could not be saved.', whatFailed: 'Nothing from this attempt was saved.' }
  }
}

/* ───────────── result view-model ───────────── */

const PRICE_UNSAFE = /[0-9$€£¥₹]|\b(rs|inr|usd|eur|gbp|dollars?|rupees?|euros?|pounds?)\b/i
/** a generated price band is only ever a tier label, never a number or a currency */
export const safePriceBand = (band: string) => (PRICE_UNSAFE.test(band) ? COPY.priceUnsafe : band)

export function spiritBadge(s: FusionSpiritInfo): { label: string; tone: 'violet' | 'bone' | 'candy'; note?: string } {
  if (s.mode === 'live') return { label: 'Live spirit', tone: 'violet' }
  if (s.mode === 'cache') return { label: 'Cached spirit', tone: 'bone' }
  return { label: 'Offline spirit', tone: 'candy', note: COPY.offlineNote }
}

export interface ResultView {
  name: string
  tagline: string
  pitch: string
  features: string[]
  targetBuyer: string
  priceBand: string
  collaboration: string
  soulName: string
  soulDescription: string
  lean: string
  parents: [string, string]
  fromDemo: boolean
  spirit: ReturnType<typeof spiritBadge>
  softened: string[] | null
  planNote: string | null
}

export function resultView(r: FusionResult, a: Specimen, b: Specimen): ResultView {
  const c = r.concept
  const g = r.spirit.guardrail
  return {
    name: r.creature.name,
    tagline: c.tagline,
    pitch: c.pitch,
    features: c.features.slice(0, 3),
    targetBuyer: c.targetBuyer,
    priceBand: safePriceBand(c.priceBand),
    collaboration: c.collaborationReason,
    soulName: c.personalityName,
    soulDescription: c.personalityDescription,
    lean: `Leans toward ${r.blend.dominant === 'a' ? a.creature.name : b.creature.name}`,
    parents: [a.creature.name, b.creature.name],
    fromDemo: a.creature.isDemo || b.creature.isDemo,
    spirit: spiritBadge(r.spirit),
    softened: g && (g.blocked || g.reasons.length) ? g.reasons : null,
    planNote: r.fallback.used ? (r.style === 'collage' ? `${COPY.planFallback} ${COPY.collage}` : COPY.planFallback) : null,
  }
}

export const hasDash = (s: string) => /[–—]/.test(s)
