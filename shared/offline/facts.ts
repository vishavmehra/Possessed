/**
 * Question to fact matching shared by offline ask and offline speak. Keyword + synonym topic groups only: a fact is
 * returned when the question and the fact share a word or a topic, and NEVER otherwise (no guessing, no fuzzy claims).
 */
import type { AskRequest, ProductFact, ProductIdentity } from '../schemas'
import { tokenize } from './text'

/** words that carry no topic; removed from questions and facts before matching */
export const STOP = new Set(
  (
    'a an the is are was were be been it its this that these those of in on at to for from by with and or but if so as do does did can could ' +
    'will would should may might have has had what which who whom whose where when why how any some there here you your yours me my mine i we ' +
    'tell about please also very much many more most than then them they their ' +
    'kya hai hain ho hoga hogi hota hoti kaise kaisa kaisi kahan kab kyun kyu ye yeh woh wo mein me ka ki ke ko se par pe aur ya nahi nahin kuch koi ' +
    'क्या है हैं हो होगा होगी कैसे कहाँ कब क्यों यह ये वह वो में का की के को से पर और या नहीं कुछ कोई'
  ).split(' '),
)

/** topic groups: any member in the question connects to any member in a fact; the first member names the topic */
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

export const stem = (w: string) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w)

/** word (raw and stemmed form) -> topic groups */
const SYN_INDEX = new Map<string, number[]>()
SYNONYMS.forEach((group, i) => {
  for (const w of group) {
    for (const form of new Set([w, stem(w)])) SYN_INDEX.set(form, [...(SYN_INDEX.get(form) ?? []), i])
  }
})

export function contentTokens(s: string): string[] {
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

/** The name of the first topic a question touches ("price", "material"), if any. Latin groups only. */
export function topicOf(question: string): string | undefined {
  for (const i of groupsOf(contentTokens(question))) {
    const name = SYNONYMS[i]?.[0]
    if (name && /^[a-z]+$/.test(name)) return name
  }
  return undefined
}

export interface Candidate {
  key: string
  value: string
  source: ProductFact['source']
  /** pseudo facts derived from the identity (never verified) rank below real facts */
  pseudo: boolean
}

export function identityCandidates(id: ProductIdentity): Candidate[] {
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

export const MIN_SCORE = 2

/** The best candidate for a question, or undefined. Real facts win ties against pseudo facts; earlier facts win among equals. */
export function bestCandidate(question: string, pool: readonly Candidate[]): Candidate | undefined {
  const qTokens = contentTokens(question)
  const qGroups = groupsOf(qTokens)
  let best: { c: Candidate; s: number } | undefined
  for (const c of pool) {
    const s = score(qTokens, qGroups, c)
    if (s >= MIN_SCORE && (!best || s > best.s || (s === best.s && best.c.pseudo && !c.pseudo))) best = { c, s }
  }
  return best?.c
}

export const realCandidates = (facts: readonly ProductFact[]): Candidate[] =>
  facts.map((f) => ({ key: f.key, value: f.value, source: f.source, pseudo: false }))

/** every real fact of a request (product facts, then brand facts) as candidates */
export const requestCandidates = (req: Pick<AskRequest, 'identity' | 'brand'>): Candidate[] =>
  realCandidates([...req.identity.productFacts, ...(req.brand?.facts ?? [])])
