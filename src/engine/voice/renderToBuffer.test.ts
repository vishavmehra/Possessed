import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import type { VoiceConfig } from '@shared/schemas'
import { KokoroEngine } from './kokoro'
import { fakeCreateBuffer, fakeKokoroClient, SR, tone } from './__fixtures__/kokoroFakes'
import { resampleForPlaybackRate, REVERB_TAIL_MS } from './offlineRender'
import { renderToBuffer, voiceRecordingAvailability } from './renderToBuffer'
import { voiceFor } from './personalityVoice'
import { validateTimeline } from './visemes'

const cfg = (over: Partial<VoiceConfig> = {}): VoiceConfig => ({ ...voiceFor('shy-ghost', 'en').config, pitch: 1, rate: 1, ...over })
const engine = (client = fakeKokoroClient(), optedIn = true) => new KokoroEngine({ client, hd: () => ({ optedIn, mode: 'wasm' }) })

const WORDS = ['Darling', 'ketchup', 'is', 'an', 'emergency,', 'mortal.', 'Ask', 'me!', 'Wait...', 'what?', 'tomato', 'drama']
const textArb = fc.array(fc.constantFrom(...WORDS), { minLength: 1, maxLength: 18 }).map((w) => w.join(' '))

describe('resampleForPlaybackRate', () => {
  it('length is round(n / rate), rate 1 is a copy, a constant signal stays constant', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 4000 }), fc.double({ min: 0.6, max: 1.6, noNaN: true }), fc.double({ min: -1, max: 1, noNaN: true }), (n, rate, v) => {
        const src = new Float32Array(n).fill(v)
        const out = resampleForPlaybackRate(src, rate)
        expect(out.length).toBe(Math.max(1, Math.round(n / rate)))
        for (const x of out) expect(x).toBeCloseTo(Math.fround(v), 5)
      }),
    )
    const src = new Float32Array([0.1, 0.2, 0.3])
    const same = resampleForPlaybackRate(src, 1)
    expect(Array.from(same)).toEqual(Array.from(src))
    expect(same).not.toBe(src)
    expect(() => resampleForPlaybackRate(src, 0)).toThrow(RangeError)
  })
})

describe('KokoroEngine.renderToBuffer', () => {
  it('records without playing: buffer length = duration, words ordered inside the audio, valid audio-aligned visemes', async () => {
    await fc.assert(
      fc.asyncProperty(textArb, fc.double({ min: 0.6, max: 1.6, noNaN: true }), async (text, pitch) => {
        const s = await renderToBuffer(text, cfg({ pitch }), { engine: engine(), createBuffer: fakeCreateBuffer })
        expect(s.durationMs).toBeCloseTo(s.buffer.duration * 1000, 6)
        expect(s.reverb).toBe('none')
        expect(s.wordTiming).toBe('audio-sentence-aligned')
        let prev = 0
        for (const w of s.words) {
          expect(w.startMs).toBeGreaterThanOrEqual(prev - 1e-9)
          expect(w.endMs).toBeGreaterThanOrEqual(w.startMs)
          expect(w.endMs).toBeLessThanOrEqual(s.durationMs + 1e-9)
          expect(text.slice(w.start, w.end)).toBe(w.text)
          prev = w.endMs
        }
        expect(validateTimeline(s.visemes, s.durationMs)).toEqual([])
        expect(Math.abs((s.visemes.at(-1)?.endMs ?? 0) - s.durationMs)).toBeLessThanOrEqual(50)
      }),
      { numRuns: 60 },
    )
  })

  it('bakes the playback-rate pitch: a higher pitch gives a proportionally shorter recording', async () => {
    const client = fakeKokoroClient()
    const eng = engine(client)
    // rate scales with pitch so Kokoro speed (rate / pitch) and therefore the generated clip are identical
    const a = await eng.renderToBuffer('Hello there, mortal.', cfg({ pitch: 1, rate: 1 }), { createBuffer: fakeCreateBuffer })
    const b = await eng.renderToBuffer('Hello there, mortal.', cfg({ pitch: 1.25, rate: 1.25 }), { createBuffer: fakeCreateBuffer })
    expect(client.calls.length).toBe(1)
    expect(b.durationMs).toBeCloseTo(a.durationMs / 1.25, 0)
  })

  it('shares the clip cache with live playback (no second generation)', async () => {
    const client = fakeKokoroClient()
    const eng = engine(client)
    await eng.prepare('Same line twice.', cfg())
    await eng.renderToBuffer('Same line twice.', cfg(), { createBuffer: fakeCreateBuffer })
    expect(client.calls.length).toBe(1)
  })

  it('refuses when HD voice is off or the language is not English, without generating anything', async () => {
    const client = fakeKokoroClient()
    await expect(engine(client, false).renderToBuffer('Hello', cfg(), { createBuffer: fakeCreateBuffer })).rejects.toThrow(/not enabled/)
    await expect(engine(client).renderToBuffer('kya haal hai', cfg({ language: 'hinglish' }), { createBuffer: fakeCreateBuffer })).rejects.toThrow(/English-only/)
    expect(client.calls.length).toBe(0)
  })

  it('aborts before and during generation with an AbortError', async () => {
    const pre = new AbortController()
    pre.abort()
    await expect(engine().renderToBuffer('Hello.', cfg(), { signal: pre.signal, createBuffer: fakeCreateBuffer })).rejects.toMatchObject({ name: 'AbortError' })

    let release: (() => void) | null = null
    const slow = fakeKokoroClient({
      generate: (texts) =>
        new Promise((resolve) => {
          release = () => resolve({ sampleRate: SR, chunks: texts.map(() => tone(400)) })
        }),
    })
    const ac = new AbortController()
    let built = 0
    const p = engine(slow).renderToBuffer('Hello.', cfg(), { signal: ac.signal, createBuffer: (s, r) => (built++, fakeCreateBuffer(s, r)) })
    await new Promise((r) => setTimeout(r, 0))
    ac.abort()
    await expect(p).rejects.toMatchObject({ name: 'AbortError' })
    ;(release as (() => void) | null)?.()
    expect(built).toBe(0) // no buffer is created for a cancelled line
  })

  it('Midnight: reverb is baked with an OfflineAudioContext, or the line is recorded dry and says so', async () => {
    const dry = await engine().renderToBuffer('Hello there.', cfg(), { midnight: true, createBuffer: fakeCreateBuffer })
    expect(typeof OfflineAudioContext).toBe('undefined') // node: no Web Audio
    expect(dry.reverb).toBe('skipped')
    expect(dry.voiceLabel).toContain('midnight')

    const node = () => ({ gain: { value: 1 }, buffer: null as unknown, connect: <T,>(n: T) => n })
    const offline = (_ch: number, length: number, sampleRate: number) =>
      ({
        destination: {},
        createBufferSource: () => ({ ...node(), start: () => undefined }),
        createBuffer: (_c: number, len: number) => ({ copyToChannel: () => undefined, length: len }),
        createConvolver: node,
        createGain: node,
        startRendering: async () => ({ getChannelData: () => new Float32Array(length).fill(0.01), sampleRate }),
      }) as unknown as OfflineAudioContext
    const wet = await engine().renderToBuffer('Hello there.', cfg(), { midnight: true, createBuffer: fakeCreateBuffer, offlineContext: offline })
    expect(wet.reverb).toBe('applied')
    expect(wet.durationMs - dry.durationMs).toBeCloseTo(REVERB_TAIL_MS, -1)
    expect(validateTimeline(wet.visemes, wet.durationMs)).toEqual([])
    expect(wet.words.at(-1)!.endMs).toBeLessThanOrEqual(dry.durationMs + 1e-6) // the tail is silence for captions
  })
})

describe('voiceRecordingAvailability', () => {
  it('names the honest reason and never downloads', async () => {
    const client = fakeKokoroClient()
    expect(await voiceRecordingAvailability('en', engine(client))).toEqual({ ok: true })
    expect(await voiceRecordingAvailability('hi', engine(client))).toMatchObject({ ok: false, reason: 'language' })
    expect(await voiceRecordingAvailability('en', engine(client, false))).toMatchObject({ ok: false, reason: 'hd-off' })
    expect(client.calls.length).toBe(0)
  })
})
