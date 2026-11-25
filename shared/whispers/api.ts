/**
 * Whispers — the small READ API the Whispers dashboard calls.
 *
 *   const reader = createWhisperReader(whispers, whisperFacts(products), { brand })
 *   reader.insights()                     // everything, all products
 *   reader.insights('demo_sauce-boss')    // one product's dashboard (percentages/trends relative to that product)
 *   reader.topics(id) / reader.clusters(id) / reader.gaps(id) / reader.suggestions(id)
 *   reader.questionsFor('vegan', id)      // the real (anonymised) questions behind a topic / gap / suggestion
 *   reader.toCsv({ productId })           // RFC 4180 + BOM + formula guard
 *
 * Pure and synchronous; results are memoised per reader, so build a new reader when whispers/facts change
 * (memoise on `whispers.length` + facts identity). Nothing here touches Dexie, the DOM or the network.
 */
import type { Language, ProductFact } from '../schemas'
import { insightsToCsv, whispersToCsv, type CsvOptions } from './csv'
import { prepareWhispers, summarizeWhispers } from './insights'
import { assignTopics } from './topics'
import type {
  FactsInput,
  InformationGap,
  Suggestion,
  SummarizeOptions,
  TopicStat,
  WhisperInsights,
  WhisperLike,
} from './types'

/** One anonymised question with the topic it was filed under. */
export interface WhisperQuestion {
  id: string
  productId: string
  question: string
  language: Language
  createdAt: string
  isDemo: boolean
  /** the creature's stored answer was a deflection ("I don't know", "check the label"…) */
  unanswered: boolean
  topicId: string
  topicLabel: string
}

export interface WhisperReader {
  /** questions after dropping blanks / duplicate ids */
  readonly total: number
  /** products that have at least one question, sorted */
  productIds(): string[]
  /** full dashboard payload; omit productId for all products */
  insights(productId?: string): WhisperInsights
  /** every topic (lexicon topics, similarity clusters and "other"), count desc */
  topics(productId?: string): TopicStat[]
  /** only the topics the lexicon did not name: auto-named similarity clusters + "other" */
  clusters(productId?: string): TopicStat[]
  /** information gaps: topics shoppers ask about that no verified product fact answers */
  gaps(productId?: string): InformationGap[]
  /** label / product-page / marketing suggestions, each with evidence (topic, count, real example questions) */
  suggestions(productId?: string): Suggestion[]
  /** the real anonymised questions behind a topic (optionally within one product), oldest first */
  questionsFor(topicId: string, productId?: string): WhisperQuestion[]
  /** the real questions that justify one suggestion or gap */
  questionsForEvidence(item: { topicId: string; productId?: string | null }): WhisperQuestion[]
  /** CSV text. scope 'topics' = product x topic table with gaps + suggested fixes; 'whispers' = anonymised questions */
  toCsv(opts?: { productId?: string; scope?: 'topics' | 'whispers' } & CsvOptions): string
}

/** Build the per-product facts map from Product-shaped objects (e.g. DEMO_PRODUCTS or Dexie `products`). */
export function whisperFacts(products: ReadonlyArray<{ id: string; facts: readonly ProductFact[] }>): Record<string, readonly ProductFact[]> {
  const out: Record<string, readonly ProductFact[]> = {}
  for (const p of products) out[p.id] = p.facts
  return out
}

export function createWhisperReader(
  whispers: ReadonlyArray<WhisperLike>,
  facts?: FactsInput | null,
  opts: SummarizeOptions = {},
): WhisperReader {
  const all = prepareWhispers(whispers).rows
  const byProduct = new Map<string, WhisperLike[]>()
  const source = new Map<string, WhisperLike>()
  for (const w of whispers) if (!source.has(w.id)) source.set(w.id, w)
  for (const r of all) {
    const w = source.get(r.id) as WhisperLike
    const list = byProduct.get(r.productId)
    if (list) list.push(w)
    else byProduct.set(r.productId, [w])
  }
  // all-products scope keeps the original list so `totals.ignored` still reports dropped rows
  const scopeWhispers = (productId?: string): ReadonlyArray<WhisperLike> => (productId === undefined ? whispers : (byProduct.get(productId) ?? []))

  const insightCache = new Map<string, WhisperInsights>()
  const insights = (productId?: string): WhisperInsights => {
    const key = productId ?? '*'
    let v = insightCache.get(key)
    if (!v) {
      v = summarizeWhispers(scopeWhispers(productId), facts, opts)
      insightCache.set(key, v)
    }
    return v
  }

  const questionCache = new Map<string, WhisperQuestion[]>()
  const questions = (productId?: string): WhisperQuestion[] => {
    const key = productId ?? '*'
    let v = questionCache.get(key)
    if (!v) {
      const { rows } = prepareWhispers(scopeWhispers(productId))
      // same input + same options as insights(): topic assignment is identical to the one behind the dashboard numbers
      const asg = assignTopics(
        rows.map((r) => ({ id: r.id, text: r.q })),
        { clusterThreshold: opts.clusterThreshold },
      )
      v = rows.map((r) => {
        const t = asg.topicOf.get(r.id)
        return {
          id: r.id,
          productId: r.productId,
          question: r.q,
          language: r.lang,
          createdAt: r.createdAt,
          isDemo: r.isDemo,
          unanswered: r.unanswered,
          topicId: t?.id ?? 'other',
          topicLabel: t?.label ?? 'Other questions',
        }
      })
      questionCache.set(key, v)
    }
    return v
  }

  return {
    total: all.length,
    productIds: () => [...byProduct.keys()].sort(),
    insights,
    topics: (p) => insights(p).topics,
    clusters: (p) => insights(p).topics.filter((t) => t.kind !== 'lexicon'),
    gaps: (p) => insights(p).gaps,
    suggestions: (p) => insights(p).suggestions,
    questionsFor: (topicId, productId) => questions(productId).filter((q) => q.topicId === topicId),
    questionsForEvidence: (item) => questions(item.productId ?? undefined).filter((q) => q.topicId === item.topicId),
    toCsv: (o = {}) => {
      const { productId, scope = 'topics', ...csv } = o
      return scope === 'whispers' ? whispersToCsv(scopeWhispers(productId), csv) : insightsToCsv(insights(productId), csv)
    },
  }
}
