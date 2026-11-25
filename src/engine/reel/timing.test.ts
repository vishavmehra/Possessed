import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import type { ReelScript } from '@shared/schemas'
import { EMOTIONS, HOOK_STYLES } from '@shared/schemas'
import { validateTimeline } from '../voice/visemes'
import {
  buildReelTimeline,
  captionWordTimes,
  frameCount,
  frameTimeMs,
  groupCaptionWords,
  sceneIndexAt,
  tokenizeCaption,
  transitionAt,
} from './timing'
import { makeSampleScript, SAMPLE_FORMATS } from '@/rituals/lab/reel/sampleScripts'

const WORDS = ['Wait', 'what?!', 'ketchup', "can't", 'Ketch-Up', 'drama,', 'queen.', '—', '...', 'नमस्ते', 'yaar', 'bohot', 'accha!', 'a', 'I', 'fries?']
const dialogue = fc.array(fc.constantFrom(...WORDS), { minLength: 0, maxLength: 24 }).map((w) => w.join(' '))

const sceneArb = fc.record({
  sceneNumber: fc.constant(1),
  durationSeconds: fc.integer({ min: 5, max: 150 }).map((d) => d / 10),
  speaker: fc.integer({ min: 0, max: 3 }),
  visualDescription: fc.constant('x'),
  dialogue,
  emotion: fc.constantFrom(...EMOTIONS),
  cameraDirection: fc.constantFrom('static', 'push_in', 'pull_out', 'shake', 'pan_left', 'pan_right', 'whip' as const),
  transition: fc.constantFrom('cut', 'smoke', 'glitch', 'flash', 'stitch' as const),
})
const scriptArb = fc
  .record({
    scenes: fc.array(sceneArb, { minLength: 2, maxLength: 10 }),
    language: fc.constantFrom('en', 'hi', 'hinglish' as const),
  })
  .map(
    ({ scenes, language }) =>
      ({
        title: 't',
        format: 'roast_battle',
        hookStyle: 'question',
        targetDurationSeconds: 20,
        hook: 'h',
        scenes: scenes.map((s, i) => ({ ...s, sceneNumber: i + 1 })),
        caption: '',
        hashtags: [],
        callToAction: 'go',
        language,
      }) as ReelScript,
  )
const fpsArb = fc.constantFrom(24, 25, 30, 60)

describe('frameCount / frameTimeMs', () => {
  it('frames === round(duration × fps) and the quantisation error is at most half a frame', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 120_000 }), fpsArb, (ms, fps) => {
        const n = frameCount(ms, fps)
        expect(n).toBe(Math.round((ms / 1000) * fps))
        expect(Math.abs((n / fps) * 1000 - ms)).toBeLessThanOrEqual(500 / fps + 1e-6)
      }),
    )
  })
  it('frame times are strictly increasing on the fixed grid', () => {
    fc.assert(
      fc.property(fpsArb, fc.integer({ min: 0, max: 5000 }), (fps, k) => {
        expect(frameTimeMs(k + 1, fps)).toBeGreaterThan(frameTimeMs(k, fps))
      }),
    )
  })
})

describe('buildReelTimeline invariants', () => {
  it('scenes are contiguous and the end card follows the last scene', () => {
    fc.assert(
      fc.property(scriptArb, fpsArb, (script, fps) => {
        const tl = buildReelTimeline(script, fps)
        expect(tl.scenes[0]?.startMs).toBe(0)
        tl.scenes.forEach((s, i) => {
          expect(s.durationMs).toBe(s.endMs - s.startMs)
          expect(s.durationMs).toBeGreaterThan(0)
          if (i > 0) expect(s.startMs).toBe((tl.scenes[i - 1] as { endMs: number }).endMs)
        })
        const last = tl.scenes[tl.scenes.length - 1] as { endMs: number }
        expect(tl.endCard.startMs).toBe(last.endMs)
        expect(tl.endCard.endMs).toBe(tl.totalMs)
        expect(tl.totalMs).toBeGreaterThan(last.endMs)
        expect(tl.frames).toBe(frameCount(tl.totalMs, fps))
      }),
    )
  })

  it('caption words sit inside their scene, in order, and never overlap', () => {
    fc.assert(
      fc.property(scriptArb, (script) => {
        const tl = buildReelTimeline(script, 30)
        for (const s of tl.scenes) {
          expect(s.speechStartMs).toBeGreaterThanOrEqual(s.startMs)
          expect(s.speechEndMs).toBeLessThanOrEqual(s.endMs)
          let prev = s.speechStartMs
          for (const w of s.words) {
            expect(w.startMs).toBeGreaterThanOrEqual(s.startMs)
            expect(w.endMs).toBeLessThanOrEqual(s.endMs)
            expect(w.endMs).toBeGreaterThanOrEqual(w.startMs)
            expect(w.startMs).toBeGreaterThanOrEqual(prev)
            prev = w.endMs
          }
          // groups cover every word exactly once, in order, with contiguous windows
          expect(s.groups.flatMap((g) => g.words.map((w) => w.index))).toEqual(s.words.map((w) => w.index))
          s.groups.forEach((g, i) => {
            expect(g.words.length).toBeLessThanOrEqual(3)
            expect(g.endMs).toBeGreaterThanOrEqual(g.startMs)
            expect(g.endMs).toBeLessThanOrEqual(s.endMs)
            const next = s.groups[i + 1]
            if (next) expect(g.endMs).toBe(next.startMs)
          })
        }
      }),
    )
  })

  it('viseme timelines are valid, gap-free and span exactly the speech window', () => {
    fc.assert(
      fc.property(scriptArb, (script) => {
        const tl = buildReelTimeline(script, 30)
        for (const s of tl.scenes) {
          if (s.visemes.length === 0) {
            expect(s.words.length === 0 || s.speechEndMs === s.speechStartMs).toBe(true)
            continue
          }
          const rel = s.visemes.map((k) => ({ ...k, startMs: k.startMs - s.speechStartMs, endMs: k.endMs - s.speechStartMs }))
          expect(validateTimeline(rel, s.speechEndMs - s.speechStartMs, 0.01)).toEqual([])
        }
      }),
    )
  })

  it('transition windows stay inside the reel, never overlap and respect the 40% cap', () => {
    fc.assert(
      fc.property(scriptArb, (script) => {
        const tl = buildReelTimeline(script, 30)
        let prevEnd = -Infinity
        for (const tr of tl.transitions) {
          expect(tr.startMs).toBeGreaterThanOrEqual(0)
          expect(tr.endMs).toBeLessThanOrEqual(tl.totalMs)
          expect(tr.startMs).toBeGreaterThanOrEqual(prevEnd)
          prevEnd = tr.endMs
          const to = tl.scenes[tr.toIndex]
          const from = tl.scenes[tr.toIndex - 1]
          if (to && from) expect(tr.ms).toBeLessThanOrEqual(Math.round(0.4 * Math.min(to.durationMs, from.durationMs)) + 1)
        }
      }),
    )
  })

  it('sceneIndexAt returns the scene containing t; transitionAt only inside a window', () => {
    fc.assert(
      fc.property(scriptArb, fc.double({ min: 0, max: 1, noNaN: true }), (script, u) => {
        const tl = buildReelTimeline(script, 30)
        const t = u * tl.totalMs
        const i = sceneIndexAt(tl, t)
        if (i < tl.scenes.length) {
          const s = tl.scenes[i] as { startMs: number; endMs: number }
          expect(t).toBeGreaterThanOrEqual(s.startMs)
          expect(t).toBeLessThan(s.endMs + 1e-6)
        } else expect(t).toBeGreaterThanOrEqual(tl.endCard.startMs)
        const tr = transitionAt(tl, t)
        if (tr) {
          expect(t).toBeGreaterThanOrEqual(tr.transition.startMs)
          expect(t).toBeLessThan(tr.transition.endMs)
          expect(tr.p).toBeGreaterThanOrEqual(0)
          expect(tr.p).toBeLessThan(1)
        }
      }),
    )
  })

  it('is deterministic: same input gives a deep-equal, JSON-stable timeline', () => {
    fc.assert(
      fc.property(scriptArb, fpsArb, (script, fps) => {
        const a = buildReelTimeline(script, fps)
        const b = buildReelTimeline(structuredClone(script), fps)
        expect(b).toEqual(a)
        expect(JSON.parse(JSON.stringify(a))).toEqual(a)
      }),
    )
  })
})

describe('sample scripts', () => {
  it.each(SAMPLE_FORMATS.flatMap((f) => HOOK_STYLES.map((h) => [f.id, h] as const)))(
    '%s / %s builds a 15–30 s timeline with no warnings',
    (format, hook) => {
      const script = makeSampleScript(format, hook)
      const tl = buildReelTimeline(script, 30)
      expect(tl.totalMs).toBeGreaterThanOrEqual(15_000)
      expect(tl.totalMs).toBeLessThanOrEqual(30_000)
      expect(tl.warnings).toEqual([])
      expect(tl.frames).toBe(Math.round((tl.totalMs / 1000) * 30))
      expect(tl.scenes.every((s) => s.words.length > 0)).toBe(true)
    },
  )
})

describe('tokenizeCaption', () => {
  it('splits on whitespace and keeps punctuation attached', () => {
    expect(tokenizeCaption("Wait, what?! It's Ketch-Up.").map((t) => t.text)).toEqual(['Wait,', 'what?!', "It's", 'Ketch-Up.'])
  })
  it('merges punctuation-only tokens into the previous word (or the next when leading)', () => {
    expect(tokenizeCaption('wait — what ...').map((t) => t.text)).toEqual(['wait —', 'what ...'])
    expect(tokenizeCaption('... hello there').map((t) => t.text)).toEqual(['... hello', 'there'])
  })
  it('returns nothing for empty / punctuation-only input', () => {
    expect(tokenizeCaption('')).toEqual([])
    expect(tokenizeCaption('   \n ')).toEqual([])
    expect(tokenizeCaption('?! ...')).toEqual([])
  })
  it('handles Devanagari', () => {
    expect(tokenizeCaption('नमस्ते दोस्तों!').map((t) => t.text)).toEqual(['नमस्ते', 'दोस्तों!'])
  })
  it('property: ordered, non-overlapping, each token speakable', () => {
    fc.assert(
      fc.property(dialogue, (text) => {
        const toks = tokenizeCaption(text)
        let prev = -1
        for (const t of toks) {
          expect(t.start).toBeGreaterThanOrEqual(prev)
          expect(t.end).toBeGreaterThan(t.start)
          expect(/[\p{L}\p{N}]/u.test(t.text)).toBe(true)
          prev = t.end
        }
      }),
    )
  })
})

describe('captionWordTimes / groupCaptionWords', () => {
  it('uses measured per-word timings when the count matches, clamped and monotonic', () => {
    const r = captionWordTimes('one two three', 'en', 1000, 2000, [
      { startMs: 0, endMs: 300 },
      { startMs: 250, endMs: 600 }, // overlaps -> pushed forward
      { startMs: 600, endMs: 5000 }, // beyond window -> clamped
    ])
    expect(r.source).toBe('audio-words')
    expect(r.words.map((w) => [w.startMs, w.endMs])).toEqual([
      [1000, 1300],
      [1300, 1600],
      [1600, 2000],
    ])
  })
  it('falls back to estimates when counts differ', () => {
    const r = captionWordTimes('one two three', 'en', 0, 1500, [{ startMs: 0, endMs: 100 }])
    expect(r.source).toBe('estimated')
    expect(r.words).toHaveLength(3)
    expect(r.words[2]?.endMs).toBe(1500)
  })
  it('breaks groups after sentence ends and after 3 words', () => {
    const r = captionWordTimes('Hi there. This is a longer sentence indeed', 'en', 0, 4000)
    const g = groupCaptionWords(r.words, 5000)
    expect(g[0]?.words.map((w) => w.text)).toEqual(['Hi', 'there.'])
    expect(g.every((x) => x.words.length <= 3)).toBe(true)
  })
})
