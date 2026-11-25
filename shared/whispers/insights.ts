/**
 * Whispers — turn anonymous shopper questions into explainable, evidence-backed business insight.
 *
 *   summarizeWhispers(whispers, facts, opts) -> WhisperInsights
 *
 * Pure and deterministic: same input (in any order) -> same output. No clock reads (trends use opts.now or the
 * latest question), no randomness, no model calls. Every number is a count over the input; every suggestion carries
 * its evidence (topic, count, example questions). With zero whispers it returns an honest empty state.
 * Docs: CLAUDE.md §3.5 / §11, docs/06 §13.1, docs/03 §13, docs/16 §18.
 */
import type { Language, ProductFact, ReelFormat } from '../schemas'
import { detectLanguage, parseLanguageTag } from './lang'
import { foldDevanagari, normalizeText, questionKey } from './normalize'
import { scrubForStorage } from './scrub'
import { TOPIC_BY_ID, type TopicDef } from './lexicon'
import {
  assignTopics,
  cosine,
  groupBySimilarity,
  topicsForText,
  topTerms,
  vectorize,
  type SparseVec,
  type TopicMeta,
} from './topics'
import type {
  Confidence,
  Faq,
  FactsInput,
  GapKind,
  InformationGap,
  LanguageCounts,
  ProductSummary,
  ProductTopicStat,
  RecentWhisper,
  SummarizeOptions,
  Suggestion,
  SuggestionBasis,
  SuggestionKind,
  TimelinePoint,
  TopicStat,
  TopicTrend,
  WhisperInsights,
  WhisperLike,
} from './types'

const DAY = 86_400_000

export const EMPTY_MESSAGE = 'No whispers yet. Send your first creature into the world.'
export const METHOD =
  'Deterministic: a curated keyword lexicon (English, Hindi, Hinglish) plus TF-IDF cosine clustering for questions it does not recognise. No machine-learning model is used, so every topic assignment can be traced to words in the question.'

/* ───────────────────────── small helpers ───────────────────────── */

const emptyLangs = (): LanguageCounts => ({ en: 0, hi: 0, hinglish: 0 })

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

export function confidenceForCount(count: number): Confidence {
  return count >= 10 ? 'high' : count >= 4 ? 'medium' : 'low'
}

export function shoppersAsked(n: number): string {
  return n === 1 ? '1 shopper asked' : `${n} shoppers asked`
}

const isoDay = (dayIndex: number) => new Date(dayIndex * DAY).toISOString().slice(0, 10)

/** Creature answers that admit defeat — evidence that the question was NOT answered from product knowledge. */
const DEFLECTIONS: RegExp[] = [
  /\bi (?:dont|do not) (?:know|have)\b/,
  /\bnot sure\b/,
  /\b(?:cant|cannot|can not) (?:confirm|say|tell|verify|answer|find)\b/,
  /\bno (?:information|info|data|details)\b/,
  /\bunable to (?:confirm|answer|verify)\b/,
  /\bdont have (?:that|this|any|the|enough) (?:information|info|details|data)\b/,
  /\b(?:check|read) (?:the )?(?:label|pack|packet|packaging|box)\b/,
  /\bask (?:the )?(?:brand|maker|seller|manufacturer|company)\b/,
  /\b(?:pata|malum|maloom) nahi\b/,
  /\bnahi (?:pata|malum|maloom)\b/,
  /\bjankari nahi\b/,
  new RegExp(foldDevanagari('पता नहीं')),
  new RegExp(foldDevanagari('जानकारी नहीं')),
]

export function isDeflection(answer: string | undefined | null): boolean {
  if (!answer) return false
  const n = normalizeText(answer)
  return DEFLECTIONS.some((r) => r.test(n))
}

/* ───────────────────────── preparation ───────────────────────── */

interface Prep {
  id: string
  productId: string
  /** anonymised question (PII scrubbed, whitespace collapsed, clamped) */
  q: string
  createdAt: string
  ts: number | null
  lang: Language
  unanswered: boolean
  isDemo: boolean
  topic: TopicMeta
  terms: string[]
}

/** A whisper after anonymising, language guess and deflection check (no topic yet). */
export type PreparedWhisper = Omit<Prep, 'topic' | 'terms'>

function orderRows<T extends { ts: number | null; id: string }>(rows: T[]): T[] {
  return rows.sort((a, b) => {
    if (a.ts === null && b.ts !== null) return 1
    if (a.ts !== null && b.ts === null) return -1
    if (a.ts !== null && b.ts !== null && a.ts !== b.ts) return a.ts - b.ts
    return cmp(a.id, b.id)
  })
}

/**
 * Shared first step of every Whispers computation: drop duplicate ids and blank questions, scrub PII, guess/normalise the
 * language, flag creature deflections, order by (createdAt, id). `ignored` counts what was dropped.
 */
export function prepareWhispers(whispers: ReadonlyArray<WhisperLike>): { rows: PreparedWhisper[]; ignored: number } {
  const seen = new Set<string>()
  let ignored = 0
  const rows: PreparedWhisper[] = []
  for (const w of whispers) {
    if (seen.has(w.id)) {
      ignored++
      continue
    }
    const q = scrubForStorage(w.question ?? '').text
    if (!q.trim()) {
      ignored++
      continue
    }
    seen.add(w.id)
    const t = Date.parse(w.createdAt)
    rows.push({
      id: w.id,
      productId: w.productId,
      q,
      createdAt: w.createdAt,
      ts: Number.isFinite(t) ? t : null,
      lang: parseLanguageTag(w.language) ?? detectLanguage(q).language,
      unanswered: isDeflection(w.answer),
      isDemo: w.isDemo === true,
    })
  }
  return { rows: orderRows(rows), ignored }
}

/* ───────────────────────── facts / coverage ───────────────────────── */

const isFactList = (x: unknown): x is readonly ProductFact[] => Array.isArray(x)

function resolveFacts(input: FactsInput | null | undefined, brandFacts: readonly ProductFact[], productId: string): ProductFact[] {
  const out: ProductFact[] = []
  if (input) {
    if (isFactList(input)) out.push(...input)
    else {
      const rec = input as Readonly<Record<string, readonly ProductFact[]>>
      out.push(...(rec['*'] ?? []), ...(rec[productId] ?? []))
    }
  }
  out.push(...brandFacts)
  return out
}

function factText(f: ProductFact): string {
  const key = f.key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_\-.]+/g, ' ')
  return `${key} ${f.value}`
}

/** topic id -> strongest level of evidence among facts. Heuristic: a fact covers a topic if its key+value matches the lexicon. */
function coverageOf(facts: readonly ProductFact[]): Map<string, 'verified' | 'unverified'> {
  const out = new Map<string, 'verified' | 'unverified'>()
  for (const f of facts) {
    for (const id of topicsForText(factText(f))) {
      if (f.verified) out.set(id, 'verified')
      else if (!out.has(id)) out.set(id, 'unverified')
    }
  }
  return out
}

/* ───────────────────────── group statistics ───────────────────────── */

interface Ctx {
  total: number
  pctOk: boolean
  trendReliable: boolean
  now: number | null
  trendDays: number
  maxExamples: number
  vecOf: (p: Prep) => SparseVec
}

function pct(count: number, of: number, ok: boolean): number | null {
  return ok && of > 0 ? Math.round((count / of) * 100) : null
}

/** most frequent wording first; ties: most central to the group, then shortest, then alphabetical */
function pickExamples(list: readonly Prep[], max: number, vecOf: (p: Prep) => SparseVec): { representative: string; examples: string[] } {
  const groups = new Map<string, { text: string; count: number; vec: SparseVec; key: string }>()
  for (const p of list) {
    const key = questionKey(p.q) || p.q
    const g = groups.get(key)
    if (g) g.count++
    else groups.set(key, { text: p.q, count: 1, vec: vecOf(p), key })
  }
  const uniq = [...groups.values()]
  const central = new Map<string, number>()
  if (uniq.length <= 150) {
    for (const a of uniq) {
      let s = 0
      for (const b of uniq) if (a !== b) s += b.count * cosine(a.vec, b.vec)
      central.set(a.key, s)
    }
  }
  uniq.sort(
    (a, b) =>
      b.count - a.count ||
      (central.get(b.key) ?? 0) - (central.get(a.key) ?? 0) ||
      a.text.length - b.text.length ||
      cmp(a.key, b.key),
  )
  return { representative: uniq[0]?.text ?? '', examples: uniq.slice(0, max).map((g) => g.text) }
}

function langCounts(list: readonly Prep[]): LanguageCounts {
  const c = emptyLangs()
  for (const p of list) c[p.lang]++
  return c
}

function span(list: readonly Prep[]): { firstAt: string | null; lastAt: string | null } {
  let lo: Prep | null = null
  let hi: Prep | null = null
  for (const p of list) {
    if (p.ts === null) continue
    if (!lo || p.ts < (lo.ts as number)) lo = p
    if (!hi || p.ts >= (hi.ts as number)) hi = p
  }
  return { firstAt: lo?.createdAt ?? null, lastAt: hi?.createdAt ?? null }
}

function trendOf(list: readonly Prep[], ctx: Ctx): TopicTrend {
  const base = { recent: 0, previous: 0, windowDays: ctx.trendDays }
  if (!ctx.trendReliable || ctx.now === null) return { direction: 'insufficient', ...base }
  const recentStart = ctx.now - ctx.trendDays * DAY
  const prevStart = recentStart - ctx.trendDays * DAY
  let recent = 0
  let previous = 0
  for (const p of list) {
    if (p.ts === null) continue
    if (p.ts > recentStart && p.ts <= ctx.now) recent++
    else if (p.ts > prevStart && p.ts <= recentStart) previous++
  }
  const t = { recent, previous, windowDays: ctx.trendDays }
  if (recent + previous < 3) return { direction: 'insufficient', ...t }
  if (previous === 0) return { direction: 'new', ...t }
  if (recent >= previous * 1.5 && recent - previous >= 2) return { direction: 'rising', ...t }
  if (recent * 1.5 <= previous && previous - recent >= 2) return { direction: 'falling', ...t }
  return { direction: 'steady', ...t }
}

function topicStat(meta: TopicMeta, list: readonly Prep[], ctx: Ctx): TopicStat {
  const { representative, examples } = pickExamples(list, ctx.maxExamples, ctx.vecOf)
  const { firstAt, lastAt } = span(list)
  return {
    id: meta.id,
    label: meta.label,
    kind: meta.kind,
    category: meta.category,
    intent: meta.intent,
    productRelevant: meta.productRelevant,
    count: list.length,
    share: list.length / ctx.total,
    sharePct: pct(list.length, ctx.total, ctx.pctOk),
    representative,
    examples,
    productIds: [...new Set(list.map((p) => p.productId))].sort(cmp),
    languages: langCounts(list),
    unanswered: list.filter((p) => p.unanswered).length,
    firstAt,
    lastAt,
    trend: trendOf(list, ctx),
    confidence: confidenceForCount(list.length),
  }
}

/* ───────────────────────── timeline ───────────────────────── */

function buildTimeline(rows: readonly Prep[]): { unit: 'day' | 'week'; points: TimelinePoint[] } {
  const stamps = rows.map((r) => r.ts).filter((t): t is number => t !== null)
  if (!stamps.length) return { unit: 'day', points: [] }
  const min = Math.min(...stamps)
  const max = Math.max(...stamps)
  const unit = (max - min) / DAY <= 45 ? 'day' : 'week'
  const idx = (t: number) => (unit === 'day' ? Math.floor(t / DAY) : Math.floor((Math.floor(t / DAY) + 3) / 7))
  const startDay = (i: number) => (unit === 'day' ? i : i * 7 - 3) // weeks start on Monday (UTC)
  const counts = new Map<number, number>()
  for (const t of stamps) counts.set(idx(t), (counts.get(idx(t)) ?? 0) + 1)
  const lo = idx(min)
  const hi = idx(max)
  const points: TimelinePoint[] = []
  if (hi - lo <= 520) for (let i = lo; i <= hi; i++) points.push({ start: isoDay(startDay(i)), count: counts.get(i) ?? 0 })
  else for (const i of [...counts.keys()].sort((a, b) => a - b)) points.push({ start: isoDay(startDay(i)), count: counts.get(i) as number })
  return { unit, points }
}

/* ───────────────────────── suggestions ───────────────────────── */

const KIND_ORDER: Record<SuggestionKind, number> = { label: 0, product_page: 1, marketing: 2 }

function priorityOf(count: number, gap: boolean, unanswered: number, intent: string, adjust = 0): number {
  const p = count * 8 + (gap ? 25 : 0) + unanswered * 6 + (intent === 'concern' || intent === 'objection' ? 5 : 0) + adjust
  return Math.max(0, Math.min(100, p))
}

function evidenceTail(count: number, def: TopicDef, unanswered: number): string {
  const un = unanswered > 0 ? ` The creature could not answer ${unanswered} of them.` : ''
  return `Evidence: ${shoppersAsked(count)} ${def.ask}.${un}`
}

function clip(s: string, n: number): string {
  return s.length <= n ? s : s.slice(0, n - 1).trimEnd() + '…'
}

/* ───────────────────────── main ───────────────────────── */

export function summarizeWhispers(
  whispers: ReadonlyArray<WhisperLike>,
  facts?: FactsInput | null,
  opts: SummarizeOptions = {},
): WhisperInsights {
  const o = {
    maxTopics: opts.maxTopics ?? 1000,
    maxFaqs: opts.maxFaqs ?? 10,
    maxGaps: opts.maxGaps ?? 20,
    maxSuggestions: opts.maxSuggestions ?? 24,
    maxExamples: opts.maxExamples ?? 3,
    maxRecent: opts.maxRecent ?? 10,
    minGapCount: opts.minGapCount ?? 2,
    minSuggestionCount: opts.minSuggestionCount ?? 2,
    minFaqCount: opts.minFaqCount ?? 2,
    minSample: opts.minSampleForPercentages ?? 20,
    trendDays: opts.trendDays ?? 7,
    clusterThreshold: opts.clusterThreshold ?? 0.35,
    faqThreshold: opts.faqThreshold ?? 0.55,
  }
  const brandFacts = opts.brand?.facts ?? []

  /* 1. prepare: dedupe by id, scrub, drop blanks, order deterministically */
  const { rows: raw, ignored } = prepareWhispers(whispers)

  const stamps = raw.map((r) => r.ts).filter((t): t is number => t !== null)
  const minTs = stamps.length ? Math.min(...stamps) : null
  const maxTs = stamps.length ? Math.max(...stamps) : null
  const nowParsed = opts.now ? Date.parse(opts.now) : NaN
  const now = Number.isFinite(nowParsed) ? nowParsed : maxTs

  const total = raw.length
  const pctOk = total >= o.minSample
  const baseTotals = {
    questions: total,
    products: new Set(raw.map((r) => r.productId)).size,
    topics: 0,
    repeatedQuestions: 0,
    unanswered: raw.filter((r) => r.unanswered).length,
    languages: emptyLangs(),
    demoQuestions: raw.filter((r) => r.isDemo).length,
    liveQuestions: raw.filter((r) => !r.isDemo).length,
    allDemo: total > 0 && raw.every((r) => r.isDemo),
    percentagesReliable: pctOk,
    minSampleForPercentages: o.minSample,
    ignored,
  }
  for (const r of raw) baseTotals.languages[r.lang]++

  const notes: string[] = []
  if (baseTotals.allDemo) notes.push(`All ${total} questions are demo data, not real shopper questions.`)
  else if (baseTotals.demoQuestions > 0) notes.push(`${baseTotals.demoQuestions} of ${total} questions are demo data.`)
  if (total > 0 && !pctOk) notes.push(`Fewer than ${o.minSample} questions so far: percentages are hidden and trends are not computed.`)
  if (ignored > 0) notes.push(`${ignored} question${ignored === 1 ? ' was' : 's were'} ignored (blank after anonymising, or a duplicate id).`)

  if (total === 0) {
    return {
      schemaVersion: 1,
      method: METHOD,
      status: 'empty',
      emptyMessage: EMPTY_MESSAGE,
      window: { start: null, end: null, now: now === null ? null : new Date(now).toISOString() },
      totals: baseTotals,
      topics: [],
      faqs: [],
      gaps: [],
      concerns: [],
      emergingTopicIds: [],
      suggestions: [],
      productTopics: [],
      byProduct: [],
      timeline: { unit: 'day', points: [] },
      recent: [],
      notes,
    }
  }

  /* 2. topics */
  const asg = assignTopics(
    raw.map((r) => ({ id: r.id, text: r.q })),
    { clusterThreshold: o.clusterThreshold },
  )
  const rows: Prep[] = raw.map((r) => ({
    ...r,
    topic: asg.topicOf.get(r.id) as TopicMeta,
    terms: (asg.analyses.get(r.id) as { terms: string[] }).terms,
  }))
  const vecCache = new Map<string, SparseVec>()
  const vecOf = (p: Prep): SparseVec => {
    let v = vecCache.get(p.id)
    if (!v) {
      v = vectorize(p.terms, asg.idf)
      vecCache.set(p.id, v)
    }
    return v
  }

  const trendReliable = total >= 10 && minTs !== null && maxTs !== null && maxTs - minTs >= 1.5 * o.trendDays * DAY
  const ctx: Ctx = { total, pctOk, trendReliable, now, trendDays: o.trendDays, maxExamples: o.maxExamples, vecOf }

  const byTopic = new Map<string, Prep[]>()
  for (const r of rows) {
    const list = byTopic.get(r.topic.id)
    if (list) list.push(r)
    else byTopic.set(r.topic.id, [r])
  }
  const allTopics: TopicStat[] = [...byTopic.entries()]
    .map(([, list]) => topicStat(list[0].topic, list, ctx))
    .sort((a, b) => b.count - a.count || cmp(a.id, b.id))
  const topics = allTopics.slice(0, o.maxTopics)

  /* 3. FAQs: near-identical questions inside a topic */
  const faqAll: Faq[] = []
  const faqIds = new Set<string>()
  for (const [topicId, list] of byTopic) {
    const meta = list[0].topic
    if (!meta.productRelevant) continue
    const groups = groupBySimilarity(
      list.map((p) => ({ id: p.id, terms: p.terms })),
      asg.idf,
      o.faqThreshold,
    )
    const byId = new Map(list.map((p) => [p.id, p]))
    for (const ids of groups) {
      if (ids.length < o.minFaqCount) continue
      const members = ids.map((id) => byId.get(id) as Prep)
      const { representative, examples } = pickExamples(members, o.maxExamples, vecOf)
      const key = topTerms(
        members.map((m) => m.terms),
        asg.idf,
        3,
      )
        .join('_')
        .replace(/[^\p{L}\p{N}_]+/gu, '')
      let id = `faq:${topicId}:${key || 'misc'}`
      while (faqIds.has(id)) id += '_2'
      faqIds.add(id)
      const { firstAt, lastAt } = span(members)
      faqAll.push({
        id,
        topicId,
        topicLabel: meta.label,
        question: representative,
        count: members.length,
        share: members.length / total,
        sharePct: pct(members.length, total, pctOk),
        variants: new Set(members.map((m) => questionKey(m.q) || m.q)).size,
        examples,
        productIds: [...new Set(members.map((m) => m.productId))].sort(cmp),
        languages: langCounts(members),
        unanswered: members.filter((m) => m.unanswered).length,
        firstAt,
        lastAt,
      })
    }
  }
  faqAll.sort((a, b) => b.count - a.count || cmp(a.topicId, b.topicId) || cmp(a.id, b.id))
  const faqs = faqAll.slice(0, o.maxFaqs)
  const repeatedQuestions = faqAll.reduce((n, f) => n + f.count, 0)

  /* 4. per product: coverage, gaps, product x topic rows */
  const byProductRows = new Map<string, Prep[]>()
  for (const r of rows) {
    const list = byProductRows.get(r.productId)
    if (list) list.push(r)
    else byProductRows.set(r.productId, [r])
  }
  const productIds = [...byProductRows.keys()].sort(cmp)

  const gapsAll: InformationGap[] = []
  const productTopics: ProductTopicStat[] = []
  const byProduct: ProductSummary[] = []
  /** (productId|topicId) -> covered by facts? used by suggestions */
  const coverageByPT = new Map<string, 'verified' | 'unverified' | 'none'>()

  for (const productId of productIds) {
    const prows = byProductRows.get(productId) as Prep[]
    const pfacts = resolveFacts(facts, brandFacts, productId)
    const coverage = coverageOf(pfacts)
    const pTotal = prows.length
    const pPctOk = pTotal >= o.minSample
    const demoOnly = prows.every((r) => r.isDemo)
    const pTopics = new Map<string, Prep[]>()
    for (const r of prows) {
      const l = pTopics.get(r.topic.id)
      if (l) l.push(r)
      else pTopics.set(r.topic.id, [r])
    }
    let gapCount = 0
    for (const [topicId, list] of [...pTopics.entries()].sort((a, b) => b[1].length - a[1].length || cmp(a[0], b[0]))) {
      const meta = list[0].topic
      const def = meta.def
      const cov = def && def.productRelevant ? (coverage.get(topicId) ?? 'none') : 'none'
      coverageByPT.set(`${productId}|${topicId}`, cov)
      const { examples } = pickExamples(list, o.maxExamples, vecOf)
      const unanswered = list.filter((p) => p.unanswered).length
      const gapEligible = !!def && def.gapEligible && def.productRelevant && cov !== 'verified' && list.length >= o.minGapCount
      let gap: GapKind | null = null
      if (gapEligible && def) {
        gap = cov === 'unverified' ? 'unverified' : 'missing'
        gapCount++
        const headlineBase = `${shoppersAsked(list.length)} ${def.ask}.`
        const headline =
          pfacts.length === 0
            ? `${headlineBase} No product facts are on file for this product yet, so the creature has nothing verified to answer from.`
            : gap === 'unverified'
              ? `${headlineBase} The only matching product fact is unverified — confirm it before the creature states it.`
              : `${headlineBase} Your product facts don't make it clear.`
        gapsAll.push({
          id: `gap:${productId}:${topicId}`,
          productId,
          topicId,
          topicLabel: meta.label,
          category: meta.category,
          kind: gap,
          count: list.length,
          share: list.length / pTotal,
          sharePct: pct(list.length, pTotal, pPctOk),
          unanswered,
          factsOnFile: pfacts.length,
          headline,
          detail:
            gap === 'unverified'
              ? 'A fact on file touches this topic but is not verified (model inference or unconfirmed). Verify it, then the creature can answer with confidence.'
              : 'No fact on file answers this topic. Add a verified fact (and make the label or page say it) so shoppers and the creature can find it.',
          examples,
          confidence: confidenceForCount(list.length),
          isDemo: list.every((p) => p.isDemo),
          suggestionIds: [],
        })
      }
      const fix = gap && def ? (def.labelable && def.labelFix ? def.labelFix : (def.pageFix ?? '')) : ''
      const { firstAt, lastAt } = span(list)
      productTopics.push({
        productId,
        topicId,
        topicLabel: meta.label,
        count: list.length,
        share: list.length / pTotal,
        sharePct: pct(list.length, pTotal, pPctOk),
        examples,
        firstAt,
        lastAt,
        gap,
        suggestedFix: fix,
        isDemo: list.every((p) => p.isDemo),
      })
    }
    byProduct.push({
      productId,
      total: pTotal,
      factsOnFile: pfacts.length,
      topTopicIds: [...pTopics.entries()]
        .sort((a, b) => b[1].length - a[1].length || cmp(a[0], b[0]))
        .slice(0, 3)
        .map(([id]) => id),
      gapCount,
      unanswered: prows.filter((r) => r.unanswered).length,
      isDemo: demoOnly,
    })
  }
  byProduct.sort((a, b) => b.total - a.total || cmp(a.productId, b.productId))
  productTopics.sort((a, b) => cmp(a.productId, b.productId) || b.count - a.count || cmp(a.topicId, b.topicId))
  gapsAll.sort((a, b) => b.count - a.count || b.unanswered - a.unanswered || cmp(a.productId, b.productId) || cmp(a.topicId, b.topicId))

  /* 5. suggestions — each one carries its evidence */
  const suggestions: Suggestion[] = []
  const pushSuggestion = (s: Suggestion) => {
    if (!suggestions.some((x) => x.id === s.id)) suggestions.push(s)
  }

  for (const g of gapsAll) {
    const def = TOPIC_BY_ID.get(g.topicId) as TopicDef
    const basis: SuggestionBasis = g.kind === 'unverified' ? 'unverified-fact' : 'gap'
    const lead = g.kind === 'unverified' ? 'The only matching fact is unverified — confirm it first. ' : ''
    const evidence = {
      topicId: g.topicId,
      topicLabel: g.topicLabel,
      basis,
      count: g.count,
      productIds: [g.productId],
      examples: g.examples,
      unanswered: g.unanswered,
    }
    const confidence = confidenceForCount(g.count)
    const priority = priorityOf(g.count, true, g.unanswered, def.intent)
    if (def.labelable && def.labelFix && g.count >= o.minSuggestionCount) {
      const s: Suggestion = {
        id: `label:${g.productId}:${g.topicId}`,
        kind: 'label',
        topicId: g.topicId,
        topicLabel: g.topicLabel,
        productId: g.productId,
        title: `Pack label: ${g.topicLabel}`,
        body: `${lead}${def.labelFix} ${evidenceTail(g.count, def, g.unanswered)}`,
        priority,
        confidence,
        evidence,
      }
      pushSuggestion(s)
      g.suggestionIds.push(s.id)
    }
    if (def.pageFix && g.count >= o.minSuggestionCount) {
      const s: Suggestion = {
        id: `page:${g.productId}:${g.topicId}`,
        kind: 'product_page',
        topicId: g.topicId,
        topicLabel: g.topicLabel,
        productId: g.productId,
        title: `Product page: ${g.topicLabel}`,
        body: `${lead}${def.pageFix} ${evidenceTail(g.count, def, g.unanswered)}`,
        priority: priorityOf(g.count, true, g.unanswered, def.intent, -2),
        confidence,
        evidence,
      }
      pushSuggestion(s)
      g.suggestionIds.push(s.id)
    }
  }

  // facts exist and are verified, but shoppers still ask a lot: the answer is not prominent enough
  for (const pt of productTopics) {
    const def = TOPIC_BY_ID.get(pt.topicId)
    if (!def || !def.productRelevant || !def.pageFix) continue
    if (coverageByPT.get(`${pt.productId}|${pt.topicId}`) !== 'verified') continue
    if (pt.count < Math.max(o.minSuggestionCount, 4)) continue
    pushSuggestion({
      id: `page:${pt.productId}:${pt.topicId}:visibility`,
      kind: 'product_page',
      topicId: pt.topicId,
      topicLabel: pt.topicLabel,
      productId: pt.productId,
      title: `Make the answer easier to find: ${pt.topicLabel}`,
      body: `A verified fact already covers this, yet shoppers keep asking. Surface it higher. ${def.pageFix} ${evidenceTail(pt.count, def, 0)}`,
      priority: priorityOf(pt.count, false, 0, def.intent, -5),
      confidence: confidenceForCount(pt.count),
      evidence: { topicId: pt.topicId, topicLabel: pt.topicLabel, basis: 'volume', count: pt.count, productIds: [pt.productId], examples: pt.examples, unanswered: 0 },
    })
  }

  // marketing ideas: the questions shoppers ask most are the content they want
  let marketing = 0
  for (const t of allTopics) {
    if (marketing >= 4) break
    if (t.kind !== 'lexicon' || !t.productRelevant || t.count < Math.max(o.minSuggestionCount, 3)) continue
    const def = TOPIC_BY_ID.get(t.id) as TopicDef
    if (!def.content || !def.reel) continue
    const brief = clip(
      `${def.content} Open with the real shopper question: "${t.representative}". Use only verified product facts; make no health, safety, price or competitor claims that are not in the brand rules.`,
      600,
    )
    pushSuggestion({
      id: `marketing:${t.id}`,
      kind: 'marketing',
      topicId: t.id,
      topicLabel: t.label,
      productId: null,
      title: `Reel idea: ${t.label}`,
      body: `${def.content} ${evidenceTail(t.count, def, t.unanswered)}`,
      priority: priorityOf(t.count, false, t.unanswered, def.intent, -10),
      confidence: t.confidence,
      evidence: {
        topicId: t.id,
        topicLabel: t.label,
        basis: def.intent === 'concern' || def.intent === 'objection' ? 'objection' : 'volume',
        count: t.count,
        productIds: t.productIds,
        examples: t.examples,
        unanswered: t.unanswered,
      },
      reelFormat: def.reel as ReelFormat,
      reelBrief: brief,
    })
    marketing++
  }

  // unmapped-but-repeated questions: ask the brand to read them
  let clusters = 0
  for (const t of allTopics) {
    if (clusters >= 2) break
    if (t.kind !== 'cluster' || t.count < Math.max(o.minSuggestionCount, 3)) continue
    pushSuggestion({
      id: `page:cluster:${t.id}`,
      kind: 'product_page',
      topicId: t.id,
      topicLabel: t.label,
      productId: null,
      title: `Review a recurring question group: ${t.label}`,
      body: `Shoppers keep asking similar questions that do not match a known topic (${(rows.find((r) => r.topic.id === t.id)?.topic.terms ?? []).join(', ')}). Read them and decide whether the page or label should answer them. Evidence: ${shoppersAsked(t.count)} about this.`,
      priority: priorityOf(t.count, false, t.unanswered, 'info', -15),
      confidence: t.confidence,
      evidence: { topicId: t.id, topicLabel: t.label, basis: 'volume', count: t.count, productIds: t.productIds, examples: t.examples, unanswered: t.unanswered },
    })
    clusters++
  }

  suggestions.sort((a, b) => b.priority - a.priority || KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || cmp(a.id, b.id))
  const suggestionsOut = suggestions.slice(0, o.maxSuggestions)
  const keptIds = new Set(suggestionsOut.map((s) => s.id))
  for (const g of gapsAll) g.suggestionIds = g.suggestionIds.filter((id) => keptIds.has(id))
  const gaps = gapsAll.slice(0, o.maxGaps)

  /* 6. concerns, recent, timeline */
  const concerns = allTopics.filter((t) => t.productRelevant && (t.intent === 'concern' || t.intent === 'objection'))
  const emergingTopicIds = concerns.filter((t) => t.trend.direction === 'rising' || t.trend.direction === 'new').map((t) => t.id)

  const recent: RecentWhisper[] = [...rows]
    .sort((a, b) => {
      if (a.ts === null && b.ts !== null) return 1
      if (a.ts !== null && b.ts === null) return -1
      if (a.ts !== null && b.ts !== null && a.ts !== b.ts) return b.ts - a.ts
      return cmp(b.id, a.id)
    })
    .slice(0, o.maxRecent)
    .map((r) => ({
      id: r.id,
      productId: r.productId,
      question: r.q,
      language: r.lang,
      topicId: r.topic.id,
      topicLabel: r.topic.label,
      createdAt: r.createdAt,
      isDemo: r.isDemo,
    }))

  return {
    schemaVersion: 1,
    method: METHOD,
    status: pctOk ? 'ok' : 'sparse',
    emptyMessage: null,
    window: {
      start: minTs === null ? null : new Date(minTs).toISOString(),
      end: maxTs === null ? null : new Date(maxTs).toISOString(),
      now: now === null ? null : new Date(now).toISOString(),
    },
    totals: { ...baseTotals, topics: allTopics.length, repeatedQuestions },
    topics,
    faqs,
    gaps,
    concerns,
    emergingTopicIds,
    suggestions: suggestionsOut,
    productTopics,
    byProduct,
    timeline: buildTimeline(rows),
    recent,
    notes,
  }
}

/** Convenience for tests/UI: look up a topic stat by id. */
export function findTopic(insights: WhisperInsights, id: string): TopicStat | undefined {
  return insights.topics.find((t) => t.id === id)
}
