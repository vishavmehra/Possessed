/**
 * Whispers — language guess for a shopper question: 'en' | 'hi' | 'hinglish'.
 *
 *  - 'hi'       predominantly Devanagari script
 *  - 'hinglish' romanised Hindi / Hindi-English code-mixing (or mixed scripts)
 *  - 'en'       everything else (also the default when there is no signal)
 *
 * Deterministic and explainable: script ratio + a lexicon of Hindi function words that are NOT English words.
 */
import type { Language } from '../schemas'
import { tokenize } from './normalize'

/** Romanised-Hindi words that are not English words (canonical spellings, see normalize.canonicalToken). */
const STRONG = new Set(
  `hai kya nahi kaise kitna kyun yeh woh bahut zyada accha sasta mehnga kimat daam mera meri mere aapka aapki aapke tera teri
  tumhara hoga hogi hota hoti hote chahiye sakta sakte sakti milega milegi milta milti lagta lagti karna karte karta karti kiya
  liye saath bina wala wali wale thoda thodi kaun kaunsa konsa kab kahan agar lekin magar isme iska iski uska uski isko usko isse
  abhi jaldi sirf phir wapas bhai yaar kharid pyaz lehsun cheeni doodh anda gehun mungfali teekha meetha khatta swad aur bhi toh
  mein kuch kuchh bhej bataiye batao batana bolo samajh dikhao dikhta rakhna rakhe ghar paise paisa chalega chalta sahi theek
  hum humein aap tum ismein usme isme`
    .split(/\s+/)
    .filter(Boolean),
)

/** Words that are Hindi particles but also plausible English tokens — count for less. */
const WEAK = new Set('ka ki ke ko se pe par ho na ya kar ek me to do tu main ji'.split(' '))

const DEVANAGARI = /\p{Script=Devanagari}/u
const LATIN = /\p{Script=Latin}/u

export interface LanguageGuess {
  language: Language
  /** 0..1 — how clear the signal is (0 when there are no letters at all) */
  confidence: number
  devanagariRatio: number
  /** Romanised-Hindi marker hits among Latin tokens */
  hinglishMarkers: number
}

export function detectLanguage(text: string): LanguageGuess {
  let deva = 0
  let latin = 0
  for (const ch of text) {
    if (DEVANAGARI.test(ch)) deva++
    else if (LATIN.test(ch)) latin++
  }
  const letters = deva + latin
  if (letters === 0) return { language: 'en', confidence: 0, devanagariRatio: 0, hinglishMarkers: 0 }

  const ratio = deva / letters
  const all = tokenize(text)
  const devaWords = all.filter((t) => DEVANAGARI.test(t)).length
  const tokens = all.filter((t) => /^[a-z]+$/.test(t))
  let strong = 0
  let weak = 0
  for (const t of tokens) {
    if (STRONG.has(t)) strong++
    else if (WEAK.has(t)) weak++
  }

  // Devanagari present: all-Hindi sentences are 'hi'; a sentence mixing scripts (e.g. "यह vegan है क्या") is code-mixed.
  if (devaWords > 0) {
    const wordRatio = devaWords / (devaWords + tokens.length)
    return wordRatio >= 0.8
      ? { language: 'hi', confidence: wordRatio, devanagariRatio: ratio, hinglishMarkers: strong }
      : { language: 'hinglish', confidence: 0.5 + (1 - wordRatio) / 2, devanagariRatio: ratio, hinglishMarkers: strong }
  }

  const n = Math.max(1, tokens.length)
  const score = (strong + 0.35 * weak) / n
  if (strong >= 2 || (strong >= 1 && score >= 0.2)) {
    return { language: 'hinglish', confidence: Math.min(1, 0.5 + score), devanagariRatio: ratio, hinglishMarkers: strong }
  }
  return { language: 'en', confidence: Math.min(1, 1 - score), devanagariRatio: ratio, hinglishMarkers: strong }
}

export function guessLanguage(text: string): Language {
  return detectLanguage(text).language
}

/**
 * Normalise a stored `Whisper.language` (free string such as 'en', 'en-IN', 'hi-IN', 'Hinglish') to our three buckets.
 * Returns null when it is unrecognised so callers can fall back to guessLanguage().
 */
export function parseLanguageTag(tag: string | undefined | null): Language | null {
  if (!tag) return null
  const t = tag.trim().toLowerCase()
  if (t === 'hinglish' || t === 'hi-latn' || t === 'hi-en' || t === 'hi_en') return 'hinglish'
  if (t === 'hi' || t.startsWith('hi-') || t.startsWith('hi_')) return 'hi'
  if (t === 'en' || t.startsWith('en-') || t.startsWith('en_')) return 'en'
  return null
}
