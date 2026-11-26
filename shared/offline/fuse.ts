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

/**
 * Fragments a generated name must never contain. A blend of two innocent words ("Wisp"/"Nightlight", "molasses") can
 * land on one, and a shelf label must not read as an insult. Matching is on the lower-cased candidate.
 */
export const CRUDE_FRAGMENTS: readonly string[] = [
  'ass', 'nig', 'dick', 'uck', 'shit', 'fuk', 'cum', 'tit', 'porn', 'sex', 'rape', 'anus', 'cunt', 'twat', 'slut', 'whor',
  'piss', 'fag', 'coon', 'kike', 'spic', 'paki', 'nazi', 'dyke', 'tard',
]
export const isCrude = (name: string): boolean => {
  const n = name.toLowerCase()
  return CRUDE_FRAGMENTS.some((f) => n.includes(f))
}

/** last resort when no clean blend survives (both parent words hold a crude fragment): neutral heads + "ling", else a safe constant */
function safeFallbackName(wa: string, wb: string): string {
  const tries = [wa.slice(0, 5) + 'ling', wb.slice(0, 5) + 'ling', wa.slice(0, 4) + 'ling', wb.slice(0, 4) + 'ling', wa.slice(0, 3) + wb.slice(-3), wa.slice(0, 2) + wb.slice(-4)]
  return tries.find((t) => t.length >= 5 && !isCrude(t)) ?? 'hexling'
}

function pronounceable(s: string): boolean {
  if (/(.)\1\1/.test(s)) return false
  if (/[^aeiou]{4,}/.test(s)) return false
  return /[aeiou]/.test(s)
}

/** one directional blend: head of `wa` + tail of `wb`. Returns '' when no clean, pronounceable candidate exists. */
function blend(wa: string, wb: string, rng: Rng): string {
  let best = ''
  let bestScore = -Infinity
  for (let i = 2; i <= Math.min(6, wa.length - 1); i++) {
    for (let j = 1; j <= wb.length - 3; j++) {
      const suffix = wb.slice(j)
      if (suffix.length < 3 || suffix.length > 7) continue
      const name = wa.slice(0, i) + suffix
      if (name === wa || name === wb) continue
      if (name.length < 5 || name.length > 11 || !pronounceable(name) || /[^aeiouy]{3}$/.test(name)) continue
      // smooth join: one side of the seam is a vowel, the other a consonant
      const joinScore = isVowel(wa[i - 1]) !== isVowel(suffix[0]) ? 2 : 0
      const score = joinScore - Math.abs(name.length - 8) * 0.6 + (i >= 3 ? 0.5 : 0) + rng.next() * 0.9
      // the draw above always happens, so the names of every other pair stay the same; only crude blends are skipped
      if (score > bestScore && !isCrude(name)) {
        bestScore = score
        best = name
      }
    }
  }
  return best
}

/**
 * Blend two words into one pronounceable name (e.g. ketchup + energy -> "Ketchergy"). Deterministic for a given rng.
 * A parent word that itself holds a crude fragment ("molasses", "stuck") is never used for the tail: the blend is
 * turned around (head of b + tail of a) instead, and only then do the plain head + tail fallbacks apply.
 */
export function portmanteau(a: string, b: string, rng: Rng): string {
  const wa = a.toLowerCase().replace(/[^a-z]/g, '') || 'thing'
  const wb = b.toLowerCase().replace(/[^a-z]/g, '') || 'thing'
  const best = (isCrude(wb) ? '' : blend(wa, wb, rng)) || (isCrude(wa) ? '' : blend(wb, wa, rng)) || safeFallbackName(wa, wb)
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

/** Lower-case the first letter of a sentence fragment so it can sit mid-sentence; leaves acronyms and proper-looking words alone. */
const lowerFirst = (s: string) => (/^[A-Z](?![A-Z])/u.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s)

/** What each personality insists on once it owns half of a body. A noun phrase that follows "Insists on". */
const DEMAND: Record<PersonalityId, string> = {
  'dramatic-diva': 'a standing ovation every time it is used',
  'sleepy-grandpa': 'a short nap before anything gets started',
  'hype-monster': 'a countdown from ten before every use',
  'savage-critic': 'a written review of whoever is holding it',
  'gym-bro': 'one more rep before the lid comes off',
  'royal-snob': 'being addressed by its full title',
  'bollywood-hero': 'a slow-motion entrance and a wind machine',
  'conspiracy-uncle': 'a corkboard, red string and no follow-up questions',
  'cosmic-oracle': 'a prophecy before each use, delivered in riddles',
  'shy-ghost': 'dimmer lights and no eye contact',
  'grumpy-pirate': 'a plank for anyone who complains about the seam',
  'nervous-intern': 'a checklist, then a second checklist to check the first',
}

/** How each personality took the lightning, past tense, to follow the creature's name. */
const REACTION: Record<PersonalityId, string> = {
  'dramatic-diva': 'fainted, theatrically, twice',
  'sleepy-grandpa': 'slept through the whole operation',
  'hype-monster': 'asked for a second lightning strike',
  'savage-critic': 'gave the stitching two stars',
  'gym-bro': 'logged it as a personal record',
  'royal-snob': 'asked who approved the thread',
  'bollywood-hero': 'made an entrance in slow motion',
  'conspiracy-uncle': 'said the stitching was always there',
  'cosmic-oracle': 'claimed to have predicted it',
  'shy-ghost': 'apologised to the thread',
  'grumpy-pirate': 'called it a mutiny',
  'nervous-intern': 'asked if this was covered in onboarding',
}

/** Everything a concept line can mention. Categories are lower-cased noun phrases ("ketchup bottle"). */
interface Ctx {
  /** portmanteau name of the child */
  name: string
  /** lower-cased category of parent A / B */
  a: string
  b: string
  /** the same with its indefinite article: "a ketchup bottle", "an old phone" */
  anA: string
  anB: string
  /** creature names of parent A / B */
  A: string
  B: string
  /** what each personality brings, as a noun phrase */
  traitA: string
  traitB: string
  /** how each parent reacted when the lightning struck */
  reactA: string
  reactB: string
  /** what the child's personality insists on */
  demand: string
}

type Line = (c: Ctx) => string

/** "a" or "an" for a lower-cased noun phrase */
export const withArticle = (phrase: string): string => `${/^[aeiou]/u.test(phrase) ? 'an' : 'a'} ${phrase}`

// "seam" is a running joke, so it appears in at most the pitch and the third feature, never in the other fields.
const TAGLINES: readonly Line[] = [
  (c) => `Half ${c.a}, half ${c.b}, entirely a situation.`,
  (c) => `The ${c.a} and the ${c.b} were left alone together. This is the result.`,
  (c) => `${c.A} brought the ${c.a}. ${c.B} brought the ${c.b}. Nobody brought a plan.`,
  (c) => `${c.anA} that always wondered what ${c.anB} was hiding.`,
  (c) => `Do not feed the ${c.b}. Do not let it near the ${c.a}. Too late.`,
  (c) => `Keep the ${c.a}. Keep the ${c.b}. Mind the stitching.`,
  (c) => `Your ${c.a} met your ${c.b}. It went further than anyone expected.`,
  (c) => `${c.A} and ${c.B} share one body now. Neither was asked first.`,
  (c) => `${c.A} says it was the ${c.b}'s idea. ${c.B} says it was the ${c.a}'s.`,
  (c) => `Everything the ${c.a} was, plus everything the ${c.b} regrets.`,
  (c) => `The ${c.a} was fine. Then it met the ${c.b}.`,
  (c) => `${capitalize(c.a)} on the outside, ${c.b} on the inside. Ask nobody how.`,
  (c) => `Three nights on the operating table. Zero regrets from the ${c.b}.`,
  (c) => `${c.A} wanted an audience. ${c.B} wanted a body. The table provided.`,
  (c) => `If the ${c.a} had known about the ${c.b}, it would have stayed on the shelf.`,
  () => `One body, two names on the label, and a lightning bill nobody will pay.`,
]

const PITCHES: readonly Line[] = [
  (c) => `${c.name} is ${c.anA} with ${c.B}'s ${c.traitB}, or ${c.anB} with ${c.A}'s ${c.traitA}. It declines to settle the question.`,
  (c) => `${c.name} wears the ${c.a} on one side and the ${c.b} on the other, while ${c.A} and ${c.B} take turns being in charge.`,
  (c) => `${c.name} is what you get when ${c.A}'s ${c.traitA} and ${c.B}'s ${c.traitB} share one body. The ${c.a} and the ${c.b} are only the furniture.`,
  (c) => `${c.name} is half ${c.a}, half ${c.b}, and insists on ${c.demand}.`,
  (c) => `The ${c.a} wanted a new look. The ${c.b} wanted a new job. ${c.name} got both, plus ${c.B}'s ${c.traitB}.`,
  (c) => `One ${c.a}, one ${c.b}, one seam. ${c.name} does the work of both and files a complaint about each.`,
  (c) => `${c.name} is the ${c.a} that finally got an opinion, and the ${c.b} that finally got a body to have it in.`,
  (c) => `${c.name} keeps ${c.A}'s ${c.traitA} on the left, ${c.B}'s ${c.traitB} on the right, and the shelf label somewhere in the middle.`,
]

/** Third feature line: the seam, or what the child's personality demands. */
const SEAM_LINES: readonly Line[] = [
  (c) => `A visible seam, left uncovered because ${c.B} refused to be tucked in.`,
  (c) => `Seam inspected by ${c.A} and ${c.B}. Both filed complaints.`,
  (c) => `Contract rider: ${c.demand}.`,
  (c) => `Stitched twice: once by ${c.A}'s rules, once by ${c.B}'s. The thread kept both.`,
  (c) => `When the lightning struck, ${c.A} ${c.reactA}. ${c.B} ${c.reactB}.`,
  (c) => `Waking notes: ${c.A} ${c.reactA}, then ${c.B} ${c.reactB}.`,
  (c) => `Thread colour chosen by ${c.B}, over ${c.A}'s objections.`,
  (c) => `Contract rider: ${c.demand}. Signed in thread, witnessed by nobody.`,
]

const REASONS: readonly Line[] = [
  (c) => `${c.A} (${c.a}) brings ${c.traitA}. ${c.B} (${c.b}) brings ${c.traitB}. Nobody asked for a second opinion.`,
  (c) => `The ${c.a} had the day job, the ${c.b} had the nerve. ${c.A} and ${c.B} signed nothing, which is how the strangest pairings start.`,
  (c) => `${c.A} and ${c.B} had never met. ${c.A} brings ${c.traitA}, ${c.B} brings ${c.traitB}, and the operating table brings the lightning.`,
  (c) => `When the lightning struck, ${c.A} ${c.reactA} and ${c.B} ${c.reactB}. The ${c.a} and the ${c.b} are now legally one object.`,
  (c) => `Pairing notes: ${c.A} supplies ${c.traitA}, ${c.B} supplies ${c.traitB}, and the thread supplies the rest.`,
  (c) => `On paper the ${c.a} and the ${c.b} have nothing in common. In the lab, ${c.traitA} and ${c.traitB} found each other immediately.`,
]

const FEATURE_OPENERS: readonly ((cat: string, use: string) => string)[] = [
  (cat, use) => `From the ${cat}: ${use}.`,
  (cat, use) => `The ${cat} half: ${use}.`,
]

interface DescCtx {
  nameA: string
  nameB: string
  traitA: string
  traitB: string
}

const SAME_DESCRIPTIONS: readonly ((name: string, trait: string) => string)[] = [
  (n, t) => `Two ${n} spirits in one body. ${capitalize(t)}, twice, with nobody left to interrupt.`,
  (n, t) => `${n} squared. Expect ${t} from both ends at once.`,
]

const MIXED_DESCRIPTIONS: readonly ((d: DescCtx) => string)[] = [
  (d) => `Starts as ${d.nameA} (${d.traitA}), finishes as ${d.nameB} (${d.traitB}), and declines to explain the middle.`,
  (d) => `Lead with ${d.traitA}, follow with ${d.traitB}. ${d.nameA} and ${d.nameB} agree on nothing, least of all who speaks first.`,
  (d) => `Arrives with ${d.traitA}, leaves with ${d.traitB}. The hours between are settled by arm wrestling.`,
  (d) => `${capitalize(d.traitA)} on the way in, ${d.traitB} on the way out, and a polite argument between ${d.nameA} and ${d.nameB} in the lobby.`,
]

const BUYER_LINES: readonly ((tA: string, tB: string) => string)[] = [
  (tA, tB) => `Two audiences, one body: ${tA}, and ${tB}.`,
  (tA, tB) => `${capitalize(tA)}. Also ${tB}. They will have to share the shelf.`,
  (tA, tB) => `For ${tA}, and for ${tB}. Both will insist it was made for them.`,
  (tA, tB) => `Neither audience was warned: ${tA}, and ${tB}.`,
  (tA, tB) => `Aimed at ${tA}, and at ${tB}. Mostly it will be stared at.`,
  (tA, tB) => `Pitched to ${tA}, and to ${tB}. Both audiences have been warned.`,
  (tA, tB) => `${capitalize(tA)}. Also ${tB}. A third audience, the merely curious, is already in line.`,
]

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
  const useA = stripEnd(a.identity.likelyUse) || 'whatever it did before the stitching'
  const useB = stripEnd(b.identity.likelyUse) || 'whatever it did before the stitching'
  const pA = getPersonality(a.personality)
  const pB = getPersonality(b.personality)
  const childPersona: PersonalityId = rng.chance(0.5) ? a.personality : b.personality
  const personalityName =
    a.personality === b.personality ? `Double ${NOUN[a.personality]}` : `${ADJECTIVE[a.personality]} ${NOUN[b.personality]}`
  const band = rng.pick(PRICE_BANDS)

  // Copy picks come after every draw above, so names, personalities and price bands stay stable.
  const catA = a.identity.category.trim().toLowerCase()
  const catB = b.identity.category.trim().toLowerCase()
  const ctx: Ctx = {
    name,
    a: catA,
    b: catB,
    anA: withArticle(catA),
    anB: withArticle(catB),
    A: a.name.trim(),
    B: b.name.trim(),
    traitA: TRAIT[a.personality],
    traitB: TRAIT[b.personality],
    reactA: REACTION[a.personality],
    reactB: REACTION[b.personality],
    demand: DEMAND[childPersona],
  }
  const tagline = rng.pick(TAGLINES)
  const pitch = rng.pick(PITCHES)
  const openerA = rng.pick(FEATURE_OPENERS)
  const openerB = rng.pick(FEATURE_OPENERS)
  const seamLine = rng.pick(SEAM_LINES)
  const reason = rng.pick(REASONS)
  const buyer = rng.pick(BUYER_LINES)
  const sameDescribe = rng.pick(SAME_DESCRIPTIONS)
  const mixedDescribe = rng.pick(MIXED_DESCRIPTIONS)

  // "; not for children" would read as a run-on inside the join templates, so it becomes a plain comma clause
  const tidy = (s: string) => s.replace(/;\s*/g, ', ')
  const buyerA = tidy(stripEnd(a.identity.targetBuyer ?? 'curious shoppers'))
  const buyerB = tidy(stripEnd(b.identity.targetBuyer ?? 'collectors of the odd'))
  const sameSpirit = a.personality === b.personality

  const concept: FusionConcept = {
    name,
    tagline: fit(capitalize(tagline(ctx)), 120),
    pitch: fit(pitch(ctx), 240),
    features: [fit(openerA(ctx.a, lowerFirst(useA)), 160), fit(openerB(ctx.b, lowerFirst(useB)), 160), fit(seamLine(ctx), 160)],
    targetBuyer: fit(buyer(lowerFirst(buyerA), lowerFirst(buyerB)), 200),
    priceBand: band,
    collaborationReason: fit(`${reason(ctx)} A concept only: it describes no real product, specification or price.`, 400),
    personalityName: fit(personalityName, 60),
    personalityDescription: fit(
      sameSpirit
        ? sameDescribe(pA.name, TRAIT[a.personality])
        : mixedDescribe({ nameA: pA.name, nameB: pB.name, traitA: TRAIT[a.personality], traitB: TRAIT[b.personality] }),
      300,
    ),
    personalityCardId: childPersona,
  }
  return FuseResponseSchema.parse({ concept, cutPlan: buildCutPlan(defaultCutHint(seed), seed) })
}
