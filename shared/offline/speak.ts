/**
 * Offline speak. Deterministic, seeded by the message: a short responsive sentence (greeting / name / use /
 * thanks / ...) plus the personality's own sample lines and catchphrases from shared/personalities.ts.
 * Facts are only ever quoted from `verified` product facts (via the {fact} sample lines); the "what are you for"
 * answer is hedged because likelyUse is an inference.
 */
import { getPersonality, pickSampleLine } from '../personalities'
import { SpeakResponse as SpeakResponseSchema } from '../schemas'
import type { Emotion, Language, PersonalityId, SpeakRequest, SpeakResponse } from '../schemas'
import { makeRng } from './rng'
import { fit } from './text'

type Intent = 'greet' | 'who' | 'use' | 'howareyou' | 'thanks' | 'bye' | 'joke' | 'rude'

const INTENTS: Array<[Intent, RegExp]> = [
  ['thanks', /\b(thanks?|thank you|thx|shukriya|dhanyavaad|dhanyavad)\b|धन्यवाद|शुक्रिया/i],
  ['bye', /\b(bye|goodbye|see you|alvida|tata)\b|अलविदा|फिर मिलेंगे/i],
  ['howareyou', /\bhow are you\b|\b(kaise|kaisi) ho\b|\bkya haal\b|कैसे हो|कैसी हो|क्या हाल/i],
  ['who', /\bwho are you\b|\byour name\b|\bwhat are you\b|\bkaun ho\b|\btum kaun\b|\baap kaun\b|\bnaam kya\b|कौन हो|तुम्हारा नाम|आपका नाम|नाम क्या/i],
  ['use', /\bwhat do you do\b|\bwhat('?s| is) (this|it|that) for\b|\bwhat is your use\b|\bkya karte\b|\bkaam kya\b|\bkis kaam\b|क्या करते हो|किस काम/i],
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

/** gender-neutral phrasing in Hindi / Hinglish: the creature has no declared gender */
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
}

const USE_RESPONSE: Record<Language, (use: string) => string> = {
  en: (use) => `My best guess is: ${use}. My owner hasn't confirmed that, so check the label.`,
  hinglish: (use) => `Mera andaza hai: ${use}. Owner ne confirm nahi kiya, toh label check kar lena.`,
  hi: (use) => `मेरा अंदाज़ा है: ${use}। मालिक ने पक्का नहीं किया, इसलिए लेबल देख लें।`,
}

const NO_FACT_ACK: Record<Language, string> = {
  en: "That's all my owner told me, and I won't make things up.",
  hinglish: 'Itna hi owner ne bataya hai, aur main kuch banaunga nahi.',
  hi: 'मालिक ने बस इतना ही बताया है, और मैं कुछ गढ़ूँगा नहीं।',
}

/**
 * Séance prompts (src/engine/seance/intents.ts) start with "SEANCE TABLE:" and QUOTE another creature. Their quoted
 * words must not trigger the shopper-chat intent/emotion regexes (a quoted "thanks" is not a thank-you to us), and the
 * reply addresses the creature the prompt names ("Address X directly." / "X, a Y said:"; names without . or " only).
 */
const SEANCE_PREFIX = /^SEANCE TABLE:/
const SEANCE_TARGET = /[."]\s+(?:Address ([^."]{1,40}) directly\.|([^."]{1,40}), a [^."]{1,30} said: ")/
const seanceTarget = (message: string): string | undefined => {
  const m = SEANCE_TARGET.exec(message)
  return (m?.[1] ?? m?.[2])?.trim() || undefined
}

function detectIntent(message: string): Intent | undefined {
  for (const [intent, re] of INTENTS) if (re.test(message)) return intent
  return undefined
}

function detectEmotion(message: string, fallback: Emotion): Emotion {
  for (const [emotion, re] of EMOTION_RULES) if (re.test(message)) return emotion
  return fallback
}

const stripEnd = (s: string) => s.trim().replace(/[.!?।…]+$/u, '')
const vars = (name: string, product: string) => ({ '{name}': name, '{product}': product })
const subst = (t: string, v: Record<string, string>) => Object.entries(v).reduce((s, [k, val]) => s.replaceAll(k, val), t)

export function offlineSpeak(req: SpeakRequest): SpeakResponse {
  const { creature, identity, history, message } = req
  const lang = creature.language
  const persona = getPersonality(creature.personality)
  const product = identity.productName ?? identity.category
  const seedBase = [creature.name, creature.personality, message, history.length].join('|')
  const rng = makeRng('speak', seedBase)
  const seedNum = Math.floor(rng.next() * 1_000_000)

  // verified facts are the only ones a {fact} line may state
  const verifiedFacts = identity.productFacts.filter((f) => f.verified)
  const seance = SEANCE_PREFIX.test(message)
  // at a séance the creature talks to other products, not to a shopper: it does not recite its own product facts
  const fact = !seance && verifiedFacts.length ? rng.pick(verifiedFacts) : undefined
  const lineVars = { name: creature.name, product, fact: fact ? `${fact.key}: ${fact.value}` : undefined }

  const intent = seance ? undefined : detectIntent(message)
  const parts: string[] = []
  if (intent === 'use') {
    const use = stripEnd(identity.likelyUse.replace(/\(offline guess[^)]*\)/i, '')).replace(/^probably\s+/i, '')
    parts.push(USE_RESPONSE[lang](fit(use, 120)))
  } else if (intent) {
    parts.push(subst(RESPONSES[intent][lang], vars(creature.name, product)))
  }

  // persona flavour: avoid repeating a line the creature already said in this conversation
  const said = history.filter((h) => h.role === 'creature').map((h) => h.text)
  const catchphrase = creature.catchphrase?.trim() || rng.pick(persona.catchphrases[lang])
  const catchOk = !said.some((s) => s.includes(catchphrase))
  let line = ''
  if (intent) {
    // a responsive sentence already answers the user; the signature line is only seasoning
    if (catchOk && rng.chance(0.6)) parts.push(catchphrase)
  } else {
    const wantFact = fact !== undefined && (message.includes('?') || rng.chance(0.35))
    for (let k = 0; k < 8; k++) {
      line = pickSampleLine(persona, lang, wantFact ? lineVars : { ...lineVars, fact: undefined }, seedNum + k)
      if (!said.some((s) => s.includes(line))) break
    }
    const target = seance ? seanceTarget(message) : undefined
    parts.push(target ? `${target}, ${line}` : line)
    if (!fact && !seance && message.includes('?')) parts.push(NO_FACT_ACK[lang])
    // more signature lines when drama is high
    if (catchOk && rng.chance(Math.min(0.6, 0.1 + creature.sliders.drama / 250))) parts.push(catchphrase)
  }

  const text = fit(parts.filter(Boolean).join(' ').replace(/\{(?:name|product|fact)\}/g, '').replace(/\s+/g, ' '), 600)
  return SpeakResponseSchema.parse({
    text: text || '...',
    emotion: seance ? DEFAULT_EMOTION[creature.personality] : detectEmotion(message, DEFAULT_EMOTION[creature.personality]),
    language: lang,
  })
}
