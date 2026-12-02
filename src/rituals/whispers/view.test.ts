import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { INSIGHTS_CSV_HEADER, WHISPERS_CSV_HEADER, createWhisperReader, parseCsv, whisperFacts, type TopicCategory, type WhisperInsights } from '@shared/whispers'
import { DEMO_WHISPERS } from '@/data/demoWhispers'
import { DEMO_PRODUCTS } from '@/data/demoCrypt'
import { contrastRatio, midnightPalette, palette } from '@/styles/tokens'
import { C } from './copy'
import { NEEDS_FACT_PLACEHOLDER, draftWhisperFix } from '@shared/whispers/fix'
import { parseIncomingBrief, qaUnlocked } from '@/rituals/unleash/reelOps'
import { UI_CATEGORIES, categoryOf, cleanCopy, csvName, fixSegments, focalInsight, freshByTopic, labelAsPhrase, langAttr, langOfText, liveStatusText, LIVE_IDS_PER_POLL, niceMax, pickPollIds, pickDataset, toBars, toConcernRows, unleashFixTarget, wallRows } from './view'

const reader = createWhisperReader(DEMO_WHISPERS, whisperFacts(DEMO_PRODUCTS))
const all = reader.insights()
const sauce = reader.insights('demo_sauce-boss')

const ALL_CATS: TopicCategory[] = ['ingredients', 'usage', 'compatibility', 'size', 'safety', 'availability', 'price', 'service', 'sensory', 'other']

describe('focalInsight (the one sentence)', () => {
  it('the number in the sentence is the engine gap count', () => {
    const f = focalInsight(all)
    expect(f.kind).toBe('gap')
    expect(f.count).toBe(all.gaps[0].count)
    expect(f.sentence).toContain(String(all.gaps[0].count))
    expect(f.productId).toBe(all.gaps[0].productId)
  })
  it('product scope reads that product, not another', () => {
    const f = focalInsight(sauce, 'demo_sauce-boss')
    expect(f.sentence).toMatch(/^\d+ shoppers? asked/)
    expect(f.productId).toBe('demo_sauce-boss')
    expect(f.count).toBe(sauce.gaps[0].count)
  })
  it('falls back to a faq, then a topic, then a count; empty input has no sentence', () => {
    const noGaps = { ...all, gaps: [] }
    expect(focalInsight(noGaps).kind).toBe('faq')
    expect(focalInsight(noGaps).count).toBe(all.faqs[0].count)
    const noFaq = { ...noGaps, faqs: [] }
    expect(focalInsight(noFaq).kind).toBe('topic')
    const bare = { ...noFaq, topics: [] }
    expect(focalInsight(bare).kind).toBe('count')
    expect(focalInsight(bare).sentence).toBe(`${all.totals.questions} questions so far.`)
    expect(focalInsight(createWhisperReader([]).insights()).kind).toBe('none')
  })
  it('a small sample is called a hint, never a pattern', () => {
    const small = createWhisperReader(DEMO_WHISPERS.slice(0, 3).map((w) => ({ ...w, isDemo: false })), whisperFacts(DEMO_PRODUCTS)).insights()
    expect(small.totals.percentagesReliable).toBe(false)
    const f = focalInsight({ ...small, gaps: [], faqs: [] })
    expect(f.kind === 'topic' ? f.sentence : 'hint').toMatch(/hint/)
  })
})

describe('focalInsight topic fallback phrasing', () => {
  const lexicon = all.topics.find((t) => t.kind === 'lexicon')
  if (!lexicon) throw new Error('demo data has no lexicon topic')
  const topicOnly = (patch: Partial<(typeof all.topics)[number]>, reliable: boolean): WhisperInsights => ({
    ...all,
    gaps: [],
    faqs: [],
    totals: { ...all.totals, percentagesReliable: reliable },
    topics: [{ ...lexicon, productRelevant: true, ...patch }],
  })
  it('a category list reads as a phrase, with no curly quotes and no slashes', () => {
    const f = focalInsight(topicOnly({ label: 'Vegan / vegetarian / halal', count: 3 }, true))
    expect(f.kind).toBe('topic')
    expect(f.sentence).toBe('3 shoppers asked about vegan, vegetarian or halal.')
    expect(f.sentence).not.toMatch(/[“”/]/)
  })
  it('one question on a small sample is a hint, not a pattern', () => {
    const f = focalInsight(topicOnly({ label: 'Vegan / vegetarian / halal', count: 1 }, false))
    expect(f.sentence).toBe('1 shopper asked about vegan, vegetarian or halal. One question is a hint, not a pattern.')
  })
  it('several questions on a small sample keep the small-sample hint', () => {
    const f = focalInsight(topicOnly({ label: 'Warranty', count: 4 }, false))
    expect(f.sentence).toBe('4 shoppers asked about warranty. That is a small sample, so read it as a hint, not a pattern.')
  })
  it('the unsorted topic is described as a gap in the topic list, never as a label', () => {
    expect(focalInsight(topicOnly({ kind: 'other', label: 'Other questions', count: 2 }, true)).sentence).toBe('2 shoppers asked things the topic list does not name yet.')
    expect(focalInsight(topicOnly({ kind: 'other', label: 'Other questions', count: 1 }, true)).sentence).toBe('1 shopper asked something the topic list does not name yet.')
  })
  it('labelAsPhrase keeps acronyms, never throws and never leaks a slash', () => {
    expect(labelAsPhrase('EMI / financing')).toBe('EMI or financing')
    expect(labelAsPhrase('Price')).toBe('price')
    fc.assert(
      fc.property(fc.string({ maxLength: 60 }), (s) => {
        const out = labelAsPhrase(s)
        return typeof out === 'string' && !out.includes('/') && !out.includes('\u2014')
      }),
    )
  })
})

describe('langOfText (lang on the label quotes)', () => {
  it('Devanagari is hi, romanised Hindi is hi-Latn, English is en', () => {
    expect(langOfText('\u0915\u094D\u092F\u093E \u092F\u0939 \u0915\u0947\u091A\u0905\u092A \u0936\u093E\u0915\u093E\u0939\u093E\u0930\u0940 \u0939\u0948?')).toBe('hi')
    expect(langOfText('Kya yeh ketchup vegan hai?')).toBe('hi-Latn')
    expect(langOfText('Isko fridge mein rakhna padega kya?')).toBe('hi-Latn')
    expect(langOfText('Is it safe to drink every day?')).toBe('en')
    expect(langOfText('Does the mug fit in a dishwasher?')).toBe('en')
    expect(langOfText('')).toBe('en')
  })
  it('one weak function word is not enough', () => {
    expect(langOfText('Is it ok for ya')).toBe('en')
    expect(langOfText('Is the ka size right')).toBe('en')
  })
  it('agrees with the language stored on every demo whisper', () => {
    const want: Record<string, string> = { en: 'en', hi: 'hi', hinglish: 'hi-Latn' }
    const wrong = DEMO_WHISPERS.filter((w) => langOfText(w.question) !== want[w.language]).map((w) => `${w.language}: ${w.question}`)
    expect(wrong).toEqual([])
  })
  it('property: never throws and always returns one of the three tags', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 200 }), (s) => ['hi', 'hi-Latn', 'en'].includes(langOfText(s))),
    )
    fc.assert(
      fc.property(fc.string({ unit: 'binary', maxLength: 80 }), (s) => ['hi', 'hi-Latn', 'en'].includes(langOfText(s))),
    )
  })
})

describe('specimen label and ledger copy', () => {
  it('the label count says whose number it is', () => {
    expect(C.specimen.countAll(135)).toBe('135 whispers, all products')
    expect(C.specimen.countAll(1)).toBe('1 whisper, all products')
    expect(C.specimen.countProduct(12, 135)).toBe('12 about this product, of 135 in scope')
    expect(C.empty.gapsNoRepeats).toContain('No question has been asked twice yet')
    expect(C.empty.gapsNone).toContain('Every repeated question is answered')
  })
})

describe('cleanCopy and rendered copy', () => {
  it('removes every em dash from every engine string the screen shows (demo + a forced unverified gap)', () => {
    const strings = [
      ...all.gaps.flatMap((g) => [g.headline, g.detail]),
      ...all.suggestions.flatMap((s) => [s.title, s.body, s.reelBrief ?? '']),
      ...all.notes,
      all.method,
      'The only matching product fact is unverified — confirm it before the creature states it.',
    ]
    for (const s of strings) expect(cleanCopy(s)).not.toContain('—')
    expect(cleanCopy('unverified — confirm it')).toBe('unverified: confirm it')
  })
  it('screen copy has no em dash and no placeholder text', () => {
    const flat = JSON.stringify(C)
    expect(flat).not.toContain('—')
    expect(flat).not.toMatch(/undefined|NaN|\bnull\b/)
  })
})

describe('categories', () => {
  it('categoryOf is total over every engine category and lands in the 8 UI categories', () => {
    const ui = new Set(UI_CATEGORIES.map((c) => c.id))
    for (const c of ALL_CATS) expect(ui.has(categoryOf(c))).toBe(true)
    expect(categoryOf('service')).toBe('availability')
    expect(categoryOf('sensory')).toBe('other')
  })
})

describe('pickDataset', () => {
  it('uses ?data= when valid, else live when any live row exists, else the labelled demo sample', () => {
    expect(pickDataset('demo', 5, 90)).toEqual({ dataset: 'demo', fellBack: false })
    expect(pickDataset('live', 0, 90)).toEqual({ dataset: 'live', fellBack: false })
    expect(pickDataset(null, 3, 90)).toEqual({ dataset: 'live', fellBack: false })
    expect(pickDataset(null, 0, 90)).toEqual({ dataset: 'demo', fellBack: true })
    expect(pickDataset('nonsense', 0, 90)).toEqual({ dataset: 'demo', fellBack: true })
  })
})

describe('bars', () => {
  const lexicon = all.topics.filter((t) => t.kind === 'lexicon')
  it('widths are in [0,1] and the largest bar is exactly 1 (one baseline at 0)', () => {
    const bars = toBars(lexicon, new Set())
    for (const b of bars) {
      expect(b.width).toBeGreaterThanOrEqual(0)
      expect(b.width).toBeLessThanOrEqual(1)
    }
    expect(Math.max(...bars.map((b) => b.width))).toBe(1)
  })
  it('bars + cluster list account for every question', () => {
    const named = all.topics.filter((t) => t.kind === 'lexicon').reduce((n, t) => n + t.count, 0)
    const rest = all.topics.filter((t) => t.kind !== 'lexicon').reduce((n, t) => n + t.count, 0)
    expect(named + rest).toBe(all.totals.questions)
  })
  it('never prints a percent when the engine says the sample is too small', () => {
    const small = createWhisperReader(DEMO_WHISPERS.slice(0, 12).map((w) => ({ ...w, isDemo: false })), whisperFacts(DEMO_PRODUCTS)).insights()
    expect(small.totals.percentagesReliable).toBe(false)
    expect(toBars(small.topics, new Set()).every((b) => b.sharePct === null)).toBe(true)
  })
  it('property: widths stay in [0,1] for any counts', () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 1, max: 500 }), { minLength: 1, maxLength: 30 }), (counts) => {
        const topics = counts.map((count, i) => ({ ...lexicon[0], id: `t${i}`, count }))
        const bars = toBars(topics, new Set())
        return bars.every((b) => b.width > 0 && b.width <= 1) && Math.max(...bars.map((b) => b.width)) === 1
      }),
    )
  })
})

describe('files and language tags', () => {
  it('csvName is filesystem safe for any product id', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 120 }), (pid) => {
        const n = csvName('demo', pid, 'topics', new Date('2026-11-25T10:00:00Z'))
        return /^possessed-whispers-topics-demo-[a-z0-9_-]+-2026-11-25\.csv$/.test(n)
      }),
    )
    expect(csvName('live', undefined, 'whispers', new Date('2026-11-25T10:00:00Z'))).toBe('possessed-whispers-questions-live-all-2026-11-25.csv')
  })
  it('langAttr tags Devanagari and romanised Hindi', () => {
    expect(langAttr('hi')).toBe('hi')
    expect(langAttr('hinglish')).toBe('hi-Latn')
    expect(langAttr('en')).toBe('en')
  })
})

describe('CSV exports the screen offers', () => {
  it('topics CSV: BOM, CRLF, header, one row per product x topic, data column, honours the product filter', () => {
    const csv = reader.toCsv({ productId: 'demo_sauce-boss', scope: 'topics' })
    expect(csv.charCodeAt(0)).toBe(0xfeff)
    expect(csv).toContain('\r\n')
    const rows = parseCsv(csv)
    expect(rows[0]).toEqual([...INSIGHTS_CSV_HEADER])
    expect(rows.length).toBe(sauce.productTopics.length + 1)
    const dataCol = INSIGHTS_CSV_HEADER.indexOf('data')
    expect(rows.slice(1).every((r) => r[dataCol] === 'demo')).toBe(true)
    expect(rows.slice(1).every((r) => r[0] === 'demo_sauce-boss')).toBe(true)
  })
  it('questions CSV: anonymised text only, a formula-looking question is quoted, no answers column', () => {
    const live = createWhisperReader(
      [
        { id: 'w1', productId: 'p1', question: '=HYPERLINK("http://x","y") is this vegan?', createdAt: '2026-11-20T10:00:00Z', language: 'en', isDemo: false },
        { id: 'w2', productId: 'p1', question: 'call me on 9876543210 or a@b.com', createdAt: '2026-11-20T11:00:00Z', language: 'en', isDemo: false, answer: 'SECRET ANSWER' },
      ],
      {},
    )
    const csv = live.toCsv({ scope: 'whispers' })
    expect(csv).not.toContain('SECRET ANSWER')
    expect(csv).not.toContain('9876543210')
    expect(csv).not.toContain('a@b.com')
    const rows = parseCsv(csv)
    expect(rows[0]).toEqual([...WHISPERS_CSV_HEADER])
    const q = rows.slice(1).map((r) => r[WHISPERS_CSV_HEADER.indexOf('question')])
    expect(q.some((x) => x.startsWith("'="))).toBe(true)
    expect(q.join(' ')).toMatch(/\[phone\]/)
    expect(q.join(' ')).toMatch(/\[email\]/)
    expect(rows.slice(1).every((r) => r[WHISPERS_CSV_HEADER.indexOf('data')] === 'live')).toBe(true)
  })
})

describe('volume axis', () => {
  it('niceMax is an even number at or above the data maximum', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 100_000 }), (m) => {
        const n = niceMax(m)
        return n >= m && n % 2 === 0
      }),
    )
  })
})

describe('mark colours (dataviz: 3:1 against the surface, default + Midnight)', () => {
  it('bars, gap marks and the line reach 3:1 on crypt', () => {
    for (const p of [palette, midnightPalette]) {
      for (const mark of [p.violet, p.candy, p.ash]) expect(contrastRatio(mark, p.crypt)).toBeGreaterThanOrEqual(3)
    }
  })
})

describe('toConcernRows (worries and hesitations)', () => {
  it('mirrors the engine concerns: same ids, counts, emerging flags, no em dash', () => {
    expect(all.concerns.length).toBeGreaterThan(0)
    const rows = toConcernRows(all.concerns, all.emergingTopicIds)
    expect(rows.map((r) => r.id)).toEqual(all.concerns.map((t) => t.id))
    expect(rows.map((r) => r.count)).toEqual(all.concerns.map((t) => t.count))
    for (const r of rows) {
      expect(r.emerging).toBe(all.emergingTopicIds.includes(r.id))
      expect(r.label).not.toContain('\u2014')
      expect(['Worry', 'Hesitation']).toContain(r.kind)
    }
  })
  it('never shows a percent when the engine withholds it (small sample)', () => {
    const small = createWhisperReader(DEMO_WHISPERS.slice(0, 12), whisperFacts(DEMO_PRODUCTS)).insights()
    const rows = toConcernRows(
      small.topics.map((t) => ({ ...t, intent: 'concern' as const })),
      small.emergingTopicIds,
    )
    expect(small.topics.every((t) => t.sharePct === null)).toBe(true)
    for (const r of rows) expect(r.value).not.toContain('%')
    const big = toConcernRows(all.concerns, [])
    for (const [i, r] of big.entries()) if (all.concerns[i].sharePct !== null) expect(r.value).toContain(`${all.concerns[i].sharePct}%`)
  })
})
describe('Whisper-to-Fix wiring', () => {
  const PH = '[needs a verified fact]'
  it('fixSegments joins back to the input and marks every placeholder as a slot', () => {
    fc.assert(
      fc.property(fc.array(fc.oneof(fc.string({ maxLength: 12 }), fc.constant(PH)), { maxLength: 6 }), (parts) => {
        const text = parts.join('')
        const segs = fixSegments(text, PH)
        expect(segs.map((s) => s.text).join('')).toBe(text)
        expect(segs.filter((s) => s.kind === 'slot').length).toBe(text.split(PH).length - 1)
        for (const s of segs) if (s.kind === 'text') expect(s.text).not.toContain(PH)
      }),
    )
  })
  it('a real demo gap drafts lines whose missing value is the slot, and the Unleash target carries the reel brief whole', () => {
    const gap = all.gaps[0]
    const fix = draftWhisperFix(gap, { facts: DEMO_PRODUCTS.find((p) => p.id === gap.productId)?.facts ?? [] })
    expect(fix.isDemo).toBe(true)
    const fields = [...(fix.label ?? []), ...fix.productPage].filter((l) => l.role === 'field')
    expect(fields.length).toBeGreaterThan(0)
    for (const l of fields) expect(fixSegments(l.text, NEEDS_FACT_PLACEHOLDER).some((s) => s.kind === 'slot')).toBe(true)
    expect(unleashFixTarget(fix, undefined)).toBeNull()
    expect(fix.reel).not.toBeNull()
    if (fix.reel) {
      const t = unleashFixTarget(fix, 'creature-1')
      expect(t).not.toBeNull()
      expect(t!.to).toBe('/unleash?creature=creature-1&format=customer_qa')
      expect(t!.state.reelBrief).toBe(fix.reel)
      expect(t!.state.productId).toBe(gap.productId)
      // contract with Unleash: the state it receives unlocks Customer Q&A with the vetted lines
      const b = parseIncomingBrief(t!.state)
      expect(b?.source).toBe('whisper-fix')
      expect(b?.lines).not.toBeNull()
      expect(qaUnlocked(b)).toBe(true)
      expect(b?.creatureId).toBe('creature-1')
    }
    expect(unleashFixTarget({ ...fix, reel: null }, 'creature-1')).toBeNull()
  })
})

describe('pickPollIds (Live poll pacing)', () => {
  const ids = Array.from({ length: 15 }, (_, i) => `p${i}`)
  it('never asks more than LIVE_IDS_PER_POLL products, no repeats, and reaches every product', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 40 }), fc.subarray(ids), fc.integer({ min: 0, max: 500 }), (n, hotList, start) => {
        const all = ids.slice(0, n)
        const hot = new Set(hotList)
        const seen = new Set<string>()
        for (let c = start; c < start + all.length + 2; c++) {
          const pick = pickPollIds(all, hot, c)
          expect(pick.length).toBeLessThanOrEqual(LIVE_IDS_PER_POLL)
          expect(new Set(pick).size).toBe(pick.length)
          for (const p of pick) expect(all).toContain(p)
          pick.forEach((p) => seen.add(p))
        }
        expect(seen.size).toBe(all.length)
      }),
    )
  })
  it('a product with live rows on this device is asked every poll when few are hot', () => {
    for (let c = 0; c < 10; c++) expect(pickPollIds(ids, new Set(['p7']), c)).toContain('p7')
  })
})

describe('Live wall helpers', () => {
  const qs = reader.topics().flatMap((t) => reader.questionsFor(t.id))
  it('freshByTopic counts only arrived ids, once each, and sums to the arrived questions it can see', () => {
    fc.assert(
      fc.property(fc.subarray(qs.map((q) => q.id)), (picked) => {
        const arrived = new Set(picked)
        const m = freshByTopic([...qs, ...qs], arrived)
        const total = [...m.values()].reduce((a, b) => a + b, 0)
        expect(total).toBe(new Set(qs.filter((q) => arrived.has(q.id)).map((q) => q.id)).size)
      }),
    )
  })
  it('wallRows de-duplicates, caps and puts the newest arrival first', () => {
    const rows = [
      { id: 'a', arrivedAtMs: 1, createdAt: '2026-11-01T00:00:00Z' },
      { id: 'b', arrivedAtMs: 3, createdAt: '2026-11-01T00:00:00Z' },
      { id: 'a', arrivedAtMs: 9, createdAt: '2026-11-01T00:00:00Z' },
      { id: 'c', arrivedAtMs: 2, createdAt: '2026-11-01T00:00:00Z' },
    ]
    expect(wallRows(rows, 2).map((r) => r.id)).toEqual(['b', 'c'])
    expect(wallRows(rows, 10).map((r) => r.id)).toEqual(['b', 'c', 'a'])
    expect(wallRows(rows, -1)).toEqual([])
  })
  it('liveStatusText never says it is listening unless the latest poll succeeded, and has no em dash', () => {
    fc.assert(
      fc.property(
        fc.constantFrom('off', 'hidden', 'polling', 'waiting', 'blocked', 'stopped'),
        fc.constantFrom('live' as const, 'offline' as const, 'none' as const),
        fc.nat(5),
        fc.option(fc.nat(30_000), { nil: null }),
        (phase, source, failures, nextPollInMs) => {
          const t = liveStatusText({ phase, source, failures, nextPollInMs })
          if (t.startsWith('Listening')) expect(source).toBe('live')
          expect(t).not.toContain('\u2014')
          expect(t.length).toBeGreaterThan(0)
        },
      ),
    )
  })
  it('a 429 reads as the router slowing us down, not as the router being unreachable', () => {
    const t = liveStatusText({ phase: 'waiting', source: 'offline', failures: 1, nextPollInMs: 10_000, lastError: 'rate_limited' })
    expect(t).toBe('The router asked us to slow down. Retrying in 10 s.')
    expect(liveStatusText({ phase: 'waiting', source: 'offline', failures: 1, nextPollInMs: 10_000, lastError: 'network' })).toMatch(/^Router unreachable/)
  })
  it('live copy has no em dash', () => {
    const strings = [...Object.values(C.live), ...Object.values(C.fix)].map((v) => (typeof v === 'function' ? (v as (...a: never[]) => string)(...([3, 1] as never[])) : v))
    for (const s of strings) expect(s).not.toContain('\u2014')
  })
})
