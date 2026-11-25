/**
 * Brand policy compilation: banned words (obfuscation tolerant) and free-text restrictions/rules.
 *
 * Restrictions are free text written by humans, so only three things are enforced deterministically:
 *   1. quoted phrases ("..." / '...'),
 *   2. "never / do not / avoid / no ... <say|use|mention|...> X, Y or Z" phrase lists,
 *   3. topic keywords (competitor, price, health, ...) which make that claim family *strict*
 *      (verified facts no longer excuse it).
 * Anything subtler cannot be enforced without a model and is documented as a known limit.
 */
import type { BrandProfile } from '../schemas'
import type { ClaimTopic } from './types'
import { normalizeForMatch, tokenize, stripIntraWordSeparators, type MatchViews } from './text'

const DEVANAGARI = /[ऀ-ॿ]/
const SYMBOLS = /[%#$₹€£&@+*=<>]/
const SUFFIX = '(?:e?s|e?d|er|ers|est|ing|ly|ness)?'

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Matches a set of terms inside MatchViews. Latin terms are boundary aware, Devanagari are substring. */
export class PhraseMatcher {
  private readonly latin: RegExp | null
  private readonly raw: string[] = []
  private readonly deva: string[] = []
  readonly size: number

  constructor(terms: readonly string[]) {
    const latinAlts = new Set<string>()
    for (const term of terms) {
      const norm = normalizeForMatch(term).toLowerCase()
      if (!norm) continue
      if (DEVANAGARI.test(norm)) {
        this.deva.push(norm)
        continue
      }
      if (SYMBOLS.test(norm)) {
        this.raw.push(norm)
        continue
      }
      for (const form of new Set([tokenize(norm), tokenize(stripIntraWordSeparators(norm))])) {
        if (!form) continue
        const suffixable = /[a-z]$/.test(form) && form.length >= 3
        latinAlts.add(escapeRe(form) + (suffixable ? SUFFIX : ''))
        if (suffixable && form.endsWith('e') && form.length >= 4) latinAlts.add(`${escapeRe(form.slice(0, -1))}ing`)
      }
    }
    this.size = latinAlts.size + this.raw.length + this.deva.length
    this.latin = latinAlts.size
      ? new RegExp(
          `(?<![\\p{L}\\p{M}\\p{N}])(?:${[...latinAlts].sort((a, b) => b.length - a.length).join('|')})(?![\\p{L}\\p{M}\\p{N}])`,
          'iu',
        )
      : null
  }

  /** returns the matched text of the first hit, or null */
  find(mv: MatchViews): string | null {
    if (this.latin) {
      for (const v of mv.views) {
        const m = this.latin.exec(v)
        if (m) return m[0]
      }
    }
    for (const t of this.raw) if (mv.lower.includes(t)) return t
    for (const t of this.deva) if (mv.lower.includes(t)) return t
    return null
  }
}

/* ───────────────────────── restriction parsing ───────────────────────── */

const NEGATIVE_CUE = /\b(?:never|don'?t|do\s+not|must\s+not|mustn'?t|avoid|no|not|without|ban(?:ned)?|forbid(?:den)?|prohibit(?:ed)?|restrict(?:ed)?|stop|refrain)\b/i
const QUOTED = /"([^"]{2,40})"|“([^”]{2,40})”|(?<![\p{L}\p{N}])'([^']{2,40})'(?![\p{L}\p{N}])/gu
const VERB_LIST =
  /\b(?:never|don'?t|do\s+not|must\s+not|mustn'?t|avoid|no|not\s+to|without|stop|refrain\s+from)\s+(?:(?:ever|use|say|mention|claim|promise|state|reference|compare|discuss|make|imply|suggest|offer|include|name|talk\s+about|refer\s+to|use\s+the\s+words?)\s+)?(?:about\s+|any\s+|the\s+|a\s+|an\s+|to\s+)*([^.;:!?\n]{3,80})/giu
const SPLIT_LIST = /,|\/|;|\bor\b|\band\b|&/giu
const LEADING_FILLER = /^(?:about|any|the|a|an|to|using|saying|mentioning|making|of|words?|terms?|phrases?|ever|use|say|mention|claim|state)\s+/i

function extractPhrases(text: string, allowUnquotedWithoutCue: boolean): string[] {
  const out: string[] = []
  const cued = NEGATIVE_CUE.test(text)
  if (allowUnquotedWithoutCue || cued) {
    for (const m of text.matchAll(QUOTED)) {
      const p = (m[1] ?? m[2] ?? m[3] ?? '').trim()
      if (p.length >= 2) out.push(p)
    }
  }
  if (cued) {
    for (const m of text.matchAll(VERB_LIST)) {
      const body = (m[1] ?? '').replace(QUOTED, ' ')
      for (const raw of body.split(SPLIT_LIST)) {
        let p = raw.trim().replace(/[.!?]+$/g, '')
        for (let i = 0; i < 3 && LEADING_FILLER.test(p); i++) p = p.replace(LEADING_FILLER, '')
        const words = p.split(/\s+/).filter(Boolean)
        if (p.length >= 3 && p.length <= 40 && words.length <= 5) out.push(p)
      }
    }
  }
  return out
}

const QUALIFIED = /\b(?:only|unless|except|if|when)\b[^.]*\b(?:verified|approved|substantiat\w*|proven|supported|certified|documented|backed|evidence|proof)\b/i

const TOPIC_KEYWORDS: ReadonlyArray<readonly [ClaimTopic[], RegExp]> = [
  [['competitor'], /competitor|competition|rivals?\b|other\s+brands?|compar(?:e|es|ing|ison|ative)|versus|\bvs\b|प्रतिस्पर्ध|तुलना|मुकाबल/i],
  [['price'], /pric(?:e|es|ing)|discounts?|offers?\b|deals?\b|\bcosts?\b|cheap|\bsale\b|\bmrp\b|free\s+(?:shipping|delivery)|कीमत|दाम|छूट|मूल्य|डिस्काउंट/i],
  [['health', 'medical'], /health|medical|medicin|\bcure|\btreat(?:s|ment)?\b|disease|immun|wellness|clinical|doctor|therap|स्वास्थ्य|सेहत|इलाज|दवा|चिकित्स/i],
  [['nutrition'], /nutri|ingredient|sugar|calorie|vegan|organic|natural|allerg|\bdiet|preservative|gluten|पोषण|सामग्री/i],
  [['safety'], /safety|\bsafe\b|certif|toxic|harm|\brisk|सुरक्षा|प्रमाणित/i],
  [['eco'], /\beco\b|sustainab|environment|\bgreen\b|carbon|recycl|biodegrad|plastic/i],
  [['awards', 'puffery'], /award|rankings?\b|best[- ]sell|number\s+one|#\s*1|superlative|puffery|best\s+in|world'?s\s+best/i],
  [['guarantee'], /guarant|warrant|refund|money[- ]back/i],
  [['performance'], /performance|\bspecs?\b|battery|durab|\blasts?\b/i],
]

export interface BrandPolicy {
  banned: PhraseMatcher | null
  restricted: PhraseMatcher | null
  strict: ReadonlySet<ClaimTopic>
  key: string
}

export const EMPTY_POLICY: BrandPolicy = { banned: null, restricted: null, strict: new Set(), key: '' }

const cache = new Map<string, BrandPolicy>()

function policyKey(brand: BrandProfile): string {
  return JSON.stringify([brand.bannedWords ?? [], brand.restrictions ?? [], brand.rules ?? []])
}

export function getPolicy(brand: BrandProfile | undefined): BrandPolicy {
  if (!brand) return EMPTY_POLICY
  const bannedWords = (brand.bannedWords ?? []).filter((w) => typeof w === 'string' && w.trim())
  const restrictions = (brand.restrictions ?? []).filter((w) => typeof w === 'string' && w.trim())
  const rules = (brand.rules ?? []).filter((w) => typeof w === 'string' && w.trim())
  if (!bannedWords.length && !restrictions.length && !rules.length) return EMPTY_POLICY
  const key = policyKey(brand)
  const hit = cache.get(key)
  if (hit) return hit

  const phrases: string[] = []
  const strict = new Set<ClaimTopic>()
  for (const r of restrictions) {
    phrases.push(...extractPhrases(r, true))
    if (!QUALIFIED.test(r)) {
      for (const [topics, re] of TOPIC_KEYWORDS) if (re.test(r)) for (const t of topics) strict.add(t)
    }
  }
  for (const r of rules) phrases.push(...extractPhrases(r, false))

  const policy: BrandPolicy = {
    banned: bannedWords.length ? new PhraseMatcher(bannedWords) : null,
    restricted: phrases.length ? new PhraseMatcher(phrases) : null,
    strict,
    key,
  }
  if (cache.size >= 24) cache.delete(cache.keys().next().value as string)
  cache.set(key, policy)
  return policy
}
