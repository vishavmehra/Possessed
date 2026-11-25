/** Brand screen copy that more than one component shares. In-world voice for headings, literal for states. No em dashes. */
import type { GuardrailReason } from '@shared/guardrails'
import { MODEL_REACH } from './brandDraft'

export const REASON_LABELS: Record<GuardrailReason, string> = {
  medical_claim: 'Medical claim',
  health_claim: 'Health claim',
  nutrition_claim: 'Nutrition claim',
  safety_claim: 'Safety claim',
  price_claim: 'Price claim',
  competitor_claim: 'Competitor claim',
  banned_word: 'Banned word',
  brand_restriction: 'Brand restriction',
  unsupported_fact: 'Unsupported fact',
  prompt_injection: 'Prompt injection',
}

/** a claim the creature may state once a verified fact backs it */
export const CLAIM_REASONS: ReadonlySet<string> = new Set([
  'medical_claim',
  'health_claim',
  'nutrition_claim',
  'safety_claim',
  'price_claim',
  'competitor_claim',
  'unsupported_fact',
])

export const reasonLabel = (r: string) => REASON_LABELS[r as GuardrailReason] ?? r

export const REASON_FIX: Partial<Record<GuardrailReason, string>> = {
  banned_word: 'Take it out of the line, or off the banned list.',
  brand_restriction: 'Your restriction blocks this. Reword the line or loosen the restriction.',
  medical_claim: 'Only a verified fact lets a creature say this.',
  health_claim: 'Only a verified fact lets a creature say this.',
  nutrition_claim: 'Only a verified fact lets a creature say this.',
  safety_claim: 'Only a verified fact lets a creature say this.',
  price_claim: 'Only a verified fact lets a creature say this.',
  competitor_claim: 'Comparisons need a verified fact. Better to leave them out.',
  unsupported_fact: 'Numbers and awards need a verified fact that contains them.',
}

export const ALWAYS_ON = ['Medical claims', 'Health claims', 'Nutrition claims', 'Safety claims', 'Price claims', 'Competitor claims'] as const

export const REACH_CAPTION = `Order matters. Conversations read the first ${MODEL_REACH.conversation.rules} rules, reel scripts the first ${MODEL_REACH.reel.rules}. The checker reads all of them.`

export const DISCLAIMER = 'Deterministic checker. It knows common claim shapes and your own words. It is not legal advice.'

export const SECTION_TITLES = {
  identity: 'Identity',
  voice: 'Voice',
  guardrails: 'Guardrails',
  facts: 'Product facts',
  endcard: 'End card',
  approval: 'Approval',
} as const

/**
 * Interface copy never carries an em dash. The shared hedge lines still do, so lines that come from the checker or
 * a creature are normalised for display only: the dash becomes a sentence break and the next letter is capitalised.
 * The stored and sent text is untouched.
 */
export function plainDashes(text: string): string {
  return text.replace(/(\S?)\s*\u2014\s*(\S?)/g, (_m, before: string, next: string) => `${before}${/[\u0900-\u097F]/.test(before) ? '\u0964' : '.'} ${next.toUpperCase()}`)
}