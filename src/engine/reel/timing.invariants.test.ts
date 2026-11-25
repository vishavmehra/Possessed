/**
 * Invariant audit (CLAUDE.md §15.2 "Reel frame count matches duration and FPS"), gap filled here:
 * timing.test.ts checks frames === round(duration × fps) for integer ms and fps in {24,25,30,60}. Not checked: the
 * fixed frame grid the exporter walks (frameTimeMs(0..frames-1)) stays inside the reel and covers it to within half a
 * frame, for fractional durations / NTSC rates too, and every exported frame lands on a scene or the end card.
 * See docs/_handoff/INVARIANT-AUDIT.md.
 */
import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import type { ReelScript } from '@shared/schemas'
import { EMOTIONS } from '@shared/schemas'
import { buildReelTimeline, frameCount, frameTimeMs, sceneIndexAt } from './timing'

const fpsArb = fc.constantFrom(23.976, 24, 25, 29.97, 30, 50, 59.94, 60)

const sceneArb = fc.record({
  durationSeconds: fc.integer({ min: 5, max: 150 }).map((d) => d / 10),
  speaker: fc.integer({ min: 0, max: 3 }),
  dialogue: fc.array(fc.constantFrom('Wait', 'what?!', 'ketchup', 'drama,', 'queen.', 'नमस्ते', 'yaar'), { maxLength: 16 }).map((w) => w.join(' ')),
  emotion: fc.constantFrom(...EMOTIONS),
  transition: fc.constantFrom('cut', 'smoke', 'glitch', 'flash', 'stitch' as const),
})
const scriptArb = fc.array(sceneArb, { minLength: 2, maxLength: 8 }).map(
  (scenes) =>
    ({
      title: 't',
      format: 'roast_battle',
      hookStyle: 'question',
      targetDurationSeconds: 20,
      hook: 'h',
      scenes: scenes.map((s, i) => ({ ...s, sceneNumber: i + 1, visualDescription: 'x', cameraDirection: 'static' })),
      caption: '',
      hashtags: [],
      callToAction: 'go',
      language: 'en',
    }) as ReelScript,
)

describe('reel frame grid invariants', () => {
  it('frames === round(seconds × fps); the grid stays inside the duration and covers it within half a frame', () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 120_000, noNaN: true }), fpsArb, (ms, fps) => {
        const n = frameCount(ms, fps)
        expect(Number.isInteger(n)).toBe(true)
        expect(n).toBe(Math.round((ms / 1000) * fps))
        const frameMs = 1000 / fps
        expect(Math.abs(n * frameMs - ms)).toBeLessThanOrEqual(frameMs / 2 + 1e-6)
        if (n > 0) {
          expect(frameTimeMs(0, fps)).toBe(0)
          expect(frameTimeMs(n - 1, fps)).toBeLessThan(ms)
        }
      }),
      { numRuns: 500 },
    )
  })

  it('every exported frame of a built timeline lands on a scene or the end card, in non-decreasing order', () => {
    fc.assert(
      fc.property(scriptArb, fc.constantFrom(24, 25, 30, 60), (script, fps) => {
        const tl = buildReelTimeline(script, fps)
        expect(tl.frames).toBe(frameCount(tl.totalMs, fps))
        let prevScene = 0
        for (let f = 0; f < tl.frames; f++) {
          const t = frameTimeMs(f, fps)
          if (t < 0 || t >= tl.totalMs) throw new Error(`frame ${f} at ${t} ms outside [0, ${tl.totalMs})`)
          const i = sceneIndexAt(tl, t)
          if (i < prevScene || i > tl.scenes.length) throw new Error(`frame ${f}: scene index ${i} after ${prevScene}`)
          prevScene = i
        }
      }),
      { numRuns: 100 },
    )
  })
})
