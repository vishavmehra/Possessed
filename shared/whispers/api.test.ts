import { describe, expect, it } from 'vitest'
import type { ProductFact } from '../schemas'
import { createWhisperReader, whisperFacts } from './api'
import { parseCsv } from './csv'
import { summarizeWhispers } from './insights'
import type { WhisperLike } from './types'

const BASE = Date.UTC(2026, 9, 1)
let n = 0
const w = (productId: string, question: string, day = 0, extra: Partial<WhisperLike> = {}): WhisperLike => ({
  id: `a${++n}`,
  productId,
  question,
  createdAt: new Date(BASE + day * 86_400_000).toISOString(),
  isDemo: true,
  ...extra,
})
const fact = (key: string, value: string, verified = true): ProductFact => ({ key, value, source: 'user_provided', confidence: 1, verified })

const ws = [
  ...['Is this vegan?', 'kya yeh vegan hai', 'is it vegetarian', 'vegan hai kya'].map((q, i) => w('A', q, i)),
  ...['what is the price', 'kitne ka hai'].map((q, i) => w('A', q, i)),
  ...['Is this vegan?', 'is it vegan'].map((q, i) => w('B', q, i)),
  w('B', 'how long does the battery last', 3),
  w('B', 'does the sticker glow in the dark', 3),
  w('B', 'will the sticker glow at night', 4),
  w('B', 'is it vegan', 4, { id: 'a_dup' }),
  w('B', 'is it vegan', 4, { id: 'a_dup' }),
]
const facts = { A: [fact('Dietary', 'Suitable for vegetarians')], B: [fact('Colour', 'red')] }

describe('createWhisperReader', () => {
  const r = createWhisperReader(ws, facts)

  it('exposes products, totals and the same numbers as summarizeWhispers', () => {
    expect(r.productIds()).toEqual(['A', 'B'])
    expect(r.total).toBe(ws.length - 1) // duplicate id dropped
    expect(r.insights()).toEqual(summarizeWhispers(ws, facts))
  })

  it('insights per product only count that product', () => {
    expect(r.insights('A').totals.questions).toBe(6)
    expect(r.insights('B').totals.questions).toBe(6)
    expect(r.insights('A').byProduct.map((p) => p.productId)).toEqual(['A'])
    expect(r.insights('nope').status).toBe('empty')
  })

  it('gaps / suggestions / topics are scoped and consistent with insights', () => {
    expect(r.gaps('A').some((g) => g.topicId === 'vegan')).toBe(false) // covered by a verified fact
    expect(r.gaps('B').some((g) => g.topicId === 'vegan' && g.count === 3)).toBe(true)
    expect(r.suggestions('B').every((s) => s.productId === 'B' || s.productId === null)).toBe(true)
    expect(r.topics('B')).toEqual(r.insights('B').topics)
  })

  it('clusters() returns only similarity clusters and "other"', () => {
    const c = r.clusters('B')
    expect(c.length).toBeGreaterThan(0)
    expect(c.every((t) => t.kind !== 'lexicon')).toBe(true)
    expect(c.some((t) => t.id.startsWith('cl_'))).toBe(true)
  })

  it('questionsFor returns the real anonymised questions behind a topic, matching its count', () => {
    const qs = r.questionsFor('vegan', 'B')
    expect(qs.length).toBe(r.topics('B').find((t) => t.id === 'vegan')?.count)
    expect(qs.every((q) => q.productId === 'B' && q.topicId === 'vegan')).toBe(true)
    expect(qs.map((q) => q.question)).toEqual(expect.arrayContaining(['Is this vegan?', 'is it vegan']))
    expect(r.questionsFor('vegan').length).toBe(r.topics().find((t) => t.id === 'vegan')?.count)
    expect(r.questionsFor('does-not-exist')).toEqual([])
  })

  it('every suggestion example is one of the questions the reader can return for that topic', () => {
    for (const s of r.suggestions()) {
      const real = r.questionsForEvidence(s).map((q) => q.question)
      for (const ex of s.evidence.examples) expect(real, `${s.id}: ${ex}`).toContain(ex)
      expect(real.length).toBeGreaterThanOrEqual(s.evidence.count)
    }
  })

  it('exports CSV for a product or for the raw anonymised questions', () => {
    const topics = parseCsv(r.toCsv({ productId: 'B' }))
    expect(topics[0][0]).toBe('product_id')
    expect(topics.slice(1).every((row) => row[0] === 'B')).toBe(true)
    const raw = parseCsv(r.toCsv({ scope: 'whispers', productId: 'A' }))
    expect(raw.length).toBe(1 + 6)
    expect(r.toCsv({ bom: false }).startsWith('﻿')).toBe(false)
    expect(r.toCsv().startsWith('﻿')).toBe(true)
  })

  it('whisperFacts builds the per-product map from Product-shaped objects', () => {
    expect(whisperFacts([{ id: 'p1', facts: [fact('a', 'b')] }, { id: 'p2', facts: [] }])).toEqual({ p1: [fact('a', 'b')], p2: [] })
  })

  it('works with no facts and no whispers', () => {
    const empty = createWhisperReader([], null)
    expect(empty.total).toBe(0)
    expect(empty.insights().status).toBe('empty')
    expect(empty.gaps()).toEqual([])
    expect(empty.productIds()).toEqual([])
  })
})
