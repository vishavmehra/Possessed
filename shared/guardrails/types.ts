/**
 * Guardrail types. Shared by the app and the Spirit Router worker.
 * Relative imports only, no DOM, no deps beyond zod (type-only here).
 */
import type { BrandProfile, Language, ProductFact } from '../schemas'

export type GuardrailReason =
  | 'medical_claim'
  | 'health_claim'
  | 'nutrition_claim'
  | 'safety_claim'
  | 'price_claim'
  | 'competitor_claim'
  | 'banned_word'
  | 'brand_restriction'
  | 'unsupported_fact'
  | 'prompt_injection'

export interface GuardrailFinding {
  reason: GuardrailReason
  /** the (normalised) text that triggered the rule */
  match: string
  /** index of the sentence in the checked text */
  sentence: number
  /** internal rule id, useful for debugging and tests */
  rule: string
}

export interface GuardrailResult {
  /** true when the text passed untouched (safeText === the input text) */
  ok: boolean
  /** true when nothing safe remained and safeText is only the neutral hedge (or empty) */
  blocked: boolean
  /** de-duplicated GuardrailReason codes, in order of first occurrence */
  reasons: string[]
  /** text that is safe to show / speak. Re-checking it always yields ok === true. */
  safeText: string
  /** optional detail for logs / UI; never required by consumers */
  findings?: GuardrailFinding[]
}

export interface GuardrailContext {
  facts: ProductFact[]
  brand?: BrandProfile
  language: Language
  mode: 'reply' | 'marketing'
}

/** Which family of claim a rule belongs to. Brand restrictions can make a topic "strict". */
export type ClaimTopic =
  | 'medical'
  | 'health'
  | 'nutrition'
  | 'safety'
  | 'price'
  | 'competitor'
  | 'eco'
  | 'awards'
  | 'guarantee'
  | 'performance'
  | 'origin'
  | 'puffery'

export interface ClaimRule {
  id: string
  reason: GuardrailReason
  topic: ClaimTopic
  /** global + unicode + case-insensitive; matched against the normalised sentence (original case kept) */
  re: RegExp
  /** a preceding "not / can't / never ..." turns the claim into a denial (default true) */
  negatable: boolean
  /** only enforced when mode === 'marketing' */
  marketingOnly: boolean
  /** extra predicate on the match (e.g. "captured target is capitalised") */
  check?: (m: RegExpExecArray) => boolean
  /** extra token sets (all tokens must appear in ONE verified fact) that count as support */
  support?: string[][] | ((m: RegExpExecArray) => string[][])
  /** claim is a number claim: every number in the match must appear in a verified fact (optionally matching ctx) */
  numeric?: boolean | { ctx: RegExp }
  /** set false to disable the generic "all content tokens appear in one verified fact" support (default true) */
  derive: boolean
}
