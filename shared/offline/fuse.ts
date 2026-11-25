/**
 * Offline fuse: portmanteau name generator, templated concept from both parents, deterministic default
 * FusionCutPlan v1. Also exports `buildCutPlan` / `portmanteau` for the live path (the worker asks the model
 * only for a concept + a cut hint and builds the plan with the same deterministic code).
 *
 * Everything is a pure function of the request (seeded), so the same two parents always give the same child.
 */
import { getPersonality } from '../personalities'
import { FuseResponse as FuseResponseSchema } from '../schemas'
import type { FuseRequest, FuseResponse, FusionConcept, FusionCutPlan, NormPoint, PersonalityId } from '../schemas'
import { makeRng } from './rng'
import type { Rng } from './rng'
import { capitalize, fit } from './text'

/* ───────────────────────── portmanteau ───────────────────────── */

const GENERIC_WORDS = new Set([
  'bottle', 'can', 'packet', 'pack', 'box', 'the', 'of', 'and', 'for', 'with', 'new', 'old', 'big', 'small', 'mini', 'pro',
  'max', 'plus', 'original', 'classic', 'product', 'item', 'thing', 'object', 'everyday', 'canned', 'packaged',
])
const VOWELS = 'aeiou'
const isVowel = (c: string | undefined) => !!c && VOWELS.includes(c)

/** most "name-like" alphabetic word of a product label */
export function signatureWord(label: string): string {
  const words = (label.toLowerCase().match(/[a-z]{3,}/g) ?? []).filter((w) => !GENERIC_WORDS.has(w))
  if (words.length === 0) return (label.toLowerCase().match(/[a-z]{3,}/g) ?? ['thing'])[0] ?? 'thing'
  return words.reduce((a, b) => (b.length > a.length ? b : a))
}

function pronounceable(s: string): boolean {
  if (/(.)\1\1/.test(s)) return false
  if (/[^aeiou]{4,}/.test(s)) return false
  return /[aeiou]/.test(s)
}

/** Blend two words into one pronounceable name (e.g. ketchup + energy -> "Ketchergy"). Deterministic for a given rng. */
export function portmanteau(a: string, b: string, rng: Rng): string {
  const wa = a.toLowerCase().replace(/[^a-z]/g, '') || 'thing'
  const wb = b.toLowerCase().replace(/[^a-z]/g, '') || 'thing'
  let best = ''
  let bestScore = -Infinity
  for (let i = 2; i <= Math.min(6, wa.length - 1); i++) {
    for (let j = 1; j <= wb.length - 3; j++) {
      const suffix = wb.slice(j)
      if (suffix.length < 3 || suffix.length > 7) continue
      const name = wa.slice(0, i) + suffix
      if (name === wa || name === wb) continue
      if (name.length < 5 || name.length > 11 || !pronounceable(name)) continue
      // smooth join: one side of the seam is a vowel, the other a consonant
      const joinScore = isVowel(wa[i - 1]) !== isVowel(suffix[0]) ? 2 : 0
      const score = joinScore - Math.abs(name.length - 8) * 0.6 + (i >= 3 ? 0.5 : 0) + rng.next() * 0.9
      if (score > bestScore) {
        bestScore = score
        best = name
      }
    }
  }
  if (!best) best = wa.slice(0, 3) + wb.slice(-3)
  return capitalize(best)
}

/* ───────────────────────── personality blend ───────────────────────── */

const ADJECTIVE: Record<PersonalityId, string> = {
  'dramatic-diva': 'Dramatic',
  'sleepy-grandpa': 'Sleepy',
  'hype-monster': 'Hyper',
  'savage-critic': 'Savage',
  'gym-bro': 'Jacked',
  'royal-snob': 'Snooty',
  'bollywood-hero': 'Filmy',
  'conspiracy-uncle': 'Paranoid',
  'cosmic-oracle': 'Cosmic',
  'shy-ghost': 'Shy',
  'grumpy-pirate': 'Grumpy',
  'nervous-intern': 'Nervous',
}
const NOUN: Record<PersonalityId, string> = {
  'dramatic-diva': 'Diva',
  'sleepy-grandpa': 'Grandpa',
  'hype-monster': 'Monster',
  'savage-critic': 'Critic',
  'gym-bro': 'Bro',
  'royal-snob': 'Snob',
  'bollywood-hero': 'Hero',
  'conspiracy-uncle': 'Uncle',
  'cosmic-oracle': 'Oracle',
  'shy-ghost': 'Ghost',
  'grumpy-pirate': 'Pirate',
  'nervous-intern': 'Intern',
}
const TRAIT: Record<PersonalityId, string> = {
  'dramatic-diva': 'theatrical meltdowns',
  'sleepy-grandpa': 'slow, wise mumbling',
  'hype-monster': 'volume turned all the way up',
  'savage-critic': 'merciless one-liners',
  'gym-bro': 'relentless pep talks',
  'royal-snob': 'lofty disdain',
  'bollywood-hero': 'slow-motion heroics',
  'conspiracy-uncle': 'wild theories',
  'cosmic-oracle': 'cryptic prophecy',
  'shy-ghost': 'nervous whispers',
  'grumpy-pirate': 'salty grumbling',
  'nervous-intern': 'anxious apologies',
}

/* ───────────────────────── cut plan ───────────────────────── */

export interface CutHint {
  /** which half of the child body parent A provides */
  aRegion: 'top' | 'bottom' | 'left' | 'right'
  /** share of the body taken by parent A, 0.3..0.7 */
  proportionA: number
}

const OPPOSITE: Record<CutHint['aRegion'], string> = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' }
const round2 = (n: number) => Math.round(n * 100) / 100
const clamp01 = (n: number) => Math.min(1, Math.max(0, n))

/**
 * Deterministic FusionCutPlan v1: a wavy seam splitting the body in two halves. `proportion` is each parent's share of
 * the body, so proportionA + proportionB = 1. Both transforms are identity (the geometry agent composes the halves).
 */
export function buildCutPlan(hint: CutHint, seed: string): FusionCutPlan {
  const rng = makeRng('cutplan', seed)
  const pA = round2(Math.min(0.7, Math.max(0.3, hint.proportionA)))
  const vertical = hint.aRegion === 'left' || hint.aRegion === 'right'
  // seam position measured from the top/left edge: if A is bottom/right it occupies the far side
  const at = hint.aRegion === 'top' || hint.aRegion === 'left' ? pA : 1 - pA
  const amp = 0.015 + rng.next() * 0.025
  const phase = rng.next() * Math.PI * 2
  const waves = 1.5 + rng.next() * 1.5
  const steps = 12
  const seamPath: NormPoint[] = []
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    const wobble = Math.sin(phase + t * waves * Math.PI * 2) * amp
    const p = clamp01(at + wobble)
    seamPath.push(vertical ? { x: round2(p), y: round2(t) } : { x: round2(t), y: round2(p) })
  }
  const identity = { x: 0, y: 0, scale: 1, rotation: 0 }
  return {
    version: 1,
    sourceA: { region: hint.aRegion, proportion: pA, transform: { ...identity } },
    sourceB: { region: OPPOSITE[hint.aRegion], proportion: round2(1 - pA), transform: { ...identity } },
    seamPath,
  }
}

/** deterministic hint for a pair of parents */
export function defaultCutHint(seed: string): CutHint {
  const rng = makeRng('cuthint', seed)
  const regions: CutHint['aRegion'][] = ['top', 'bottom', 'left', 'right']
  return { aRegion: rng.pick(regions), proportionA: round2(0.4 + rng.next() * 0.2) }
}

/* ───────────────────────── concept ───────────────────────── */

const PRICE_BANDS = ['Budget-friendly (concept estimate)', 'Mid-range (concept estimate)', 'Premium (concept estimate)']

const stripEnd = (s: string) => s.trim().replace(/[.!?]+$/u, '')

export function fuseSeed(req: FuseRequest): string {
  return [req.a.name, req.a.personality, req.a.identity.category, req.a.identity.productName ?? '', req.b.name, req.b.personality, req.b.identity.category, req.b.identity.productName ?? ''].join('|')
}

export function offlineFuse(req: FuseRequest): FuseResponse {
  const seed = fuseSeed(req)
  const rng = makeRng('fuse', seed)
  const { a, b } = req
  const labelA = a.identity.productName ?? a.identity.category
  const labelB = b.identity.productName ?? b.identity.category
  const name = fit(portmanteau(signatureWord(labelA), signatureWord(labelB), rng), 60)
  const useA = stripEnd(a.identity.likelyUse)
  const useB = stripEnd(b.identity.likelyUse)
  const pA = getPersonality(a.personality)
  const pB = getPersonality(b.personality)
  const childPersona: PersonalityId = rng.chance(0.5) ? a.personality : b.personality
  const personalityName =
    a.personality === b.personality ? `Double ${NOUN[a.personality]}` : `${ADJECTIVE[a.personality]} ${NOUN[b.personality]}`
  const band = rng.pick(PRICE_BANDS)

  const concept: FusionConcept = {
    name,
    tagline: fit(`${a.identity.category} meets ${b.identity.category}. Nobody asked. Everybody will watch.`, 120),
    pitch: fit(`${name}: part ${a.identity.category}, part ${b.identity.category}, stitched shut on the operating table. It brings together ${useA.toLowerCase()} and ${useB.toLowerCase()}.`, 240),
    features: [
      fit(`${capitalize(a.identity.category)} side: ${useA}`, 160),
      fit(`${capitalize(b.identity.category)} side: ${useB}`, 160),
      fit(`A visible seam where ${a.name} and ${b.name} were sewn together`, 160),
    ],
    targetBuyer: fit(`${a.identity.targetBuyer ?? 'curious shoppers'} and ${b.identity.targetBuyer ?? 'collectors of the odd'}`, 200),
    priceBand: band,
    collaborationReason: fit(
      `${a.name} brings ${useA.toLowerCase()}; ${b.name} brings ${useB.toLowerCase()}. A concept only: it describes no real product, specification or price.`,
      400,
    ),
    personalityName: fit(personalityName, 60),
    personalityDescription: fit(
      `Opens like ${pA.name} with ${TRAIT[a.personality]} and closes like ${pB.name} with ${TRAIT[b.personality]}.`,
      300,
    ),
    personalityCardId: childPersona,
  }
  return FuseResponseSchema.parse({ concept, cutPlan: buildCutPlan(defaultCutHint(seed), seed) })
}
