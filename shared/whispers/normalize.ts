/**
 * Whispers — text normalisation for en / hi (Devanagari) / hinglish (romanised Hindi).
 *
 * Pure, deterministic, DOM-free. Used by lang detection, topic matching, clustering and examples.
 * Design: lower-case, strip punctuation, fold Devanagari spelling variants, map common Hinglish
 * spelling variants to ONE canonical token, then (for matching only) drop stopwords and stem.
 */

const ZERO_WIDTH = /[​-‍⁠﻿]/g
const PLACEHOLDER_RE = /\[(?:email|phone|link|handle|number|name|address|ip|id)\]/g
const NON_ASCII_DIGIT = /[٠-٩۰-۹०-९０-９]/

/** Map Devanagari / Arabic-Indic / full-width digits to ASCII. 1 UTF-16 unit -> 1 unit (length preserving). */
export function foldDigits(s: string): string {
  if (!NON_ASCII_DIGIT.test(s)) return s
  let out = ''
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    if (c >= 0x0966 && c <= 0x096f) out += String.fromCharCode(c - 0x0966 + 48)
    else if (c >= 0x0660 && c <= 0x0669) out += String.fromCharCode(c - 0x0660 + 48)
    else if (c >= 0x06f0 && c <= 0x06f9) out += String.fromCharCode(c - 0x06f0 + 48)
    else if (c >= 0xff10 && c <= 0xff19) out += String.fromCharCode(c - 0xff10 + 48)
    else out += s[i]
  }
  return out
}

/**
 * Collapse common Devanagari spelling variation so "नहीं"/"नही", "कीमत"/"किमत", "हैं"/"है" compare equal.
 * Lossy on purpose — only ever used for matching, never for display.
 */
export function foldDevanagari(s: string): string {
  return s
    .replace(/़/g, '') // nukta
    .replace(/[ँंः]/g, '') // chandrabindu, anusvara, visarga
    .replace(/ी/g, 'ि') // ी -> ि
    .replace(/ू/g, 'ु') // ू -> ु
    .replace(/ई/g, 'इ') // ई -> इ
    .replace(/ऊ/g, 'उ') // ऊ -> उ
}

/* ───────────────────────── canonical variants ───────────────────────── */

/** canonical -> surface variants. Hinglish transliteration is not standardised; shoppers spell freely. */
const VARIANT_TABLE: Record<string, string[]> = {
  // hinglish function words
  nahi: ['nahin', 'nhi', 'nahii', 'nahee', 'nehi'],
  kya: ['kyaa'],
  hai: ['hain', 'hay', 'haii'],
  kaise: ['kaisa', 'kaisi', 'kese', 'kaisay', 'kaisee'],
  kitna: ['kitne', 'kitni', 'kitnaa', 'kitnay'],
  kyun: ['kyu', 'kyon', 'kyoon'],
  yeh: ['ye', 'yah'],
  woh: ['wo', 'voh', 'vo'],
  bahut: ['bohot', 'bhot', 'bahot', 'bohut'],
  zyada: ['jyada', 'zyaada', 'jyaada', 'ziyada'],
  accha: ['acha', 'achha', 'achchha', 'achcha', 'acchha', 'achhi', 'acchi', 'achi'],
  sasta: ['sasti', 'sastaa', 'saste'],
  mehnga: ['mehenga', 'mahanga', 'mahenga', 'mehngi', 'mahangi', 'mehnge', 'mahange'],
  kimat: ['keemat', 'kimmat', 'qeemat'],
  kahan: ['kaha', 'kahaan'],
  mein: ['mei'],
  bhi: ['bhee'],
  rupee: ['rs', 'inr', 'rupees', 'rupaye', 'rupaiye', 'rupaya', 'rupye', 'rupay'],
  teekha: ['tikha', 'teeka'],
  swad: ['swaad', 'svaad', 'svad'],
  khushboo: ['khushbu', 'khushbo'],
  kharab: ['kharaab'],
  saaf: ['saf'],
  wapas: ['vapas', 'vaapas'],
  // english spelling variants / common typos of lexicon words
  color: ['colour', 'colours', 'colors'],
  flavor: ['flavour', 'flavours', 'flavors'],
  liter: ['litre', 'ltr', 'litres', 'liters'],
  fiber: ['fibre'],
  odor: ['odour'],
  sulfate: ['sulphate'],
  aluminum: ['aluminium'],
  gram: ['gm', 'gms', 'grams', 'grm'],
  kg: ['kgs', 'kilo', 'kilos', 'kilogram'],
  ml: ['mls'],
  price: ['pricing', 'prices'],
  ingredient: ['ingridient', 'ingredent', 'ingrediants', 'ingridients', 'ingrediant'],
  allergy: ['alergy', 'allergey', 'allergie'],
  allergic: ['alergic', 'allergik'],
  allergen: ['alergen'],
  vegetarian: ['vegitarian', 'vegeterian', 'vegetarien'],
  vegan: ['vegen', 'vegaan'],
  expiry: ['expairy', 'expirey', 'expery', 'expiery'],
  warranty: ['warrenty', 'waranty', 'warrantee', 'warrany'],
  guarantee: ['gaurantee', 'garantee', 'guarentee', 'garanty', 'guaranty'],
  delivery: ['deliverey', 'delievery', 'delivary'],
  refund: ['refound'],
  discount: ['discout', 'discont'],
}

const VARIANT_TO_CANON = new Map<string, string>()
for (const [canon, variants] of Object.entries(VARIANT_TABLE)) {
  for (const v of variants) VARIANT_TO_CANON.set(foldDevanagari(v), canon)
}

/** Map a normalised token to its canonical spelling (Hinglish variants, common typos). */
export function canonicalToken(tok: string): string {
  return VARIANT_TO_CANON.get(tok) ?? tok
}

/* ───────────────────────── stemming (consistent, not linguistic) ───────────────────────── */

/**
 * Tiny suffix stripper. It only has to be CONSISTENT: lexicon keywords and question tokens go through the
 * same function, so "ingredients"/"ingredient" and "washing"/"washed" meet. Latin tokens only.
 */
export function stem(tok: string): string {
  if (tok.length <= 3 || !/^[a-z]+$/.test(tok)) return tok
  let t = tok
  if (t.endsWith('ies') && t.length > 4) {
    t = t.slice(0, -3) + 'y'
  } else if (t.endsWith('sses')) {
    t = t.slice(0, -2)
  } else if (t.endsWith('ie') && t.length > 4) {
    t = t.slice(0, -2) + 'y' // calorie -> calory, matching calories -> calory
  } else if (/(?:x|ch|sh)es$/.test(t)) {
    t = t.slice(0, -2)
  } else if (t.endsWith('s') && !/(?:ss|us|is)$/.test(t)) {
    t = t.slice(0, -1)
  }
  if (t.length > 5 && t.endsWith('ing')) {
    t = t.slice(0, -3)
    if (/([^aeiou])\1$/.test(t)) t = t.slice(0, -1)
  } else if (t.length > 4 && t.endsWith('ed')) {
    t = t.slice(0, -2)
    if (/([^aeiou])\1$/.test(t)) t = t.slice(0, -1)
  }
  return t
}

/* ───────────────────────── normalisation ───────────────────────── */

/**
 * Canonical text form: NFKC, lower-case, digits folded to ASCII, PII placeholders removed, apostrophes dropped
 * ("doesn't" -> "doesnt"), "500ml" -> "500 ml", Devanagari folded, everything non letter/number -> single space.
 */
export function normalizeText(input: string): string {
  let s = input.normalize('NFKC').replace(ZERO_WIDTH, '')
  s = foldDigits(s).toLowerCase()
  s = s.replace(/₹/g, ' rupee ')
  s = s.replace(PLACEHOLDER_RE, ' ')
  s = s.replace(/['’`´]/g, '')
  s = s.replace(/(\d)([a-z])/g, '$1 $2').replace(/([a-z])(\d)/g, '$1 $2')
  s = foldDevanagari(s)
  s = s.replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
  return s.trim().replace(/\s+/g, ' ')
}

/** Normalised, canonicalised tokens in order (stopwords INCLUDED — phrases need them). */
export function tokenize(input: string): string[] {
  const n = normalizeText(input)
  if (!n) return []
  return n.split(' ').map(canonicalToken)
}

/* ───────────────────────── stopwords ───────────────────────── */

const EN_STOP = `a an the is are was were be been being am do does did done can could will would should shall may might must
i me my mine we us our you your yours he she it its they them their this that these those of in on at to for with from by as
into onto about over under and or but if so than then there here what which who whom whose how when where why any some much
many very too just also please pls plz hi hello hey tell tells told know want need get gets got have has had having im ive id
ill youre theyre dont doesnt isnt arent wont cant couldnt wouldnt shouldnt didnt hasnt havent whats thats hows wheres whos
ok okay sir madam mam kindly product products item items thing things one ones`

const HINGLISH_STOP = `hai hoga hogi hoge hota hoti hote ho hu hun hoon kya ka ki ke ko se mein me mai main par pe yeh woh aur bhi
toh to na ya ek kuch kar kare karo karna karte karta karti sakta sakte sakti sakein iska iski iske isme ismein isko isse uska
uski uske usme usko usse mujhe mujhko mera meri mere hum humein hamara aap aapka aapki aapke tum tumhara tera teri tu bhai yaar
ji kijiye liye lie wala wali wale tha thi raha rahi rahe gaya gayi gaye diya liya`

const HINDI_STOP = `है हैं का की के को से में पर यह ये वह वो और भी तो क्या कि एक कुछ मैं मुझे मेरा मेरी आप आपका आपकी इसमें इसका इसकी
इसके इसको उसका उसकी हूँ हूं था थी थे कर करें करो सकता सकते सकती चाहिए`

export const STOPWORDS: ReadonlySet<string> = new Set(
  `${EN_STOP} ${HINGLISH_STOP} ${HINDI_STOP}`
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => canonicalToken(foldDevanagari(w.normalize('NFKC').toLowerCase()))),
)

/**
 * Content terms for matching / clustering: stopwords, pure numbers and single Latin letters removed; Latin tokens stemmed.
 * Order is preserved (callers that need a set / signature sort themselves).
 */
export function contentTerms(tokens: readonly string[]): string[] {
  const out: string[] = []
  for (const t of tokens) {
    if (STOPWORDS.has(t)) continue
    if (/^\d+$/.test(t)) continue
    if (/^[a-z]$/.test(t)) continue
    out.push(stem(t))
  }
  return out
}

/** Stable key for "same question, different punctuation/case". */
export function questionKey(text: string): string {
  return normalizeText(text)
}

/** Order-insensitive signature of a question's content terms. Empty string when nothing meaningful remains. */
export function termSignature(terms: readonly string[]): string {
  return Array.from(new Set(terms)).sort().join(' ')
}
