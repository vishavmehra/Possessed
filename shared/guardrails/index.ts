/**
 * POSSESSED guardrails - deterministic brand-safety layer (no AI).
 *
 *   checkText(text, ctx)           -> rewrite / block unsupported claims, banned words, brand restrictions
 *   sanitizeUserInput(text)        -> neutralise prompt-injection in shopper / user input
 *   requiresHumanApproval(b, kind) -> brand approval workflow switch
 *
 * Shared by the app and the Spirit Router worker: relative imports only, no DOM, no deps beyond zod
 * (type imports only). Rules and honest limits: docs/_handoff/GUARD.md.
 */
import type { BrandProfile, Language } from '../schemas'
import type { GuardrailContext, GuardrailFinding, GuardrailResult } from './types'
import { RULES } from './lexicon'
import { buildFactIndex, claimSupported, type FactIndex } from './facts'
import { getPolicy, type BrandPolicy } from './brand'
import { detectOutputInjection } from './injection'
import { collapseLetterRuns, endsWithTerminator, hasAlnum, leetViews, makeViews, normalizeForMatch, splitSentences, type SentencePart } from './text'

export type { GuardrailReason, GuardrailResult, GuardrailFinding, GuardrailContext, ClaimTopic } from './types'
export { sanitizeUserInput, detectOutputInjection, MAX_USER_INPUT_CHARS } from './injection'

/* ───────────────────────── neutral hedges ───────────────────────── */

/**
 * Persona-neutral replacement for a sentence that cannot be said. Tried in order; the first one that
 * passes the SAME checks (banned words, restrictions, claims) for this brand is used, so the output
 * of checkText is always re-checkable. Verified by tests for every language.
 */
export const HEDGES: Record<Language, readonly string[]> = {
  en: [
    "I can't promise that — check the label.",
    "Can't vouch for that one — best to check the label.",
    'Not something I can confirm — please check with the brand.',
    'Check the pack for details.',
  ],
  hinglish: [
    'Iska vaada nahi kar sakte — label check kar lijiye.',
    'Ye confirm nahi ho sakta — brand se check kar lijiye.',
    'Label ek baar check kar lijiye.',
  ],
  hi: [
    'इसका वादा नहीं किया जा सकता — कृपया लेबल देखें।',
    'इसकी पुष्टि नहीं हो सकती — कृपया ब्रांड से पूछें।',
    'कृपया लेबल देखें।',
  ],
}

/* ───────────────────────── negation ───────────────────────── */

const FILLER =
  'really|actually|ever|necessarily|exactly|truly|quite|even|always|fully|completely|entirely|totally|that|this|it|be|been|being|a|an|the|any|so|too|very|claim|claims|claiming|claimed|promise|promises|say|saying|guarantee|guarantees|to|can|could|will|would|do|does|did|are|is|was|were|have|has|had|you|we|i|they|he|she|my|our|your|its|their|us|me|also|either|still|yet'
const NEG_PREFIX = new RegExp(
  `(?:^|[\\s,;(])(?:not|no|never|cannot|can't|cant|won't|wont|doesn't|doesnt|don't|dont|isn't|isnt|aren't|arent|wasn't|weren't|didn't|didnt|couldn't|wouldn't|shouldn't|haven't|hasn't|nor|neither|without|nahi|nahin|nhi|नहीं|नही|मत)(?:\\s+(?:${FILLER})){0,3}\\s*$`,
  'iu',
)
const NEG_SUFFIX = /^(?:\s+[\p{L}\p{M}]+){0,3}?\s+(?:नहीं|नही|मत|nahi|nahin|nhi)(?![\p{L}\p{M}])/iu

function isNegated(view: string, start: number, end: number): boolean {
  if (NEG_PREFIX.test(view.slice(Math.max(0, start - 60), start))) return true
  return NEG_SUFFIX.test(view.slice(end, end + 40))
}

/* ───────────────────────── per-sentence evaluation ───────────────────────── */

function claimViews(sentence: string): string[] {
  const base = normalizeForMatch(sentence)
  const set = new Set<string>([base])
  const collapsed = collapseLetterRuns(base)
  if (collapsed !== base) set.add(collapsed)
  for (const l of leetViews(base)) set.add(l)
  return [...set]
}

function evaluateSentence(
  sentence: string,
  index: number,
  ctx: GuardrailContext,
  policy: BrandPolicy,
  facts: FactIndex,
): GuardrailFinding[] {
  const findings: GuardrailFinding[] = []
  if (!hasAlnum(sentence)) return findings

  if (policy.banned || policy.restricted) {
    const mv = makeViews(sentence)
    const banned = policy.banned?.find(mv)
    if (banned) findings.push({ reason: 'banned_word', match: banned, sentence: index, rule: 'brand.banned' })
    const restricted = policy.restricted?.find(mv)
    if (restricted) findings.push({ reason: 'brand_restriction', match: restricted, sentence: index, rule: 'brand.restriction' })
  }

  const inj = detectOutputInjection(sentence)
  if (inj) findings.push({ reason: 'prompt_injection', match: inj, sentence: index, rule: 'output.injection' })

  const views = claimViews(sentence)
  const marketing = ctx.mode === 'marketing'
  for (const rule of RULES) {
    if (rule.marketingOnly && !marketing) continue
    let hit = false
    for (const view of views) {
      rule.re.lastIndex = 0
      let m: RegExpExecArray | null
      while ((m = rule.re.exec(view)) !== null) {
        if (m[0].length === 0) {
          rule.re.lastIndex++
          continue
        }
        if (rule.check && !rule.check(m)) continue
        if (rule.negatable && isNegated(view, m.index, m.index + m[0].length)) continue
        const strict = policy.strict.has(rule.topic)
        const supported = claimSupported(rule, m, facts)
        if (supported && !strict) continue
        findings.push({ reason: supported ? 'brand_restriction' : rule.reason, match: m[0], sentence: index, rule: rule.id })
        hit = true
        break
      }
      if (hit) break
    }
  }
  return findings
}

interface Evaluation {
  parts: SentencePart[]
  flagged: boolean[]
  findings: GuardrailFinding[]
}

function evaluate(text: string, ctx: GuardrailContext, policy: BrandPolicy, facts: FactIndex): Evaluation {
  const parts = splitSentences(text)
  const flagged: boolean[] = []
  const findings: GuardrailFinding[] = []
  parts.forEach((p, i) => {
    const f = evaluateSentence(p.text, i, ctx, policy, facts)
    flagged.push(f.length > 0)
    findings.push(...f)
  })
  return { parts, flagged, findings }
}

/* ───────────────────────── hedge selection ───────────────────────── */

const hedgeCache = new Map<string, string>()

function chooseHedge(ctx: GuardrailContext, policy: BrandPolicy): string {
  const key = `${ctx.language}\u0001${ctx.mode}\u0001${policy.key}`
  const hit = hedgeCache.get(key)
  if (hit !== undefined) return hit
  const noFacts: FactIndex = []
  let chosen = ''
  for (const candidate of HEDGES[ctx.language] ?? HEDGES.en) {
    if (evaluateSentence(candidate, 0, ctx, policy, noFacts).length === 0) {
      chosen = candidate
      break
    }
  }
  if (hedgeCache.size >= 64) hedgeCache.delete(hedgeCache.keys().next().value as string)
  hedgeCache.set(key, chosen)
  return chosen
}

/* ───────────────────────── rebuild ───────────────────────── */

function rebuild(parts: SentencePart[], flagged: boolean[], hedge: string): string {
  const pieces: { text: string; gap: string; hedge: boolean }[] = []
  parts.forEach((p, i) => {
    if (!flagged[i]) {
      pieces.push({ text: p.text, gap: p.gap, hedge: false })
      return
    }
    const last = pieces[pieces.length - 1]
    if (hedge && !(last && last.hedge)) {
      // the hedge must start its own sentence so it can never merge with the text before it
      if (last && !last.hedge && !endsWithTerminator(last.text) && !last.gap.includes('\n')) last.text += '.'
      pieces.push({ text: hedge, gap: p.gap, hedge: true })
    } else if (last) {
      last.gap = p.gap
    }
  })
  return pieces.map((p, k) => (k < pieces.length - 1 ? p.text + (p.gap || ' ') : p.text)).join('')
}

/* ───────────────────────── public API ───────────────────────── */

/**
 * Check model / template text against deterministic guardrails.
 *
 * - `ok`      : nothing found; `safeText` is the input unchanged.
 * - otherwise : offending sentences are replaced by one persona-neutral hedge; `reasons` lists why.
 * - `blocked` : nothing safe remained, `safeText` is only the hedge (or '' if the brand's own banned
 *               words rule out every hedge).
 * Invariant (property-tested): checkText(result.safeText, ctx).ok === true.
 */
export function checkText(text: string, ctx: GuardrailContext): GuardrailResult {
  const input = typeof text === 'string' ? text : ''
  if (!hasAlnum(input)) return { ok: true, blocked: false, reasons: [], safeText: input }

  const policy = getPolicy(ctx.brand)
  const facts = buildFactIndex(ctx.facts, ctx.brand?.facts)
  const first = evaluate(input, ctx, policy, facts)
  if (first.findings.length === 0) return { ok: true, blocked: false, reasons: [], safeText: input }

  const hedge = chooseHedge(ctx, policy)
  const anyKept = first.parts.some((p, i) => !first.flagged[i] && hasAlnum(p.text))
  let safeText = anyKept ? rebuild(first.parts, first.flagged, hedge) : hedge
  let blocked = !anyKept

  // safety net: the rebuilt text must itself pass (cross-sentence effects, exotic whitespace)
  if (!blocked) {
    const again = evaluate(safeText, ctx, policy, facts)
    if (again.findings.length > 0) {
      safeText = hedge
      blocked = true
    }
  }

  const reasons: string[] = []
  for (const f of first.findings) if (!reasons.includes(f.reason)) reasons.push(f.reason)
  return { ok: false, blocked, reasons, safeText, findings: first.findings }
}

/**
 * Does generated content of this kind need a human to approve it before it is published?
 * - 'reel' / 'card' are promotional content: draft until approved when the brand asks for it
 *   (docs/16 section 14, "Review workflow").
 * - 'reply' is live shopper Q&A and cannot be queued; it is protected by checkText instead. Callers
 *   should set AskResponse.needsHumanReview = !checkText(...).ok to surface rewritten answers.
 */
export function requiresHumanApproval(brand: BrandProfile | undefined, kind: 'reel' | 'reply' | 'card'): boolean {
  if (!brand || brand.requireHumanApproval !== true) return false
  return kind === 'reel' || kind === 'card'
}
