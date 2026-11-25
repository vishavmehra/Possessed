/**
 * Fact matching: decides whether a *verified* product/brand fact supports a claim.
 *
 * This is lexical containment, NOT semantic entailment (see docs/_handoff/GUARD.md, "known limits").
 */
import type { ProductFact } from '../schemas'
import type { ClaimRule } from './types'
import { normalizeForMatch } from './text'

export interface IndexedFact {
  tokens: Set<string>
  /** the fact refuses / negates something ("not vegan", "no") so it can never support a claim */
  negated: boolean
  /** normalised lowercase "key value" text, used for context tests */
  text: string
}
export type FactIndex = IndexedFact[]

const STOP = new Set([
  'the', 'a', 'an', 'of', 'in', 'to', 'for', 'with', 'your', 'you', 'is', 'are', 'and', 'or', 'by', 'as', 'on', 'it', 'its', 'this', 'that', 'all', 'any',
  'every', 'help', 'helps', 'also', 'really', 'very', 'totally', 'completely', 'absolutely', 'fully', 'entirely', 'over', 'more', 'than', 'nearly',
  'almost', 'around', 'about', 'happy', 'satisfied', 'loyal', 'delighted', 'from', 'at', 'up', 'upto', 'only', 'just', 'be', 'been', 'can', 'will',
  'our', 'my', 'we', 'i', 'rs', 'inr', 'usd', 'eur', 'gbp', 'rupee', 'rupees', 'dollar', 'dollars', 'buck', 'bucks', 'euro', 'euros', 'pound', 'pounds',
  'का', 'की', 'के', 'से', 'में', 'है', 'और', 'को', 'पर', 'यह', 'ये', 'भी', 'बिल्कुल', 'पूरी', 'तरह', 'सबसे', 'ही', 'बहुत', 'कोई', 'हर', 'सभी',
  'ke', 'ki', 'ka', 'se', 'mein', 'me', 'hai', 'aur', 'bilkul', 'sabse', 'bahut', 'ye', 'yeh', 'ko', 'par', 'bhi', 'hain', 'liye', 'lie',
])

const NEGATORS = new Set(['not', 'never', 'nahi', 'nahin', 'nhi', 'नहीं', 'नही', 'cannot', 'cant', 'isnt', 'doesnt', 'dont'])
const NEGATIVE_VALUES = new Set(['no', 'false', 'none', 'nil', 'n/a', 'na', 'नहीं', 'nahi', 'not available', 'unknown'])

export function normNum(t: string): string {
  const n = Number.parseFloat(t.replace(/,/g, ''))
  return Number.isFinite(n) ? String(n) : t
}

/** light stemmer: plural/-ies; numbers canonicalised; Devanagari untouched */
export function stemToken(t: string): string {
  if (/^\d/.test(t)) return normNum(t)
  if (/[ऀ-ॿ]/.test(t)) return t
  if (t.length > 4 && t.endsWith('ies')) return `${t.slice(0, -3)}y`
  if (t.length > 3 && /(?:ch|sh|x|s|z)es$/.test(t)) return t.slice(0, -2)
  if (t.length > 3 && t.endsWith('s') && !t.endsWith('ss')) return t.slice(0, -1)
  return t
}

const TOKEN_RE = /\d+(?:[.,]\d+)*|[\p{L}\p{M}]+(?:-[\p{L}\p{M}]+)*/gu

/** lowercase stemmed tokens; hyphenated words also contribute their joined form ("sugar-free" -> sugarfree) */
export function tokensOf(text: string): string[] {
  const norm = normalizeForMatch(text).toLowerCase().replace(/'/g, '')
  const out: string[] = []
  for (const raw of norm.match(TOKEN_RE) ?? []) {
    if (raw.includes('-')) {
      const parts = raw.split('-')
      for (const p of parts) out.push(stemToken(p))
      out.push(stemToken(parts.join('')))
    } else {
      out.push(stemToken(raw))
    }
  }
  return out
}

/** tokens that must be backed by a fact for `matchText` to count as supported */
export function derivedTokens(matchText: string): string[] {
  const stripped = matchText.replace(/100\s*%/g, ' ')
  const out: string[] = []
  for (const t of tokensOf(stripped)) if (!STOP.has(t) && t.length > 0) out.push(t)
  return [...new Set(out)]
}

export function buildFactIndex(...lists: ReadonlyArray<ReadonlyArray<ProductFact> | undefined>): FactIndex {
  const out: FactIndex = []
  const seen = new Set<string>()
  for (const list of lists) {
    if (!list) continue
    for (const f of list) {
      if (!f || f.verified !== true) continue
      const key = `${f.key}\u0001${f.value}`
      if (seen.has(key)) continue
      seen.add(key)
      const tokens = new Set(tokensOf(`${f.key} ${f.value}`))
      const value = normalizeForMatch(String(f.value)).toLowerCase()
      const negated = NEGATIVE_VALUES.has(value) || [...tokens].some((t) => NEGATORS.has(t))
      out.push({ tokens, negated, text: normalizeForMatch(`${f.key} ${f.value}`).toLowerCase() })
    }
  }
  return out
}

export function prepAlts(alts: string[][]): string[][] {
  return alts.map((a) => a.flatMap((t) => tokensOf(t)))
}

/** true when a verified fact supports the matched claim */
export function claimSupported(rule: ClaimRule, m: RegExpExecArray, idx: FactIndex): boolean {
  if (idx.length === 0) return false
  const live = idx.filter((f) => !f.negated)
  if (live.length === 0) return false

  const rawAlts = typeof rule.support === 'function' ? rule.support(m) : rule.support
  if (rawAlts && rawAlts.length) {
    const alts = typeof rule.support === 'function' ? prepAlts(rawAlts) : rawAlts
    if (alts.some((a) => a.length > 0 && live.some((f) => a.every((t) => f.tokens.has(t))))) return true
  }
  if (!rule.derive) return false

  const toks = derivedTokens(m[0])
  if (toks.length === 0) return false
  if (rule.numeric) {
    const nums = toks.filter((t) => /^\d/.test(t))
    if (nums.length === 0) return false
    const ctx = typeof rule.numeric === 'object' ? rule.numeric.ctx : undefined
    return nums.every((n) => live.some((f) => f.tokens.has(n) && (!ctx || ctx.test(f.text))))
  }
  return live.some((f) => toks.every((t) => f.tokens.has(t)))
}
