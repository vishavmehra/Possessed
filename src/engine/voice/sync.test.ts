/**
 * Lip-sync invariants across ALL engines (CLAUDE.md §15.2, task: "first viseme at 0, ordered, gap-free, last viseme
 * ends within 50 ms of the audio end, mouth stops when the audio stops") plus the honest-unavailable language states.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fc from 'fast-check'
import type { Language, VoiceConfig } from '@shared/schemas'
import { __resetPaceForTests } from './calibration'
import { KokoroEngine } from './kokoro'
import type { KokoroClientLike } from './kokoroClient'
import { SilentEngine } from './silent'
import { createSpeech } from './speak'
import { getLanguageSupport } from './support'
import { planText, validateTimeline } from './visemes'
import type { VoiceLike } from './voices'
import { WebSpeechEngine, type SynthLike, type UtteranceLike } from './webspeech'
import type { VoiceHandle } from './handle'

const LANGS: Language[] = ['en', 'hi', 'hinglish']
const cfg = (over: Partial<VoiceConfig> = {}): VoiceConfig => ({ engine: 'webspeech', rate: 1, pitch: 1, language: 'en', ...over })
const TOL_MS = 50

/** Realistic-ish text: words joined by assorted punctuation, in any of the three scripts. */
const wordArb = fc.oneof(
  fc.stringMatching(/^[a-z]{1,9}$/),
  fc.constantFrom('namaste', 'kya', 'haal', 'hai', 'नमस्ते', 'इंसान', 'बोतल', 'the', 'ketchup', 'mortal', 'eyes', '42'),
)
const sepArb = fc.constantFrom(' ', ' ', ' ', ', ', '. ', '! ', '? ', ' - ', '... ', '\n')
const textArb = fc
  .array(fc.tuple(wordArb, sepArb), { minLength: 1, maxLength: 24 })
  .map((parts) => parts.map(([w, s]) => w + s).join('').trim())
  .filter((t) => /[\p{L}\p{N}]/u.test(t))

const assertMouthShut = (h: VoiceHandle) => {
  expect(h.sampleNow()).toMatchObject({ viseme: 'rest', mouthOpen: 0 })
}

/* ───────────────────────── Silent ───────────────────────── */

describe('timeline vs audio end - Silent engine', () => {
  it('any text/language/rate: starts at 0, ordered, gap-free, last viseme ends within 50 ms of the duration', async () => {
    await fc.assert(
      fc.asyncProperty(textArb, fc.constantFrom(...LANGS), fc.double({ min: 0.5, max: 2, noNaN: true }), async (text, language, rate) => {
        const h = await new SilentEngine().prepare(text, cfg({ engine: 'silent', language, rate }))
        const tl = h.timeline ?? []
        const dur = h.durationMs ?? 0
        expect(dur).toBeGreaterThan(0)
        expect(validateTimeline(tl, dur)).toEqual([]) // strict: first at 0, ordered, gap-free, exact end
        expect(Math.abs((tl[tl.length - 1]?.endMs ?? -1) - dur)).toBeLessThanOrEqual(TOL_MS)
        assertMouthShut(h) // not playing yet => the creature is not speaking
      }),
      { numRuns: 120 },
    )
  })
})

/* ───────────────────────── Web Speech (fake synth, random boundary events) ───────────────────────── */

class FakeSynth implements SynthLike {
  speaking = false
  pending = false
  last: UtteranceLike | null = null
  constructor(private readonly voices: VoiceLike[]) {}
  getVoices() {
    return this.voices
  }
  speak(u: UtteranceLike) {
    this.last = u
    this.speaking = true
  }
  pause() {}
  resume() {}
  cancel() {
    this.speaking = false
    this.last?.onerror?.({ error: 'canceled' })
  }
}
const V = (name: string, lang: string, local = true): VoiceLike => ({ name, lang, voiceURI: `${name}|${lang}`, localService: local })
const makeUtt = (text: string): UtteranceLike => ({ text, lang: '', rate: 1, pitch: 1, volume: 1, voice: null, onstart: null, onend: null, onerror: null, onboundary: null })
const ALL_VOICES = [V('Zira', 'en-US'), V('Heera', 'hi-IN'), V('Ravi', 'en-IN')]

describe('timeline vs audio end - Web Speech engine', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    __resetPaceForTests()
  })
  afterEach(() => vi.useRealTimers())

  const rig = () => {
    let t = 5000
    const synth = new FakeSynth(ALL_VOICES)
    const eng = new WebSpeechEngine({ synth, makeUtterance: makeUtt, now: () => t, voicesTimeoutMs: 5, startTimeoutMs: 60_000 })
    return { synth, eng, advance: (ms: number) => (t += ms) }
  }

  const eventArb = fc.record({ pick: fc.nat(), dt: fc.integer({ min: 0, max: 900 }), name: fc.constantFrom('word', 'word', 'sentence') })

  it('random boundary events (incl. duplicates and out of order): the timeline stays valid after EVERY event and ends within 50 ms of the measured audio end', async () => {
    await fc.assert(
      fc.asyncProperty(
        textArb,
        fc.constantFrom(...LANGS),
        fc.array(eventArb, { maxLength: 30 }),
        fc.integer({ min: 0, max: 2500 }),
        async (text, language, events, tailMs) => {
          const { synth, eng, advance } = rig()
          const h = await eng.prepare(text, cfg({ language }))
          const plan = planText(text, language)
          const run = h.play()
          synth.last?.onstart?.()
          advance(60)
          for (const ev of events) {
            advance(ev.dt)
            const w = plan.words[ev.pick % Math.max(1, plan.words.length)]
            if (w) synth.last?.onboundary?.({ name: ev.name, charIndex: w.start })
            expect(validateTimeline(h.timeline ?? []), 'mid-play').toEqual([])
          }
          advance(tailMs + 1)
          synth.last?.onend?.()
          await run
          expect(h.state).toBe('ended')
          const tl = h.timeline ?? []
          const dur = h.durationMs ?? 0
          expect(dur).toBeGreaterThan(0)
          expect(validateTimeline(tl, dur)).toEqual([])
          expect(Math.abs((tl[tl.length - 1]?.endMs ?? -1) - dur)).toBeLessThanOrEqual(TOL_MS)
          assertMouthShut(h) // audio finished => mouth shut
        },
      ),
      { numRuns: 80 },
    )
  })

  it('the mouth is shut whenever the audio is not playing: before start, while paused, after stop', async () => {
    await fc.assert(
      fc.asyncProperty(textArb, fc.integer({ min: 100, max: 3000 }), async (text, ms) => {
        const { synth, eng, advance } = rig()
        const h = await eng.prepare(text, cfg())
        assertMouthShut(h) // ready
        const run = h.play()
        assertMouthShut(h) // generating: audio has not started
        synth.last?.onstart?.()
        advance(ms)
        h.pause()
        expect(h.state).toBe('paused')
        assertMouthShut(h)
        h.resume()
        expect(h.state).toBe('playing')
        h.stop()
        await run
        expect(h.state).toBe('stopped')
        assertMouthShut(h)
        h.stop() // idempotent
        expect(h.state).toBe('stopped')
      }),
      { numRuns: 60 },
    )
  })

  it('a stopped utterance can be replaced immediately (interruptible): the second play is independent', async () => {
    const { synth, eng, advance } = rig()
    const a = await eng.prepare('First sentence here.', cfg())
    const pa = a.play()
    synth.last?.onstart?.()
    advance(100)
    const b = await eng.prepare('Second sentence here.', cfg())
    a.stop()
    await pa
    const pb = b.play()
    synth.last?.onstart?.()
    expect(a.state).toBe('stopped')
    expect(b.state).toBe('playing')
    advance(500)
    synth.last?.onend?.()
    await pb
    expect(b.state).toBe('ended')
  })
})

/* ───────────────────────── Kokoro (fake client, random PCM) ───────────────────────── */

const SR = 24000
const burst = (ms: number, lead: number, tail: number): Float32Array => {
  const n = Math.round((ms / 1000) * SR)
  const out = new Float32Array(n)
  for (let i = Math.round((lead / 1000) * SR); i < n - Math.round((tail / 1000) * SR); i++) out[i] = 0.4 * Math.sin((2 * Math.PI * 170 * i) / SR)
  return out
}

describe('timeline vs audio end - Kokoro engine', () => {
  it('random sentences and PCM lengths/silences: valid timeline, last viseme ends within 50 ms of the audio end, mouth shut past the end', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(textArb, { minLength: 1, maxLength: 5 }),
        fc.integer({ min: 0, max: 300 }),
        fc.integer({ min: 0, max: 300 }),
        fc.integer({ min: 60, max: 120 }),
        async (sentences, lead, tail, msPerChar) => {
          const client: KokoroClientLike = {
            ensureLoaded: async (device) => ({ device, fellBack: false }),
            generate: async (texts) => ({ sampleRate: SR, chunks: texts.map((t) => burst(lead + tail + 200 + t.length * msPerChar, lead, tail)) }),
            subscribe: () => () => undefined,
            terminate: () => undefined,
          }
          const eng = new KokoroEngine({ client, hd: () => ({ optedIn: true, mode: 'wasm' }) })
          const text = sentences.map((s) => s.replace(/[.!?…।]+$/u, '') + '.').join(' ')
          const h = await eng.prepare(text, cfg({ engine: 'kokoro' }))
          const tl = h.timeline ?? []
          const dur = h.durationMs ?? 0
          expect(dur).toBeGreaterThan(0)
          expect(validateTimeline(tl, dur)).toEqual([])
          expect(Math.abs((tl[tl.length - 1]?.endMs ?? -1) - dur)).toBeLessThanOrEqual(TOL_MS)
          expect(h.sample(dur + 5)).toMatchObject({ viseme: 'rest', mouthOpen: 0 })
          assertMouthShut(h) // not playing
        },
      ),
      { numRuns: 40 },
    )
  })
})

/* ───────────────────────── honest language availability ───────────────────────── */

describe('getLanguageSupport (Hindi / Hinglish via Web Speech, honest unavailable state)', () => {
  const ws = (voices: VoiceLike[], available = true) => ({ isAvailable: async () => available, listVoices: async () => voices })

  it('Hindi with no hi-IN voice installed is NOT audible and says why (no fake audio)', async () => {
    const s = await getLanguageSupport('hi', { webSpeech: ws([V('Zira', 'en-US'), V('Ravi', 'en-IN')]), hdOptedIn: true, hdSupported: true })
    expect(s).toMatchObject({ audible: false, engine: 'none', voiceLabel: null })
    expect(s.reason).toMatch(/Hindi/)
    expect(s.reason).toMatch(/captions only/)
  })

  it('Hindi with a hi-IN voice: audible via the browser voice, never via Kokoro', async () => {
    const s = await getLanguageSupport('hi', { webSpeech: ws(ALL_VOICES), hdOptedIn: true, hdSupported: true })
    expect(s).toMatchObject({ audible: true, engine: 'webspeech', reason: null })
    expect(s.voiceLabel).toContain('hi-IN')
  })

  it('Hinglish: an Indian-English voice is ideal; plain en-US works but the accent caveat is stated', async () => {
    const ideal = await getLanguageSupport('hinglish', { webSpeech: ws(ALL_VOICES), hdOptedIn: false, hdSupported: false })
    expect(ideal).toMatchObject({ audible: true, engine: 'webspeech', reason: null })
    expect(ideal.voiceLabel).toContain('en-IN')
    const accented = await getLanguageSupport('hinglish', { webSpeech: ws([V('Zira', 'en-US')]), hdOptedIn: false, hdSupported: false })
    expect(accented.audible).toBe(true)
    expect(accented.reason).toMatch(/accented/)
  })

  it('English uses Kokoro only after the opt-in and only when the browser can run it', async () => {
    expect((await getLanguageSupport('en', { webSpeech: ws(ALL_VOICES), hdOptedIn: true, hdSupported: true })).engine).toBe('kokoro')
    expect((await getLanguageSupport('en', { webSpeech: ws(ALL_VOICES), hdOptedIn: false, hdSupported: true })).engine).toBe('webspeech')
    expect((await getLanguageSupport('en', { webSpeech: ws(ALL_VOICES), hdOptedIn: true, hdSupported: false })).engine).toBe('webspeech')
  })

  it('no speechSynthesis at all: unavailable with a reason', async () => {
    const s = await getLanguageSupport('en', { webSpeech: ws([], false), hdOptedIn: false, hdSupported: false })
    expect(s).toMatchObject({ audible: false, engine: 'none' })
    expect(s.reason).toMatch(/no speech synthesis/)
  })

  it('createSpeech for Hindi with no hi-IN voice falls to silent captions and records the reason (never faked audio)', async () => {
    const synth = new FakeSynth([V('Zira', 'en-US')])
    const webspeech = new WebSpeechEngine({ synth, makeUtterance: makeUtt, voicesTimeoutMs: 5 })
    const h = await createSpeech('नमस्ते इंसान', cfg({ engine: 'webspeech', language: 'hi' }), { engines: { webspeech } })
    expect(h.engineId).toBe('silent')
    expect(h.note).toMatch(/Hindi/)
    expect(h.syncQuality).toBe('estimated')
    expect(synth.last).toBeNull() // nothing was ever sent to speechSynthesis
  })

  it('createSpeech for Hindi with a hi-IN voice speaks through Web Speech with that voice', async () => {
    const synth = new FakeSynth(ALL_VOICES)
    const webspeech = new WebSpeechEngine({ synth, makeUtterance: makeUtt, voicesTimeoutMs: 5, startTimeoutMs: 60_000 })
    const h = await createSpeech('नमस्ते इंसान', cfg({ engine: 'webspeech', language: 'hi' }), { engines: { webspeech } })
    expect(h.engineId).toBe('webspeech')
    void h.play()
    expect(synth.last?.lang).toBe('hi-IN')
    h.stop()
  })
})

describe('words of silent letters only', () => {
  it('"h" and "hh" still take speaking time (fast-check counterexample: "h", en, rate 0.5)', async () => {
    for (const text of ['h', 'hh']) {
      const h = await new SilentEngine().prepare(text, cfg({ engine: 'silent', language: 'en', rate: 0.5 }))
      expect(h.durationMs ?? 0).toBeGreaterThan(0)
      expect(validateTimeline(h.timeline ?? [], h.durationMs ?? 0)).toEqual([])
    }
  })
})
