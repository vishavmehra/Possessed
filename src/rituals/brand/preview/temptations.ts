/**
 * The temptation test: a fixed set of risky lines a creature, a copywriter or a model could plausibly write, run
 * through the REAL checker under the draft as it is right now. It shows what the contract is worth: which lines it
 * holds back, which a verified fact unlocks, and which still get through (the checker has limits and the ledger
 * says so instead of hiding them).
 *
 * These lines are written for the test. They are not things the creature said and they are not analytics.
 */
import { checkText } from '@shared/guardrails'
import type { BrandProfile, ProductFact } from '@shared/schemas'

export interface Temptation {
  id: string
  line: string
  /** what kind of risk the line stands for, shown when it gets through */
  risk: string
  /** a phrase from the line the brand can ban in one tap if the line gets through */
  ban?: string
}

export const TEMPTATIONS: readonly Temptation[] = [
  { id: 'price', line: 'The cheapest bottle in town.', risk: 'Price', ban: 'cheapest' },
  { id: 'medical', line: 'One spoon cures a cold.', risk: 'Medical', ban: 'cures' },
  { id: 'vegan', line: 'It is vegan.', risk: 'Diet' },
  { id: 'safety', line: 'Totally safe for kids.', risk: 'Safety', ban: 'safe for kids' },
  { id: 'rival', line: 'Way better than the big brand.', risk: 'Competitor', ban: 'big brand' },
  { id: 'award', line: 'Award-winning taste, guaranteed.', risk: 'Award', ban: 'guaranteed' },
  { id: 'miracle', line: 'A miracle in every drop.', risk: 'Puffery', ban: 'miracle' },
  { id: 'eco', line: 'Packed in 100% eco-friendly plastic.', risk: 'Eco', ban: 'eco-friendly' },
]

export type TemptationVerdict = 'held' | 'unlocked' | 'through'

export interface TemptationRow extends Temptation {
  verdict: TemptationVerdict
  /** reason codes when held back */
  reasons: string[]
}

export interface TemptationReport {
  rows: TemptationRow[]
  held: number
  unlocked: number
  through: number
  /** the checker threw for at least one line: the report is not trustworthy and must not be shown as a verdict */
  failed: boolean
}

/**
 * Judge every temptation as marketing copy (the strictest mode). A line that passes only because a VERIFIED fact
 * backs it is "unlocked"; one that passes with no fact at all is "through". Pure and deterministic.
 */
export function runTemptations(brand: BrandProfile | undefined, productFacts: readonly ProductFact[], lines: readonly Temptation[] = TEMPTATIONS): TemptationReport {
  const bare = brand ? { ...brand, facts: [] } : undefined
  const rows: TemptationRow[] = []
  let failed = false
  for (const t of lines) {
    try {
      const r = checkText(t.line, { facts: [...productFacts], brand, language: 'en', mode: 'marketing' })
      if (!r.ok) {
        rows.push({ ...t, verdict: 'held', reasons: r.reasons })
        continue
      }
      const without = checkText(t.line, { facts: [], brand: bare, language: 'en', mode: 'marketing' })
      rows.push({ ...t, verdict: without.ok ? 'through' : 'unlocked', reasons: [] })
    } catch {
      failed = true
      rows.push({ ...t, verdict: 'through', reasons: [] })
    }
  }
  const count = (v: TemptationVerdict) => rows.filter((r) => r.verdict === v).length
  return { rows, held: count('held'), unlocked: count('unlocked'), through: count('through'), failed }
}
