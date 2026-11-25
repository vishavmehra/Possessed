import { describe, expect, it } from 'vitest'
import { Whisper } from '../schemas'
import { DEMO_WHISPERS, DEMO_WHISPER_PRODUCT_IDS } from '../../src/data/demoWhispers'
import { DEMO_PRODUCTS } from '../../src/data/demoCrypt'
import { guessLanguage } from './lang'
import { createWhisperReader, whisperFacts } from './api'
import { parseCsv } from './csv'
import { scrubPII } from './scrub'

const productIds = DEMO_PRODUCTS.map((p) => p.id)

describe('demo whispers dataset', () => {
  it('is valid against the shared schema, flagged demo, with unique ids', () => {
    expect(DEMO_WHISPERS.length).toBeGreaterThanOrEqual(80)
    expect(DEMO_WHISPERS.length).toBeLessThanOrEqual(150)
    expect(new Set(DEMO_WHISPERS.map((x) => x.id)).size).toBe(DEMO_WHISPERS.length)
    for (const x of DEMO_WHISPERS) {
      expect(Whisper.safeParse(x).success, x.id).toBe(true)
      expect(x.isDemo).toBe(true)
    }
  })

  it('is keyed to the real Demo Crypt products, covers all of them, and post-dates them', () => {
    expect([...DEMO_WHISPER_PRODUCT_IDS].sort()).toEqual([...productIds].sort())
    const created = new Map(DEMO_PRODUCTS.map((p) => [p.id, Date.parse(p.createdAt)]))
    for (const x of DEMO_WHISPERS) {
      expect(created.has(x.productId), `${x.id} -> ${x.productId}`).toBe(true)
      expect(Date.parse(x.createdAt)).toBeGreaterThan(created.get(x.productId) as number)
    }
    for (const id of productIds) expect(DEMO_WHISPERS.filter((x) => x.productId === id).length, id).toBeGreaterThanOrEqual(8)
  })

  it('names the demo products in the question text (every product is asked about by name at least once)', () => {
    const NAME: Record<string, RegExp> = {
      'sauce-boss': /sauce boss/i, 'zap-can': /zap can/i, 'grandpa-mug': /grandpa/i, 'gravehopper-sneaker': /gravehopper/i,
      'maison-spectre': /spectre/i, 'dhamaka-cooker': /dhamaka/i, 'telebrick-phone': /telebrick/i, 'moonwell-pot': /moonwell/i,
      'gloomies-snack': /gloomies/i, 'dimly-lamp': /dimly/i, 'captain-grudge': /captain grudge/i, 'stuckup-memo': /stuck-up/i,
    }
    expect(Object.keys(NAME).map((k) => `demo_${k}`).sort()).toEqual([...productIds].sort())
    for (const [slug, re] of Object.entries(NAME)) {
      expect(DEMO_WHISPERS.some((x) => x.productId === `demo_${slug}` && re.test(x.question)), slug).toBe(true)
    }
  })

  it('spans en / hi / hinglish and is already anonymous', () => {
    expect(new Set(DEMO_WHISPERS.map((x) => x.language))).toEqual(new Set(['en', 'hi', 'hinglish']))
    for (const x of DEMO_WHISPERS) expect(scrubPII(x.question).redacted, x.question).toBe(false)
  })

  it('declared languages agree with the detector (>= 90%)', () => {
    const wrong = DEMO_WHISPERS.filter((x) => guessLanguage(x.question) !== x.language)
    expect(wrong.length / DEMO_WHISPERS.length, wrong.map((x) => x.question).join(' | ')).toBeLessThanOrEqual(0.1)
  })
})

describe('demo dashboard computed from the real Demo Crypt facts', () => {
  const reader = createWhisperReader(DEMO_WHISPERS, whisperFacts(DEMO_PRODUCTS))
  const r = reader.insights()

  it('is coherent and labelled as demo', () => {
    expect(r.status).toBe('ok')
    expect(r.totals.questions).toBe(DEMO_WHISPERS.length)
    expect(r.totals.products).toBe(12)
    expect(r.totals.allDemo).toBe(true)
    expect(r.notes.join(' ')).toMatch(/demo data/)
    expect(r.topics.reduce((a, t) => a + t.count, 0)).toBe(DEMO_WHISPERS.length)
    expect(r.byProduct.every((p) => p.factsOnFile === 6 && p.isDemo)).toBe(true)
    expect(r.totals.languages.hinglish).toBeGreaterThan(15)
    expect(r.totals.languages.hi).toBeGreaterThan(5)
    expect(r.totals.unanswered).toBeGreaterThan(5)
    expect(r.timeline.points.length).toBeGreaterThan(20)
  })

  it('tells a checkable story: gaps where facts are silent, no gap where a verified fact answers', () => {
    const gap = (product: string, topic: string) => r.gaps.find((g) => g.productId === `demo_${product}` && g.topicId === topic)
    // Sauce Boss lists no diet/allergen facts
    expect(gap('sauce-boss', 'vegan')?.count).toBeGreaterThanOrEqual(5)
    expect(gap('sauce-boss', 'vegan')?.headline).toMatch(/shoppers asked if this product is vegan or vegetarian\. Your product facts don't make it clear\./)
    expect(gap('sauce-boss', 'allergens')).toBeTruthy()
    // Zap Can's advisory fact answers safety; Telebrick lists "2G only" but nothing on SIM / apps
    expect(gap('zap-can', 'safety')).toBeUndefined()
    expect(gap('zap-can', 'ingredients')).toBeTruthy()
    expect(gap('telebrick-phone', 'compatibility')?.count).toBeGreaterThanOrEqual(3)
    // Dhamaka states "Induction compatible: No"; Moonwell states a watering schedule; Gloomies states vegetarian + allergens
    expect(gap('dhamaka-cooker', 'compatibility')).toBeUndefined()
    expect(gap('dhamaka-cooker', 'warranty')?.count).toBeGreaterThanOrEqual(3)
    expect(gap('moonwell-pot', 'usage')).toBeUndefined()
    expect(gap('gloomies-snack', 'vegan')).toBeUndefined()
    expect(gap('gloomies-snack', 'allergens')).toBeUndefined()
  })

  it('suggests surfacing facts that exist but keep being asked about, and cites real questions', () => {
    const ids = r.suggestions.map((s) => s.id)
    expect(ids).toContain('label:demo_sauce-boss:vegan')
    expect(ids).toContain('page:demo_zap-can:safety:visibility')
    expect(r.suggestions.some((s) => s.kind === 'marketing' && s.reelFormat && s.reelBrief)).toBe(true)
    for (const s of r.suggestions) {
      const real = reader.questionsForEvidence(s).map((q) => q.question)
      for (const ex of s.evidence.examples) expect(real, s.id).toContain(ex)
    }
  })

  it('has repeated-question groups, similarity clusters and an emerging concern', () => {
    expect(r.faqs.length).toBeGreaterThanOrEqual(5)
    expect(reader.clusters().filter((t) => t.id.startsWith('cl_')).length).toBeGreaterThanOrEqual(3)
    expect(r.concerns.some((c) => c.id === 'safety')).toBe(true)
    expect(r.emergingTopicIds).toContain('allergens')
  })

  it('per-product dashboards and CSV exports work on the demo data', () => {
    for (const id of productIds) {
      const p = reader.insights(id)
      expect(p.totals.questions).toBe(DEMO_WHISPERS.filter((x) => x.productId === id).length)
      expect(p.totals.allDemo).toBe(true)
    }
    expect(parseCsv(reader.toCsv({ scope: 'whispers' })).length).toBe(DEMO_WHISPERS.length + 1)
    expect(parseCsv(reader.toCsv()).length).toBe(r.productTopics.length + 1)
    expect(parseCsv(reader.toCsv({ productId: 'demo_sauce-boss' })).every((row, i) => i === 0 || row[0] === 'demo_sauce-boss')).toBe(true)
  })
})
