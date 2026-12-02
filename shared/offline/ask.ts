/**
 * Offline ask. Answers ONLY from the product facts (keyword + synonym matching, see facts.ts). Anything else is an
 * honest "that is not on my label" in the creature's own voice, with needsHumanReview = true. Never invents a fact; a
 * model_inference fact is hedged as a guess. The persona only changes HOW it is said, never WHAT is claimed.
 */
import { getPersonality } from '../personalities'
import { AskResponse as AskResponseSchema } from '../schemas'
import type { AskRequest, AskResponse, Emotion, Language } from '../schemas'
import { MISSING_HX } from './bank.hx'
import { bestCandidate, identityCandidates, requestCandidates } from './facts'
import { kindOf, withArticle } from './kinds'
import { chooseLine, presetFactLine } from './lines'
import type { GuardCtx, Vars } from './lines'
import { makeRng } from './rng'
import { SHOPPER_EN } from './shopperBank.en'
import { fit } from './text'

/** generic frames, used for Hindi and Hinglish "known" answers when a persona line does not apply, and as a last resort */
const L = {
  known: {
    en: (k: string, v: string) => `Here is what I know: ${k}: ${v}.`,
    hinglish: (k: string, v: string) => `Mere paas yeh info hai: ${k}: ${v}.`,
    hi: (k: string, v: string) => `मेरे पास यह जानकारी है: ${k}: ${v}।`,
  },
  guess: {
    en: (k: string, v: string) => `I can only guess from how I look, and it is not verified: ${k}: ${v}.`,
    hinglish: (k: string, v: string) => `Bas apni shakal se andaza hai, verified nahi hai: ${k}: ${v}.`,
    hi: (k: string, v: string) => `यह बस मेरी शक्ल से अंदाज़ा है, पक्का नहीं: ${k}: ${v}।`,
  },
  unknown: {
    en: "That's not on my label, so I won't guess. Ask my owner or the brand to add it.",
    hinglish: 'Yeh meri label pe nahi likha hai, toh main andaza nahi lagaunga. Owner ya brand se pooch lo.',
    hi: 'यह मेरे लेबल पर नहीं लिखा है, इसलिए मैं अंदाज़ा नहीं लगाऊँगा। मालिक या ब्रांड से पूछ लें।',
  },
} satisfies Record<string, Record<Language, unknown>>

const stripEnd = (s: string) => s.trim().replace(/[.!?।…]+$/u, '')

export function offlineAsk(req: AskRequest): AskResponse {
  const { question, creature, identity, brand } = req
  const lang = creature.language
  const rng = makeRng('ask', question, creature.name, identity.category)
  const persona = getPersonality(creature.personality)
  const bank = SHOPPER_EN[creature.personality]
  const g: GuardCtx = { facts: identity.productFacts, brand, language: lang }
  const kind = kindOf(identity.category, identity.productName)
  const noun = (kind.id === 'thing' ? identity.category : kind.noun).toLowerCase()
  const vars: Vars = { me: creature.name, anmp: withArticle(noun), mh: kind.habit }

  const best = bestCandidate(question, [...requestCandidates(req), ...identityCandidates(identity)])

  let out: AskResponse
  if (best) {
    const guess = best.source === 'model_inference'
    const fact = stripEnd(`${best.key}: ${best.value}`)
    let answer: string | undefined
    if (lang === 'en') answer = chooseLine(guess ? bank.guess : bank.fact, { ...vars, fact }, rng, [], g)
    else if (!guess) answer = presetFactLine(persona, lang, { name: creature.name, product: identity.productName ?? identity.category, fact }, rng)
    out = {
      answer: fit(answer ?? (guess ? L.guess : L.known)[lang](best.key, best.value), 600),
      supportingFacts: [fit(`${best.key}: ${best.value}`, 200)],
      confidence: guess ? 0.35 : 0.85,
      needsHumanReview: guess,
      emotion: (guess ? 'idle' : 'smug') satisfies Emotion,
    }
  } else {
    const line = lang === 'en' ? chooseLine(bank.missing, vars, rng, [], g) : MISSING_HX[creature.personality][lang === 'hi' ? 1 : 0]
    out = {
      answer: fit(line ?? L.unknown[lang], 600),
      supportingFacts: [],
      confidence: 0.1,
      needsHumanReview: true,
      emotion: 'sadness',
    }
  }
  return AskResponseSchema.parse(out)
}
