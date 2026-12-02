/**
 * Whispers screen: PURE view helpers (no React, no DOM, no Dexie). Everything here is a function of
 * engine output, so every number on screen is traceable to WhisperInsights (CLAUDE.md §3.5).
 */
import type { Language, Whisper } from '@shared/schemas'
import type { InformationGap, TopicCategory, TopicStat, WhisperInsights } from '@shared/whispers'
import { shoppersAsked } from '@shared/whispers'
import type { ReelBrief } from '@shared/whispers/fix'
import type { LiveArrival } from '@shared/whispers/live'
import { isPublicDemoProductId, PUBLIC_DEMO_PRODUCT_IDS } from '@shared/whispers/publicDemo'

export type Dataset = 'live' | 'demo'

/* ───────────────────────── categories (docs/03 §13: 8 filters) ───────────────────────── */

export type UiCategory = 'ingredients' | 'usage' | 'compatibility' | 'size' | 'safety' | 'availability' | 'price' | 'other'

export const UI_CATEGORIES: ReadonlyArray<{ id: UiCategory; label: string }> = [
  { id: 'ingredients', label: 'Ingredients' },
  { id: 'usage', label: 'Usage' },
  { id: 'compatibility', label: 'Compatibility' },
  { id: 'size', label: 'Size' },
  { id: 'safety', label: 'Safety' },
  { id: 'availability', label: 'Availability' },
  { id: 'price', label: 'Price' },
  { id: 'other', label: 'Other' },
]

/** Engine has 10 categories, the UI 8: service rolls into Availability, sensory and other into Other. */
export function categoryOf(c: TopicCategory): UiCategory {
  switch (c) {
    case 'service':
      return 'availability'
    case 'sensory':
    case 'other':
      return 'other'
    default:
      return c
  }
}

export const isUiCategory = (v: string | null): v is UiCategory => UI_CATEGORIES.some((c) => c.id === v)

/* ───────────────────────── copy hygiene ───────────────────────── */

/** Engine strings still contain em dashes in two templates (shared/whispers/insights.ts). UI copy must not. */
export function cleanCopy(s: string): string {
  return s.replace(/\s+—\s+/g, ': ').replace(/—/g, ', ')
}

/* ───────────────────────── the one sentence ───────────────────────── */

export interface Focal {
  kind: 'gap' | 'faq' | 'topic' | 'count' | 'none'
  sentence: string
  /** the product the sentence is about (the specimen label sits beside it) */
  productId: string | null
  topicId: string | null
  /** the number inside the sentence (it is read from the engine, never typed) */
  count: number
  examples: string[]
  /** one supporting line (engine `detail`) or null */
  support: string | null
  gap: InformationGap | null
}

/**
 * A topic label read as running text: "Vegan / vegetarian / halal" -> "vegan, vegetarian or halal".
 * Only the first letter is lowercased, and only when the label is not an acronym ("EMI", "USB-C").
 */
export function labelAsPhrase(label: string): string {
  const parts = cleanCopy(label)
    .split('/')
    .map((p) => p.trim())
    .filter((p) => p !== '')
    .map((p) => (/^[A-Z][a-z]/.test(p) || /^[A-Z]$/.test(p) ? p.charAt(0).toLowerCase() + p.slice(1) : p))
  if (parts.length === 0) return ''
  if (parts.length === 1) return parts[0]
  return `${parts.slice(0, -1).join(', ')} or ${parts[parts.length - 1]}`
}

/** "3 shoppers asked about warranty" / "2 shoppers asked things the topic list does not name yet" (no trailing full stop). */
function topicClause(kind: TopicStat['kind'], label: string, count: number): string {
  const phrase = labelAsPhrase(label)
  if (kind === 'other' || phrase === '') {
    return count === 1 ? '1 shopper asked something the topic list does not name yet' : `${count} shoppers asked things the topic list does not name yet`
  }
  return `${shoppersAsked(count)} about ${phrase}`
}

/**
 * ONE insight sentence. Order: the biggest information gap, else the most repeated question, else the biggest
 * product-relevant topic, else a bare count. Sentences never claim a cause the data does not show.
 */
export function focalInsight(ins: WhisperInsights, scopeProductId?: string): Focal {
  const none: Focal = { kind: 'none', sentence: '', productId: scopeProductId ?? null, topicId: null, count: 0, examples: [], support: null, gap: null }
  if (ins.status === 'empty' || ins.totals.questions === 0) return none
  const gap = ins.gaps[0]
  if (gap) {
    return {
      kind: 'gap',
      sentence: cleanCopy(gap.headline),
      productId: gap.productId,
      topicId: gap.topicId,
      count: gap.count,
      examples: gap.examples,
      support: cleanCopy(gap.detail),
      gap,
    }
  }
  const faq = ins.faqs[0]
  if (faq) {
    return {
      kind: 'faq',
      sentence: `${shoppersAsked(faq.count)} some version of “${faq.question}”.`,
      productId: faq.productIds.length === 1 ? faq.productIds[0] : (scopeProductId ?? null),
      topicId: faq.topicId,
      count: faq.count,
      examples: faq.examples,
      support: null,
      gap: null,
    }
  }
  const topic = ins.topics.find((t) => t.productRelevant)
  if (topic) {
    const small = ins.totals.percentagesReliable ? '' : topic.count === 1 ? ' One question is a hint, not a pattern.' : ' That is a small sample, so read it as a hint, not a pattern.'
    return {
      kind: 'topic',
      sentence: `${topicClause(topic.kind, topic.label, topic.count)}.${small}`,
      productId: topic.productIds.length === 1 ? topic.productIds[0] : (scopeProductId ?? null),
      topicId: topic.id,
      count: topic.count,
      examples: topic.examples,
      support: null,
      gap: null,
    }
  }
  const n = ins.totals.questions
  return { ...none, kind: 'count', sentence: `${n} ${n === 1 ? 'question' : 'questions'} so far.`, count: n }
}

/* ───────────────────────── datasets ───────────────────────── */

/**
 * Which dataset to show. `?data=` wins; with none, live when there is any live row, else the labelled demo sample.
 * `fellBack` = the user did not choose and there is nothing live, so the screen says why it shows demo data.
 */
export function pickDataset(param: string | null, liveCount: number, demoCount: number): { dataset: Dataset; fellBack: boolean } {
  if (param === 'live') return { dataset: 'live', fellBack: false }
  if (param === 'demo') return { dataset: 'demo', fellBack: false }
  if (liveCount > 0 || demoCount === 0) return { dataset: 'live', fellBack: false }
  return { dataset: 'demo', fellBack: true }
}

/* ───────────────────────── bars ───────────────────────── */

export interface Bar {
  id: string
  label: string
  count: number
  sharePct: number | null
  /** 0..1 against the largest bar (one baseline at 0) */
  width: number
  gap: boolean
  trend: TopicStat['trend']['direction']
  category: UiCategory
  kind: TopicStat['kind']
}

export function toBars(topics: readonly TopicStat[], gapTopicIds: ReadonlySet<string>): Bar[] {
  const max = topics.reduce((m, t) => Math.max(m, t.count), 0)
  return topics.map((t) => ({
    id: t.id,
    label: cleanCopy(t.kind === 'other' ? 'Unsorted' : t.label),
    count: t.count,
    sharePct: t.sharePct,
    width: max > 0 ? t.count / max : 0,
    gap: gapTopicIds.has(t.id),
    trend: t.trend.direction,
    category: categoryOf(t.category),
    kind: t.kind,
  }))
}

export const TREND_TEXT: Record<TopicStat['trend']['direction'], string | null> = {
  rising: 'Rising',
  steady: 'Steady',
  falling: 'Falling',
  new: 'New',
  insufficient: null,
}

export interface ConcernRow {
  id: string
  label: string
  /** 'Worry' = safety/authenticity concern, 'Hesitation' = purchase objection (text, never colour alone) */
  kind: 'Worry' | 'Hesitation'
  count: number
  /** "6 questions" or "6 questions, 12%" (no percent when the engine withholds it) */
  value: string
  trend: string | null
  emerging: boolean
  unanswered: number
  representative: string
  languages: TopicStat['languages']
}

/** Concerns (engine `insights.concerns`) as display rows. Every number is read from the engine. */
export function toConcernRows(concerns: readonly TopicStat[], emergingTopicIds: readonly string[]): ConcernRow[] {
  const emerging = new Set(emergingTopicIds)
  return concerns.map((t) => ({
    id: t.id,
    label: cleanCopy(t.label),
    kind: t.intent === 'objection' ? 'Hesitation' : 'Worry',
    count: t.count,
    value: t.sharePct === null ? plural(t.count, 'question') : `${plural(t.count, 'question')}, ${t.sharePct}%`,
    trend: TREND_TEXT[t.trend.direction],
    emerging: emerging.has(t.id),
    unanswered: t.unanswered,
    representative: t.representative,
    languages: t.languages,
  }))
}

/* ───────────────────────── files and text ───────────────────────── */

/** possessed-whispers-topics-demo-demo_sauce-boss-2026-11-25.csv (filesystem safe, no spaces) */
export function csvName(dataset: Dataset, productId: string | undefined, scope: 'topics' | 'whispers', date: Date): string {
  const safe = (productId ?? 'all').toLowerCase().replace(/[^a-z0-9_-]+/g, '-').slice(0, 60) || 'all'
  const day = Number.isNaN(date.getTime()) ? 'undated' : date.toISOString().slice(0, 10)
  return `possessed-whispers-${scope === 'topics' ? 'topics' : 'questions'}-${dataset}-${safe}-${day}.csv`
}

/** lang attribute for a shopper question: Devanagari = hi, romanised Hindi = hi-Latn, else en */
export function langAttr(l: Language | string): string {
  return l === 'hi' ? 'hi' : l === 'hinglish' ? 'hi-Latn' : 'en'
}

/** Romanised-Hindi words that are not English words. One hit is enough. */
const HINGLISH_STRONG: ReadonlySet<string> = new Set([
  'kya', 'kitna', 'kitni', 'kitne', 'kaise', 'kaisa', 'kahan', 'kab', 'kyun', 'kyu', 'nahi', 'nahin', 'chahiye', 'milega', 'milta', 'milti',
  'hai', 'hain', 'hoga', 'hogi', 'sakta', 'sakte', 'sakti', 'karna', 'karo', 'kijiye', 'lijiye', 'rakhiye', 'zyada', 'kaun',
])
/** Short function words that are Hindi but also look innocent; two of them (or one plus a strong word) are needed. */
const HINGLISH_WEAK: ReadonlySet<string> = new Set(['mein', 'ka', 'ke', 'ki', 'ko', 'se', 'ya', 'yeh', 'ye', 'kar', 'bhi', 'aur', 'isko', 'iska', 'iske', 'hote', 'hota', 'tha', 'thi', 'padega', 'dho', 'dhul'])

/**
 * Language tag for a piece of shopper text (a quote on the specimen label has no stored language).
 * Devanagari present = hi. Else a conservative word-list check: one strong Hinglish word or two weak ones = hi-Latn. Else en.
 */
export function langOfText(text: string): 'hi' | 'hi-Latn' | 'en' {
  if (/[\u0900-\u097F]/u.test(text)) return 'hi'
  let hits = 0
  for (const w of text.toLowerCase().split(/[^a-z]+/)) {
    if (HINGLISH_STRONG.has(w)) return 'hi-Latn'
    if (HINGLISH_WEAK.has(w) && ++hits >= 2) return 'hi-Latn'
  }
  return 'en'
}

export const LANG_SHORT: Record<Language, string> = { en: 'EN', hi: 'HI', hinglish: 'HING' }
export const LANG_LONG: Record<Language, string> = { en: 'English', hi: 'Hindi', hinglish: 'Hinglish' }

export function fmtDay(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
}

/** "3 questions" / "1 question" */
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** A plain-text brief for Copy brief (never HTML). */
export function briefText(title: string, brief: string | undefined, body: string): string {
  return cleanCopy(brief && brief.trim() ? brief : `${title}. ${body}`)
}

/** Round up to an even, readable axis maximum (0, max/2, max are the three ticks). */
export function niceMax(m: number): number {
  if (m <= 2) return 2
  if (m <= 10) return Math.ceil(m / 2) * 2
  const step = 10 ** Math.floor(Math.log10(m))
  return Math.ceil(m / step) * step
}

/* ───────────────────────── Whisper-to-Fix ───────────────────────── */

export type FixSegment = { kind: 'text'; text: string } | { kind: 'slot'; text: string }

/** Splits a drafted line around the placeholder so the missing fact renders as a slot, never as prose. Joined back, the segments equal the input. */
export function fixSegments(text: string, placeholder: string): FixSegment[] {
  if (!placeholder) return text ? [{ kind: 'text', text }] : []
  const out: FixSegment[] = []
  const parts = text.split(placeholder)
  parts.forEach((p, i) => {
    if (p) out.push({ kind: 'text', text: p })
    if (i < parts.length - 1) out.push({ kind: 'slot', text: placeholder })
  })
  return out
}

/** Router state + URL for "Make the Q&A reel". The vetted reel brief travels whole (Unleash's parseIncomingBrief reads `reelBrief`); nothing is rewritten here. */
export function unleashFixTarget(
  fix: { productId: string; reel: ReelBrief | null },
  creatureId: string | undefined,
): { to: string; state: { reelBrief: ReelBrief; creatureId: string; productId: string } } | null {
  if (!fix.reel || !creatureId) return null
  const q = new URLSearchParams({ creature: creatureId, format: fix.reel.format })
  return { to: `/unleash?${q.toString()}`, state: { reelBrief: fix.reel, creatureId, productId: fix.productId } }
}

/* ───────────────────────── Live wall ───────────────────────── */

/** Products asked per Live poll. The router's whisper read bucket refills 1 token/s; 4 per 5 s cycle stays under it. */
export const LIVE_IDS_PER_POLL = 4

/**
 * Which products one Live poll asks the router about, at most `max`. Products with live rows already on this device
 * ("hot", e.g. the one just asked in Haunt) take up to half the slots; the rest rotate through every other product.
 * `cursor` counts polls; consecutive polls walk both lists round-robin, so every product is asked again within
 * ceil(cold / slots) polls.
 */
export function pickPollIds(all: readonly string[], hot: ReadonlySet<string>, cursor: number, max = LIVE_IDS_PER_POLL): string[] {
  if (all.length <= max) return [...all]
  const hotIds = all.filter((id) => hot.has(id))
  const cold = all.filter((id) => !hot.has(id))
  const take = (list: readonly string[], n: number, start: number) => Array.from({ length: Math.min(n, list.length) }, (_, i) => list[(start + i) % list.length])
  const hotN = Math.min(hotIds.length, cold.length > 0 ? Math.ceil(max / 2) : max)
  const out = take(hotIds, hotN, cursor * hotN)
  const coldN = max - out.length
  return [...out, ...take(cold, coldN, cursor * coldN)]
}

export interface WallScope {
  /** true: the PUBLIC demo wall (Demo Crypt products, no key). false: the private wall (your own products, router key). */
  publicScope: boolean
  /** products the public wall asks the router about */
  publicIds: string[]
  /** products the private wall (and "Pull from router") asks about: never a Demo Crypt product */
  privateIds: string[]
}

/**
 * Which wall a scope belongs to. The demo source is always the public wall. In the live source a product of your own
 * (or any of your products, with none picked) is the private wall; when there is nothing of your own to ask the router
 * about (a Demo Crypt product picked, or only demo creatures in the Crypt) the public wall is the one worth watching.
 */
export function wallScope(dataset: Dataset, productId: string | undefined, allProductIds: readonly string[]): WallScope {
  const isPublic = productId !== undefined && isPublicDemoProductId(productId)
  const privateIds = productId !== undefined ? (isPublic ? [] : [productId]) : allProductIds.filter((id) => !isPublicDemoProductId(id))
  const publicIds = isPublic ? [productId] : [...PUBLIC_DEMO_PRODUCT_IDS]
  return { publicScope: dataset === 'demo' || privateIds.length === 0, publicIds, privateIds }
}

/** The router key travels only with a product that needs it. A Demo Crypt product is public, so no key is ever sent for it, whatever was typed. */
export const keyFor = (kind: 'public' | 'private', productId: string, typed: string | undefined): string | undefined => (kind === 'public' || isPublicDemoProductId(productId) ? undefined : typed)

/**
 * The public wall lists what is on the router, not only what arrived since the page opened: anyone opening it later
 * must see the questions already shared. New arrivals keep the engine's arrival time (they sort first); older rows
 * sort by when they were asked. Capped, de-duplicated by id.
 */
export function mergePublicRows(prev: readonly LiveArrival[], rows: readonly Whisper[], fresh: readonly LiveArrival[], nowMs: number, keep: number): LiveArrival[] {
  const freshById = new Map(fresh.map((a) => [a.id, a]))
  const byId = new Map(prev.map((a) => [a.id, a]))
  for (const w of rows) {
    if (byId.has(w.id)) continue
    const asked = Date.parse(w.createdAt)
    byId.set(w.id, freshById.get(w.id) ?? { id: w.id, productId: w.productId, question: w.question, language: w.language, createdAt: w.createdAt, arrivedAtMs: Number.isFinite(asked) ? asked : nowMs, poll: 0 })
  }
  return wallRows([...byId.values()], keep)
}

/** New questions per topic id, counted only for ids that arrived during this Live session. */
export function freshByTopic(questions: ReadonlyArray<{ id: string; topicId: string }>, arrived: ReadonlySet<string>): Map<string, number> {
  const m = new Map<string, number>()
  const seen = new Set<string>()
  for (const q of questions) {
    if (!arrived.has(q.id) || seen.has(q.id)) continue
    seen.add(q.id)
    m.set(q.topicId, (m.get(q.topicId) ?? 0) + 1)
  }
  return m
}

/** Newest first, de-duplicated by id, capped: the rows the Live wall shows. */
export function wallRows<T extends { id: string; arrivedAtMs: number; createdAt: string }>(arrivals: readonly T[], max: number): T[] {
  const byId = new Map<string, T>()
  for (const a of arrivals) if (!byId.has(a.id)) byId.set(a.id, a)
  return [...byId.values()]
    .sort((a, b) => b.arrivedAtMs - a.arrivedAtMs || (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : a.id < b.id ? -1 : 1))
    .slice(0, Math.max(0, max))
}

/** One status line for the Live wall. Never claims "live" unless the latest poll succeeded. */
export function liveStatusText(s: { phase: string; source: 'live' | 'offline' | 'none'; failures: number; nextPollInMs: number | null; lastError?: string | null }): string {
  if (s.phase === 'off' || s.phase === 'stopped') return 'Live wall is off.'
  if (s.phase === 'blocked') return 'The router needs an access key to share whispers.'
  if (s.phase === 'hidden') return 'Paused while this tab is hidden.'
  if (s.source === 'offline' && s.failures > 0) {
    const sec = s.nextPollInMs === null ? null : Math.round(s.nextPollInMs / 1000)
    // a 429 is the router answering, not the router being down
    if (s.lastError === 'rate_limited') return sec === null ? 'The router asked us to slow down.' : `The router asked us to slow down. Retrying in ${sec} s.`
    return sec === null ? 'Router unreachable. Showing local whispers only.' : `Router unreachable. Retrying in ${sec} s. Showing local whispers only.`
  }
  if (s.phase === 'polling' && s.source === 'none') return 'Asking the router for shopper whispers.'
  if (s.source === 'live') return 'Listening. The wall asks the router every 5 s, a few products at a time.'
  return 'Connecting to the router.'
}
