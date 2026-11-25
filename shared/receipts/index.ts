/**
 * Fact Receipts (FEATURE-PROPOSALS N2 / J4): show where a creature answer came from.
 *
 * `receiptFor` matches the answer's `AskResponse.supportingFacts` strings back to the product facts the caller
 * supplied and returns ONLY facts from that list, each with its real provenance (`verified` comes from the fact,
 * never from the model). It also records whether the brand-safety guardrail rewrote the line and the spirit mode,
 * so an offline or cached answer never looks like a live AI answer.
 *
 * Matching is deliberately strict: after normalising case, whitespace and punctuation, a supporting string must
 * equal the fact's "key value", its value, or its key. A string that ends in an ellipsis (the router and the
 * offline spirit truncate long citations with `fit`) may also match as a prefix of "key value". No fuzzy guessing.
 *
 * Shared code: relative imports only, no DOM APIs, no dependencies beyond the shared schema types.
 */
import type { AskResponse, ProductFact, SpiritMode } from '../schemas'

/** What the guardrail did to the line. Accepts `AskResponse.guardrail`, a plain "was rewritten" flag, or nothing. */
export type ReceiptGuardrail = boolean | AskResponse['guardrail'] | null | undefined

export type FactProvenance = 'verified' | 'unverified'

export interface ReceiptFact {
  key: string
  value: string
  source: ProductFact['source']
  /** 'verified' only when the input fact has `verified: true` */
  provenance: FactProvenance
  /** index of this fact in the `productFacts` array passed to `receiptFor` */
  index: number
}

export interface ReceiptMatch {
  /** the supporting string exactly as the answer cited it */
  supporting: string
  /** the fact it matched, or null when it matched none of `productFacts` */
  fact: ReceiptFact | null
}

export interface FactReceipt {
  /** distinct facts the answer used, in first-citation order. Always a subset of `productFacts`. */
  facts: ReceiptFact[]
  /** one entry per supporting string, in input order (empty when the guardrail blocked the line) */
  matches: ReceiptMatch[]
  /** supporting strings that matched no supplied fact; never shown as facts */
  unmatched: string[]
  /** true when at least one fact was cited */
  covered: boolean
  /** the guardrail changed the line (rewritten or blocked) */
  rewritten: boolean
  /** the guardrail blocked the line: only a hedge remains, so no fact is cited */
  blocked: boolean
  /** guardrail reason codes, de-duplicated, in input order */
  reasons: string[]
  mode: SpiritMode
  /** mode === 'live'. Offline and cache answers must say so in the UI. */
  live: boolean
}

export interface ReceiptCopyOptions {
  /** true only once the question was actually stored as a whisper (useAsk meta.whisper 'shared' or 'local') */
  questionLogged?: boolean
}

/** Lower-case, NFKC, every run of non letter / mark / number characters becomes one space, trimmed. */
export function normalizeFactText(s: string): string {
  return s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim()
}

const ELLIPSIS = /(?:\u2026|\.\.\.)\s*$/u
/** a truncated citation must keep at least this many normalised characters to match as a prefix */
export const MIN_PREFIX_CHARS = 3

interface Hay {
  kv: string
  v: string
  k: string
}

/** Rank of the match (lower is stronger), or -1 for no match. */
function matchRank(n: string, truncated: string | null, h: Hay): number {
  if (n === h.kv) return 0
  if (n === h.v) return 1
  if (n === h.k) return 2
  if (truncated !== null && truncated.length >= MIN_PREFIX_CHARS && h.kv.startsWith(truncated)) return 3
  return -1
}

function toReceiptFact(f: ProductFact, index: number): ReceiptFact {
  return { key: f.key, value: f.value, source: f.source, provenance: f.verified === true ? 'verified' : 'unverified', index }
}

/**
 * Build the receipt for one creature answer.
 * @param productFacts every fact the answer was allowed to use (product facts plus brand facts), as sent to /ask
 * @param supportingFacts `AskResponse.supportingFacts` from the spirit
 * @param guardrailOutcome `AskResponse.guardrail` (or the envelope guardrail, or a boolean "rewritten" flag)
 * @param spiritMode where the answer came from: live, cache or offline
 */
export function receiptFor(
  productFacts: readonly ProductFact[],
  supportingFacts: readonly string[] | undefined,
  guardrailOutcome: ReceiptGuardrail,
  spiritMode: SpiritMode,
): FactReceipt {
  const g = guardrailOutcome
  const rewritten = g === true || (typeof g === 'object' && g !== null)
  const blocked = typeof g === 'object' && g !== null && g.blocked === true
  const reasons: string[] = []
  if (typeof g === 'object' && g !== null) for (const r of g.reasons) if (!reasons.includes(r)) reasons.push(r)

  const hay: Hay[] = productFacts.map((f) => ({ kv: normalizeFactText(`${f.key} ${f.value}`), v: normalizeFactText(f.value), k: normalizeFactText(f.key) }))
  const matches: ReceiptMatch[] = []
  const unmatched: string[] = []
  const facts: ReceiptFact[] = []
  const cited = new Set<number>()

  // a blocked line is only a hedge: citing a label line under it would imply the label backs the hedge
  if (!blocked) {
    for (const s of supportingFacts ?? []) {
      const n = normalizeFactText(s)
      const truncated = ELLIPSIS.test(s) ? normalizeFactText(s.replace(ELLIPSIS, '')) : null
      let best = -1
      let bestRank = Number.POSITIVE_INFINITY
      if (n.length > 0) {
        hay.forEach((h, i) => {
          const r = matchRank(n, truncated, h)
          if (r >= 0 && r < bestRank) {
            best = i
            bestRank = r
          }
        })
      }
      const fact = best >= 0 ? productFacts[best] : undefined
      if (fact === undefined) {
        matches.push({ supporting: s, fact: null })
        unmatched.push(s)
        continue
      }
      const rf = toReceiptFact(fact, best)
      matches.push({ supporting: s, fact: rf })
      if (!cited.has(best)) {
        cited.add(best)
        facts.push(rf)
      }
    }
  }

  return { facts, matches, unmatched, covered: facts.length > 0, rewritten, blocked, reasons, mode: spiritMode, live: spiritMode === 'live' }
}

export const RECEIPT_COPY = {
  verified: 'verified',
  unverified: 'not verified',
  rewritten: 'Rewritten by the brand-safety filter',
  noMatch: 'Not on my label.',
  logged: 'This question was logged anonymously.',
  mode: { live: 'Live spirit', cache: 'Cached spirit answer', offline: 'Offline spirit' } satisfies Record<SpiritMode, string>,
} as const

/** "Key: value (verified)". Provenance is a word, never colour only. */
export function receiptFactLine(f: ReceiptFact): string {
  return `${f.key}: ${f.value} (${RECEIPT_COPY[f.provenance]})`
}

/**
 * Plain English receipt lines for the screen (text, so it is screen-reader reachable). Order: cited facts or the
 * no-match note, then the guardrail note, then the spirit mode. "Logged" is said only when the caller confirms it.
 */
export function receiptLines(r: FactReceipt, opts: ReceiptCopyOptions = {}): string[] {
  const lines = r.facts.map(receiptFactLine)
  if (!r.covered) lines.push(opts.questionLogged === true ? `${RECEIPT_COPY.noMatch} ${RECEIPT_COPY.logged}` : RECEIPT_COPY.noMatch)
  if (r.rewritten) lines.push(RECEIPT_COPY.rewritten)
  lines.push(RECEIPT_COPY.mode[r.mode])
  return lines
}
