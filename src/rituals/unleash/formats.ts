/**
 * The five reel formats as the Unleash deck shows them. Four are finished end to end (script, preview, MP4); Customer
 * Q&A opens only from a Whispers brief (it needs a real shopper question). A finished format can still be closed for
 * the creature at hand: Fusion Birth is the story of a Stitch, so it needs a fused creature.
 * Seconds = offline target (shared/offline/script.ts TARGET_SECONDS) + the 2.6 s end card (engine/reel/timing.ts);
 * formats.test.ts keeps the two in step.
 */
import type { ReelFormat } from '@shared/schemas'
import type { MusicMood } from '@/engine/audio'

export interface FormatCard {
  format: ReelFormat
  label: string
  blurb: string
  example: string
  seconds: number
  creatures: { min: number; max: number }
  status: 'ready' | 'planned'
  /** a ready format that also needs something of the creature: 'fusion' = it must be a Stitch result (isFusion) */
  needs?: 'fusion'
  /** why the card is closed (planned, or missing what it needs) */
  disabledReason?: string
  /** token name for the canister tab (matches the engine's FORMAT_THEMES primary) */
  tone: 'blood' | 'violet' | 'ecto' | 'candy'
  mood: MusicMood
}

export const FORMAT_CARDS: readonly FormatCard[] = [
  {
    format: 'roast_battle',
    label: 'Roast Battle',
    blurb: 'Two products trade insults. Bring a rival or roast the whole shelf.',
    example: 'Who is the most roastable thing on this shelf?',
    seconds: 22.6,
    creatures: { min: 1, max: 2 },
    status: 'ready',
    tone: 'blood',
    mood: 'hype',
  },
  {
    format: 'product_confession',
    label: 'Product Confession',
    blurb: 'Your creature whispers what it has been hiding.',
    example: 'I have been hiding something from you for a very long time.',
    seconds: 22.6,
    creatures: { min: 1, max: 1 },
    status: 'ready',
    tone: 'violet',
    mood: 'cozy',
  },
  {
    format: 'launch_teaser',
    label: 'Launch Teaser',
    blurb: 'A short reveal that builds to the pack.',
    example: 'Something new just woke up on the shelf.',
    seconds: 22.6,
    creatures: { min: 1, max: 1 },
    status: 'ready',
    tone: 'ecto',
    mood: 'dramatic',
  },
  {
    format: 'customer_qa',
    label: 'Customer Q&A',
    blurb: 'The product answers a real shopper question.',
    example: 'A shopper asked what you are for. Here is the honest answer.',
    seconds: 26.6,
    creatures: { min: 1, max: 1 },
    status: 'planned',
    disabledReason: 'Opens from Whispers. Draft the fix on a shopper question gap, then make the Q&A reel.',
    tone: 'ecto',
    mood: 'spooky-fun',
  },
  {
    format: 'fusion_birth',
    label: 'Fusion Birth',
    blurb: 'Two specimens, one lightning strike, a new product.',
    example: 'Two products walked into a lab. Only one walked out.',
    seconds: 27.6,
    // the two parents and the newborn are found from the fused creature, so the deck asks for one creature
    creatures: { min: 1, max: 1 },
    status: 'ready',
    needs: 'fusion',
    disabledReason: 'Needs a fused creature. Stitch two specimens first.',
    tone: 'candy',
    mood: 'dramatic',
  },
]

export const cardFor = (f: ReelFormat): FormatCard => FORMAT_CARDS.find((c) => c.format === f) ?? FORMAT_CARDS[0]!

export const isReady = (f: ReelFormat | null | undefined): f is ReelFormat => !!f && cardFor(f).status === 'ready'

export interface OpenWhen {
  /** a Whisper-to-Fix brief with a vetted shopper question is in hand (reelOps.qaUnlocked) */
  qa: boolean
  /** the star creature is a Stitch result */
  fusion?: boolean
}

/**
 * Customer Q&A stays planned on its own (the offline template would invent a shopper question). It opens for one
 * session when a Whisper-to-Fix brief brings a real, vetted question (reelOps.qaUnlocked). Fusion Birth opens for a
 * fused creature only: without one there is no newborn to name and no parents to find.
 */
export const isOpen = (f: ReelFormat | null | undefined, o: OpenWhen): f is ReelFormat => {
  if (!f) return false
  const c = cardFor(f)
  if (c.status === 'ready') return c.needs !== 'fusion' || o.fusion === true
  return f === 'customer_qa' && o.qa
}

export const DEFAULT_FORMAT: ReelFormat = 'roast_battle'

/** The format a creature opens on when the address names none: a Stitch result opens on its own birth. */
export const defaultFormatFor = (c: { isFusion: boolean }): ReelFormat => (c.isFusion ? 'fusion_birth' : DEFAULT_FORMAT)

