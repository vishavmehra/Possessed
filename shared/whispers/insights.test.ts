import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import type { ProductFact } from '../schemas'
import { EMPTY_MESSAGE, isDeflection, shoppersAsked, summarizeWhispers } from './insights'
import type { WhisperLike } from './types'

const BASE = Date.UTC(2026, 9, 1) // 2026-10-01
const at = (day: number, hour = 10) => new Date(BASE + day * 86_400_000 + hour * 3_600_000).toISOString()

let n = 0
const w = (productId: string, question: string, day = 0, extra: Partial<WhisperLike> = {}): WhisperLike => ({
  id: `w${++n}`,
  productId,
  question,
  createdAt: at(day),
  isDemo: false,
  ...extra,
})

const fact = (key: string, value: string, verified = true): ProductFact => ({
  key,
  value,
  source: verified ? 'user_provided' : 'model_inference',
  confidence: verified ? 1 : 0.5,
  verified,
})

const veganQs = ['Is this vegan?', 'kya yeh vegan hai', 'is it vegetarian or non veg', 'vegan hai kya', 'Is this product vegan']

describe('empty state', () => {
  it('handles zero whispers honestly', () => {
    const r = summarizeWhispers([], null)
    expect(r.status).toBe('empty')
    expect(r.emptyMessage).toBe(EMPTY_MESSAGE)
    expect(r.totals.questions).toBe(0)
    expect(r.totals.allDemo).toBe(false)
    for (const k of ['topics', 'faqs', 'gaps', 'concerns', 'suggestions', 'productTopics', 'byProduct', 'recent'] as const) expect(r[k]).toEqual([])
    expect(r.timeline.points).toEqual([])
    expect(r.window).toEqual({ start: null, end: null, now: null })
  })

  it('ignores blank and duplicate-id rows and says so', () => {
    const a = w('p', 'is it vegan')
    const r = summarizeWhispers([a, { ...a }, w('p', '   ')], null)
    expect(r.totals.questions).toBe(1)
    expect(r.totals.ignored).toBe(2)
    expect(r.notes.join(' ')).toMatch(/2 questions were ignored/)
  })

  it('all rows blank -> empty status with ignored count', () => {
    const r = summarizeWhispers([w('p', ' '), w('p', '')], null)
    expect(r.status).toBe('empty')
    expect(r.totals.ignored).toBe(2)
  })
})

describe('counts are real and consistent', () => {
  const pool = [
    'is it vegan', 'kya yeh vegan hai', 'what is the price', 'kitne ka hai', 'where can i buy', 'how do i use this',
    'does the sticker glow in the dark', 'will the sticker glow at night', 'random words here', 'क्या यह शाकाहारी है',
    'is the warranty 1 year', 'are you haunted', 'my name is Rahul, is it safe for kids', 'how long does the scent last',
  ]
  const rows = (idxs: number[]) => idxs.map((i, k) => ({ ...w(k % 2 ? 'p1' : 'p2', pool[i], k % 20), id: `r${k}` }))

  it('sum of topic counts == total, per-product totals add up, shares are fractions (property)', () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 0, max: pool.length - 1 }), { maxLength: 60 }), (idxs) => {
        const ws = rows(idxs)
        const r = summarizeWhispers(ws, null)
        expect(r.totals.questions).toBe(ws.length)
        expect(r.topics.reduce((a, t) => a + t.count, 0)).toBe(ws.length)
        expect(r.byProduct.reduce((a, p) => a + p.total, 0)).toBe(ws.length)
        expect(r.productTopics.reduce((a, p) => a + p.count, 0)).toBe(ws.length)
        expect(Object.values(r.totals.languages).reduce((a, b) => a + b, 0)).toBe(ws.length)
        for (const t of r.topics) {
          expect(t.share).toBeGreaterThan(0)
          expect(t.share).toBeLessThanOrEqual(1)
          expect(t.examples.length).toBeGreaterThan(0)
          expect(t.examples.length).toBeLessThanOrEqual(3)
        }
        for (const f of r.faqs) expect(f.count).toBeGreaterThanOrEqual(2)
        expect(r.totals.repeatedQuestions).toBeLessThanOrEqual(ws.length)
        expect(r.recent.length).toBeLessThanOrEqual(10)
      }),
      { numRuns: 60 },
    )
  })

  it('is deterministic and independent of input order (property)', () => {
    const base = rows(Array.from({ length: pool.length }, (_, i) => i).concat([0, 1, 2, 6, 7]))
    const expected = JSON.stringify(summarizeWhispers(base, null))
    fc.assert(
      fc.property(fc.shuffledSubarray(base, { minLength: base.length, maxLength: base.length }), (shuffled) => {
        expect(JSON.stringify(summarizeWhispers(shuffled, null))).toBe(expected)
      }),
      { numRuns: 25 },
    )
    expect(JSON.stringify(summarizeWhispers(base, null))).toBe(expected)
  })

  it('does not mutate its input', () => {
    const ws = rows([0, 1, 2, 3])
    const copy = JSON.parse(JSON.stringify(ws))
    summarizeWhispers(ws, { p1: [fact('diet', 'vegan')] })
    expect(ws).toEqual(copy)
  })

  it('counts languages from the declared tag, guessing when it is missing or unknown', () => {
    const r = summarizeWhispers(
      [w('p', 'is it vegan', 0, { language: 'en' }), w('p', 'क्या यह वीगन है', 0, { language: 'hi' }), w('p', 'kya yeh vegan hai'), w('p', 'is it vegan', 0, { language: 'xx' }), w('p', 'is it vegan', 0, { language: 'hi-IN' })],
      null,
    )
    expect(r.totals.languages).toEqual({ en: 2, hi: 2, hinglish: 1 })
  })
})

describe('percentages and small samples', () => {
  it('hides percentages and trends below the sample threshold', () => {
    const r = summarizeWhispers(veganQs.map((q, i) => w('p', q, i)), null)
    expect(r.status).toBe('sparse')
    expect(r.totals.percentagesReliable).toBe(false)
    expect(r.topics.every((t) => t.sharePct === null)).toBe(true)
    expect(r.topics.every((t) => t.trend.direction === 'insufficient')).toBe(true)
    expect(r.notes.join(' ')).toMatch(/percentages are hidden/)
  })

  it('shows integer percentages once the sample is large enough', () => {
    const qs = Array.from({ length: 20 }, (_, i) => (i < 15 ? 'is it vegan' : 'what is the price'))
    const r = summarizeWhispers(qs.map((q, i) => w('p', q, i)), null)
    expect(r.status).toBe('ok')
    expect(r.totals.percentagesReliable).toBe(true)
    const vegan = r.topics.find((t) => t.id === 'vegan')
    expect(vegan?.count).toBe(15)
    expect(vegan?.sharePct).toBe(75)
  })

  it('minSampleForPercentages is configurable', () => {
    const r = summarizeWhispers(veganQs.map((q, i) => w('p', q, i)), null, { minSampleForPercentages: 3 })
    expect(r.topics[0].sharePct).toBe(100)
  })
})

describe('information gaps', () => {
  const ws = [
    ...veganQs.map((q, i) => w('A', q, i)),
    ...veganQs.map((q, i) => w('B', q, i)),
    w('A', 'what is the price', 1),
    w('A', 'kitne ka hai', 2),
  ]

  it('reports a gap with the REAL count when no fact covers the topic', () => {
    const r = summarizeWhispers(ws, { A: [fact('net weight', '250 g')], B: [fact('net weight', '250 g')] })
    const g = r.gaps.find((x) => x.productId === 'A' && x.topicId === 'vegan')
    expect(g).toBeTruthy()
    expect(g?.count).toBe(5)
    expect(g?.kind).toBe('missing')
    expect(g?.headline).toBe("5 shoppers asked if this product is vegan or vegetarian. Your product facts don't make it clear.")
    expect(g?.examples.length).toBeGreaterThan(0)
    expect(g?.factsOnFile).toBe(1)
  })

  it('no gap for a topic that a verified fact covers; gap remains for the product without the fact', () => {
    const r = summarizeWhispers(ws, { A: [fact('diet', 'vegetarian (green dot)')], B: [] })
    expect(r.gaps.find((g) => g.productId === 'A' && g.topicId === 'vegan')).toBeUndefined()
    expect(r.gaps.find((g) => g.productId === 'B' && g.topicId === 'vegan')).toBeTruthy()
  })

  it('an unverified fact yields an "unverified" gap, not silence', () => {
    const r = summarizeWhispers(ws, { A: [fact('diet', 'vegan', false)] })
    const g = r.gaps.find((x) => x.productId === 'A' && x.topicId === 'vegan')
    expect(g?.kind).toBe('unverified')
    expect(g?.headline).toMatch(/unverified/)
  })

  it('gaps only ever exist for topics with no verified covering fact (property)', () => {
    const factPool = [fact('diet', 'vegetarian'), fact('mrp', 'Rs 99'), fact('shelf life', '12 months'), fact('colour', 'red'), fact('x', 'y')]
    fc.assert(
      fc.property(fc.subarray(factPool), (subset) => {
        const r = summarizeWhispers(ws, { A: subset, B: subset })
        const covered = new Set<string>()
        if (subset.some((f) => f.key === 'diet')) covered.add('vegan')
        if (subset.some((f) => f.key === 'mrp')) covered.add('price')
        for (const g of r.gaps) {
          expect(covered.has(g.topicId), `${g.topicId} is covered`).toBe(false)
          expect(g.count).toBeGreaterThanOrEqual(2)
          expect(['missing', 'unverified']).toContain(g.kind)
        }
        for (const id of covered) {
          expect(r.gaps.some((g) => g.topicId === id)).toBe(false)
        }
      }),
      { numRuns: 30 },
    )
  })

  it('a flat fact list applies to every product; "*" and brand facts are merged in', () => {
    const flat = summarizeWhispers(ws, [fact('diet', 'vegan')])
    expect(flat.gaps.some((g) => g.topicId === 'vegan')).toBe(false)
    const star = summarizeWhispers(ws, { '*': [fact('diet', 'vegan')] })
    expect(star.gaps.some((g) => g.topicId === 'vegan')).toBe(false)
    const brand = summarizeWhispers(ws, null, { brand: { facts: [fact('diet', 'vegan')] } })
    expect(brand.gaps.some((g) => g.topicId === 'vegan')).toBe(false)
  })

  it('says so when a product has no facts at all', () => {
    const r = summarizeWhispers(ws, null)
    const g = r.gaps.find((x) => x.productId === 'A' && x.topicId === 'vegan')
    expect(g?.factsOnFile).toBe(0)
    expect(g?.headline).toMatch(/No product facts are on file/)
  })

  it('respects minGapCount and never reports gaps for non-answerable topics (value, reviews, chit-chat)', () => {
    const one = summarizeWhispers([w('A', 'is it vegan'), w('A', 'are you haunted'), w('A', 'are you haunted'), w('A', 'is it worth it'), w('A', 'is it worth it')], null)
    expect(one.gaps.some((g) => g.topicId === 'vegan')).toBe(false) // only 1 question
    expect(one.gaps.some((g) => ['chitchat', 'value', 'reviews'].includes(g.topicId))).toBe(false)
    const loose = summarizeWhispers([w('A', 'is it vegan')], null, { minGapCount: 1 })
    expect(loose.gaps.some((g) => g.topicId === 'vegan')).toBe(true)
  })

  it('counts creature deflections as unanswered', () => {
    const ws2 = [
      w('A', 'is it vegan', 0, { answer: "I don't know, check the label." }),
      w('A', 'kya yeh vegan hai', 1, { answer: 'Mujhe pata nahi.' }),
      w('A', 'vegan?', 2, { answer: 'Yes, it is vegetarian per the pack.' }),
    ]
    const r = summarizeWhispers(ws2, null)
    expect(r.totals.unanswered).toBe(2)
    expect(r.gaps[0].unanswered).toBe(2)
    expect(isDeflection('I am not sure about that')).toBe(true)
    expect(isDeflection('यह मुझे पता नहीं')).toBe(true)
    expect(isDeflection('It has 12 months of shelf life')).toBe(false)
    expect(isDeflection(undefined)).toBe(false)
  })
})

describe('suggestions are tied to evidence', () => {
  const ws = [
    ...veganQs.map((q, i) => w('A', q, i)),
    ...['what is in it', 'ingredients?', 'isme kya kya hai'].map((q, i) => w('A', q, i)),
    ...['where can i buy this', 'kahan milega', 'where to buy', 'available on amazon?'].map((q, i) => w('A', q, i)),
  ]
  const r = summarizeWhispers(ws, { A: [fact('net weight', '250 g')] })

  it('every suggestion carries topic, count and example questions that exist in the input', () => {
    expect(r.suggestions.length).toBeGreaterThan(0)
    for (const s of r.suggestions) {
      expect(s.evidence.count).toBeGreaterThanOrEqual(2)
      expect(s.evidence.count).toBeLessThanOrEqual(ws.length)
      expect(s.evidence.examples.length).toBeGreaterThan(0)
      expect(s.priority).toBeGreaterThanOrEqual(0)
      expect(s.priority).toBeLessThanOrEqual(100)
      expect(s.body).toContain('Evidence:')
      for (const ex of s.evidence.examples) expect(ws.some((x) => x.question === ex)).toBe(true)
    }
  })

  it('gap suggestions cover label + product page; marketing suggestions carry a reel format and brief', () => {
    const kinds = new Set(r.suggestions.map((s) => s.kind))
    expect(kinds.has('label')).toBe(true)
    expect(kinds.has('product_page')).toBe(true)
    expect(kinds.has('marketing')).toBe(true)
    const label = r.suggestions.find((s) => s.id === 'label:A:vegan')
    expect(label?.body).toMatch(/Confirm with your supplier/)
    expect(label?.body).toContain('5 shoppers asked if this product is vegan or vegetarian')
    const m = r.suggestions.find((s) => s.kind === 'marketing')
    expect(m?.reelFormat).toBeTruthy()
    expect((m?.reelBrief ?? '').length).toBeGreaterThan(20)
    expect((m?.reelBrief ?? '').length).toBeLessThanOrEqual(600)
    for (const s of r.suggestions.filter((x) => x.kind !== 'marketing')) expect(s.reelFormat).toBeUndefined()
  })

  it('gap rows link to their suggestions and ordering is by priority', () => {
    const g = r.gaps.find((x) => x.topicId === 'vegan')
    expect(g?.suggestionIds).toEqual(expect.arrayContaining(['label:A:vegan', 'page:A:vegan']))
    const pr = r.suggestions.map((s) => s.priority)
    expect([...pr].sort((a, b) => b - a)).toEqual(pr)
  })

  it('copy never tells the brand to claim something unconditionally', () => {
    for (const s of r.suggestions) expect(s.body.split('Evidence:')[0]).not.toMatch(/\bis (?:vegan|safe|allergen-free)\b/i)
  })

  it('"verified fact exists but shoppers keep asking" produces a visibility suggestion, not a gap', () => {
    const r2 = summarizeWhispers(ws, { A: [fact('diet', 'vegetarian')] })
    expect(r2.gaps.some((g) => g.topicId === 'vegan')).toBe(false)
    expect(r2.suggestions.some((s) => s.id === 'page:A:vegan:visibility')).toBe(true)
  })

  it('produces no suggestions when the evidence is thin', () => {
    const r3 = summarizeWhispers([w('A', 'is it vegan')], null)
    expect(r3.suggestions).toEqual([])
  })
})

describe('FAQs, concerns, trends, timeline, privacy', () => {
  it('groups reworded copies of one question and reports the real count + representative', () => {
    const r = summarizeWhispers([...veganQs.map((q, i) => w('A', q, i)), w('A', 'what is the price', 1)], null)
    const f = r.faqs.find((x) => x.topicId === 'vegan')
    expect(f).toBeTruthy()
    expect(f?.count).toBeGreaterThanOrEqual(3)
    expect(f?.variants).toBeGreaterThanOrEqual(3)
    expect(veganQs).toContain(f?.question)
    expect(r.totals.repeatedQuestions).toBe(r.faqs.reduce((a, x) => a + x.count, 0))
  })

  it('concerns lists safety / authenticity / objection topics and flags rising ones', () => {
    const early = Array.from({ length: 6 }, (_, i) => w('A', 'what is the price', i))
    const late = Array.from({ length: 6 }, (_, i) => w('A', 'is it safe for kids', 15 + i))
    const filler = Array.from({ length: 6 }, (_, i) => w('A', 'where can i buy', 8 + i))
    const r = summarizeWhispers([...early, ...late, ...filler], null)
    expect(r.concerns.map((c) => c.id)).toContain('safety')
    expect(r.concerns.every((c) => c.intent === 'concern' || c.intent === 'objection')).toBe(true)
    const safety = r.topics.find((t) => t.id === 'safety')
    expect(safety?.trend.direction).toBe('new')
    expect(r.emergingTopicIds).toContain('safety')
  })

  it('timeline is zero-filled per day and sums to the number of dated questions', () => {
    const r = summarizeWhispers([w('A', 'is it vegan', 0), w('A', 'is it vegan', 3)], null)
    expect(r.timeline.unit).toBe('day')
    expect(r.timeline.points.map((p) => p.count)).toEqual([1, 0, 0, 1])
    expect(r.timeline.points[0].start).toBe('2026-10-01')
  })

  it('uses weekly buckets for long spans', () => {
    const r = summarizeWhispers([w('A', 'is it vegan', 0), w('A', 'is it vegan', 90)], null)
    expect(r.timeline.unit).toBe('week')
    expect(r.timeline.points.reduce((a, p) => a + p.count, 0)).toBe(2)
  })

  it('anonymises examples, recent and representative questions', () => {
    const r = summarizeWhispers(
      [w('A', 'is it vegan? mail me rahul@gmail.com'), w('A', 'my name is Rahul Sharma, call 98765 43210 is it vegan'), w('A', 'vegan? see https://x.com/?t=abc')],
      null,
      { minGapCount: 1 },
    )
    const blob = JSON.stringify(r)
    expect(blob).not.toMatch(/rahul@gmail|98765|Rahul|x\.com/)
    expect(blob).toContain('[email]')
  })

  it('labels demo data everywhere it appears', () => {
    const demo = summarizeWhispers([w('A', 'is it vegan', 0, { isDemo: true }), w('A', 'kya yeh vegan hai', 1, { isDemo: true })], null)
    expect(demo.totals.allDemo).toBe(true)
    expect(demo.totals.demoQuestions).toBe(2)
    expect(demo.notes.join(' ')).toMatch(/demo data/)
    expect(demo.byProduct[0].isDemo).toBe(true)
    expect(demo.recent.every((x) => x.isDemo)).toBe(true)
    const mixed = summarizeWhispers([w('A', 'is it vegan', 0, { isDemo: true }), w('A', 'is it vegan', 1)], null)
    expect(mixed.totals.allDemo).toBe(false)
    expect(mixed.notes.join(' ')).toMatch(/1 of 2 questions are demo data/)
  })

  it('shoppersAsked pluralises', () => {
    expect(shoppersAsked(1)).toBe('1 shopper asked')
    expect(shoppersAsked(38)).toBe('38 shoppers asked')
  })

  it('output is JSON-serialisable (no undefined holes, no Maps)', () => {
    const r = summarizeWhispers([w('A', 'is it vegan'), w('A', 'kya yeh vegan hai')], null)
    expect(JSON.parse(JSON.stringify(r))).toEqual(r)
  })
})
