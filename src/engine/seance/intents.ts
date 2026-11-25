/**
 * Interaction intents (argue / flirt / roast / agree / derail) and the SpeakRequest that encodes them.
 *
 * Intent choice is data-driven: a base propensity per personality, scaled by the creature's sliders, boosted for specific
 * personality pairings (savage critic -> diva = roast, bollywood hero -> diva = flirt, ...), adjusted by what was just said
 * to the speaker, damped against repetition, and sampled with the seeded RNG. Nothing here calls the network.
 */
import type { PersonalityId, SpeakRequest, Sliders } from '@shared/schemas'
import type { Rng } from '@shared/offline/rng'
import { INTENTS, USER_SPEAKER, type Intent, type SeanceCreature, type SeanceSession, type TranscriptEntry, type TurnDecision, type TurnIntent } from './types'
import { creatureEntries, getCreature } from './session'
import { quoteSafe, visibleText } from './text'

const s01 = (c: SeanceCreature, k: keyof Sliders): number => {
  const v = c.sliders[k]
  return Number.isFinite(v) ? Math.min(1, Math.max(0, v / 100)) : 0.5
}

/* ───────────────────────── propensities ───────────────────────── */

type Weights = Record<Intent, number>

/** What each archetype tends to do to another creature. Baseline 1 = neutral. */
const BASE: Record<PersonalityId, Weights> = {
  'dramatic-diva': { argue: 2, flirt: 1, roast: 2, agree: 1, derail: 2 },
  'sleepy-grandpa': { argue: 1, flirt: 0.3, roast: 1, agree: 2, derail: 3 },
  'hype-monster': { argue: 1, flirt: 1, roast: 1, agree: 3, derail: 2 },
  'savage-critic': { argue: 2, flirt: 0.3, roast: 4, agree: 0.5, derail: 0.5 },
  'gym-bro': { argue: 1.5, flirt: 1.5, roast: 1.5, agree: 2, derail: 1 },
  'royal-snob': { argue: 2, flirt: 0.6, roast: 3, agree: 0.6, derail: 0.6 },
  'bollywood-hero': { argue: 1.5, flirt: 3, roast: 1, agree: 1.5, derail: 1.5 },
  'conspiracy-uncle': { argue: 2.5, flirt: 0.2, roast: 1, agree: 0.7, derail: 3 },
  'cosmic-oracle': { argue: 0.7, flirt: 0.5, roast: 0.7, agree: 2, derail: 3 },
  'shy-ghost': { argue: 0.3, flirt: 1.5, roast: 0.3, agree: 3, derail: 1 },
  'grumpy-pirate': { argue: 3, flirt: 0.5, roast: 2.5, agree: 0.7, derail: 1 },
  'nervous-intern': { argue: 0.3, flirt: 0.7, roast: 0.2, agree: 3.5, derail: 1.5 },
}

/** speaker -> target pairings: multiplier on one intent. The comedy lives here. */
export const PAIR_BOOSTS: ReadonlyArray<readonly [PersonalityId, PersonalityId, Intent, number]> = [
  ['savage-critic', 'dramatic-diva', 'roast', 2.5],
  ['savage-critic', 'hype-monster', 'roast', 2],
  ['savage-critic', 'royal-snob', 'roast', 1.8],
  ['dramatic-diva', 'savage-critic', 'argue', 2.2],
  ['dramatic-diva', 'royal-snob', 'argue', 1.8],
  ['dramatic-diva', 'bollywood-hero', 'flirt', 2.5],
  ['bollywood-hero', 'dramatic-diva', 'flirt', 2.8],
  ['bollywood-hero', 'shy-ghost', 'flirt', 2.2],
  ['shy-ghost', 'bollywood-hero', 'flirt', 2.5],
  ['shy-ghost', 'gym-bro', 'flirt', 2],
  ['royal-snob', 'gym-bro', 'roast', 2.6],
  ['royal-snob', 'grumpy-pirate', 'roast', 2.2],
  ['royal-snob', 'nervous-intern', 'roast', 1.8],
  ['gym-bro', 'royal-snob', 'argue', 2],
  ['gym-bro', 'nervous-intern', 'agree', 2],
  ['gym-bro', 'sleepy-grandpa', 'agree', 1.6],
  ['grumpy-pirate', 'royal-snob', 'argue', 2.8],
  ['grumpy-pirate', 'hype-monster', 'roast', 2.2],
  ['grumpy-pirate', 'nervous-intern', 'roast', 1.6],
  ['conspiracy-uncle', 'cosmic-oracle', 'argue', 2.2],
  ['conspiracy-uncle', 'sleepy-grandpa', 'derail', 2],
  ['conspiracy-uncle', 'nervous-intern', 'derail', 2.2],
  ['cosmic-oracle', 'conspiracy-uncle', 'derail', 2],
  ['cosmic-oracle', 'dramatic-diva', 'agree', 1.8],
  ['sleepy-grandpa', 'hype-monster', 'derail', 2.2],
  ['sleepy-grandpa', 'gym-bro', 'argue', 1.6],
  ['hype-monster', 'sleepy-grandpa', 'agree', 2],
  ['hype-monster', 'savage-critic', 'argue', 1.6],
  ['hype-monster', 'nervous-intern', 'agree', 2.2],
  ['nervous-intern', 'savage-critic', 'agree', 2],
  ['nervous-intern', 'royal-snob', 'agree', 1.8],
  ['nervous-intern', 'conspiracy-uncle', 'derail', 1.6],
]

/** Adjustments for "something was just said TO me with this intent". */
const REPLY_TO: Record<TurnIntent, Partial<Weights>> = {
  roast: { roast: 2, argue: 1.3, agree: 0.4 },
  argue: { argue: 1.8, derail: 1.2 },
  flirt: { flirt: 1.6, roast: 1.5, derail: 1.2 },
  agree: { agree: 1.5, flirt: 1.1 },
  derail: { argue: 1.4, derail: 1.2 },
  open: {},
  answer: {},
}

export interface IntentContext {
  session: SeanceSession
  speaker: SeanceCreature
  target?: SeanceCreature
  /** intent of the line that was aimed at the speaker, if any */
  incoming?: TurnIntent
}

/** The final, normalised-by-nothing weights (exported for tests and tuning). */
export function intentWeights(ctx: IntentContext): Weights {
  const { speaker, target, session, incoming } = ctx
  const w: Weights = { ...BASE[speaker.personality] }
  const sass = s01(speaker, 'sass')
  const drama = s01(speaker, 'drama')
  const energy = s01(speaker, 'energy')
  w.roast *= 0.5 + 1.5 * sass
  w.argue *= 0.7 + 0.9 * sass
  w.agree *= 1.5 - sass
  w.flirt *= 0.6 + 0.8 * drama
  w.derail *= 0.6 + 0.8 * energy

  if (target) {
    for (const [from, to, intent, mult] of PAIR_BOOSTS) {
      if (from === speaker.personality && to === target.personality) w[intent] *= mult
    }
  }
  if (incoming) {
    for (const [k, m] of Object.entries(REPLY_TO[incoming]) as Array<[Intent, number]>) w[k] *= m
  }
  if (session.config.mode === 'roast') {
    w.roast *= 4
    w.agree *= 0.4
    w.flirt *= 0.3
  }
  // anti-repetition against the speaker's own recent intents
  const mine = creatureEntries(session)
    .filter((e) => e.speaker === speaker.id && e.intent && e.intent !== 'open' && e.intent !== 'answer')
    .slice(-2)
    .map((e) => e.intent as Intent)
  if (mine.length) {
    const last = mine[mine.length - 1]!
    w[last] *= 0.6
    if (mine.length === 2 && mine[0] === last) w[last] *= 0.4
  }
  for (const k of INTENTS) w[k] = Math.max(0.0001, w[k])
  return w
}

export function pickWeighted<T>(rng: Rng, items: readonly T[], weight: (t: T) => number): T {
  if (items.length === 0) throw new Error('pickWeighted: empty')
  let total = 0
  const ws = items.map((it) => {
    const v = Math.max(0.0001, weight(it))
    total += v
    return v
  })
  let r = rng.next() * total
  for (let i = 0; i < items.length; i++) {
    r -= ws[i]!
    if (r < 0) return items[i]!
  }
  return items[items.length - 1]!
}

/** Intent of a creature-to-creature line. */
export function chooseIntent(ctx: IntentContext, rng: Rng): Intent {
  const w = intentWeights(ctx)
  return pickWeighted(rng, INTENTS, (i) => w[i])
}

const ROAST_ME = /\broast\s+me\b/i

/**
 * Intent of a reply to the human moderator. Never flirts. Roasts the human ONLY when they asked ("roast me"),
 * and the prompt confines that to their taste in questions — never looks, identity or personal life.
 */
export function chooseUserIntent(speaker: SeanceCreature, userText: string, rng: Rng): TurnIntent {
  if (ROAST_ME.test(userText)) return 'roast'
  const sass = s01(speaker, 'sass')
  const energy = s01(speaker, 'energy')
  const options: Array<[TurnIntent, number]> = [
    ['answer', 3],
    ['agree', 0.8 + (1 - sass) * 0.6],
    ['argue', 0.5 + sass * 0.9],
    ['derail', 0.4 + energy * 0.8],
  ]
  return pickWeighted(rng, options, (o) => o[1])[0]
}

/* ───────────────────────── SpeakRequest ───────────────────────── */

const productOf = (c: SeanceCreature): string => c.identity.productName ?? c.identity.category

const INSTRUCTION: Record<Intent, string> = {
  roast: 'Roast them in character: tease their product and personality only, never anything personal.',
  argue: 'Disagree with them with one punchy argument.',
  agree: 'Agree with them, then one-up them in your own style.',
  flirt: 'Flirt with them in character. Keep it PG and cute.',
  derail: 'Ignore their point and derail the conversation into your own obsession.',
}
const USER_INSTRUCTION: Record<Exclude<TurnIntent, 'open'>, string> = {
  answer: 'Answer them in character.',
  agree: 'Agree with them, then add your own twist.',
  argue: 'Playfully push back on them.',
  derail: 'Dodge their point and steer back to your own obsession.',
  roast: 'They asked to be roasted: give a light, friendly roast about their taste in questions only, never their looks, identity or personal life.',
  flirt: 'Answer them in character.',
}

const MAX_MESSAGE = 500
const MAX_HISTORY = 8

function compose(
  level: 0 | 1 | 2 | 3,
  s: SeanceSession,
  d: TurnDecision,
  speaker: SeanceCreature,
  quoted: TranscriptEntry | undefined,
): string {
  const others = s.creatures.filter((c) => c.id !== speaker.id)
  const quoteMax = [140, 100, 70, 40][level]!
  const topicMax = [100, 70, 40, 0][level]!
  const table =
    level === 0
      ? others.map((c) => `${quoteSafe(c.name, 40)} (${quoteSafe(productOf(c), 30)})`).join(', ')
      : level === 1
        ? others.map((c) => quoteSafe(c.name, 40)).join(', ')
        : ''
  const parts: string[] = [
    `SEANCE TABLE: you are talking with other possessed products${table ? ` (${table})` : ''}, not with a shopper. Stay in character, keep it playful, never target real people. Reply in 1-2 short sentences.`,
  ]
  const topic = topicMax > 0 && s.topic ? quoteSafe(s.topic, topicMax) : ''
  if (d.kind === 'opener') {
    parts.push(topic ? `Open the séance on this topic: "${topic}". Introduce yourself to the table with a hook.` : 'Open the séance. Introduce yourself to the table with a hook.')
  } else if (quoted) {
    const quote = quoteSafe(visibleText(quoted), quoteMax)
    if (topic) parts.push(`Topic: "${topic}".`)
    if (d.kind === 'user') {
      const intent = d.intent as Exclude<TurnIntent, 'open'>
      parts.push(`The human moderator said: "${quote}". ${USER_INSTRUCTION[intent] ?? USER_INSTRUCTION.answer}`)
    } else {
      const who = getCreature(s, quoted.speaker)
      const label = who ? `${quoteSafe(who.name, 40)}, a ${quoteSafe(productOf(who), 30)}` : quoteSafe(quoted.speakerName, 40)
      parts.push(`${label} said: "${quote}". ${INSTRUCTION[d.intent as Intent] ?? INSTRUCTION.argue}`)
    }
  } else if (d.targetId && d.targetId !== USER_SPEAKER) {
    const who = getCreature(s, d.targetId)
    if (topic) parts.push(`Topic: "${topic}".`)
    parts.push(`Address ${who ? quoteSafe(who.name, 40) : 'another creature'} directly. ${INSTRUCTION[d.intent as Intent] ?? INSTRUCTION.argue}`)
  }
  if (d.interrupt && level <= 2) parts.push('You are cutting in mid-sentence, so open with a sharp interruption.')
  return parts.join(' ')
}

/**
 * Turn a TurnDecision into the SpeakRequest for the Spirit Router.
 *  - `message` (<= 500 chars) encodes the intent: "<Name>, a <product> said: '<text>'. Roast them in character ..."
 *  - `history` (<= 12) is the table so far from THIS speaker's point of view: own lines = 'creature', everyone else's
 *    lines = 'user' prefixed "Name: ".
 * The quoted entry is the one being answered; history stops just before it so it is not repeated.
 */
export function buildSpeakRequest(s: SeanceSession, d: TurnDecision): SpeakRequest {
  const speaker = getCreature(s, d.speakerId)
  if (!speaker) throw new Error(`buildSpeakRequest: unknown speaker ${d.speakerId}`)
  const quoted = d.replyTo ? s.transcript.find((e) => e.id === d.replyTo) : undefined
  const upTo = quoted ? quoted.index : s.transcript.length
  const prior = s.transcript.slice(0, upTo).slice(-MAX_HISTORY)
  const history = prior.map((e) => ({
    role: e.speaker === speaker.id ? ('creature' as const) : ('user' as const),
    text: (e.speaker === speaker.id ? visibleText(e) : `${e.speakerName}: ${visibleText(e)}`).slice(0, 600),
  }))
  let message = ''
  for (const level of [0, 1, 2, 3] as const) {
    message = compose(level, s, d, speaker, quoted)
    if (message.length <= MAX_MESSAGE) break
  }
  if (message.length > MAX_MESSAGE) message = message.slice(0, MAX_MESSAGE)

  return {
    creature: {
      name: speaker.name,
      personality: speaker.personality,
      sliders: speaker.sliders,
      language: s.config.languageOverride ?? speaker.language,
      ...(speaker.catchphrase ? { catchphrase: speaker.catchphrase } : {}),
    },
    identity: speaker.identity,
    history,
    message,
    ...(speaker.brand ? { brand: speaker.brand } : {}),
  }
}

/** Emotion used when a line has to be synthesised without a model answer (fallback). */
export const INTENT_EMOTION: Record<TurnIntent, 'idle' | 'happy' | 'anger' | 'smug' | 'surprise'> = {
  roast: 'smug',
  argue: 'anger',
  agree: 'happy',
  flirt: 'happy',
  derail: 'surprise',
  open: 'idle',
  answer: 'idle',
}
