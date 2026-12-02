/**
 * Offline speak. Deterministic, seeded by the message and the conversation so far.
 *
 * Two kinds of conversation:
 *  - a SHOPPER chat (Possess, Haunt): the creature answers in its own voice, quotes a fact only when a VERIFIED fact
 *    matches the question, and says "that is not on my label" in character when none does (never a guess);
 *  - a SEANCE turn (src/engine/seance/intents.ts): the message names who is being answered and how (roast, argue,
 *    agree, flirt, derail). The reply addresses that creature by name, jokes about ITS product, and picks up one word it
 *    said, in the speaker's own turn of phrase (seanceBank.en.ts, bank.hx.ts).
 *
 * Every candidate line is checked against the deterministic guardrails before it is used, so a word echoed from the
 * other side of the conversation can never smuggle a claim into the reply. Hindi and Hinglish keep their own lines.
 */
import { getPersonality, pickSampleLine } from '../personalities'
import { SpeakResponse as SpeakResponseSchema } from '../schemas'
import type { Emotion, Language, PersonalityId, SpeakRequest, SpeakResponse } from '../schemas'
import { SEANCE_HX, MISSING_HX } from './bank.hx'
import { bestCandidate, realCandidates, topicOf } from './facts'
import { GENERIC_KIND, kindOf, withArticle } from './kinds'
import type { Kind } from './kinds'
import { chooseLine, lowerFirst, passes, presetFactLine } from './lines'
import type { GuardCtx, Vars } from './lines'
import { makeRng } from './rng'
import type { Rng } from './rng'
import { hookWord, parseSeance } from './seanceParse'
import type { SeanceCtx, SeanceIntent } from './seanceParse'
import { INTERRUPT_EN, SEANCE_EN } from './seanceBank.en'
import { SHOPPER_EN } from './shopperBank.en'
import { capitalize, fit } from './text'

type Intent = 'greet' | 'who' | 'use' | 'howareyou' | 'thanks' | 'bye' | 'joke' | 'rude' | 'compliment'

const INTENTS: Array<[Intent, RegExp]> = [
  ['thanks', /\b(thanks?|thank you|thx|shukriya|dhanyavaad|dhanyavad)\b|धन्यवाद|शुक्रिया/i],
  ['bye', /\b(bye|goodbye|see you|alvida|tata)\b|अलविदा|फिर मिलेंगे/i],
  ['howareyou', /\bhow are you\b|\bhow('?s| is) it going\b|\b(kaise|kaisi) ho\b|\bkya haal\b|कैसे हो|कैसी हो|क्या हाल/i],
  ['who', /\bwho are you\b|\byour name\b|\bwhat are you\b|\bkaun ho\b|\btum kaun\b|\baap kaun\b|\bnaam kya\b|कौन हो|तुम्हारा नाम|आपका नाम|नाम क्या/i],
  ['use', /\bwhat do you do\b|\bwhat('?s| is) (this|it|that) for\b|\bwhat is your use\b|\bkya karte\b|\bkaam kya\b|\bkis kaam\b|क्या करते हो|किस काम/i],
  ['compliment', /\b(you('?re| are) (so )?(cute|cool|beautiful|pretty|handsome|awesome|amazing|lovely|adorable|smart|great)|love you|i like you|pyaare?|sundar|mast ho)\b|प्यारे|प्यारा|सुंदर|खूबसूरत/i],
  ['joke', /\bjoke\b|\bfunny\b|make me laugh|\bchutkula\b|\bmazaak\b|चुटकुला|जोक/i],
  ['rude', /\b(stupid|dumb|ugly|boring|useless|idiot|bakwas|bekar)\b|बेकार|बकवास/i],
  ['greet', /\b(hi|hello|hey|hola|namaste|namaskar|yo)\b|नमस्ते|नमस्कार|हैलो|हाय/i],
]

const EMOTION_RULES: Array<[Emotion, RegExp]> = [
  ['laugh', /\b(haha+|lol|lmao|joke|funny|hasna)\b|हा हा|जोक/i],
  ['happy', /\b(thanks?|thank you|love|great|awesome|nice|amazing|shukriya|badhiya)\b|धन्यवाद|शुक्रिया|बढ़िया/i],
  ['anger', /\b(hate|stupid|dumb|ugly|useless|idiot|bakwas|bekar)\b|बेकार|बकवास/i],
  ['sadness', /\b(sad|alone|cry|lonely|dukhi)\b|उदास|दुखी/i],
  ['fear', /\b(scary|scared|ghost|haunt|dark|bhoot)\b|भूत|डर/i],
  ['surprise', /\b(wow|really|seriously|omg)\b|!\?|\?!/i],
]

const DEFAULT_EMOTION: Record<PersonalityId, Emotion> = {
  'dramatic-diva': 'shock',
  'sleepy-grandpa': 'idle',
  'hype-monster': 'happy',
  'savage-critic': 'smug',
  'gym-bro': 'happy',
  'royal-snob': 'smug',
  'bollywood-hero': 'surprise',
  'conspiracy-uncle': 'fear',
  'cosmic-oracle': 'idle',
  'shy-ghost': 'fear',
  'grumpy-pirate': 'anger',
  'nervous-intern': 'fear',
}

/** how a séance line feels, matching src/engine/seance INTENT_EMOTION */
const SEANCE_EMOTION: Record<SeanceIntent, Emotion> = { roast: 'smug', argue: 'anger', agree: 'happy', flirt: 'happy', derail: 'surprise', open: 'idle', answer: 'idle' }

/** gender-neutral phrasing in Hindi / Hinglish: these generic replies are used when a persona has no line of its own */
const RESPONSES: Record<Exclude<Intent, 'use'>, Record<Language, string>> = {
  greet: {
    en: "Hello! I'm {name}, your {product}.",
    hinglish: 'Namaste! Main {name} hoon, aapka {product}.',
    hi: 'नमस्ते! मैं {name} हूँ, आपका {product}।',
  },
  who: {
    en: "I'm {name}, a {product} with opinions.",
    hinglish: 'Main {name} hoon, ek {product} jiske paas opinions hain.',
    hi: 'मैं {name} हूँ, एक {product}, और मेरी अपनी राय है।',
  },
  howareyou: {
    en: 'Haunted, thanks for asking.',
    hinglish: 'Haunted hoon, poochne ka shukriya.',
    hi: 'भूतिया हूँ, पूछने का शुक्रिया।',
  },
  thanks: {
    en: "You're welcome. I accept attention as payment.",
    hinglish: 'Welcome! Dhyaan dene ka shukriya.',
    hi: 'स्वागत है! ध्यान देने का शुक्रिया।',
  },
  bye: {
    en: "Leaving already? I'll be right here, haunting.",
    hinglish: 'Jaa rahe ho? Main yahin hoon, haunt karte hue.',
    hi: 'जा रहे हैं? मैं यहीं हूँ, भूतिया अंदाज़ में।',
  },
  joke: {
    en: "I'd tell you a packaging joke, but it's still wrapped up.",
    hinglish: 'Packaging ka joke sunaata, par woh abhi wrapped hai.',
    hi: 'पैकेजिंग का जोक सुनाता, पर वो अभी रैप्ड है।',
  },
  rude: {
    en: 'Bold words for someone talking to a {product}.',
    hinglish: 'Ek {product} se aise baat? Bold ho tum.',
    hi: 'एक {product} से ऐसे बात? हिम्मत वाले हो।',
  },
  compliment: {
    en: 'Flattery accepted. Keep it coming.',
    hinglish: 'Shukriya! Aise hi taareef karte raho.',
    hi: 'शुक्रिया! ऐसे ही तारीफ़ करते रहो।',
  },
}

const USE_RESPONSE: Record<Language, (use: string) => string> = {
  en: (use) => `My best guess is: ${use}. My owner hasn't confirmed that, so check the label.`,
  hinglish: (use) => `Mera andaza hai: ${use}. Owner ne confirm nahi kiya, toh label check kar lena.`,
  hi: (use) => `मेरा अंदाज़ा है: ${use}। मालिक ने पक्का नहीं किया, इसलिए लेबल देख लें।`,
}

const USE_HEDGE = 'My owner has not confirmed that, so please check the label.'

const INTERRUPT_HX: Record<'hinglish' | 'hi', readonly string[]> = {
  hinglish: ['Ruko, ruko!', 'Ek second, beech mein bolna padega!'],
  hi: ['रुको, रुको!', 'एक सेकंड, बीच में बोलना पड़ेगा!'],
}

const QUESTION = /\?|^\s*(what|who|why|how|when|where|which|is|are|do|does|can|could|will|would)\b|\b(kya|kaise|kitna|kitne|kab|kahan|kyun|kaun)\b|क्या|कैसे|कितना|कितने|कब|कहाँ|क्यों|कौन/i

const stripEnd = (s: string) => s.trim().replace(/[.!?।…]+$/u, '')
const subst = (t: string, v: Record<string, string>) => Object.entries(v).reduce((s, [k, val]) => s.replaceAll(k, val), t)

function detectIntent(message: string): Intent | undefined {
  for (const [intent, re] of INTENTS) if (re.test(message)) return intent
  return undefined
}

function detectEmotion(message: string, fallback: Emotion): Emotion {
  for (const [emotion, re] of EMOTION_RULES) if (re.test(message)) return emotion
  return fallback
}

/** the object as a bare noun phrase: the kind's noun when the label is recognised, else a short label, else nothing */
function nounOf(label: string | undefined, kind: Kind): string | undefined {
  if (kind !== GENERIC_KIND) return kind.noun
  const t = (label ?? '').trim().toLowerCase()
  return t && t.length <= 24 && t.split(/\s+/).length <= 3 && !/[<>{}"\d]/.test(t) ? t : undefined
}

/** tokens about a product: {prefix}p bare noun, {prefix}h habit, {prefix}s signature */
function productVars(label: string | undefined, kind: Kind): { noun?: string; habit?: string; sig?: string } {
  const noun = nounOf(label, kind)
  return noun ? { noun, habit: kind.habit, sig: kind.sig } : {}
}

const asLine = (lang: Language, en: readonly string[], hx: readonly (readonly [string, string])[] | undefined): readonly string[] =>
  lang === 'en' || !hx ? en : hx.map((p) => (lang === 'hi' ? p[1] : p[0]))

/* ───────────────────────── séance ───────────────────────── */

function seanceReply(ctx: SeanceCtx, req: SpeakRequest, rng: Rng, said: readonly string[], g: GuardCtx): string {
  const { creature, identity } = req
  const lang = creature.language
  const pid = creature.personality
  const me = productVars(identity.productName ?? identity.category, kindOf(identity.category, identity.productName))
  const target = ctx.target
  const tKind = kindOf(ctx.targetProduct ?? '')
  const tp = productVars(ctx.targetProduct, tKind)
  const q = hookWord(ctx.quote, [creature.name, target ?? ''])
  const vars: Vars = {
    t: target,
    tp: tp.noun,
    antp: tp.noun ? withArticle(tp.noun) : undefined,
    Antp: tp.noun ? capitalize(withArticle(tp.noun)) : undefined,
    th: tp.habit,
    ts: tp.sig,
    me: creature.name,
    anmp: me.noun ? withArticle(me.noun) : undefined,
    Anmp: me.noun ? capitalize(withArticle(me.noun)) : undefined,
    q,
    topic: ctx.topic ? capitalize(stripEnd(ctx.topic)) : undefined,
  }

  const en = SEANCE_EN[pid][ctx.intent]
  const hx = SEANCE_HX[pid][ctx.intent]
  let line = chooseLine(asLine(lang, en, hx), vars, rng, said, g)
  // a named target must open the reply; plain lines get the name in front
  if (line && target && ctx.intent !== 'open' && !line.toLowerCase().startsWith(target.toLowerCase())) line = `${target}, ${lowerFirst(line)}`
  line ??= `${target ? `${target}, ` : ''}${pickSampleLine(getPersonality(pid), lang, { name: creature.name, product: identity.productName ?? identity.category }, rng.int(1000))}`

  if (ctx.interrupt) {
    const cut = lang === 'en' ? rng.pick(INTERRUPT_EN[pid]) : rng.pick(INTERRUPT_HX[lang])
    line = `${cut} ${line}`
  }
  return line
}

/* ───────────────────────── shopper chat ───────────────────────── */

function shopperReply(req: SpeakRequest, rng: Rng, said: readonly string[], g: GuardCtx): { text: string; intent: Intent | undefined } {
  const { creature, identity, message, brand } = req
  const lang = creature.language
  const pid = creature.personality
  const persona = getPersonality(pid)
  const bank = SHOPPER_EN[pid]
  const product = identity.productName ?? identity.category
  const kind = kindOf(identity.category, identity.productName)
  const noun = nounOf(identity.productName ?? identity.category, kind) ?? identity.category.toLowerCase()
  const baseVars = { name: creature.name, product }
  const seasoned = (line: string, chance: number): string => {
    // a signature catchphrase is only seasoning; it is skipped when the creature already said it
    const catchphrase = creature.catchphrase?.trim() || rng.pick(persona.catchphrases[lang])
    return !said.some((s) => s.includes(catchphrase)) && rng.chance(chance) ? `${line} ${catchphrase}` : line
  }
  const enVars: Vars = {
    me: creature.name,
    anmp: withArticle(noun),
    Anmp: capitalize(withArticle(noun)),
    mh: kind.habit,
    q: hookWord(message, [creature.name]),
    Q: capitalize(hookWord(message, [creature.name]) ?? ''),
  }

  const intent = detectIntent(message)
  const verified = [...identity.productFacts, ...(brand?.facts ?? [])].filter((f) => f.verified)
  const factOf = (f: { key: string; value: string }) => stripEnd(`${f.key}: ${f.value}`)

  const factReply = (f: { key: string; value: string }): string => {
    const fact = factOf(f)
    if (lang === 'en') {
      const l = chooseLine(bank.fact, { ...enVars, fact }, rng, said, g)
      if (l) return l
    }
    return presetFactLine(persona, lang, { ...baseVars, fact }, rng)
  }
  const missingReply = (): string => (lang === 'en' ? (chooseLine(bank.missing, enVars, rng, said, g) ?? 'That is not on my label, so I will not guess.') : MISSING_HX[pid][lang === 'hi' ? 1 : 0])

  if (intent === 'use') {
    const use = fit(stripEnd(identity.likelyUse.replace(/\(offline guess[^)]*\)/i, '')).replace(/^probably\s+/i, ''), 120)
    if (lang === 'en') {
      const line = chooseLine(bank.use, { ...enVars, use: lowerFirst(use) }, rng, said, g)
      if (line) return { text: /confirm|verif|label/i.test(line) ? line : `${line} ${USE_HEDGE}`, intent }
    } else if (passes(USE_RESPONSE[lang](use), g)) return { text: USE_RESPONSE[lang](use), intent }
    // the inferred use itself tripped a guardrail: say nothing about it rather than repeat it
    return { text: missingReply(), intent }
  }
  if (intent) {
    const key = intent
    if (lang === 'en') {
      const l = chooseLine(bank[key], enVars, rng, said, g)
      if (l) return { text: seasoned(l, 0.2), intent }
    }
    return { text: seasoned(subst(RESPONSES[intent][lang], { '{name}': creature.name, '{product}': product }), 0.6), intent }
  }

  if (QUESTION.test(message)) {
    const hit = bestCandidate(message, realCandidates(verified))
    if (hit) return { text: factReply(hit), intent }
    // a question about the product that the label does not answer gets an honest "not on my label"; small talk ("do you like pizza?") gets the creature's chatter
    if (topicOf(message) !== undefined) return { text: missingReply(), intent }
  }

  // a statement: sometimes volunteer a verified fact, otherwise react to a word of it
  if (verified.length && !QUESTION.test(message) && rng.chance(0.12)) return { text: factReply(rng.pick(verified)), intent }
  if (lang === 'en') {
    const l = chooseLine(bank.echo, enVars, rng, said, g)
    if (l) return { text: seasoned(l, 0.15), intent }
  }
  for (let k = 0; k < 8; k++) {
    const line = pickSampleLine(persona, lang, { ...baseVars, fact: undefined }, rng.int(1000) + k)
    if (!said.some((s) => s.includes(line))) return { text: seasoned(line, Math.min(0.6, 0.1 + creature.sliders.drama / 250)), intent }
  }
  return { text: seasoned(pickSampleLine(persona, lang, { ...baseVars, fact: undefined }, rng.int(1000)), 0.3), intent }
}

export function offlineSpeak(req: SpeakRequest): SpeakResponse {
  const { creature, identity, history, message, brand } = req
  const lang = creature.language
  const rng = makeRng('speak', creature.name, creature.personality, message, history.length)
  const said = history.filter((h) => h.role === 'creature').map((h) => h.text)
  const g: GuardCtx = { facts: identity.productFacts, brand, language: lang }

  const seance = parseSeance(message)
  let text: string
  let emotion: Emotion
  if (seance) {
    text = seanceReply(seance, req, rng, said, g)
    emotion = SEANCE_EMOTION[seance.intent]
  } else {
    const r = shopperReply(req, rng, said, g)
    text = r.text
    emotion = detectEmotion(message, DEFAULT_EMOTION[creature.personality])
  }

  return SpeakResponseSchema.parse({
    text: fit(text.replace(/\{(?:name|product|fact|me|t|tp|antp|Antp|th|ts|q|Q|topic|anmp|Anmp|mh|use)\}/g, '').replace(/\s+/g, ' '), 600) || '...',
    emotion,
    language: lang,
  })
}
