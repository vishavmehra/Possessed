import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { VISEME_IDS } from '../contracts'
import {
  SPEECH_GATE,
  assembleChunks,
  buildChunkedTimeline,
  chunkGapMs,
  computeEnvelope,
  envelopeAt,
  sampleHybrid,
  splitIntoChunks,
} from './audioAlign'
import { planText, validateTimeline } from './visemes'

const SR = 24000
/** synthetic "speech": a tone burst gated on/off by [startMs,endMs] windows */
const burst = (totalMs: number, windows: [number, number][], amp = 0.5): Float32Array => {
  const n = Math.round((totalMs / 1000) * SR)
  const out = new Float32Array(n)
  for (const [a, b] of windows) {
    for (let i = Math.round((a / 1000) * SR); i < Math.min(n, Math.round((b / 1000) * SR)); i++) out[i] = amp * Math.sin((2 * Math.PI * 180 * i) / SR)
  }
  return out
}

describe('splitIntoChunks', () => {
  it('splits sentences with exact char offsets', () => {
    const text = 'Hello there. How are you? I am fine!'
    const chunks = splitIntoChunks(text)
    expect(chunks.map((c) => c.text)).toEqual(['Hello there.', 'How are you?', 'I am fine!'])
    for (const c of chunks) expect(text.slice(c.start, c.end)).toBe(c.text)
  })
  it('splits Devanagari danda and newlines; ignores pure punctuation', () => {
    const chunks = splitIntoChunks('नमस्ते। आप कैसे हैं?\nठीक हूँ ... ...')
    expect(chunks.map((c) => c.text)).toEqual(['नमस्ते।', 'आप कैसे हैं?', 'ठीक हूँ ...'])
  })
  it('keeps every chunk within maxChars (model token limit) and covers all words in order', () => {
    fc.assert(
      fc.property(
        fc.array(fc.constantFrom('alpha', 'beta,', 'gamma.', 'delta', 'ketchup!', 'नमस्ते', 'x'), { minLength: 1, maxLength: 120 }),
        fc.integer({ min: 20, max: 120 }),
        (parts, max) => {
          const text = parts.join(' ')
          const chunks = splitIntoChunks(text, max)
          for (const c of chunks) {
            expect(c.text.length).toBeLessThanOrEqual(max)
            expect(text.slice(c.start, c.end)).toBe(c.text)
          }
          for (let i = 1; i < chunks.length; i++) expect((chunks[i] as { start: number }).start).toBeGreaterThanOrEqual((chunks[i - 1] as { end: number }).end)
          const original = text.match(/[\p{L}\p{N}]+/gu) ?? []
          const rebuilt = chunks.flatMap((c) => c.text.match(/[\p{L}\p{N}]+/gu) ?? [])
          expect(rebuilt).toEqual(original)
        },
      ),
      { numRuns: 200 },
    )
  })
})

describe('computeEnvelope', () => {
  it('measures speech onset/offset inside silence', () => {
    const env = computeEnvelope(burst(2000, [[400, 1500]]), SR)
    expect(env.totalMs).toBeCloseTo(2000, 0)
    expect(env.onsetMs).toBeGreaterThan(350)
    expect(env.onsetMs).toBeLessThan(420)
    expect(env.offsetMs).toBeGreaterThan(1480)
    expect(env.offsetMs).toBeLessThan(1560)
    expect(envelopeAt(env, 900)).toBeGreaterThan(0.8)
    expect(envelopeAt(env, 100)).toBeLessThan(SPEECH_GATE)
    expect(envelopeAt(env, 1900)).toBeLessThan(SPEECH_GATE)
  })
  it('silence has no speech window: falls back to the whole clip', () => {
    const env = computeEnvelope(new Float32Array(SR), SR)
    expect(env.onsetMs).toBe(0)
    expect(env.offsetMs).toBeCloseTo(1000, 0)
    expect(Math.max(...env.values)).toBe(0)
  })
  it('values stay in [0,1] for arbitrary audio', () => {
    fc.assert(
      fc.property(fc.array(fc.double({ min: -1, max: 1, noNaN: true }), { minLength: 0, maxLength: 3000 }), (arr) => {
        const env = computeEnvelope(Float32Array.from(arr), 8000)
        for (const v of env.values) {
          expect(v).toBeGreaterThanOrEqual(0)
          expect(v).toBeLessThanOrEqual(1)
        }
        expect(env.offsetMs).toBeGreaterThanOrEqual(env.onsetMs)
      }),
      { numRuns: 100 },
    )
  })
})

describe('assembleChunks + buildChunkedTimeline', () => {
  const text = 'Hello there, my friend. How are you today? Splendid!'
  const mk = () => {
    const chunks = splitIntoChunks(text)
    return chunks.map((c, i) => ({ ...c, samples: burst(1200 + i * 200, [[150, 1000 + i * 200]]) }))
  }

  it('total duration is exactly the PCM length incl. gaps; spans are ordered', () => {
    const clip = assembleChunks(mk(), SR)
    const expectedSamples = mk().reduce((s, c, i, a) => s + c.samples.length + (i === a.length - 1 ? 0 : Math.round((chunkGapMs(c.text) * SR) / 1000)), 0)
    expect(clip.samples.length).toBe(expectedSamples)
    expect(clip.totalMs).toBeCloseTo((expectedSamples / SR) * 1000, 6)
    for (let i = 0; i < clip.chunks.length; i++) {
      const c = clip.chunks[i]!
      expect(c.endMs).toBeGreaterThan(c.startMs)
      expect(c.onsetMs).toBeGreaterThanOrEqual(c.startMs)
      expect(c.offsetMs).toBeLessThanOrEqual(c.endMs + 1e-6)
      if (i > 0) expect(c.startMs).toBeGreaterThan(clip.chunks[i - 1]!.endMs)
    }
  })

  it('timeline: invariants, exact end, speech inside measured windows, rest in silences', () => {
    const clip = assembleChunks(mk(), SR)
    const plan = planText(text, 'en')
    const tl = buildChunkedTimeline(plan, clip.chunks, clip.totalMs)
    expect(validateTimeline(tl, clip.totalMs)).toEqual([])
    const first = clip.chunks[0]!
    // leading silence of chunk 0 is rest
    expect(tl[0]).toMatchObject({ viseme: 'rest', startMs: 0 })
    expect((tl[0] as { endMs: number }).endMs).toBeCloseTo(first.onsetMs, 3)
    // every word appears, in order
    const seen = [...new Set(tl.filter((k) => k.wordIndex >= 0).map((k) => k.wordIndex))]
    expect(seen).toEqual(plan.words.map((w) => w.index))
    // no speech viseme inside the inter-chunk gap
    for (let i = 1; i < clip.chunks.length; i++) {
      const gapStart = clip.chunks[i - 1]!.offsetMs + 1
      const gapEnd = clip.chunks[i]!.onsetMs - 1
      const mid = (gapStart + gapEnd) / 2
      const k = tl.find((s) => mid >= s.startMs && mid < s.endMs)!
      expect(k.viseme).toBe('rest')
    }
  })

  it('random chunk layouts never break the timeline invariants', () => {
    fc.assert(
      fc.property(
        fc.array(fc.tuple(fc.integer({ min: 100, max: 4000 }), fc.integer({ min: 0, max: 600 }), fc.integer({ min: 0, max: 600 })), { minLength: 1, maxLength: 6 }),
        (spec) => {
          const sentence = (i: number) => `Word${'x'.repeat(i)} number ${i}, here we go.`
          const full = spec.map((_, i) => sentence(i)).join(' ')
          const chunks = splitIntoChunks(full)
          if (chunks.length !== spec.length) return
          const clips = chunks.map((c, i) => {
            const [len, lead, tail] = spec[i]!
            return { ...c, samples: burst(len + lead + tail, [[lead, lead + len]]) }
          })
          const clip = assembleChunks(clips, SR)
          const tl = buildChunkedTimeline(planText(full, 'en'), clip.chunks, clip.totalMs)
          expect(validateTimeline(tl, clip.totalMs)).toEqual([])
        },
      ),
      { numRuns: 80 },
    )
  })
})

describe('sampleHybrid (docs/07 §13.4 approach C)', () => {
  const text = 'Hello there my friend'
  const clip = assembleChunks(splitIntoChunks(text).map((c) => ({ ...c, samples: burst(2000, [[200, 1800]]) })), SR)
  const env = computeEnvelope(clip.samples, SR)
  const tl = buildChunkedTimeline(planText(text, 'en'), clip.chunks, clip.totalMs)

  it('mouth is shut when the audio is silent and open when it speaks', () => {
    const silent = sampleHybrid(tl, env, 50)
    expect(silent.viseme).toBe('rest')
    expect(silent.mouthOpen).toBe(0)
    let sawOpen = false
    for (let t = 300; t < 1700; t += 20) {
      const s = sampleHybrid(tl, env, t)
      expect(VISEME_IDS).toContain(s.viseme)
      expect(s.mouthOpen).toBeGreaterThanOrEqual(0)
      expect(s.mouthOpen).toBeLessThanOrEqual(1)
      if (s.mouthOpen > 0.3) sawOpen = true
    }
    expect(sawOpen).toBe(true)
  })

  it('outside the clip the creature stops speaking', () => {
    expect(sampleHybrid(tl, env, -10).viseme).toBe('rest')
    expect(sampleHybrid(tl, env, clip.totalMs + 5)).toMatchObject({ viseme: 'rest', mouthOpen: 0 })
  })

  it('loud audio over a timeline "pause" still shows the nearest speech shape', () => {
    const pauseOnly = [{ viseme: 'rest' as const, startMs: 0, endMs: env.totalMs, wordIndex: -1 }]
    expect(sampleHybrid(pauseOnly, env, 1000).viseme).toBe('rest') // nothing else to show
    const mixed = [
      { viseme: 'open' as const, startMs: 0, endMs: 500, wordIndex: 0 },
      { viseme: 'rest' as const, startMs: 500, endMs: env.totalMs, wordIndex: -1 },
    ]
    expect(sampleHybrid(mixed, env, 1000).viseme).toBe('open')
  })
})
