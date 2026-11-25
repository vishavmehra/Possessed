/**
 * Whispers analytics — public types. See docs/_handoff/WHISPERS.md for an example of the output.
 * Pure data (JSON-serialisable). Nothing here depends on the DOM.
 */
import type { Language, ProductFact, ReelFormat, BrandProfile } from '../schemas'

/** docs/03 §13 categories + two extras ('service' ≈ availability, 'sensory' ≈ other when mapping to the UI's 8). */
export type TopicCategory =
  | 'ingredients'
  | 'usage'
  | 'compatibility'
  | 'size'
  | 'safety'
  | 'availability'
  | 'price'
  | 'service'
  | 'sensory'
  | 'other'

/** info = neutral question; concern = worry about safety/authenticity; objection = purchase hesitation; chat = not about the product */
export type TopicIntent = 'info' | 'concern' | 'objection' | 'chat'
export type TopicKind = 'lexicon' | 'cluster' | 'other'
export type Confidence = 'low' | 'medium' | 'high'
export type LanguageCounts = Record<Language, number>
export type TrendDirection = 'rising' | 'steady' | 'falling' | 'new' | 'insufficient'

export interface TopicTrend {
  direction: TrendDirection
  /** questions in the most recent window / the window before it */
  recent: number
  previous: number
  windowDays: number
}

export interface TopicStat {
  /** stable id: lexicon id ('vegan'), 'cl_<terms>' for similarity clusters, or 'other' */
  id: string
  label: string
  kind: TopicKind
  category: TopicCategory
  intent: TopicIntent
  /** false for chit-chat with the creature (excluded from FAQs, gaps and suggestions) */
  productRelevant: boolean
  count: number
  /** count / total questions (0..1) */
  share: number
  /** integer percent, or null when the sample is too small for percentages to be meaningful */
  sharePct: number | null
  /** representative anonymised question */
  representative: string
  /** up to maxExamples distinct anonymised questions */
  examples: string[]
  productIds: string[]
  languages: LanguageCounts
  /** questions whose stored creature answer was a deflection ("I don't know", "check the label"…) */
  unanswered: number
  firstAt: string | null
  lastAt: string | null
  trend: TopicTrend
  confidence: Confidence
}

export interface Faq {
  id: string
  topicId: string
  topicLabel: string
  /** representative wording (medoid of the group) */
  question: string
  count: number
  share: number
  sharePct: number | null
  /** distinct wordings seen (>= 1) */
  variants: number
  examples: string[]
  productIds: string[]
  languages: LanguageCounts
  unanswered: number
  firstAt: string | null
  lastAt: string | null
}

export type GapKind = 'missing' | 'unverified'

/** Shoppers keep asking about something no (verified) product fact answers. Counts are real, from the input only. */
export interface InformationGap {
  id: string
  productId: string
  topicId: string
  topicLabel: string
  category: TopicCategory
  kind: GapKind
  count: number
  /** share of this product's questions */
  share: number
  sharePct: number | null
  unanswered: number
  /** how many facts exist for this product (0 => nothing on file at all) */
  factsOnFile: number
  /** e.g. "38 shoppers asked if this product is vegan or vegetarian. Your product facts don't make it clear." */
  headline: string
  detail: string
  examples: string[]
  confidence: Confidence
  isDemo: boolean
  suggestionIds: string[]
}

export type SuggestionKind = 'label' | 'product_page' | 'marketing'
export type SuggestionBasis = 'gap' | 'unverified-fact' | 'volume' | 'objection'

export interface SuggestionEvidence {
  topicId: string
  topicLabel: string
  basis: SuggestionBasis
  count: number
  productIds: string[]
  /** anonymised example questions that support the suggestion */
  examples: string[]
  unanswered: number
}

export interface Suggestion {
  id: string
  kind: SuggestionKind
  topicId: string
  topicLabel: string
  productId: string | null
  title: string
  body: string
  /** 0..100, deterministic (count + gap + unanswered) */
  priority: number
  confidence: Confidence
  evidence: SuggestionEvidence
  /** marketing suggestions only: which Unleash reel format fits and a ready-to-use brief (<= 600 chars) */
  reelFormat?: ReelFormat
  reelBrief?: string
}

export interface ProductTopicStat {
  productId: string
  topicId: string
  topicLabel: string
  count: number
  share: number
  sharePct: number | null
  examples: string[]
  firstAt: string | null
  lastAt: string | null
  gap: GapKind | null
  /** short suggested fix when there is a gap (label fix preferred, else page fix) */
  suggestedFix: string
  isDemo: boolean
}

export interface ProductSummary {
  productId: string
  total: number
  /** number of facts on file for this product (incl. brand facts) */
  factsOnFile: number
  topTopicIds: string[]
  gapCount: number
  unanswered: number
  isDemo: boolean
}

export interface RecentWhisper {
  id: string
  productId: string
  question: string
  language: Language
  topicId: string
  topicLabel: string
  createdAt: string
  isDemo: boolean
}

export interface TimelinePoint {
  /** bucket start, YYYY-MM-DD (UTC) */
  start: string
  count: number
}

export interface WhisperInsights {
  schemaVersion: 1
  /** one-line description of how topics were assigned (shown in "how is this computed?") */
  method: string
  /** 'empty' = no questions; 'sparse' = too few for percentages/trends; 'ok' */
  status: 'empty' | 'sparse' | 'ok'
  /** docs/06 §16.3 empty-state copy when status === 'empty', else null */
  emptyMessage: string | null
  window: { start: string | null; end: string | null; now: string | null }
  totals: {
    questions: number
    products: number
    /** topics with at least one question */
    topics: number
    /** questions that belong to a repeated-question group (>= minFaqCount) */
    repeatedQuestions: number
    unanswered: number
    languages: LanguageCounts
    demoQuestions: number
    liveQuestions: number
    /** every question is demo data — UI must label the whole dashboard as demo */
    allDemo: boolean
    /** false when total < minSampleForPercentages: sharePct values are null and trends are 'insufficient' */
    percentagesReliable: boolean
    minSampleForPercentages: number
    /** questions skipped (blank after scrubbing, or duplicate id) */
    ignored: number
  }
  /** all topics with >= 1 question, count desc, id asc */
  topics: TopicStat[]
  /** repeated-question groups (count >= minFaqCount), count desc */
  faqs: Faq[]
  gaps: InformationGap[]
  /** topics whose intent is concern or objection, count desc */
  concerns: TopicStat[]
  /** ids of concern/objection topics that are rising or new */
  emergingTopicIds: string[]
  suggestions: Suggestion[]
  /** per product x topic (feeds the CSV export) */
  productTopics: ProductTopicStat[]
  byProduct: ProductSummary[]
  timeline: { unit: 'day' | 'week'; points: TimelinePoint[] }
  recent: RecentWhisper[]
  /** honesty notes the UI should show (demo data, small sample, ignored rows) */
  notes: string[]
}

/** Facts for coverage analysis: one flat list (applies to every product) or per-product lists ('*' = applies to all). */
export type FactsInput = readonly ProductFact[] | Readonly<Record<string, readonly ProductFact[]>>

export interface SummarizeOptions {
  /** ISO timestamp treated as "now" for trends. Default: the latest question timestamp (keeps the function pure). */
  now?: string
  /** brand facts are added to every product's facts */
  brand?: Pick<BrandProfile, 'facts'>
  maxTopics?: number
  maxFaqs?: number
  maxGaps?: number
  maxSuggestions?: number
  maxExamples?: number
  maxRecent?: number
  /** min questions (per product+topic) before a gap is reported. Default 2. */
  minGapCount?: number
  /** min questions before a topic produces suggestions. Default 2. */
  minSuggestionCount?: number
  /** min group size for a repeated-question group. Default 2. */
  minFaqCount?: number
  /** below this many questions percentages are hidden and trends are 'insufficient'. Default 20. */
  minSampleForPercentages?: number
  /** recent / previous window length for trends. Default 7 days. */
  trendDays?: number
  /** cosine threshold for clustering questions the lexicon did not recognise. Default 0.35. */
  clusterThreshold?: number
  /** cosine threshold for grouping near-identical questions into one FAQ. Default 0.55. */
  faqThreshold?: number
}

/** What summarizeWhispers accepts — a structural subset of the shared `Whisper`. */
export interface WhisperLike {
  id: string
  productId: string
  question: string
  createdAt: string
  answer?: string
  language?: string
  topicId?: string
  isDemo?: boolean
}
