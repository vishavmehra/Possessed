/**
 * Whisper-to-Fix: an information gap becomes (a) label / product-page draft copy the brand must verify and
 * (b) a Customer Q&A reel brief that answers the shopper question honestly ("my label doesn't say yet").
 *
 * Honesty rules (CLAUDE.md 11, docs/_handoff/FEATURE-PROPOSALS.md N3):
 *  - a gap means no verified fact answers the topic, so no drafted line may state the answer. The missing
 *    value is always the literal placeholder NEEDS_FACT_PLACEHOLDER, never a guess;
 *  - every drafted line goes through vetFixLine: shared/guardrails checkText (marketing mode) plus two
 *    gap-specific checks (the line is not a statement about the gap topic, it does not repeat an
 *    unverified fact). A line that fails is REJECTED (listed with its reasons), never rewritten or shown;
 *  - counts and example questions come from the gap only (already anonymised by summarizeWhispers);
 *  - drafted copy is English; the output is deterministic for the same input.
 *
 * Pure, no DOM, relative imports only (shared/ is imported by the Worker too).
 */
import type { BrandProfile, HookStyle, Language, ProductFact } from '../schemas'
import { checkText, requiresHumanApproval, sanitizeUserInput } from '../guardrails'
import { TOPIC_BY_ID } from './lexicon'
import { contentTerms, tokenize } from './normalize'
import { topicsForText } from './topics'
import type { InformationGap } from './types'

/** The literal slot printed where a verified fact must go. Never replaced by this module. */
export const NEEDS_FACT_PLACEHOLDER = '[needs a verified fact]'
/** Status every fix carries until a human adds the verified fact. */
export const NEEDS_FACT_STATUS = 'needs_verified_fact' as const

/** ScriptRequest.brief / ReelScript field caps (shared/schemas.ts). */
export const BRIEF_MAX_CHARS = 600
export const HOOK_MAX_CHARS = 160
export const ON_SCREEN_MAX_CHARS = 80
export const CTA_MAX_CHARS = 80

export type FixSurface = 'label' | 'product_page' | 'reel'
/**
 * field     = "<heading>: [needs a verified fact]" (names a topic, never a value)
 * question  = a shopper question, quoted (asks, does not assert)
 * statement = anything else (instructions to the brand, creature dialogue, captions)
 */
export type FixLineRole = 'field' | 'question' | 'statement'
/**
 * A shared/guardrails reason code (medical_claim, unsupported_fact, banned_word …) or one of FIX_REASONS:
 *  asserts_gap_topic         a statement about the gap topic: with no verified fact it can only assert or imply the answer
 *  repeats_unverified_fact   the line repeats the value of an unverified fact on file
 *  field_without_placeholder a field line whose value is not the placeholder
 */
export type FixRejectReason = string
export const FIX_REASONS = ['asserts_gap_topic', 'repeats_unverified_fact', 'field_without_placeholder'] as const

export interface FixLine {
  /** stable id, e.g. 'label.field', 'page.faq.q', 'reel.answer' */
  id: string
  surface: FixSurface
  role: FixLineRole
  text: string
  /** true when the line contains NEEDS_FACT_PLACEHOLDER (the brand must fill it before publishing) */
  needsVerifiedFact: boolean
}

export interface RejectedFixLine extends FixLine {
  reasons: FixRejectReason[]
}

export type ReelBeat = 'hook' | 'answer' | 'cta'

export interface ReelBriefLine extends FixLine {
  surface: 'reel'
  beat: ReelBeat
}

/** Everything the Unleash screen needs to prefill a customer_qa reel (maps onto ScriptRequest + scene lines). */
export interface ReelBrief {
  format: 'customer_qa'
  hookStyle: HookStyle
  language: Language
  /** the shopper question the reel answers (anonymised example, or a neutral template when none passes) */
  question: string
  /** hook, honest answer, call to action; every line passed vetFixLine */
  lines: ReelBriefLine[]
  /** <= ON_SCREEN_MAX_CHARS, shown during the answer beat */
  onScreenText: string
  /** <= CTA_MAX_CHARS */
  callToAction: string
  /** instruction text for ScriptRequest.brief (<= BRIEF_MAX_CHARS, sanitised). Not shown to shoppers. */
  brief: string
  /** brand asks for approval before reels publish (requiresHumanApproval(brand, 'reel')) */
  requiresApproval: boolean
  isDemo: boolean
}

export interface WhisperFix {
  id: string
  gapId: string
  productId: string
  topicId: string
  topicLabel: string
  gapKind: InformationGap['kind']
  status: typeof NEEDS_FACT_STATUS
  /** neutral heading used for the missing fact, e.g. 'Diet suitability' */
  fieldName: string
  /** pack-label draft; null when the topic cannot live on a pack label */
  label: FixLine[] | null
  productPage: FixLine[]
  /** null when no hook or no honest answer line passed the checks (see notes) */
  reel: ReelBrief | null
  /** drafted lines that failed vetFixLine; never show these as copy */
  rejected: RejectedFixLine[]
  evidence: { count: number; unanswered: number; sharePct: number | null; examples: string[]; suggestionIds: string[] }
  /** always true: a person must add the verified fact before anything is printed or published */
  needsHumanReview: true
  isDemo: boolean
  /** honesty notes for the UI */
  notes: string[]
}

export interface WhisperFixOptions {
  /** facts on file for gap.productId (verified and unverified). Unverified values are never repeated. */
  facts?: readonly ProductFact[]
  brand?: BrandProfile
}

export interface VetContext {
  /** gap topic: statements about it are rejected. Omit to run only the guardrail + unverified-fact checks. */
  topicId?: string
  role?: FixLineRole
  facts?: readonly ProductFact[]
  brand?: BrandProfile
}

export interface VetResult {
  accepted: boolean
  reasons: FixRejectReason[]
}

/* ───────────────────────── field names ───────────────────────── */

/** Neutral headings: they name the topic without implying an answer ("Diet suitability", not "Vegan"). */
const FIELD_NAMES: Readonly<Record<string, string>> = {
  ingredients: 'Ingredients',
  vegan: 'Diet suitability',
  allergens: 'Allergen information',
  nutrition: 'Nutrition information',
  taste: 'Flavour profile',
  smell: 'Fragrance notes',
  price: 'MRP',
  size: 'Net quantity',
  usage: 'How to use',
  care: 'Care instructions',
  storage: 'Storage',
  shelf_life: 'Best before',
  durability: 'Durability',
  // the guardrail treats any "warranty" mention as an unsupported guarantee claim, so the heading avoids the word
  warranty: 'After-sales cover',
  returns: 'Returns policy',
  safety: 'Age and safety guidance',
  authenticity: 'Batch code',
  origin: 'Country of origin',
  sustainability: 'Recycling information',
  availability: 'Where to buy',
  delivery: 'Delivery',
  compatibility: 'Works with',
  suitability: 'Who it is for',
  material: 'Material',
  specs: 'Specifications',
  variants: 'Colours and variants',
  effectiveness: 'How it works',
  business: 'Bulk orders',
  support: 'Customer support',
}

export function fieldNameFor(topicId: string, topicLabel: string): string {
  return FIELD_NAMES[topicId] ?? (topicLabel.trim() || 'Product information')
}

/* ───────────────────────── vetting ───────────────────────── */

function stripPlaceholder(text: string): string {
  return text.split(NEEDS_FACT_PLACEHOLDER).join(' ')
}

function termsOf(text: string): string[] {
  return contentTerms(tokenize(text))
}

/** true when every content term of an unverified fact's value appears in the line */
function repeatsUnverified(text: string, facts: readonly ProductFact[]): boolean {
  const line = new Set(termsOf(text))
  for (const f of facts) {
    if (f.verified === true) continue
    const value = termsOf(f.value)
    if (value.length > 0 && value.every((t) => line.has(t))) return true
  }
  return false
}

/**
 * Decide whether a drafted line may be shown. Deterministic; order of reasons is stable.
 *  1. shared/guardrails checkText in marketing mode, with the VERIFIED facts only, must return ok;
 *  2. a statement (not a field heading, not a quoted question) must not be about the gap topic;
 *  3. no line may repeat an unverified fact's value;
 *  4. a field line must carry the placeholder as its value.
 */
export function vetFixLine(text: string, ctx: VetContext = {}): VetResult {
  const role = ctx.role ?? 'statement'
  const facts = ctx.facts ?? []
  const reasons: FixRejectReason[] = []
  const g = checkText(text, { facts: facts.filter((f) => f.verified === true), brand: ctx.brand, language: 'en', mode: 'marketing' })
  if (!g.ok) reasons.push(...g.reasons)
  const bare = stripPlaceholder(text)
  if (role === 'statement' && ctx.topicId && topicsForText(bare).includes(ctx.topicId)) reasons.push('asserts_gap_topic')
  if (repeatsUnverified(bare, facts)) reasons.push('repeats_unverified_fact')
  if (role === 'field' && !text.trimEnd().endsWith(NEEDS_FACT_PLACEHOLDER)) reasons.push('field_without_placeholder')
  return { accepted: reasons.length === 0, reasons }
}

/* ───────────────────────── drafting ───────────────────────── */

function clip(s: string, n: number): string {
  const t = s.replace(/\s+/g, ' ').trim()
  return t.length <= n ? t : `${t.slice(0, n - 1).trimEnd()}…`
}

function line(id: string, surface: FixSurface, role: FixLineRole, text: string): FixLine {
  return { id, surface, role, text, needsVerifiedFact: text.includes(NEEDS_FACT_PLACEHOLDER) }
}

/** shopper questions are untrusted: sanitise, clip, and keep only real questions */
function questionCandidates(gap: InformationGap): string[] {
  const out: string[] = []
  for (const ex of gap.examples) {
    const q = clip(sanitizeUserInput(ex).text, HOOK_MAX_CHARS)
    if (q.length > 0 && q.endsWith('?') && !out.includes(q)) out.push(q)
  }
  return out
}

/**
 * Build the Whisper-to-Fix drafts for one information gap. Never invents the missing fact; lines that fail
 * vetFixLine move to `rejected`. The reel is null when no hook or no honest answer survives.
 */
export function draftWhisperFix(gap: InformationGap, opts: WhisperFixOptions = {}): WhisperFix {
  const def = TOPIC_BY_ID.get(gap.topicId)
  const facts = opts.facts ?? []
  const field = fieldNameFor(gap.topicId, gap.topicLabel)
  const ask = def?.ask ?? 'about this'
  const rejected: RejectedFixLine[] = []
  const notes: string[] = []

  const vet = (l: FixLine): boolean => {
    const r = vetFixLine(l.text, { topicId: gap.topicId, role: l.role, facts, brand: opts.brand })
    if (!r.accepted) rejected.push({ ...l, reasons: r.reasons })
    return r.accepted
  }
  const keep = (lines: FixLine[]): FixLine[] => lines.filter(vet)
  /** first candidate that passes; earlier failures are recorded as rejected */
  const firstPassing = (cands: FixLine[]): FixLine | null => {
    for (const c of cands) if (vet(c)) return c
    return null
  }

  const exampleQs = questionCandidates(gap)
  const templateQs = [`Does my label tell you ${ask}?`, `Does my label answer your ${field.toLowerCase()} question?`, 'Does my label answer your question?']
  const questionLines = (id: string, surface: FixSurface) =>
    [...exampleQs, ...templateQs].map((q) => line(id, surface, 'question', clip(q, HOOK_MAX_CHARS)))

  const verifyStep =
    gap.kind === 'unverified'
      ? 'A note on file touches this but nobody has confirmed it. Check it with your supplier or test records, save it as a verified product fact, then replace the placeholder.'
      : 'Confirm the answer with your supplier or test records, save it as a verified product fact, then replace the placeholder.'

  /* (a) pack label */
  let label: FixLine[] | null = null
  if (def?.labelable) {
    label = keep([
      line('label.field', 'label', 'field', `${field}: ${NEEDS_FACT_PLACEHOLDER}`),
      line('label.verify', 'label', 'statement', verifyStep),
      line('label.no', 'label', 'statement', 'If the honest answer is no, print that plainly instead.'),
    ])
  } else {
    notes.push('This topic does not fit on a pack label; only product page copy is drafted.')
  }

  /* (b) product page: field + FAQ entry */
  const pageQ = firstPassing(questionLines('page.faq.q', 'product_page'))
  const productPage = keep([
    line('page.field', 'product_page', 'field', `${field}: ${NEEDS_FACT_PLACEHOLDER}`),
    line('page.verify', 'product_page', 'statement', verifyStep),
  ])
  if (pageQ) {
    const a = line('page.faq.a', 'product_page', 'field', `Answer: ${NEEDS_FACT_PLACEHOLDER}`)
    if (vet(a)) productPage.push(pageQ, a)
  }

  /* (c) customer_qa reel: the question, then the honest "my label doesn't say yet" */
  const asReel = (l: FixLine | null, beat: ReelBeat): ReelBriefLine | null => (l ? { ...l, surface: 'reel', beat } : null)
  const hook = asReel(firstPassing(questionLines('reel.hook', 'reel')), 'hook')
  const answer = asReel(
    firstPassing(
      (gap.kind === 'unverified'
        ? ["There's a note about that on file, but nobody has confirmed it, so I won't repeat it.", "My label doesn't answer that yet, so I won't guess."]
        : ["My label doesn't answer that yet, so I won't guess.", "I can't answer that from my label yet."]
      ).map((t) => line('reel.answer', 'reel', 'statement', t)),
    ),
    'answer',
  )
  const cta = asReel(
    firstPassing(['Check the pack or ask the brand before you buy.', 'Check the pack for details.'].map((t) => line('reel.cta', 'reel', 'statement', t))),
    'cta',
  )
  const onScreen = firstPassing(['Not on my label yet', 'Label check'].map((t) => line('reel.onscreen', 'reel', 'statement', clip(t, ON_SCREEN_MAX_CHARS))))
  const ctaShort = firstPassing(['Check the pack before you buy', 'Check the pack'].map((t) => line('reel.calltoaction', 'reel', 'statement', clip(t, CTA_MAX_CHARS))))

  let reel: ReelBrief | null = null
  if (hook && answer && onScreen && ctaShort) {
    const asked = gap.count === 1 ? 'one shopper' : `${gap.count} shoppers`
    const quoted = exampleQs.includes(hook.text) ? `asked: "${hook.text}"` : `asked a ${field.toLowerCase()} question.`
    const brief = clip(
      sanitizeUserInput(
        `Customer Q&A reel. ${asked} ${quoted} No verified product fact answers it. Open with the question "${hook.text}", ` +
          'then the creature says honestly that its label does not answer it yet. Do not state, hint at or guess the answer. ' +
          'Point shoppers to the pack or the brand. No health, safety, price or competitor claims.',
      ).text,
      BRIEF_MAX_CHARS,
    )
    reel = {
      format: 'customer_qa',
      hookStyle: 'question',
      language: 'en',
      question: hook.text,
      lines: [hook, answer, ...(cta ? [cta] : [])],
      onScreenText: onScreen.text,
      callToAction: ctaShort.text,
      brief,
      requiresApproval: requiresHumanApproval(opts.brand, 'reel'),
      isDemo: gap.isDemo,
    }
  } else {
    notes.push('No reel brief: no hook or honest answer line passed the guardrails for this brand.')
  }

  if (gap.isDemo) notes.push('Built from demo questions, not real shoppers.')
  if (rejected.length > 0) notes.push(`${rejected.length} drafted line(s) failed the guardrails and are not shown as copy.`)
  notes.push('Draft only: add a verified fact before printing or publishing anything.')

  return {
    id: `fix:${gap.id}`,
    gapId: gap.id,
    productId: gap.productId,
    topicId: gap.topicId,
    topicLabel: gap.topicLabel,
    gapKind: gap.kind,
    status: NEEDS_FACT_STATUS,
    fieldName: field,
    label,
    productPage,
    reel,
    rejected,
    evidence: { count: gap.count, unanswered: gap.unanswered, sharePct: gap.sharePct, examples: [...gap.examples], suggestionIds: [...gap.suggestionIds] },
    needsHumanReview: true,
    isDemo: gap.isDemo,
    notes,
  }
}

/** All lines a UI may show as copy (label, page, reel), in display order. */
export function acceptedLines(fix: WhisperFix): FixLine[] {
  return [...(fix.label ?? []), ...fix.productPage, ...(fix.reel?.lines ?? [])]
}
