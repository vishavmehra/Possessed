/**
 * Voiced reels: the recorded dialogue track (Kokoro renderToBuffer, fake worker) placed into the reel plan.
 * Properties: dialogue never overlaps itself, captions stay inside their line's audio, total duration unchanged.
 */
import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import type { ReelScript } from '@shared/schemas'
import { EMOTIONS } from '@shared/schemas'
import { KokoroEngine } from '../voice/kokoro'
import { voiceFor } from '../voice/personalityVoice'
import { validateTimeline } from '../voice/visemes'
import type { RenderedSpeech } from '../voice/offlineRender'
import { fakeCreateBuffer, fakeKokoroClient } from '../voice/__fixtures__/kokoroFakes'
import { TEST_CREATURES } from './__fixtures__/plan'
import { planAudio } from './audioPlan'
import { captionTimingsFromSpeech, renderReelDialogue, type ReelDialogueDeps } from './dialogue'
import { buildReelPlan } from './plan'

const sceneArb = fc.record({
  durationSeconds: fc.integer({ min: 8, max: 60 }).map((d) => d / 10),
  speaker: fc.integer({ min: 0, max: 1 }),
  dialogue: fc
    .array(fc.constantFrom('Wait', 'what?!', 'ketchup', 'drama,', 'queen.', 'darling', 'tomato', '...', 'Ask', 'me.'), { maxLength: 14 })
    .map((w) => w.join(' ')),
  emotion: fc.constantFrom(...EMOTIONS),
  transition: fc.constantFrom('cut', 'smoke', 'glitch', 'flash', 'stitch' as const),
})
const scriptArb = (language: ReelScript['language'] = 'en') =>
  fc.array(sceneArb, { minLength: 2, maxLength: 7 }).map(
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
        language,
      }) as ReelScript,
  )

const kokoroDeps = (optedIn = true): ReelDialogueDeps => {
  const engine = new KokoroEngine({ client: fakeKokoroClient(), hd: () => ({ optedIn, mode: 'wasm' }) })
  return {
    availability: async (l) =>
      engine.supportsLanguage(l) && (await engine.isAvailable())
        ? { ok: true }
        : { ok: false, reason: 'hd-off', message: 'the HD voice is not enabled on this device, and the browser voice cannot be recorded' },
    render: (text, config, opts) => engine.renderToBuffer(text, config, { ...opts, createBuffer: fakeCreateBuffer }),
  }
}
const voices = [voiceFor('dramatic-diva', 'en'), voiceFor('grumpy-pirate', 'en')]
const voiceForScene = (s: ReelScript['scenes'][number]) => voices[(s.speaker ?? 0) % 2]!
const brand = { name: 'Ketchup Diva' }

describe('renderReelDialogue + buildReelPlan (voiced reels)', () => {
  it('properties: total duration unchanged, dialogue never overlaps, captions inside their line audio, mouth valid', async () => {
    await fc.assert(
      fc.asyncProperty(scriptArb(), async (script) => {
        const silent = buildReelPlan(script, TEST_CREATURES, { brand })
        const dlg = await renderReelDialogue(script, voiceForScene, { deps: kokoroDeps() })
        const plan = buildReelPlan(script, TEST_CREATURES, { brand, dialogue: dlg.clips, dialogueUnavailableReason: dlg.reason })

        // total duration unchanged
        expect(plan.timeline.totalMs).toBe(silent.timeline.totalMs)
        expect(plan.timeline.frames).toBe(silent.timeline.frames)
        plan.timeline.scenes.forEach((s, i) => {
          expect(s.startMs).toBe(silent.timeline.scenes[i]!.startMs)
          expect(s.endMs).toBe(silent.timeline.scenes[i]!.endMs)
        })

        // every speakable line was recorded
        expect(dlg.recorded).toBe(dlg.total)
        expect(dlg.reason).toBeNull()
        if (dlg.total > 0) expect(plan.audio.dialogueMode).toBe('recorded')

        // dialogue never overlaps itself (actual played span = min(clip, scheduled window))
        const sched = planAudio(plan)
        expect(sched.dialogue.length).toBe(dlg.recorded)
        expect(sched.duck.length).toBe(dlg.recorded)
        let prevEnd = -Infinity
        for (const d of sched.dialogue) {
          const buf = plan.dialogueBuffers[d.sceneIndex]!
          const playedEnd = d.startMs + Math.min(buf.duration * 1000, d.stopMs - d.startMs)
          expect(d.startMs).toBeGreaterThanOrEqual(prevEnd)
          expect(d.stopMs).toBeLessThanOrEqual(plan.timeline.scenes[d.sceneIndex]!.endMs)
          prevEnd = playedEnd
        }

        // captions stay within their line's audio; mouth follows a valid timeline over the speech window
        for (const s of plan.timeline.scenes) {
          const buf = plan.dialogueBuffers[s.index]
          if (!buf) {
            expect(s.words.length).toBe(0)
            continue
          }
          expect(s.speechTimeSource).not.toBe('estimated')
          const audioEnd = s.speechStartMs + Math.min(buf.duration * 1000, s.speechEndMs - s.speechStartMs)
          let prev = s.speechStartMs
          for (const w of s.words) {
            expect(w.startMs).toBeGreaterThanOrEqual(prev)
            expect(w.endMs).toBeGreaterThanOrEqual(w.startMs)
            expect(w.endMs).toBeLessThanOrEqual(audioEnd + 1) // integer-ms rounding
            prev = w.endMs
          }
          const rel = s.visemes.map((k) => ({ ...k, startMs: k.startMs - s.speechStartMs, endMs: k.endMs - s.speechStartMs }))
          expect(validateTimeline(rel, s.speechEndMs - s.speechStartMs)).toEqual([])
        }
      }),
      { numRuns: 40 },
    )
  })

  it('Kokoro unavailable: no audio is substituted, captions + music only, and the note says why', async () => {
    await fc.assert(
      fc.asyncProperty(scriptArb(), async (script) => {
        const dlg = await renderReelDialogue(script, voiceForScene, { deps: kokoroDeps(false) })
        expect(dlg.clips.every((c) => c === null)).toBe(true)
        const plan = buildReelPlan(script, TEST_CREATURES, { brand, dialogue: dlg.clips, dialogueUnavailableReason: dlg.reason })
        expect(plan.timeline.totalMs).toBe(buildReelPlan(script, TEST_CREATURES, { brand }).timeline.totalMs)
        expect(planAudio(plan).dialogue).toEqual([])
        expect(plan.audio.dialogueMode).toBe('none')
        if (dlg.total > 0) {
          expect(plan.audio.note).toMatch(/HD voice is not enabled/)
          expect(plan.audio.note).toMatch(/captions, music and effects but no spoken dialogue/)
          expect(plan.audio.note).not.toMatch(/\u2014/) // no em dash in UI copy
        }
      }),
      { numRuns: 20 },
    )
  })

  it('non-English scripts are never recorded (real availability check, English-only Kokoro)', async () => {
    const script = fc.sample(scriptArb('hinglish'), { numRuns: 1, seed: 7 })[0]!
    script.scenes[0]!.dialogue = 'kya baat hai yaar'
    let rendered = 0
    const dlg = await renderReelDialogue(script, voiceForScene, {
      deps: { render: async () => ((rendered++, null) as unknown as RenderedSpeech) },
    })
    expect(rendered).toBe(0)
    expect(dlg.recorded).toBe(0)
    expect(dlg.reason).toMatch(/English only/)
  })

  it('one failed line stays silent and the plan reports partial', async () => {
    const script = fc.sample(scriptArb(), { numRuns: 1, seed: 3 })[0]!
    script.scenes.forEach((s, i) => (s.dialogue = `Line number ${i} darling.`))
    const real = kokoroDeps()
    const dlg = await renderReelDialogue(script, voiceForScene, {
      deps: { ...real, render: (t, c, o) => (t.includes('number 1') ? Promise.reject(new Error('worker crashed')) : real.render(t, c, o)) },
    })
    expect(dlg.failures).toEqual([{ sceneIndex: 1, message: 'worker crashed' }])
    expect(dlg.clips[1]).toBeNull()
    const plan = buildReelPlan(script, TEST_CREATURES, { brand, dialogue: dlg.clips, dialogueUnavailableReason: dlg.reason })
    expect(plan.audio.dialogueMode).toBe('partial')
    expect(plan.audio.note).toMatch(new RegExp(`covers ${script.scenes.length - 1} of ${script.scenes.length} lines`))
  })

  it('reports measured progress and cancels cleanly (no clips returned)', async () => {
    const script = fc.sample(scriptArb(), { numRuns: 1, seed: 11 })[0]!
    script.scenes.forEach((s, i) => (s.dialogue = `Scene ${i} drama.`))
    const seen: string[] = []
    await renderReelDialogue(script, voiceForScene, { deps: kokoroDeps(), onProgress: (p) => seen.push(`${p.done}/${p.total}`) })
    const n = script.scenes.length
    expect(seen).toEqual([...Array.from({ length: n }, (_, i) => `${i}/${n}`), `${n}/${n}`])

    const ac = new AbortController()
    const real = kokoroDeps()
    const p = renderReelDialogue(script, voiceForScene, {
      signal: ac.signal,
      deps: { ...real, render: (t, c, o) => (ac.abort(), real.render(t, c, o)) },
    })
    await expect(p).rejects.toMatchObject({ name: 'AbortError' })
  })
})

describe('captionTimingsFromSpeech', () => {
  it('maps rendered words onto caption tokens (punctuation-only tokens merge into their word)', () => {
    const t = captionTimingsFromSpeech('Wait ... what?!', {
      durationMs: 1000,
      words: [
        { index: 0, text: 'Wait', start: 0, end: 4, startMs: 100, endMs: 400 },
        { index: 1, text: 'what', start: 9, end: 13, startMs: 600, endMs: 900 },
      ],
    })
    expect(t).toEqual([
      { startMs: 100, endMs: 400 },
      { startMs: 600, endMs: 900 },
    ])
    expect(captionTimingsFromSpeech('Hello there', { durationMs: 500, words: [{ index: 0, text: 'Hello', start: 0, end: 5, startMs: 0, endMs: 200 }] })).toBeNull()
  })
})
