/**
 * Offline fuse: a hand-punned name for every Demo Crypt pairing (a generated portmanteau for anything else), copy that
 * is built from what the two products ARE (their signature parts, actions and bad habits, see kinds.ts) and who the two
 * souls ARE (what each wants and how it took the lightning, see personaLex.ts), and the deterministic default
 * FusionCutPlan v1. `buildCutPlan` / `portmanteau` stay exported for the live path (the worker asks the model only for a
 * concept + a cut hint and builds the plan with the same deterministic code).
 *
 * Everything is a pure function of the request (seeded), so the same two parents always give the same child.
 *
 * Guardrails: every line is a joke about a CATEGORY of object or about a personality. None states a fact about a real
 * product, and the price band is only ever a tier label ("concept estimate"), never a number.
 */
import { getPersonality } from '../personalities'
import { FuseResponse as FuseResponseSchema } from '../schemas'
import type { FuseRequest, FuseResponse, FusionConcept, PersonalityId } from '../schemas'
import { buildCutPlan, defaultCutHint } from './cutPlan'
import { curatedName, generatedName } from './fuseNames'
import { curatedTwist } from './fuseTwists'
import { GENERIC_KIND, kindOf, withArticle } from './kinds'
import type { Kind } from './kinds'
import { PERSONA } from './personaLex'
import type { PersonaLex } from './personaLex'
import { makeRng } from './rng'
import type { Rng } from './rng'
import { capitalize, fit } from './text'

export { buildCutPlan, defaultCutHint } from './cutPlan'
export type { CutHint } from './cutPlan'
export { CRUDE_FRAGMENTS, isCrude, portmanteau, signatureWord } from './portmanteau'
export { withArticle } from './kinds'

const stripEnd = (s: string) => s.trim().replace(/[.!?]+$/u, '')

/** "wireless earbuds" reads as one object in every template: strip a plural s (a rough rule, only used for category phrases) */
const singular = (s: string): string => (/(x|ch|sh|ss)es$/.test(s) ? s.slice(0, -2) : /(ss|us|is|as|os)$/.test(s) || !/[^aeiou]s$|[aeiou][^s]es$|ones$/.test(s) ? s : s.slice(0, -1))

/** Lower-case the first letter of a sentence fragment so it can sit mid-sentence; leaves acronyms and proper-looking words alone. */
const lowerFirst = (s: string) => (/^[A-Z](?![A-Z])/u.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s)

/** "; not for children" would read as a run-on inside the join templates, so it becomes a plain comma clause */
const tidy = (s: string) => s.replace(/;\s*/g, ', ')

/**
 * An audience phrase kept short enough to sit in a sentence with a second one. Long ones are cut at the first comma,
 * "who", "that" or "and"; `compact` always cuts there (the fallback when a line would not fit its field otherwise).
 */
function audience(raw: string | undefined, fallback: string, compact = false): string {
  const t = lowerFirst(tidy(stripEnd(raw ?? fallback)))
  if (t.length <= 56 && !compact) return t
  const split = [...t.matchAll(/,| who | that | and /g)].find((m) => m.index >= 12)
  const head = split ? t.slice(0, split.index) : t
  if (head.length <= 48) return head
  const cut = head.slice(0, 48)
  return cut.slice(0, Math.max(12, cut.lastIndexOf(' '))).replace(/[\s,;:.-]+$/u, '')
}

/* ───────────────────────── context ───────────────────────── */

interface Ctx {
  /** the child's name */
  name: string
  /** lower-cased category of parent A / B, and the same with an article */
  a: string
  b: string
  anA: string
  anB: string
  /** creature names */
  A: string
  B: string
  ka: Kind
  kb: Kind
  /** both products are recognised kinds, so part/verb jokes are specific */
  known: boolean
  /** the hand-written sentence that explains the pun in this pair's name, when the pair has one */
  twist?: string
  /** both products are the same kind, or both souls the same personality */
  sameKind: boolean
  samePersona: boolean
  pa: PersonaLex
  pb: PersonaLex
  /** the personality the child inherits, and the other parent's */
  child: PersonaLex
  other: PersonaLex
  /** personality preset names of parent A / B */
  nameA: string
  nameB: string
}

type Line = (c: Ctx) => string | undefined

/**
 * Render the shapes starting from a seeded offset and take the first that applies and fits `max`; the first applicable
 * one (fitted) is the fallback. A shape returns undefined when the context cannot support it (e.g. unknown kinds).
 */
function pickShape(shapes: readonly Line[], rng: Rng, c: Ctx, max: number): string {
  const start = rng.int(shapes.length)
  let fallback: string | undefined
  for (let k = 0; k < shapes.length; k++) {
    const out = shapes[(start + k) % shapes.length]!(c)
    if (!out) continue
    fallback ??= out
    if (out.length <= max) return out
  }
  return fit(fallback ?? '', max)
}

/* ───────────────────────── taglines (<= 120) ───────────────────────── */

const TAGLINES: readonly Line[] = [
  (c) => (c.known && !c.sameKind ? `${capitalize(c.ka.verb)}. ${capitalize(c.kb.verb)}. ${c.child.closer}` : undefined),
  (c) => (c.known && !c.sameKind ? `One ${c.ka.sig}, one ${c.kb.sig}, and a body that cannot decide.` : undefined),
  (c) => (c.known && !c.sameKind ? `${c.name}: ${c.ka.verb}, ${c.kb.verb} and ${c.child.bit}.` : undefined),
  (c) => (c.known && !c.sameKind ? `${capitalize(c.kb.part)}, meet ${c.ka.part}. Nobody was ready.` : undefined),
  (c) => `Half ${c.a}, half ${c.b}, entirely a situation.`,
  (c) => `The ${c.a} was fine. Then it met the ${c.b}.`,
  (c) => `Do not feed the ${c.b}. Do not let it near the ${c.a}. Too late.`,
  (c) => `${c.A} and ${c.B} share one body now. Neither was asked first.`,
  (c) => `If the ${c.a} had known about the ${c.b}, it would have stayed on the shelf.`,
  (c) => `${capitalize(c.a)} on the outside. ${capitalize(c.b)} on the inside. Mind the stitching.`,
  (c) => `${c.A} wanted an audience. ${c.B} wanted a body. The table provided.`,
  (c) => `Your ${c.a} met your ${c.b}. It went further than anyone expected.`,
]

/* ───────────────────────── pitches (<= 240) ───────────────────────── */

const PITCHES: readonly Line[] = [
  (c) => (c.known ? `${c.name} is ${c.anA} that ${c.ka.habit} and ${c.anB} that ${c.kb.habit}. Together they insist on ${c.child.demand}.` : undefined),
  (c) => (c.known ? `Take ${c.anA} that ${c.ka.habit}. Add ${c.anB} that ${c.kb.habit}. ${c.name} is what the table made of that, and it insists on ${c.child.demand}.` : undefined),
  (c) => (c.known ? `${c.name} has the ${c.ka.part} of ${c.anA} and the ${c.kb.part} of ${c.anB}. Whenever either gets attention, it ${c.child.bit}.` : undefined),
  (c) => (c.known && !c.sameKind ? `One ${c.a}, one ${c.b}, one body. ${c.name} ${c.ka.verb} and ${c.kb.verb} in the same breath, then ${c.child.bit}.` : undefined),
  (c) => `${c.A} wanted ${c.pa.want}. ${c.B} wanted ${c.pb.want}. ${c.name} is the compromise, and it insists on ${c.child.demand}.`,
  (c) => `${c.name} is ${c.anA} with ${c.B}'s ${c.pb.trait}, or ${c.anB} with ${c.A}'s ${c.pa.trait}. It declines to settle the question.`,
  (c) => `${c.name} is the ${c.a} that finally got an opinion, and the ${c.b} that finally got a body to have it in.`,
  (c) => `${c.name} is what you get when ${c.A}'s ${c.pa.trait} and ${c.B}'s ${c.pb.trait} share one body. The ${c.a} and the ${c.b} are only the furniture.`,
]

/* ───────────────────────── features (<= 160 each) ───────────────────────── */

/** a part of one product that picks up the habit of the other: (own part, the other's verb) */
const CROSS: readonly ((p: string, v: string) => string)[] = [
  (p, v) => `${capitalize(withArticle(p))} that ${v} on command.`,
  (p, v) => `The ${p} ${v} now. Nobody asked for this.`,
  (p, v) => `${capitalize(withArticle(p))} that ${v}, mostly at the wrong moment.`,
  (p, v) => `${capitalize(withArticle(p))} that ${v} and refuses to explain.`,
  (p, v) => `${capitalize(withArticle(p))} that ${v} whenever it feels overlooked.`,
  (p, v) => `${capitalize(withArticle(p))} that ${v}, with no plans to stop.`,
]

/** the day job, for products the lexicon does not know */
const USE_OPENERS: readonly ((cat: string, use: string) => string)[] = [
  (cat, use) => `From the ${cat}: ${use}.`,
  (cat, use) => `The ${cat} half: ${use}.`,
]

/** third feature: the soul, or the stitching */
const SOUL_LINES: readonly Line[] = [
  (c) => `Contract rider: ${c.child.demand}.`,
  (c) => `Contract rider: ${c.child.demand}. Signed in thread, witnessed by nobody.`,
  (c) => (c.samePersona ? undefined : `When the lightning struck, ${c.A} ${c.pa.react}. ${c.B} ${c.pb.react}.`),
  (c) => (c.samePersona ? undefined : `Waking notes: ${c.A} ${c.pa.react}, then ${c.B} ${c.pb.react}.`),
  (c) => (c.samePersona ? undefined : `Voice: ${c.child.trait}, with ${c.other.trait} on backing vocals.`),
  (c) => `Standing habit: ${c.child.bit}.`,
  (c) => `Stitched twice: once by ${c.A}'s rules, once by ${c.B}'s. The thread kept both.`,
  (c) => `Seam inspected by ${c.A} and ${c.B}. Both filed complaints.`,
  (c) => `Thread colour chosen by ${c.B}, over ${c.A}'s objections.`,
]

/* ───────────────────────── buyer (<= 200) ───────────────────────── */

const BUYER_LINES: readonly ((x: string, y: string, crowd: string) => string)[] = [
  (x, y, crowd) => `${capitalize(x)}, plus ${y}. A third crowd is circling too: ${crowd}.`,
  (x, y, crowd) => `Two audiences share this body: ${x}, and ${y}. Expect ${crowd} to turn up as well.`,
  (x, y, crowd) => `Aimed at ${x}, and at ${y}. Mostly it will be stared at by ${crowd}.`,
  (x, y, crowd) => `For ${x}, and for ${y}. Both will insist it was made for them, and so will ${crowd}.`,
  (x, y, crowd) => `${capitalize(x)}. Also ${y}. They will have to share the shelf with ${crowd}.`,
]

/* ───────────────────────── collaboration (<= 400 incl. the disclaimer) ───────────────────────── */

const REASONS: readonly Line[] = [
  (c) => `${c.A} (${c.a}) brings ${c.pa.trait}. ${c.B} (${c.b}) brings ${c.pb.trait}. The operating table brings the lightning.`,
  (c) => `The ${c.a} had the day job, the ${c.b} had the nerve. ${c.A} and ${c.B} signed nothing, which is how the strangest pairings start.`,
  (c) => (c.samePersona ? `When the lightning struck, ${c.A} and ${c.B} both ${c.pa.react}, in unison. The ${c.a} and the ${c.b} are now legally one object.` : `When the lightning struck, ${c.A} ${c.pa.react} and ${c.B} ${c.pb.react}. The ${c.a} and the ${c.b} are now legally one object.`),
  (c) => (c.known ? `Put ${c.anA} that ${c.ka.habit} next to ${c.anB} that ${c.kb.habit}, and the stitching more or less volunteers.` : undefined),
  (c) => `${c.A} says it was ${c.B}'s idea. ${c.B} says it was the thread. The ${c.a} and the ${c.b} are not speaking to either.`,
  (c) => `On paper the ${c.a} and the ${c.b} share a shelf and little else. In the lab, ${c.pa.trait} found ${c.pb.trait} immediately.`,
]

const DISCLAIMER = 'A concept only: it describes no real product, specification or price.'

/* ───────────────────────── soul (<= 60 name, <= 300 description) ───────────────────────── */

const SAME_DESCRIPTIONS: readonly ((name: string, c: PersonaLex) => string)[] = [
  (n, p) => `Two ${n} spirits in one body. ${capitalize(p.trait)}, twice, with nobody left to interrupt.`,
  (n, p) => `${n} squared. It ${p.bit}, and then does it again for the people at the back.`,
  (_n, p) => `Each half ${p.bit}. They call it harmony.`,
]

const MIXED_DESCRIPTIONS: readonly ((c: Ctx) => string)[] = [
  (c) => `It ${c.child.bit}, then ${c.other.bit}. ${c.nameA} and ${c.nameB} take turns pretending that was the plan.`,
  (c) => `Opens with ${c.other.trait}, closes with ${c.child.trait}. In between, it ${c.child.bit}.`,
  (c) => `Mostly ${c.child.trait}, with sudden bursts of ${c.other.trait}. Whoever lost the argument is not allowed near the microphone.`,
  (c) => `${capitalize(c.child.trait)} in the driving seat, ${c.other.trait} in the passenger seat, and a polite argument about the route.`,
  (c) => `Think ${c.child.trait}, interrupted by ${c.other.trait}. ${c.nameA} and ${c.nameB} both claim the credit.`,
  (c) => `${capitalize(c.child.trait)} takes the first sentence, ${c.other.trait} takes the last, and the middle is negotiated aloud.`,
]

/* ───────────────────────── price tier ───────────────────────── */

const TIER_LABELS = ['Budget-friendly (concept estimate)', 'Mid-range (concept estimate)', 'Premium (concept estimate)'] as const

/** A concept tier leaned by the two kinds of object and by the child's airs; only a label is ever shown, never a number. */
function tierLabel(a: Kind, b: Kind, child: PersonalityId): string {
  const nudge = child === 'royal-snob' ? 1 : child === 'bollywood-hero' ? 0.5 : child === 'nervous-intern' || child === 'shy-ghost' ? -0.5 : 0
  const score = (a.tier + b.tier) / 2 + nudge
  return TIER_LABELS[score < 0.75 ? 0 : score < 1.5 ? 1 : 2]
}

/* ───────────────────────── fuse ───────────────────────── */

export function fuseSeed(req: FuseRequest): string {
  return [req.a.name, req.a.personality, req.a.identity.category, req.a.identity.productName ?? '', req.b.name, req.b.personality, req.b.identity.category, req.b.identity.productName ?? ''].join('|')
}

export function offlineFuse(req: FuseRequest): FuseResponse {
  const seed = fuseSeed(req)
  const rng = makeRng('fuse', seed)
  const { a, b } = req
  const labelA = a.identity.productName ?? a.identity.category
  const labelB = b.identity.productName ?? b.identity.category
  const ka = kindOf(a.identity.category, a.identity.productName)
  const kb = kindOf(b.identity.category, b.identity.productName)
  const name = fit(curatedName(ka, kb) ?? generatedName(ka, kb, labelA, labelB, rng), 60)
  const pA = getPersonality(a.personality)
  const pB = getPersonality(b.personality)
  const sameSpirit = a.personality === b.personality
  const childId: PersonalityId = rng.chance(0.5) ? a.personality : b.personality
  const otherId = childId === a.personality ? b.personality : a.personality
  const child = PERSONA[childId]
  const other = PERSONA[otherId]

  const catA = singular(a.identity.category.trim().toLowerCase())
  const catB = singular(b.identity.category.trim().toLowerCase())
  const ctx: Ctx = {
    name,
    a: catA,
    b: catB,
    anA: withArticle(catA),
    anB: withArticle(catB),
    A: a.name.trim(),
    B: b.name.trim(),
    ka,
    kb,
    known: ka !== GENERIC_KIND && kb !== GENERIC_KIND,
    twist: curatedTwist(ka, kb),
    sameKind: ka.id === kb.id,
    samePersona: a.personality === b.personality,
    pa: PERSONA[a.personality],
    pb: PERSONA[b.personality],
    child,
    other,
    nameA: pA.name,
    nameB: pB.name,
  }

  // a pair with a hand-written twist uses it as the pitch (60%) or the tagline (20%), never both
  const roll = rng.next()
  const tagline = ctx.twist && roll >= 0.6 && roll < 0.8 ? ctx.twist : pickShape(TAGLINES, rng, ctx, 120)
  const pitch = ctx.twist && roll < 0.6 ? `${ctx.twist} It insists on ${child.demand}.` : pickShape(PITCHES, rng, ctx, 240)
  const soulLine = pickShape(SOUL_LINES, rng, ctx, 160)
  const reason = pickShape(REASONS, rng, ctx, 400 - DISCLAIMER.length - 1)
  const sameDescribe = rng.pick(SAME_DESCRIPTIONS)
  const crossShapes = rng.int(CROSS.length)
  const openerA = rng.pick(USE_OPENERS)
  const openerB = rng.pick(USE_OPENERS)

  // part-meets-habit features need both kinds; an unrecognised product shows its day job instead
  const useA = lowerFirst(stripEnd(a.identity.likelyUse)) || 'whatever it did before the stitching'
  const useB = lowerFirst(stripEnd(b.identity.likelyUse)) || 'whatever it did before the stitching'
  const featA = ctx.sameKind && ctx.known ? `Two ${ka.part}s, one body, and a standing argument about which one ${ka.verb} first.` : ctx.known ? CROSS[crossShapes]!(ka.part, kb.verb) : openerA(catA, useA)
  const featB = ctx.sameKind && ctx.known ? `Doubled up: it ${ka.habit}, and then does it again for good measure.` : ctx.known ? CROSS[(crossShapes + 3) % CROSS.length]!(kb.part, ka.verb) : openerB(catB, useB)

  // the first buyer line that fits its field: full audiences first, then the compact ones
  const buyerStart = rng.int(BUYER_LINES.length)
  let targetBuyer = ''
  for (const compact of [false, true]) {
    for (let k = 0; k < BUYER_LINES.length && !targetBuyer; k++) {
      const line = BUYER_LINES[(buyerStart + k) % BUYER_LINES.length]!(
        audience(a.identity.targetBuyer, 'curious shoppers', compact),
        audience(b.identity.targetBuyer, 'collectors of the odd', compact),
        child.crowd,
      )
      if (line.length <= 200) targetBuyer = line
    }
  }

  const concept: FusionConcept = {
    name,
    tagline: fit(tagline, 120),
    pitch: fit(pitch, 240),
    features: [fit(featA, 160), fit(featB, 160), fit(soulLine, 160)],
    targetBuyer: fit(targetBuyer || BUYER_LINES[0]!(audience(a.identity.targetBuyer, 'curious shoppers', true), audience(b.identity.targetBuyer, 'collectors of the odd', true), child.crowd), 200),
    priceBand: tierLabel(ka, kb, childId),
    collaborationReason: fit(`${reason} ${DISCLAIMER}`, 400),
    personalityName: fit(sameSpirit ? `Double ${child.noun}` : `${rng.pick(other.adj)} ${child.noun}`, 60),
    personalityDescription: fit(sameSpirit ? sameDescribe(pA.name, child) : pickShape(MIXED_DESCRIPTIONS, rng, ctx, 300), 300),
    personalityCardId: childId,
  }
  return FuseResponseSchema.parse({ concept, cutPlan: buildCutPlan(defaultCutHint(seed), seed) })
}
