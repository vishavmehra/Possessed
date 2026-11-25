/**
 * Whispers — topic assignment and clustering.
 *
 *  1. Curated lexicon (lexicon.ts): each question is scored against every topic; the best topic with >= 2 points wins.
 *  2. Everything the lexicon does not recognise is grouped by TF-IDF cosine similarity (average-linkage
 *     agglomerative clustering). Groups of >= minClusterSize questions become a named "cluster" topic
 *     (stable id and label derived from the group's top terms); the rest go to 'other'.
 *
 * No ML, no network, no randomness: the same set of questions always yields the same topics, ids and labels,
 * regardless of input order. Every question gets exactly ONE topic, so topic counts always sum to the total.
 */
import { contentTerms, stem, termSignature, tokenize } from './normalize'
import { TOPICS, TOPIC_BY_ID, type TopicDef } from './lexicon'
import type { TopicCategory, TopicIntent, TopicKind } from './types'

/* ───────────────────────── lexicon compilation ───────────────────────── */

interface PhraseEntry {
  topicIdx: number
  weight: number
  tokens: string[]
}

const compileEntry = (e: string): string[] => tokenize(e).map(stem)

const WORD_INDEX = new Map<string, Array<{ topicIdx: number; weight: number }>>()
const PHRASES_BY_FIRST = new Map<string, PhraseEntry[]>()

function register(topicIdx: number, entries: readonly string[] | undefined, weight: number): void {
  if (!entries) return
  const seen = new Set<string>()
  for (const e of entries) {
    const toks = compileEntry(e)
    if (toks.length === 0) continue
    const key = toks.join(' ')
    if (seen.has(key)) continue
    seen.add(key)
    if (toks.length === 1) {
      const list = WORD_INDEX.get(toks[0]) ?? []
      list.push({ topicIdx, weight })
      WORD_INDEX.set(toks[0], list)
    } else {
      const list = PHRASES_BY_FIRST.get(toks[0]) ?? []
      list.push({ topicIdx, weight, tokens: toks })
      PHRASES_BY_FIRST.set(toks[0], list)
    }
  }
}

TOPICS.forEach((t, i) => {
  register(i, t.kw, 2)
  register(i, t.weak, 1)
  register(i, t.ph, 3)
})

/** tokens of `p` appear in order inside `seq`, spanning at most p.length + 2 positions */
function phraseMatch(seq: readonly string[], p: readonly string[]): boolean {
  const k = p.length
  for (let i = 0; i < seq.length; i++) {
    if (seq[i] !== p[0]) continue
    const limit = Math.min(seq.length, i + k + 2)
    let pos = i
    let j = 1
    while (j < k) {
      let found = -1
      for (let m = pos + 1; m < limit; m++) {
        if (seq[m] === p[j]) {
          found = m
          break
        }
      }
      if (found < 0) break
      pos = found
      j++
    }
    if (j === k) return true
  }
  return false
}

export interface TopicScore {
  topicId: string
  score: number
}

/** Score stemmed tokens against every lexicon topic. Returns only topics with score > 0, best first (ties: lexicon order). */
export function scoreStems(stems: readonly string[]): TopicScore[] {
  const scores = new Array<number>(TOPICS.length).fill(0)
  const distinct = new Set(stems)
  for (const tok of distinct) {
    const words = WORD_INDEX.get(tok)
    if (words) for (const w of words) scores[w.topicIdx] += w.weight
    const phrases = PHRASES_BY_FIRST.get(tok)
    if (phrases) for (const p of phrases) if (phraseMatch(stems, p.tokens)) scores[p.topicIdx] += p.weight
  }
  const out: Array<TopicScore & { idx: number }> = []
  scores.forEach((s, idx) => {
    if (s > 0) out.push({ topicId: TOPICS[idx].id, score: s, idx })
  })
  out.sort((a, b) => b.score - a.score || a.idx - b.idx)
  return out.map(({ topicId, score }) => ({ topicId, score }))
}

export const MIN_TOPIC_SCORE = 2

export interface Classification {
  /** winning lexicon topic, or null when nothing reached MIN_TOPIC_SCORE */
  topicId: string | null
  score: number
  scores: TopicScore[]
}

export function classifyText(text: string): Classification {
  const scores = scoreStems(tokenize(text).map(stem))
  const best = scores[0]
  return best && best.score >= MIN_TOPIC_SCORE
    ? { topicId: best.topicId, score: best.score, scores }
    : { topicId: null, score: best?.score ?? 0, scores }
}

/**
 * Multi-label variant used to decide which topics a PRODUCT FACT covers (e.g. "diet: vegetarian" covers 'vegan').
 * Chit-chat is never returned.
 */
export function topicsForText(text: string, minScore = MIN_TOPIC_SCORE): string[] {
  return classifyText(text)
    .scores.filter((s) => s.score >= minScore && TOPIC_BY_ID.get(s.topicId)?.productRelevant)
    .map((s) => s.topicId)
}

/* ───────────────────────── question analysis ───────────────────────── */

export interface QuestionAnalysis {
  id: string
  text: string
  tokens: string[]
  /** content terms (stopwords removed, stemmed) in order */
  terms: string[]
  /** order-insensitive signature of `terms` */
  signature: string
  lexiconTopicId: string | null
  lexiconScore: number
}

export function analyzeQuestion(id: string, text: string): QuestionAnalysis {
  const tokens = tokenize(text)
  const stems = tokens.map(stem)
  const terms = contentTerms(tokens)
  const scores = scoreStems(stems)
  const best = scores[0]
  const win = best && best.score >= MIN_TOPIC_SCORE
  return {
    id,
    text,
    tokens,
    terms,
    signature: termSignature(terms),
    lexiconTopicId: win ? best.topicId : null,
    lexiconScore: win ? best.score : (best?.score ?? 0),
  }
}

/* ───────────────────────── tf-idf + clustering ───────────────────────── */

export type SparseVec = ReadonlyMap<string, number>

export function buildIdf(termLists: ReadonlyArray<readonly string[]>): Map<string, number> {
  const df = new Map<string, number>()
  for (const terms of termLists) for (const t of new Set(terms)) df.set(t, (df.get(t) ?? 0) + 1)
  const n = termLists.length
  const idf = new Map<string, number>()
  for (const [t, d] of df) idf.set(t, Math.log((n + 1) / (d + 1)) + 1)
  return idf
}

/** L2-normalised tf-idf vector with keys inserted in sorted order (deterministic float summation). */
export function vectorize(terms: readonly string[], idf: ReadonlyMap<string, number>): SparseVec {
  const counts = new Map<string, number>()
  for (const t of terms) counts.set(t, (counts.get(t) ?? 0) + 1)
  const keys = [...counts.keys()].sort()
  const raw: number[] = keys.map((k) => (1 + Math.log(counts.get(k) as number)) * (idf.get(k) ?? 1))
  const norm = Math.sqrt(raw.reduce((a, b) => a + b * b, 0)) || 1
  const out = new Map<string, number>()
  keys.forEach((k, i) => out.set(k, raw[i] / norm))
  return out
}

export function cosine(a: SparseVec, b: SparseVec): number {
  const [small, big] = a.size <= b.size ? [a, b] : [b, a]
  let dot = 0
  for (const [k, w] of small) {
    const o = big.get(k)
    if (o !== undefined) dot += w * o
  }
  return dot
}

/**
 * Average-linkage (UPGMA) agglomerative clustering on cosine similarity.
 * Returns groups of indices; each group ascending, groups ordered by first index. Ties merge the lowest (i, j) first.
 */
export function agglomerate(vecs: readonly SparseVec[], threshold: number): number[][] {
  const n = vecs.length
  if (n === 0) return []
  const S = new Float64Array(n * n)
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const s = cosine(vecs[i], vecs[j])
      S[i * n + j] = s
      S[j * n + i] = s
    }
  }
  const size = new Array<number>(n).fill(1)
  const members: number[][] = vecs.map((_, i) => [i])
  const alive = new Array<boolean>(n).fill(true)
  for (;;) {
    let bi = -1
    let bj = -1
    let best = -Infinity
    for (let i = 0; i < n; i++) {
      if (!alive[i]) continue
      for (let j = i + 1; j < n; j++) {
        if (!alive[j]) continue
        const s = S[i * n + j]
        if (s > best + 1e-12) {
          best = s
          bi = i
          bj = j
        }
      }
    }
    if (bi < 0 || best < threshold) break
    const tot = size[bi] + size[bj]
    for (let k = 0; k < n; k++) {
      if (!alive[k] || k === bi || k === bj) continue
      const ns = (size[bi] * S[bi * n + k] + size[bj] * S[bj * n + k]) / tot
      S[bi * n + k] = ns
      S[k * n + bi] = ns
    }
    members[bi].push(...members[bj])
    size[bi] = tot
    alive[bj] = false
  }
  const groups: number[][] = []
  for (let i = 0; i < n; i++) if (alive[i]) groups.push([...members[i]].sort((a, b) => a - b))
  return groups.sort((a, b) => a[0] - b[0])
}

/** Hard cap on UNIQUE term-signatures clustered per call (agglomeration is O(n^3) worst case). */
export const MAX_CLUSTER_ITEMS = 400

/**
 * Group items by similarity. Items with identical term signatures are merged first (so repeats are free);
 * items with no content terms are never grouped. Order-invariant: output depends only on the set of items.
 * Returns groups of item ids (each sorted), groups sorted by their first id.
 */
export function groupBySimilarity(
  items: ReadonlyArray<{ id: string; terms: readonly string[] }>,
  idf: ReadonlyMap<string, number>,
  threshold: number,
  cap = MAX_CLUSTER_ITEMS,
): string[][] {
  const bySig = new Map<string, { terms: readonly string[]; ids: string[] }>()
  const loose: string[] = []
  for (const it of items) {
    const sig = termSignature(it.terms)
    if (!sig) {
      loose.push(it.id)
      continue
    }
    const e = bySig.get(sig)
    if (e) e.ids.push(it.id)
    else bySig.set(sig, { terms: it.terms, ids: [it.id] })
  }
  const sigs = [...bySig.keys()].sort()
  const head = sigs.slice(0, cap)
  const out: string[][] = []
  const vecs = head.map((s) => vectorize((bySig.get(s) as { terms: readonly string[] }).terms, idf))
  for (const g of agglomerate(vecs, threshold)) {
    out.push(g.flatMap((i) => (bySig.get(head[i]) as { ids: string[] }).ids).sort())
  }
  for (const s of sigs.slice(cap)) out.push([...(bySig.get(s) as { ids: string[] }).ids].sort())
  for (const id of loose) out.push([id])
  return out.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
}

/** Highest-weight terms of a group (sum of tf-idf over its questions), ties broken alphabetically. */
export function topTerms(termLists: ReadonlyArray<readonly string[]>, idf: ReadonlyMap<string, number>, limit = 3): string[] {
  const w = new Map<string, number>()
  for (const terms of termLists) for (const t of terms) w.set(t, (w.get(t) ?? 0) + (idf.get(t) ?? 1))
  return [...w.entries()]
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .slice(0, limit)
    .map(([t]) => t)
}

/* ───────────────────────── topic assignment ───────────────────────── */

export interface TopicMeta {
  id: string
  label: string
  kind: TopicKind
  category: TopicCategory
  intent: TopicIntent
  productRelevant: boolean
  /** lexicon topics only */
  def?: TopicDef
  /** cluster topics: the terms that name the cluster */
  terms?: string[]
}

export const OTHER_TOPIC: TopicMeta = {
  id: 'other',
  label: 'Other questions',
  kind: 'other',
  category: 'other',
  intent: 'info',
  productRelevant: true,
}

export function metaFromDef(def: TopicDef): TopicMeta {
  return {
    id: def.id,
    label: def.label,
    kind: 'lexicon',
    category: def.category,
    intent: def.intent,
    productRelevant: def.productRelevant,
    def,
  }
}

export interface AssignOptions {
  /** cosine threshold for similarity clusters (default 0.35) */
  clusterThreshold?: number
  /** minimum questions for a similarity cluster to become its own topic (default 2) */
  minClusterSize?: number
}

export interface Assignment {
  analyses: Map<string, QuestionAnalysis>
  topicOf: Map<string, TopicMeta>
  /** every topic that received at least one question */
  topics: Map<string, TopicMeta>
  idf: Map<string, number>
}

const clusterSlug = (terms: readonly string[]) =>
  terms
    .map((t) => t.replace(/[^\p{L}\p{N}]+/gu, ''))
    .filter(Boolean)
    .join('_')

const titleCase = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/**
 * Assign exactly one topic to every question. `items[].id` must be unique. Result is independent of input order.
 */
export function assignTopics(items: ReadonlyArray<{ id: string; text: string }>, opts: AssignOptions = {}): Assignment {
  const threshold = opts.clusterThreshold ?? 0.35
  const minSize = opts.minClusterSize ?? 2

  const analyses = new Map<string, QuestionAnalysis>()
  for (const it of items) analyses.set(it.id, analyzeQuestion(it.id, it.text))
  const idf = buildIdf([...analyses.values()].map((a) => a.terms))

  const topicOf = new Map<string, TopicMeta>()
  const topics = new Map<string, TopicMeta>()
  const use = (id: string, meta: TopicMeta) => {
    topicOf.set(id, meta)
    topics.set(meta.id, meta)
  }

  const leftovers: Array<{ id: string; terms: readonly string[] }> = []
  for (const a of analyses.values()) {
    if (a.lexiconTopicId) use(a.id, metaFromDef(TOPIC_BY_ID.get(a.lexiconTopicId) as TopicDef))
    else leftovers.push({ id: a.id, terms: a.terms })
  }

  const taken = new Set<string>()
  for (const group of groupBySimilarity(leftovers, idf, threshold)) {
    if (group.length < minSize) continue
    const terms = topTerms(
      group.map((id) => (analyses.get(id) as QuestionAnalysis).terms),
      idf,
      3,
    )
    let id = `cl_${clusterSlug(terms) || 'misc'}`
    while (taken.has(id)) id += '_2'
    taken.add(id)
    const meta: TopicMeta = {
      id,
      label: `Related: ${terms.map(titleCase).join(' · ')}`,
      kind: 'cluster',
      category: 'other',
      intent: 'info',
      productRelevant: true,
      terms,
    }
    for (const qid of group) use(qid, meta)
  }
  for (const l of leftovers) if (!topicOf.has(l.id)) use(l.id, OTHER_TOPIC)

  return { analyses, topicOf, topics, idf }
}
