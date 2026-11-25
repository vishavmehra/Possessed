import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { LANGUAGES, type Language } from '@shared/schemas'
import { VISEME_IDS, type VisemeId } from '../contracts'
import {
  MIN_SEGMENT_MS,
  VISEME_OPENNESS,
  buildTimeline,
  buildTimelineWindowed,
  devanagariToUnits,
  estimateDurationMs,
  fitScale,
  latinWordToUnits,
  layoutTimeline,
  planText,
  sampleTimeline,
  segmentAt,
  validateTimeline,
  wordIndexAtChar,
} from './visemes'

const langArb = fc.constantFrom<Language>(...LANGUAGES)
const durArb = fc.integer({ min: 1, max: 90_000 })
const words = [
  'hello', 'ketchup', 'bottle', 'drama', 'the', 'आप', 'नमस्ते', 'मॉर्निंग', 'kya', 'haal', 'hai', 'तुम', 'photo', 'three', 'though', 'night',
  'mama', '42', '१२', 'x', "don't", 'Savage', 'critic', 'हूँ', 'क्षत्रिय', 'ज़रूर', 'फ़ोन',
]
const punct = ['', ' ', ', ', '. ', '... ', '! ', '? ', '\n', ' — ', ': ', '। ', '  ']
const sentenceArb = fc
  .array(fc.tuple(fc.constantFrom(...words), fc.constantFrom(...punct)), { minLength: 0, maxLength: 30 })
  .map((parts) => parts.map(([w, p]) => w + p).join(''))
const anyText = fc.oneof(sentenceArb, fc.string({ unit: 'grapheme', maxLength: 80 }))

const seq = (text: string, lang: Language = 'en'): VisemeId[] => {
  const t = buildTimeline(text, 60_000, lang)
  return t.filter((k) => k.wordIndex >= 0).map((k) => k.viseme)
}

describe('timeline invariants (CLAUDE.md §15.2)', () => {
  it('starts at 0, ordered, gap-free, positive segments, exact end, valid ids, monotone wordIndex', () => {
    fc.assert(
      fc.property(anyText, durArb, langArb, (text, dur, lang) => {
        const t = buildTimeline(text, dur, lang)
        expect(t.length).toBeGreaterThan(0)
        expect(validateTimeline(t, dur)).toEqual([])
        for (const k of t) expect(VISEME_IDS).toContain(k.viseme)
      }),
      { numRuns: 400 },
    )
  })

  it('is deterministic', () => {
    fc.assert(
      fc.property(anyText, durArb, langArb, (text, dur, lang) => {
        expect(buildTimeline(text, dur, lang)).toEqual(buildTimeline(text, dur, lang))
      }),
      { numRuns: 100 },
    )
  })

  it('never emits frown for speech (reserved for the emotion layer)', () => {
    fc.assert(
      fc.property(anyText, durArb, langArb, (text, dur, lang) => {
        expect(buildTimeline(text, dur, lang).some((k) => k.viseme === 'frown')).toBe(false)
      }),
      { numRuns: 200 },
    )
  })

  it('non-positive duration yields an empty timeline; empty text yields one rest segment', () => {
    expect(buildTimeline('hello', 0)).toEqual([])
    expect(buildTimeline('hello', -5)).toEqual([])
    const t = buildTimeline('', 1200)
    expect(t).toEqual([{ viseme: 'rest', startMs: 0, endMs: 1200, wordIndex: -1 }])
    expect(buildTimeline('?!...', 800).every((k) => k.viseme === 'rest')).toBe(true)
  })

  it('segments are at least MIN_SEGMENT_MS long unless the whole clip is shorter', () => {
    fc.assert(
      fc.property(anyText, durArb, langArb, (text, dur, lang) => {
        const t = buildTimeline(text, dur, lang)
        if (t.length > 1) for (const k of t) expect(k.endMs - k.startMs).toBeGreaterThanOrEqual(MIN_SEGMENT_MS - 1e-6)
      }),
      { numRuns: 300 },
    )
  })

  it('anchored layouts keep every invariant (Web Speech boundary re-timing)', () => {
    fc.assert(
      fc.property(
        sentenceArb.filter((s) => planText(s).words.length >= 2),
        fc.array(fc.tuple(fc.nat(40), fc.integer({ min: 0, max: 20_000 })), { maxLength: 12 }),
        fc.option(fc.integer({ min: 100, max: 30_000 }), { nil: null }),
        langArb,
        (text, rawAnchors, total, lang) => {
          const plan = planText(text, lang)
          const anchors = new Map<number, number>()
          for (const [i, t] of rawAnchors) anchors.set(i % plan.words.length, t)
          const timeline = layoutTimeline(plan, { anchors, totalMs: total, scale: 1.3 })
          expect(validateTimeline(timeline, total ?? undefined)).toEqual([])
        },
      ),
      { numRuns: 300 },
    )
  })

  it('honours an observed word start when it is feasible', () => {
    const plan = planText('one two three four five six seven eight', 'en')
    const anchors = new Map([[4, 2000]])
    const t = layoutTimeline(plan, { anchors, totalMs: 4000 })
    const w4 = t.find((k) => k.wordIndex === 4)
    expect(w4).toBeDefined()
    expect(Math.abs((w4?.startMs ?? 0) - 2000)).toBeLessThan(60)
    expect(validateTimeline(t, 4000)).toEqual([])
  })

  it('windowed layout puts silence (rest) outside the measured speech window', () => {
    const plan = planText('hello there my friend', 'en')
    const t = buildTimelineWindowed(plan, 3000, 400, 2600)
    expect(validateTimeline(t, 3000)).toEqual([])
    expect(t[0]).toMatchObject({ viseme: 'rest', startMs: 0, endMs: 400 })
    expect(t[t.length - 1]).toMatchObject({ viseme: 'rest', startMs: 2600, endMs: 3000 })
    expect(segmentAt(t, 100)).toBe(0)
  })

  it('fitScale recovers the observed speaking pace', () => {
    const plan = planText('one two three four five six', 'en')
    const nominal = plan.nominalMs
    const anchors = new Map<number, number>()
    // simulate a voice that is exactly 1.5x slower than nominal
    const t = layoutTimeline(plan, { totalMs: nominal * 1.5 })
    for (const w of [1, 3, 5]) anchors.set(w, (t.find((k) => k.wordIndex === w) as { startMs: number }).startMs)
    expect(fitScale(plan, anchors, 1)).toBeGreaterThan(1.3)
    expect(fitScale(plan, anchors, 1)).toBeLessThan(1.7)
    expect(fitScale(plan, new Map(), 0.9)).toBe(0.9)
  })
})

describe('sampleTimeline', () => {
  it('returns the containing segment, mouthOpen in [0,1], rest outside', () => {
    fc.assert(
      fc.property(anyText, durArb, langArb, fc.double({ min: -100, max: 100_000, noNaN: true }), (text, dur, lang, at) => {
        const t = buildTimeline(text, dur, lang)
        const s = sampleTimeline(t, at)
        expect(VISEME_IDS).toContain(s.viseme)
        expect(s.mouthOpen).toBeGreaterThanOrEqual(0)
        expect(s.mouthOpen).toBeLessThanOrEqual(1)
        if (at < 0 || at >= dur) {
          expect(s.viseme).toBe('rest')
          expect(s.mouthOpen).toBe(0)
        } else {
          const i = segmentAt(t, at)
          expect(i).toBeGreaterThanOrEqual(0)
          expect(s.viseme).toBe(t[i]?.viseme)
        }
      }),
      { numRuns: 300 },
    )
  })

  it('eases between shapes instead of snapping', () => {
    const t = [
      { viseme: 'closed' as const, startMs: 0, endMs: 100, wordIndex: 0 },
      { viseme: 'open' as const, startMs: 100, endMs: 300, wordIndex: 0 },
    ]
    const early = sampleTimeline(t, 101).mouthOpen
    const late = sampleTimeline(t, 200).mouthOpen
    expect(early).toBeLessThan(0.2)
    expect(late).toBeCloseTo(VISEME_OPENNESS.open, 5)
  })
})

describe('grapheme -> viseme rules', () => {
  it('bilabials close the lips', () => {
    expect(seq('mama')).toContain('closed')
    expect(seq('pub')).toEqual(['closed', 'open', 'closed'])
  })
  it('f / v / th / sh / ch show teeth', () => {
    for (const w of ['fan', 'van', 'think', 'ship', 'chip', 'photo']) expect(seq(w)[0]).toBe('teeth')
  })
  it('vowel digraphs: ee -> smile, oo -> round, ou/ow diphthongs open then round', () => {
    expect(latinWordToUnits('see', 'en').map((u) => u.viseme)).toEqual(['teeth', 'smile'])
    expect(latinWordToUnits('moon', 'en').map((u) => u.viseme)).toEqual(['closed', 'round', 'narrow'])
    expect(latinWordToUnits('house', 'en').map((u) => u.viseme)).toEqual(['open', 'round', 'teeth'])
  })
  it('silent letters stay silent (silent e, gh, kn)', () => {
    expect(latinWordToUnits('make', 'en').map((u) => u.viseme)).toEqual(['closed', 'wide', 'narrow'])
    expect(latinWordToUnits('knee', 'en')[0]?.viseme).toBe('narrow')
    expect(latinWordToUnits('night', 'en').map((u) => u.viseme)).toEqual(['narrow', 'open', 'smile', 'narrow'])
  })
  it('exceptions override misleading spellings', () => {
    expect(latinWordToUnits('the', 'en').map((u) => u.viseme)).toEqual(['teeth', 'narrow'])
    expect(latinWordToUnits('you', 'en').map((u) => u.viseme)).toEqual(['narrow', 'round'])
  })
  it('Hinglish keeps every vowel and collapses aspirates', () => {
    expect(latinWordToUnits('hai', 'hinglish').map((u) => u.viseme)).toEqual(['wide'])
    expect(latinWordToUnits('kya', 'hinglish').map((u) => u.viseme)).toEqual(['narrow', 'open'])
    expect(latinWordToUnits('bhai', 'hinglish').map((u) => u.viseme)).toEqual(['closed', 'wide'])
    expect(latinWordToUnits('nahi', 'hinglish').map((u) => u.viseme)).toEqual(['narrow', 'open', 'smile'])
    expect(latinWordToUnits('kare', 'hinglish').map((u) => u.viseme)).toEqual(['narrow', 'open', 'narrow', 'wide'])
  })
  it('Devanagari: matras, virama, schwa deletion, nasal', () => {
    // नमस्ते -> न म स ् त े
    const v = (s: string) => devanagariToUnits(s).map((u) => u.viseme)
    expect(v('नमस्ते')).toEqual(['narrow', 'closed', 'narrow', 'teeth', 'narrow', 'wide'])
    expect(v('आप')).toEqual(['open', 'closed'])
    expect(v('हाँ')[0]).toBe('open')
    expect(v('फ़ोन').slice(0, 2)).toEqual(['teeth', 'round'])
    expect(v('कहाँ')).toEqual(['narrow', 'open', 'narrow'])
  })
  it('digits are spoken', () => {
    expect(seq('42').length).toBeGreaterThan(2)
  })
  it('handles mixed script words and unicode junk without throwing', () => {
    fc.assert(fc.property(fc.string({ unit: 'binary', maxLength: 60 }), langArb, (s, lang) => void planText(s, lang)), { numRuns: 200 })
  })
})

describe('plan + estimates', () => {
  it('tokenises words with char offsets and detects pauses', () => {
    const plan = planText('Hello, world. Bye!', 'en')
    expect(plan.words.map((w) => w.text)).toEqual(['Hello', 'world', 'Bye'])
    expect(plan.words[0]?.pauseMs).toBeGreaterThan(0)
    expect(plan.words[1]?.pauseMs).toBeGreaterThan(plan.words[0]?.pauseMs ?? 0)
    expect(plan.words.every((w) => plan.text.slice(w.start, w.end) === w.text)).toBe(true)
  })
  it('wordIndexAtChar maps char offsets to words', () => {
    const plan = planText('one two three', 'en')
    expect(wordIndexAtChar(plan, 0)).toBe(0)
    expect(wordIndexAtChar(plan, 4)).toBe(1)
    expect(wordIndexAtChar(plan, 6)).toBe(1)
    expect(wordIndexAtChar(plan, 8)).toBe(2)
    expect(wordIndexAtChar(plan, 999)).toBe(-1)
  })
  it('estimate scales with length and inversely with rate; speaking pace is human', () => {
    const short = estimateDurationMs('Hi there', 'en', 1)
    const long = estimateDurationMs('Hi there, this is a rather longer sentence about ketchup.', 'en', 1)
    expect(long).toBeGreaterThan(short)
    expect(estimateDurationMs('Hi there', 'en', 2)).toBeLessThan(short)
    const wpm = (9 / (long / 1000)) * 60 // 9 words
    expect(wpm).toBeGreaterThan(100)
    expect(wpm).toBeLessThan(260)
  })
  it('estimate is monotone in appended text', () => {
    fc.assert(
      fc.property(sentenceArb, sentenceArb, langArb, (a, b, lang) => {
        expect(estimateDurationMs(a + ' ' + b, lang)).toBeGreaterThanOrEqual(estimateDurationMs(a, lang) - 1)
      }),
      { numRuns: 100 },
    )
  })
})
