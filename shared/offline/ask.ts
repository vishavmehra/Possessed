/**
 * Offline ask. Answers ONLY from the product facts (keyword + synonym matching). Anything else is an honest
 * "that is not on my label" with needsHumanReview = true. Never invents a fact; a model_inference fact is
 * hedged as a guess. Personality only adds a short, claim-free flourish.
 */
import { getPersonality } from '../personalities'
import { AskResponse as AskResponseSchema } from '../schemas'
import type { AskRequest, AskResponse, Emotion, Language, ProductFact, ProductIdentity } from '../schemas'
import { makeRng } from './rng'
import { fit, tokenize } from './text'

/** words that carry no topic; removed from questions and facts before matching */
const STOP = new Set(
  (
    'a an the is are was were be been it its this that these those of in on at to for from by with and or but if so as do does did can could ' +
    'will would should may might have has had what which who whom whose where when why how any some there here you your yours me my mine i we ' +
    'tell about please also very much many more most than then them they their ' +
    'kya hai hain ho hoga hogi hota hoti kaise kaisa kaisi kahan kab kyun kyu ye yeh woh wo mein me ka ki ke ko se par pe aur ya nahi nahin kuch koi ' +
    'क्या है हैं हो होगा होगी कैसे कहाँ कब क्यों यह ये वह वो में का की के को से पर और या नहीं कुछ कोई'
  ).split(' '),
)

/** topic groups: any member in the question connects to any member in a fact */
const SYNONYMS: string[][] = [
  ['price', 'cost', 'mrp', 'rate', 'kitna', 'kitne', 'paisa', 'paise', 'rupee', 'rupees', 'expensive', 'cheap', 'daam', 'dam', 'कीमत', 'क़ीमत', 'दाम', 'कितना', 'कितने'],
  ['vegan', 'plantbased', 'plant', 'dairyfree', 'वीगन'],
  ['vegetarian', 'veg', 'nonveg', 'meat', 'शाकाहारी'],
  ['ingredient', 'ingredients', 'contain', 'contains', 'sugar', 'salt', 'allergen', 'allergens', 'allergy', 'gluten', 'nut', 'nuts', 'peanut', 'dairy', 'milk', 'egg', 'soy', 'सामग्री'],
  ['material', 'made', 'composition', 'plastic', 'glass', 'steel', 'metal', 'ceramic', 'cotton', 'leather', 'fabric', 'aluminium', 'aluminum', 'wood', 'सामग्री'],
  ['size', 'dimension', 'dimensions', 'height', 'width', 'weight', 'heavy', 'big', 'small', 'capacity', 'volume', 'ml', 'litre', 'liter', 'gram', 'grams', 'kg', 'वज़न', 'वजन', 'साइज़'],
  ['warranty', 'guarantee', 'return', 'refund', 'replace', 'replacement', 'वारंटी'],
  ['expiry', 'expire', 'expires', 'shelf', 'shelflife', 'fresh', 'freshness', 'एक्सपायरी'],
  ['colour', 'color', 'colours', 'colors', 'shade', 'रंग'],
  ['use', 'used', 'usage', 'purpose', 'works', 'work', 'kaam', 'istemal', 'upyog', 'उपयोग', 'इस्तेमाल'],
  ['brand', 'maker', 'company', 'manufacturer', 'manufactured', 'ब्रांड', 'कंपनी'],
  ['safe', 'safety', 'kids', 'children', 'child', 'baby', 'pregnant', 'toxic', 'सुरक्षित'],
  ['origin', 'country', 'india', 'imported', 'import', 'kahan', 'देश'],
  ['battery', 'charge', 'charging', 'power', 'watt', 'बैटरी'],
  ['wash', 'washable', 'clean', 'dishwasher', 'microwave', 'oven'],
]

const stem = (w: string) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w)

/** word (raw and stemmed form) -> topic groups */
const SYN_INDEX = new Map<string, number[]>()
SYNONYMS.forEach((group, i) => {
  for (const w of group) {
    for (const form of new Set([w, stem(w)])) SYN_INDEX.set(form, [...(SYN_INDEX.get(form) ?? []), i])
  }
})

function contentTokens(s: string): string[] {
  return tokenize(s)
    .map(stem)
    .filter((w) => w.length > 1 && !STOP.has(w))
}

/** topic groups reached by a set of tokens */
function groupsOf(tokens: string[]): Set<number> {
  const g = new Set<number>()
  for (const t of tokens) for (const i of SYN_INDEX.get(t) ?? []) g.add(i)
  return g
}

interface Candidate {
  key: string
  value: string
  source: ProductFact['source']
  /** pseudo facts derived from the identity (never verified) rank below real facts */
  pseudo: boolean
}

function identityCandidates(id: ProductIdentity): Candidate[] {
  const c: Candidate[] = []
  const add = (key: string, value: string | undefined) => {
    if (value && value.trim()) c.push({ key, value: value.trim(), source: 'model_inference', pseudo: true })
  }
  add('category', id.category)
  add('brand', id.brandGuess)
  add('product name', id.productName)
  add('material', id.material)
  add('use', id.likelyUse)
  add('target buyer', id.targetBuyer)
  return c
}

function score(qTokens: string[], qGroups: Set<number>, c: Candidate): number {
  const keyTokens = contentTokens(c.key)
  const valTokens = contentTokens(c.value)
  const qSet = new Set(qTokens)
  let s = 0
  for (const t of keyTokens) if (qSet.has(t)) s += 2
  for (const t of valTokens) if (qSet.has(t)) s += 1
  const cGroups = groupsOf([...keyTokens, ...valTokens])
  const keyGroups = groupsOf(keyTokens)
  for (const g of qGroups) {
    if (keyGroups.has(g)) s += 2
    else if (cGroups.has(g)) s += 1
  }
  return s
}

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

const MIN_SCORE = 2

export function offlineAsk(req: AskRequest): AskResponse {
  const { question, creature, identity, brand } = req
  const lang = creature.language
  const rng = makeRng('ask', question, creature.name, identity.category)
  const persona = getPersonality(creature.personality)

  const qTokens = contentTokens(question)
  const qGroups = groupsOf(qTokens)

  const real: Candidate[] = [...identity.productFacts, ...(brand?.facts ?? [])].map((f) => ({
    key: f.key,
    value: f.value,
    source: f.source,
    pseudo: false,
  }))
  const pool = [...real, ...identityCandidates(identity)]

  let best: { c: Candidate; s: number } | undefined
  for (const c of pool) {
    const s = score(qTokens, qGroups, c)
    // real facts win ties against pseudo facts; earlier facts win among equals
    if (s >= MIN_SCORE && (!best || s > best.s || (s === best.s && best.c.pseudo && !c.pseudo))) best = { c, s }
  }

  let answer: string
  let emotion: Emotion
  let out: AskResponse
  if (best) {
    const guess = best.c.source === 'model_inference'
    answer = (guess ? L.guess[lang] : L.known[lang])(best.c.key, best.c.value)
    emotion = guess ? 'idle' : 'smug'
    out = {
      answer: fit(answer, 600),
      supportingFacts: [fit(`${best.c.key}: ${best.c.value}`, 200)],
      confidence: guess ? 0.35 : 0.85,
      needsHumanReview: guess,
      emotion,
    }
  } else {
    // a short, claim-free flourish from the persona keeps the character without adding information
    const flourish = rng.pick(persona.catchphrases[lang])
    answer = `${L.unknown[lang]} ${flourish}`
    out = {
      answer: fit(answer, 600),
      supportingFacts: [],
      confidence: 0.1,
      needsHumanReview: true,
      emotion: 'sadness',
    }
  }
  return AskResponseSchema.parse(out)
}
