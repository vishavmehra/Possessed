/**
 * The five reel formats as the Unleash deck shows them. Two are finished end to end (script, preview, MP4);
 * the rest stay visible but disabled with a reason until they pass their own flow test (flip `status`).
 * Seconds = offline target (shared/offline/script.ts TARGET_SECONDS) + the 2.6 s end card (engine/reel/timing.ts).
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
  disabledReason?: string
  /** token name for the canister tab (matches the engine's FORMAT_THEMES primary) */
  tone: 'blood' | 'violet' | 'ecto' | 'candy'
  mood: MusicMood
}

const NOT_YET = 'Not finished yet. Roast Battle and Product Confession are ready.'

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
    seconds: 20.6,
    creatures: { min: 1, max: 1 },
    status: 'planned',
    disabledReason: NOT_YET,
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
    seconds: 24.6,
    creatures: { min: 1, max: 2 },
    status: 'planned',
    disabledReason: 'Needs a fused creature. Stitch two specimens first.',
    tone: 'candy',
    mood: 'dramatic',
  },
]

export const cardFor = (f: ReelFormat): FormatCard => FORMAT_CARDS.find((c) => c.format === f) ?? FORMAT_CARDS[0]!

export const isReady = (f: ReelFormat | null | undefined): f is ReelFormat => !!f && cardFor(f).status === 'ready'

/**
 * Customer Q&A stays planned on its own (the offline template would invent a shopper question). It opens for one
 * session when a Whisper-to-Fix brief brings a real, vetted question (reelOps.qaUnlocked).
 */
export const isOpen = (f: ReelFormat | null | undefined, o: { qa: boolean }): f is ReelFormat => !!f && (cardFor(f).status === 'ready' || (f === 'customer_qa' && o.qa))

export const DEFAULT_FORMAT: ReelFormat = 'roast_battle'
