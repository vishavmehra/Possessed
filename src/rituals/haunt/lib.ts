/**
 * Haunt: pure helpers (no DOM, no Dexie) so they run under vitest in node.
 * Shopper links, grounded facts, the ask request, the anonymous whisper record, AR copy, placement coverage, consent.
 */
import type { AskRequest, BrandProfile, Creature, Language, Product, ProductFact, Whisper } from '@shared/schemas'
import { sanitizeUserInput } from '@shared/guardrails'
import { classifyText, scrubForStorage } from '@shared/whispers'
import { fitScale, resolvePlacement, type FitOptions } from '@/engine/ar/placement'
import type { ArHint, ArPlacement, ArSessionState } from '@/engine/ar/types'
import type { ArModeDecision } from '@/engine/ar/fallback'
import type { LabelSizeId } from '@/engine/ar/labelKit'

/* ───────────── public address for the printed QR ───────────── */

/** device = only this computer (localhost), network = same Wi-Fi only (private IP / .local), public = anywhere */
export type OriginScope = 'device' | 'network' | 'public'

export function originScope(origin: string): OriginScope {
  let host: string
  try {
    host = new URL(origin).hostname.toLowerCase()
  } catch {
    return 'device'
  }
  if (host === 'localhost' || host.endsWith('.localhost') || host === '[::1]' || host === '0.0.0.0' || /^127\./.test(host)) return 'device'
  if (/^10\./.test(host) || /^192\.168\./.test(host) || /^169\.254\./.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host) || host.endsWith('.local')) {
    return 'network'
  }
  return 'public'
}

/** Validates a typed public address. Requires an explicit http(s) scheme so "nonsense" is rejected, not guessed. */
export function normalizeOrigin(input: string): { ok: true; origin: string } | { ok: false; error: string } {
  const raw = input.trim()
  const bad = { ok: false as const, error: 'Use a full address such as https://shop.example.com.' }
  if (!/^https?:\/\//i.test(raw)) return bad
  try {
    const u = new URL(raw)
    if (!u.hostname || (u.protocol !== 'https:' && u.protocol !== 'http:')) return bad
    return { ok: true, origin: u.origin }
  } catch {
    return bad
  }
}

/* ───────────── facts the creature may answer from ───────────── */

/** product.facts plus identity.productFacts, de-duplicated by key (case-insensitive). A verified fact beats an unverified one. */
export function groundedFacts(product: Pick<Product, 'facts' | 'identity'>): ProductFact[] {
  const byKey = new Map<string, ProductFact>()
  for (const f of [...product.facts, ...product.identity.productFacts]) {
    const k = f.key.trim().toLowerCase()
    const cur = byKey.get(k)
    if (!cur || (!cur.verified && f.verified)) byKey.set(k, f)
  }
  return [...byKey.values()]
}

export const MAX_QUESTION_CHARS = 500

/** One shopper question -> the Spirit Router request. The question is sanitised (prompt-injection markers neutralised). */
export function buildAskRequest(o: {
  product: Product
  creature: Pick<Creature, 'name' | 'personalityCardId'>
  question: string
  language: Language
  brand?: BrandProfile | null
}): { req: AskRequest; flags: string[] } {
  const s = sanitizeUserInput(o.question)
  const req: AskRequest = {
    productId: o.product.id,
    question: s.text.slice(0, MAX_QUESTION_CHARS),
    creature: { name: o.creature.name, personality: o.creature.personalityCardId, language: o.language },
    identity: { ...o.product.identity, productFacts: groundedFacts(o.product).slice(0, 30) },
    ...(o.brand ? { brand: o.brand } : {}),
  }
  return { req, flags: s.flags }
}

/** The ONLY shape a shopper question is stored in: scrubbed text, no name, account, device id, IP or audio. Null when nothing is left. */
export function buildWhisper(o: { id: string; productId: string; question: string; answer: string; language: Language; createdAt: string }): Whisper | null {
  const question = scrubForStorage(o.question).text
  if (!question) return null
  const answer = scrubForStorage(o.answer, 600).text
  const topicId = classifyText(question).topicId
  return {
    id: o.id,
    productId: o.productId,
    question,
    ...(answer ? { answer } : {}),
    language: o.language,
    ...(topicId ? { topicId } : {}),
    isDemo: false,
    createdAt: o.createdAt,
  }
}

/** "Ask about" chips: real fact keys only, verified first. */
export function askChips(facts: ProductFact[], max = 5): Array<{ label: string; question: string }> {
  return [...facts]
    .sort((a, b) => Number(b.verified) - Number(a.verified))
    .slice(0, max)
    .map((f) => ({ label: f.key, question: `What does the label say about ${f.key.toLowerCase()}?` }))
}

/* ───────────── AR copy ───────────── */

export const LOST_COPY = 'Creature tracking lost. Move the camera toward the packaging.'
export const NOT_FOUND_COPY = "Can't find the package yet. Move closer, fill the frame with the label and avoid glare."
export const SEARCH_COPY = 'Point the camera at the product label and hold steady.'

export type HudTone = 'neutral' | 'violet' | 'ecto' | 'candy' | 'blood'

export function trackingCopy(state: ArSessionState, hint: ArHint | null, name: string): { text: string; tone: HudTone } {
  switch (state) {
    case 'requesting-camera':
      return { text: 'Waiting for the camera. Tap Allow when your browser asks.', tone: 'violet' }
    case 'loading-engine':
      return { text: 'Loading the tracker.', tone: 'violet' }
    case 'warming-up':
      return { text: 'Warming up the GPU.', tone: 'violet' }
    case 'searching':
      return hint === 'not-recognised' ? { text: NOT_FOUND_COPY, tone: 'candy' } : { text: SEARCH_COPY, tone: 'violet' }
    case 'tracking':
      return { text: `Locked on. ${name} is on the package.`, tone: 'ecto' }
    case 'lost':
      return { text: LOST_COPY, tone: 'candy' }
    case 'error':
      return { text: 'The tracker stopped.', tone: 'blood' }
    case 'passthrough':
      return { text: overlayCopy(name), tone: 'candy' }
    default:
      return { text: 'Camera off.', tone: 'neutral' }
  }
}

/** The untracked camera overlay must say so in words (AR.md 1.1): the creature floats, it is not on the package. */
export const NOT_TRACKING_LABEL = 'NOT tracking'
export function overlayCopy(name: string): string {
  return `NOT tracking. ${name} is floating over your camera, not attached to the package.`
}

/** Shopper copy for a non-AR decision. Reasons whose engine copy says "shown over the camera" are rewritten here; the
 * screen only calls this for `product-page` decisions (a `camera-overlay` decision opens the NOT tracking overlay). */
export function modeCopy(decision: Pick<ArModeDecision, 'reason' | 'message'>, name: string): string {
  if (decision.reason === 'engine-failed' || decision.reason === 'no-workers' || decision.reason === 'no-tracking-target') {
    return `Tracking is not available on this device, so ${name} is talking from the product page instead.`
  }
  return decision.message
}

/* ───────────── placement ───────────── */

export const MAX_LABEL_COVERAGE = 0.45

/**
 * Fraction of the tracked label hidden by the creature, seen head-on (orthographic approximation).
 * Units are target widths; the target is 1 wide and 1/targetAspect tall, centred on the origin.
 */
export function placementCoverage(p: ArPlacement, creatureAspect: number, targetAspect: number): number {
  const ca = creatureAspect > 0 ? creatureAspect : 1
  const th = 1 / (targetAspect > 0 ? targetAspect : 1)
  const w = p.scale
  const h = p.scale / ca
  const bottom = p.offsetY - h / 2
  const top = bottom + h * Math.cos((p.tiltDeg * Math.PI) / 180)
  const ix = Math.max(0, Math.min(p.offsetX + w / 2, 0.5) - Math.max(p.offsetX - w / 2, -0.5))
  const iy = Math.max(0, Math.min(top, th / 2) - Math.max(bottom, -th / 2))
  return (ix * iy) / th
}

/**
 * Fit passed to the AR session (`fit`) while the placement is the default. The engine's `fit: true` lets a creature
 * stand 1.15 label heights tall, which hides most of the label; 0.6 label heights at the default 40 degree tilt keeps
 * coverage under MAX_LABEL_COVERAGE (0.9 x 0.6 x cos 40 = 0.41). hauntDefaultPlacement uses the same numbers, so the
 * engine's fit (measured on the real tracked target) and the preview agree.
 */
export const HAUNT_FIT: FitOptions = { widthFactor: 0.9, heightFactor: 0.6 }
const HAUNT_TILT_DEG = 40

/** Pop-up creature standing up from the bottom edge of the label, fitted with HAUNT_FIT. */
export function hauntDefaultPlacement(creatureAspect: number, targetAspect: number): ArPlacement {
  const ca = creatureAspect > 0 ? creatureAspect : 1
  const th = 1 / (targetAspect > 0 ? targetAspect : 1)
  const tiltDeg = HAUNT_TILT_DEG
  const scale = fitScale(ca, targetAspect > 0 ? targetAspect : 1, HAUNT_FIT)
  const h = scale / ca
  const bottom = -th / 2 + 0.04 * th
  return resolvePlacement({ scale, offsetX: 0, offsetY: bottom + h / 2, lift: 0.02, tiltDeg })
}

/* ───────────── consent (per device, survives reloads) ───────────── */

export type Consent = 'share' | 'private' | 'unset'
const CONSENT_KEY = 'possessed.haunt.consent'

export function readConsent(): Consent {
  try {
    const v = localStorage.getItem(CONSENT_KEY)
    return v === 'share' || v === 'private' ? v : 'unset'
  } catch {
    return 'unset'
  }
}

export function writeConsent(c: Exclude<Consent, 'unset'>): void {
  try {
    localStorage.setItem(CONSENT_KEY, c)
  } catch {
    /* private mode: the choice lasts for this page only */
  }
}

/* ───────────── settings keys (db.settings) ───────────── */

export const SETTINGS = {
  publicOrigin: 'haunt.publicOrigin',
  placement: (creatureId: string) => `haunt.placement.${creatureId}`,
  target: (productId: string) => `haunt.target.${productId}`,
  /** the Haunted Label Kit baked on this device for the product (feature 92) */
  label: (productId: string) => `haunt.label.${productId}`,
} as const

/* ───────────── Haunted Label Kit (feature 92) ───────────── */

/** Hero demo props with a pre-baked kit in public/assets/labels (see docs/_handoff/feature-92-haunted-label-kit.md). */
export const PREBAKED_LABEL_SLUGS = ['sauce-boss', 'zap-can', 'grandpa-mug'] as const
const DEMO_CREATURE_PREFIX = 'demo_creature_'

export interface PrebakedLabel {
  slug: string
  size: LabelSizeId
  /** same-origin paths, served by the app */
  png: string
  mind: string
}

/** The pre-baked kit for a hero demo creature, or null (no kit ships for it). */
export function prebakedLabel(creatureId: string, size: LabelSizeId): PrebakedLabel | null {
  if (!creatureId.startsWith(DEMO_CREATURE_PREFIX)) return null
  const slug = creatureId.slice(DEMO_CREATURE_PREFIX.length)
  if (!(PREBAKED_LABEL_SLUGS as readonly string[]).includes(slug)) return null
  const base = `/assets/labels/${slug}-label-${size}`
  return { slug, size, png: `${base}.png`, mind: `${base}.mind` }
}

/* ───────────── Fact Receipts (feature 93) ───────────── */

/**
 * "logged" may only be claimed once the brand actually received the whisper ('shared'). A whisper saved only on this
 * device ('local', the brand inbox was offline) is not logged with anyone, so the receipt must not say it was.
 */
export const questionLogged = (whisper: string | undefined): boolean => whisper === 'shared'

/** One line for a collapsed receipt: how many label facts backed the answer and where the answer came from. */
export function receiptSummary(r: { facts: readonly unknown[]; blocked: boolean; rewritten: boolean; mode: 'live' | 'cache' | 'offline' }): string {
  const n = r.facts.length
  const facts = r.blocked ? 'Line blocked by the brand-safety filter' : n === 0 ? 'No label fact' : `${n} label ${n === 1 ? 'fact' : 'facts'}`
  const mode = r.mode === 'live' ? 'Live spirit' : r.mode === 'cache' ? 'Cached spirit answer' : 'Offline spirit'
  return `${facts}. ${!r.blocked && r.rewritten ? 'Rewritten. ' : ''}${mode}.`
}

/* ───────────── haptics (feature 111) ───────────── */

export type HapticMeaning = 'wake' | 'lock'

/**
 * Vibration pattern for a creature event, or null for silence. Muted means no buzz at all (sound and haptics are one
 * "quiet" switch). Reduced motion keeps the activation cue but shortens it to one soft pulse.
 * wake = a two-beat heartbeat (the creature wakes); lock = one firm tap (the creature climbs onto the label).
 */
export function hapticPattern(meaning: HapticMeaning, o: { muted: boolean; reducedMotion: boolean }): number[] | null {
  if (o.muted) return null
  if (o.reducedMotion) return [15]
  return meaning === 'wake' ? [14, 90, 26] : [32]
}

/* ───────────── Hold It Up (feature 110) ───────────── */

/** What the shopper points the camera at. 'package' = the product photo target; the label sizes = a Haunted Label Kit. */
export type HoldUpSubject = 'package' | `label-${LabelSizeId}`

/** Default subject: a desktop webcam sees a held-up label (paper or phone screen) far more often than the real package. */
export function defaultHoldUpSubject(o: { desktopWebcam: boolean; labels: readonly LabelSizeId[] }): HoldUpSubject {
  if (!o.desktopWebcam || o.labels.length === 0) return 'package'
  return `label-${o.labels.includes('a6') ? 'a6' : o.labels[0]}`
}

export const LANG_LABEL: Record<Language, string> = { en: 'EN', hi: 'HI', hinglish: 'Hinglish' }
