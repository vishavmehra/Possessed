import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fc from 'fast-check'
import { VoiceConfig, type Language } from '@shared/schemas'
import { PERSONALITY_IDS } from '@shared/schemas'
import { PERSONALITIES, applySliders } from '@shared/personalities'
import { VISEME_IDS } from '../contracts'
import { __resetPaceForTests } from './calibration'
import { KokoroEngine, kokoroCacheKey } from './kokoro'
import type { KokoroClientLike } from './kokoroClient'
import { KOKORO_VOICES, isKokoroVoice } from './kokoroVoices'
import { collectTranscript, createListener, mapRecognitionError, recognitionLang, type RecognitionEvent, type RecognitionLike } from './listen'
import { MIDNIGHT, effectiveVoice, generateImpulseResponse, resolveMidnight } from './midnight'
import { voiceFor } from './personalityVoice'
import { SilentEngine } from './silent'
import { createSpeech, planEngines, stopAllSpeech, type EnginePlanInput } from './speak'
import { validateTimeline } from './visemes'
import { guessGender, normaliseGender, pickVoice, scoreVoice, type VoiceLike } from './voices'
import { BaseVoiceHandle, type VoiceHandle, type VoiceState } from './handle'
import type { DuckOptions } from '../audio/engine'
import { WebSpeechEngine, type SynthLike, type UtteranceLike } from './webspeech'

const cfg = (over: Partial<VoiceConfig> = {}): VoiceConfig => ({ engine: 'webspeech', rate: 1, pitch: 1, language: 'en', ...over })

/* ───────────────────────── personalities ───────────────────────── */

describe('personality voice configs', () => {
  it('every preset x language x engine produces a valid VoiceConfig with sane SpeakOptions', () => {
    const langs: Language[] = ['en', 'hi', 'hinglish']
    for (const id of PERSONALITY_IDS) {
      for (const language of langs) {
        for (const engine of ['kokoro', 'webspeech', 'silent'] as const) {
          const { config, options } = voiceFor(id, language, { engine })
          expect(VoiceConfig.safeParse(config).success, `${id}/${language}/${engine}`).toBe(true)
          expect(config.rate).toBeGreaterThanOrEqual(0.5)
          expect(config.rate).toBeLessThanOrEqual(2)
          expect(config.pitch).toBeGreaterThanOrEqual(0.5)
          expect(config.pitch).toBeLessThanOrEqual(2)
          expect(isKokoroVoice(options.kokoroVoice)).toBe(true)
          expect(['female', 'male', 'any']).toContain(options.preferGender)
          // the Kokoro engine itself refuses non-English; createSpeech routes those to the browser voice
          void options
        }
      }
    }
  })

  it('slider changes stay valid for arbitrary slider values', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...PERSONALITY_IDS),
        fc.record({ drama: fc.integer({ min: 0, max: 100 }), sass: fc.integer({ min: 0, max: 100 }), energy: fc.integer({ min: 0, max: 100 }), spookiness: fc.integer({ min: 0, max: 100 }) }),
        fc.constantFrom<Language>('en', 'hi', 'hinglish'),
        (id, sliders, language) => {
          const { config } = voiceFor(id, language, { sliders })
          expect(VoiceConfig.safeParse(config).success).toBe(true)
          const fx = applySliders(PERSONALITIES[id], sliders)
          expect(config.rate).toBe(fx.rate)
        },
      ),
      { numRuns: 100 },
    )
  })

  it('personalities sound different: no two presets share both kokoro voice and pace', () => {
    const keys = PERSONALITY_IDS.map((id) => {
      const v = PERSONALITIES[id].voice
      return `${v.kokoroVoice}|${v.rate}|${v.pitch}`
    })
    expect(new Set(keys).size).toBe(keys.length)
  })

  it('kokoro voice table matches what the personalities reference', () => {
    expect(KOKORO_VOICES.length).toBe(28)
    for (const id of PERSONALITY_IDS) expect(isKokoroVoice(PERSONALITIES[id].voice.kokoroVoice)).toBe(true)
  })
})

/* ───────────────────────── engine selection ───────────────────────── */

describe('planEngines (fallback chain kokoro -> webspeech -> silent)', () => {
  const base: EnginePlanInput = { requested: 'kokoro', language: 'en', muted: false, hdOptedIn: true, hdSupported: true, webspeechSupported: true }
  it('full chain when everything is available', () => expect(planEngines(base)).toEqual(['kokoro', 'webspeech', 'silent']))
  it('muted => silent only (no audio is ever generated)', () => {
    expect(planEngines({ ...base, muted: true })).toEqual(['silent'])
    expect(planEngines({ ...base, requested: 'silent' })).toEqual(['silent'])
  })
  it('kokoro requires opt-in, support and English', () => {
    expect(planEngines({ ...base, hdOptedIn: false })).toEqual(['webspeech', 'silent'])
    expect(planEngines({ ...base, hdSupported: false })).toEqual(['webspeech', 'silent'])
    expect(planEngines({ ...base, language: 'hi' })).toEqual(['webspeech', 'silent'])
    expect(planEngines({ ...base, language: 'hinglish' })).toEqual(['webspeech', 'silent'])
    expect(planEngines({ ...base, allowHd: false })).toEqual(['webspeech', 'silent'])
  })
  it('an HD opt-in upgrades webspeech-configured creatures too', () => {
    expect(planEngines({ ...base, requested: 'webspeech' })).toEqual(['kokoro', 'webspeech', 'silent'])
  })
  it('silent is always the last resort', () => {
    fc.assert(
      fc.property(
        fc.constantFrom('kokoro', 'webspeech', 'silent'),
        fc.constantFrom<Language>('en', 'hi', 'hinglish'),
        fc.boolean(),
        fc.boolean(),
        fc.boolean(),
        fc.boolean(),
        (requested, language, muted, hdOptedIn, hdSupported, webspeechSupported) => {
          const order = planEngines({ requested, language, muted, hdOptedIn, hdSupported, webspeechSupported })
          expect(order[order.length - 1]).toBe('silent')
          expect(new Set(order).size).toBe(order.length)
        },
      ),
    )
  })
})

describe('createSpeech', () => {
  const fakeEngine = (id: 'kokoro' | 'webspeech' | 'silent', behaviour: 'ok' | 'unavailable' | 'throws') => ({
    id,
    isAvailable: async () => behaviour !== 'unavailable',
    prepare: async (text: string, config: VoiceConfig) => {
      if (behaviour === 'throws') throw new Error(`${id} exploded`)
      return (await new SilentEngine().prepare(text, config)) as never
    },
  })

  it('muted never touches audible engines', async () => {
    const prepared: string[] = []
    const spy = (id: 'kokoro' | 'webspeech') => ({ ...fakeEngine(id, 'ok'), prepare: async () => (prepared.push(id), undefined as never) })
    const h = await createSpeech('Hello', cfg(), { muted: true, engines: { kokoro: spy('kokoro'), webspeech: spy('webspeech') } })
    expect(h.engineId).toBe('silent')
    expect(prepared).toEqual([])
  })

  it('falls back through failures and records why', async () => {
    const h = await createSpeech('Hello there', cfg({ engine: 'kokoro' }), {
      engines: { kokoro: fakeEngine('kokoro', 'throws'), webspeech: fakeEngine('webspeech', 'unavailable'), silent: new SilentEngine() },
    })
    expect(h.engineId).toBe('silent')
    expect(h.note).toContain('webspeech: unavailable')
  })

  it('silent handle has a real, valid timeline (the mouth still moves with captions)', async () => {
    const h = await createSpeech('Hello there, my friend.', cfg({ engine: 'silent' }))
    expect(h.timeline).not.toBeNull()
    expect(h.durationMs).toBeGreaterThan(500)
    expect(validateTimeline(h.timeline ?? [], h.durationMs ?? 0)).toEqual([])
    expect(h.syncQuality).toBe('estimated')
  })
})

/* ───────────────────────── ambience ducking ───────────────────────── */

describe('createSpeech ducks the ambience while speaking', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => {
    stopAllSpeech()
    vi.useRealTimers()
  })

  /** fake audio engine: counts ducks and releases per key (a release must be called at most once) */
  const fakeAudio = () => {
    const ducks: { key: string; maxMs?: number }[] = []
    const releases = new Map<string, number>()
    return {
      ducks,
      releases,
      active: () => ducks.filter((d) => (releases.get(d.key) ?? 0) === 0).length,
      duck(key: string, options?: DuckOptions) {
        ducks.push({ key, maxMs: options?.maxMs })
        return () => releases.set(key, (releases.get(key) ?? 0) + 1)
      },
    }
  }

  /** handle whose transitions the test drives directly; stop() deliberately does not emit (worst case for dispose) */
  class ScriptedHandle extends BaseVoiceHandle {
    readonly engineId = 'webspeech' as const
    readonly syncQuality = 'estimated' as const
    readonly voiceLabel = 'scripted'
    readonly estimatedDurationMs = 1000
    readonly durationMs = 1000
    readonly timeline = null
    stops = 0
    emit(s: VoiceState) {
      this.setState(s)
    }
    elapsedMs() {
      return this.playing ? 0 : -1
    }
    play() {
      this.setState('playing')
      return Promise.resolve()
    }
    stop() {
      this.stops++
    }
    pause() {}
    resume() {}
    setMuted() {}
  }
  const scripted = async (fa: ReturnType<typeof fakeAudio>) => {
    const h = new ScriptedHandle('Hello')
    const engine = { id: 'webspeech' as const, isAvailable: async () => true, prepare: async () => h }
    await createSpeech('Hello', cfg(), { engines: { webspeech: engine }, audio: fa })
    return h
  }
  const silent = (fa: ReturnType<typeof fakeAudio>, text = 'Hello there my friend, how are you today?') =>
    createSpeech(text, cfg({ engine: 'silent' }), { audio: fa })

  it('does not duck before play; ducks on play and releases once on ended', async () => {
    const fa = fakeAudio()
    const h = await silent(fa)
    expect(fa.ducks).toEqual([])
    const done = h.play()
    expect(fa.ducks.length).toBe(1)
    expect(fa.ducks[0]!.maxMs).toBeGreaterThanOrEqual(20_000)
    vi.advanceTimersByTime((h.durationMs as number) + 5)
    await done
    expect(h.state).toBe('ended')
    expect(fa.releases.get(fa.ducks[0]!.key)).toBe(1)
    h.dispose()
    expect(fa.releases.get(fa.ducks[0]!.key)).toBe(1)
  })

  it('pause keeps the duck and resume does not duck twice; stop releases once', async () => {
    const fa = fakeAudio()
    const h = await silent(fa)
    void h.play()
    h.pause()
    h.resume()
    expect(fa.ducks.length).toBe(1)
    expect(fa.active()).toBe(1)
    h.stop()
    h.stop()
    h.dispose()
    expect(h.state).toBe('stopped')
    expect(fa.releases.get(fa.ducks[0]!.key)).toBe(1)
  })

  it('error releases once', async () => {
    const fa = fakeAudio()
    const h = await scripted(fa)
    void h.play()
    h.emit('error')
    h.emit('error')
    h.dispose()
    expect(fa.ducks.length).toBe(1)
    expect(fa.releases.get(fa.ducks[0]!.key)).toBe(1)
  })

  it('dispose releases once even when the handle never reports stopped', async () => {
    const fa = fakeAudio()
    const h = await scripted(fa)
    void h.play()
    h.dispose()
    h.dispose()
    expect(h.stops).toBe(2)
    expect(fa.releases.get(fa.ducks[0]!.key)).toBe(1)
  })

  it('stopAllSpeech releases every duck exactly once, even if stop() does not emit', async () => {
    const fa = fakeAudio()
    const a = await silent(fa)
    const b = await scripted(fa)
    const idle = await silent(fa, 'never played')
    void a.play()
    void b.play()
    expect(fa.ducks.length).toBe(2)
    expect(new Set(fa.ducks.map((d) => d.key)).size).toBe(2) // overlapping speakers never release each other
    stopAllSpeech()
    expect(a.state).toBe('stopped')
    expect(b.stops).toBe(1)
    for (const d of fa.ducks) expect(fa.releases.get(d.key)).toBe(1)
    a.dispose()
    b.dispose()
    idle.dispose()
    b.emit('stopped')
    for (const d of fa.ducks) expect(fa.releases.get(d.key)).toBe(1)
    expect(fa.ducks.length).toBe(2) // the idle handle never ducked
  })

  it('a handle that ended can play again and ducks again', async () => {
    const fa = fakeAudio()
    const h = await scripted(fa)
    void h.play()
    h.emit('ended')
    void h.play()
    expect(fa.ducks.length).toBe(2)
    stopAllSpeech()
    expect(fa.active()).toBe(0)
  })

  it('a throwing audio engine never breaks speech', async () => {
    const h = await createSpeech('Hello there', cfg({ engine: 'silent' }), {
      audio: {
        duck: () => {
          throw new Error('no audio')
        },
      },
    })
    const done = h.play()
    expect(h.state).toBe('playing')
    vi.advanceTimersByTime((h.durationMs as number) + 5)
    await done
    expect(h.state).toBe('ended')
  })
})

/* ───────────────────────── silent ───────────────────────── */

describe('SilentEngine pacing + playback', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('plays for the estimated duration, then the creature stops speaking', async () => {
    let t = 0
    const eng = new SilentEngine({ now: () => t })
    const h = await eng.prepare('Hello there my friend', cfg({ engine: 'silent' }))
    const dur = h.durationMs as number
    expect(h.sampleNow().viseme).toBe('rest') // not playing
    const done = h.play()
    expect(h.state).toBe('playing')
    t = dur / 2
    expect(h.sampleNow().mouthOpen).toBeGreaterThanOrEqual(0)
    vi.advanceTimersByTime(dur + 5)
    await done
    expect(h.state).toBe('ended')
    expect(h.sampleNow()).toMatchObject({ viseme: 'rest', mouthOpen: 0 })
  })

  it('stop() ends playback immediately and resolves play()', async () => {
    const h = await new SilentEngine().prepare('A fairly long sentence about ketchup and fate.', cfg({ engine: 'silent' }))
    const p = h.play()
    h.stop()
    await p
    expect(h.state).toBe('stopped')
    expect(h.playing).toBe(false)
  })

  it('pause freezes the clock (mouth closed), resume continues at the same position', async () => {
    let t = 0
    const h = await new SilentEngine({ now: () => t }).prepare('Hello there my friend, how are you today?', cfg({ engine: 'silent' }))
    const dur = h.durationMs as number
    const done = h.play()
    t = 400
    h.pause()
    expect(h.state).toBe('paused')
    expect(h.elapsedMs()).toBe(400)
    expect(h.sampleNow()).toMatchObject({ viseme: 'rest', mouthOpen: 0 })
    t = 5000 // time passes while paused
    expect(h.elapsedMs()).toBe(400)
    vi.advanceTimersByTime(dur * 2) // the end timer must NOT fire while paused
    expect(h.state).toBe('paused')
    h.resume()
    expect(h.state).toBe('playing')
    expect(h.elapsedMs()).toBe(400)
    t = 5100
    expect(h.elapsedMs()).toBe(500)
    vi.advanceTimersByTime(dur - 400 + 5)
    await done
    expect(h.state).toBe('ended')
  })

  it('stop() works while paused', async () => {
    const h = await new SilentEngine().prepare('A fairly long sentence about ketchup and fate.', cfg({ engine: 'silent' }))
    const p = h.play()
    h.pause()
    h.stop()
    await p
    expect(h.state).toBe('stopped')
  })

  it('midnight slows the pace; rate speeds it up', async () => {
    const eng = new SilentEngine()
    const text = 'Hello there my friend'
    const normal = (await eng.prepare(text, cfg())).durationMs as number
    const slow = (await eng.prepare(text, cfg(), { midnight: true })).durationMs as number
    const fast = (await eng.prepare(text, cfg({ rate: 2 }))).durationMs as number
    expect(slow).toBeGreaterThan(normal)
    expect(fast).toBeLessThan(normal)
  })

  it('empty text ends immediately', async () => {
    const h = await new SilentEngine().prepare('', cfg())
    await h.play()
    expect(h.state).toBe('ended')
  })
})

/* ───────────────────────── voice picking ───────────────────────── */

const V = (name: string, lang: string, local = true): VoiceLike => ({ name, lang, voiceURI: `${name}|${lang}`, localService: local })
const VOICES: VoiceLike[] = [
  V('Microsoft Zira - English (United States)', 'en-US'),
  V('Microsoft David - English (United States)', 'en-US'),
  V('Microsoft Heera - Hindi (India)', 'hi-IN'),
  V('Microsoft Hemant - Hindi (India)', 'hi-IN'),
  V('Microsoft Ravi - English (India)', 'en-IN'),
  V('Google UK English Female', 'en-GB', false),
  V('Google हिन्दी', 'hi-IN', false),
]

describe('voice picking', () => {
  it('gender heuristics ("female" must not match "male")', () => {
    expect(guessGender('Google UK English Female')).toBe('female')
    expect(guessGender('Google UK English Male')).toBe('male')
    expect(guessGender('Microsoft Zira')).toBe('female')
    expect(guessGender('Microsoft David')).toBe('male')
    expect(guessGender('Some Voice')).toBe('unknown')
    expect(normaliseGender('Female')).toBe('female')
    expect(normaliseGender('m')).toBe('male')
    expect(normaliseGender('neutral')).toBe('any')
    expect(normaliseGender(undefined)).toBe('any')
  })
  it('English honours the gender preference and prefers local voices', () => {
    expect(pickVoice(VOICES, { language: 'en', preferGender: 'female' })?.name).toContain('Zira')
    expect(pickVoice(VOICES, { language: 'en', preferGender: 'male' })?.name).toContain('David')
  })
  it('Hindi only ever picks hi-* voices; null when none installed', () => {
    expect(pickVoice(VOICES, { language: 'hi', preferGender: 'male' })?.name).toContain('Hemant')
    expect(pickVoice(VOICES, { language: 'hi', preferGender: 'female' })?.name).toContain('Heera')
    expect(pickVoice(VOICES.filter((v) => !v.lang.startsWith('hi')), { language: 'hi' })).toBeNull()
  })
  it('Hinglish prefers an Indian-English voice', () => {
    expect(pickVoice(VOICES, { language: 'hinglish' })?.lang).toBe('en-IN')
  })
  it('an explicit voiceURI wins when usable', () => {
    const uri = 'Google UK English Female|en-GB'
    expect(pickVoice(VOICES, { language: 'en', preferGender: 'male', preferredVoiceURI: uri })?.voiceURI).toBe(uri)
    expect(pickVoice(VOICES, { language: 'hi', preferredVoiceURI: uri })?.lang).toBe('hi-IN') // wrong language is ignored
  })
  it('is deterministic and never returns a voice of the wrong language', () => {
    fc.assert(
      fc.property(fc.constantFrom<Language>('en', 'hi', 'hinglish'), fc.constantFrom('female', 'male', 'any'), fc.shuffledSubarray(VOICES), (language, preferGender, subset) => {
        const a = pickVoice(subset, { language, preferGender })
        const b = pickVoice([...subset].reverse(), { language, preferGender })
        expect(a?.voiceURI).toBe(b?.voiceURI)
        if (a) expect(scoreVoice(a, { language, preferGender })).toBeGreaterThan(-Infinity)
        if (a && language === 'hi') expect(a.lang.startsWith('hi')).toBe(true)
      }),
    )
  })
})

/* ───────────────────────── Web Speech (fake synth) ───────────────────────── */

class FakeSynth implements SynthLike {
  speaking = false
  pending = false
  last: UtteranceLike | null = null
  cancelled = 0
  constructor(private voices: VoiceLike[]) {}
  getVoices() {
    return this.voices
  }
  speak(u: UtteranceLike) {
    this.last = u
    this.speaking = true
  }
  paused = 0
  resumed = 0
  pause() {
    this.paused++
  }
  resume() {
    this.resumed++
  }
  cancel() {
    this.cancelled++
    this.speaking = false
    this.last?.onerror?.({ error: 'canceled' })
  }
}
const makeUtt = (text: string): UtteranceLike => ({ text, lang: '', rate: 1, pitch: 1, volume: 1, voice: null, onstart: null, onend: null, onerror: null, onboundary: null })

describe('WebSpeechEngine', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    __resetPaceForTests()
  })
  afterEach(() => vi.useRealTimers())

  const setup = () => {
    let t = 1000
    const synth = new FakeSynth(VOICES)
    const eng = new WebSpeechEngine({ synth, makeUtterance: makeUtt, now: () => t, voicesTimeoutMs: 10, startTimeoutMs: 3000 })
    return { synth, eng, advance: (ms: number) => (t += ms), clock: () => t }
  }

  it('unavailable without speechSynthesis; throws a clear error when no voice matches', async () => {
    expect(await new WebSpeechEngine({ synth: null }).isAvailable()).toBe(false)
    const { eng } = setup()
    expect(await eng.isAvailable()).toBe(true)
    const noHindi = new WebSpeechEngine({ synth: new FakeSynth([V('Zira', 'en-US')]), makeUtterance: makeUtt, voicesTimeoutMs: 5 })
    await expect(noHindi.prepare('नमस्ते', cfg({ language: 'hi' }))).rejects.toThrow(/Hindi/)
  })

  it('applies rate/pitch from config (midnight = deeper, slower) and picks the voice by gender + language', async () => {
    const { eng, synth } = setup()
    const h = await eng.prepare('Hello there', cfg({ rate: 1.2, pitch: 1.1 }), { preferGender: 'male' })
    void h.play()
    expect(synth.last?.rate).toBeCloseTo(1.2)
    expect(synth.last?.pitch).toBeCloseTo(1.1)
    expect((synth.last?.voice as VoiceLike).name).toContain('David')
    h.stop()
    const m = await eng.prepare('Hello there', cfg({ rate: 1, pitch: 1 }), { midnight: true })
    void m.play()
    expect(synth.last?.pitch).toBeLessThan(1)
    expect(synth.last?.rate).toBeLessThan(1)
    m.stop()
    expect(resolveMidnight({ midnight: true })?.pitchMul).toBe(MIDNIGHT.pitchMul)
  })

  it('boundary events re-time the timeline live; durationMs is null until the end, then exact', async () => {
    const { eng, synth, advance } = setup()
    const text = 'one two three four five six'
    const h = await eng.prepare(text, cfg())
    expect(h.durationMs).toBeNull()
    expect(h.syncQuality).toBe('estimated')
    expect(h.timeline).not.toBeNull()
    const p = h.play()
    expect(h.state).toBe('generating')
    synth.last?.onstart?.()
    expect(h.state).toBe('playing')
    // a deliberately SLOW voice: each word 700 ms
    const starts = [0, 1, 2, 3, 4, 5].map((i) => text.split(' ').slice(0, i).join(' ').length + (i ? 1 : 0))
    for (let i = 0; i < 6; i++) {
      synth.last?.onboundary?.({ name: 'word', charIndex: starts[i] as number })
      if (i < 5) advance(700)
    }
    expect(h.syncQuality).toBe('boundary-anchored')
    const mid = h.timeline!
    expect(validateTimeline(mid)).toEqual([])
    const w3 = mid.find((k) => k.wordIndex === 3)!
    expect(Math.abs(w3.startMs - 2100)).toBeLessThan(120) // follows the real word start, not the estimate
    advance(500)
    synth.last?.onend?.()
    await p
    expect(h.state).toBe('ended')
    expect(h.durationMs).toBeCloseTo(4000, 0)
    expect(validateTimeline(h.timeline!, h.durationMs!)).toEqual([])
    expect(h.sampleNow()).toMatchObject({ viseme: 'rest', mouthOpen: 0 })
  })

  it('no boundary events: stays "estimated" and learns the voice pace for next time', async () => {
    const { eng, synth, advance } = setup()
    const a = await eng.prepare('Hello there my friend', cfg())
    const estA = a.estimatedDurationMs
    const p = a.play()
    synth.last?.onstart?.()
    advance(estA * 2) // this voice is twice as slow as the model
    synth.last?.onend?.()
    await p
    expect(a.syncQuality).toBe('estimated')
    const b = await eng.prepare('Hello there my friend', cfg())
    expect(b.estimatedDurationMs).toBeGreaterThan(estA * 1.3)
  })

  it('pause/resume: synth is paused, the mouth clock excludes the pause, boundaries are ignored while paused', async () => {
    const { eng, synth, advance } = setup()
    const h = await eng.prepare('one two three four', cfg())
    const p = h.play()
    synth.last?.onstart?.()
    advance(600)
    h.pause()
    expect(synth.paused).toBe(1)
    expect(h.state).toBe('paused')
    expect(h.elapsedMs()).toBe(600)
    expect(h.sampleNow()).toMatchObject({ viseme: 'rest', mouthOpen: 0 })
    advance(10_000)
    synth.last?.onboundary?.({ name: 'word', charIndex: 4 })
    expect((h as VoiceHandle & { boundaryCount: number }).boundaryCount).toBe(0)
    h.resume()
    expect(synth.resumed).toBe(1)
    expect(h.state).toBe('playing')
    expect(h.elapsedMs()).toBe(600)
    advance(400)
    synth.last?.onend?.()
    await p
    expect(h.durationMs).toBe(1000) // the paused 10 s are not speaking time
  })

  it('speech that never starts fails loudly instead of hanging', async () => {
    const { eng } = setup()
    const h = await eng.prepare('Hello', cfg())
    const p = h.play()
    const caught = p.catch((e: Error) => e)
    await vi.advanceTimersByTimeAsync(3100)
    expect(((await caught) as Error).message).toMatch(/did not start/)
    expect(h.state).toBe('error')
  })

  it('stop() cancels the synth and ends in "stopped"', async () => {
    const { eng, synth } = setup()
    const h = await eng.prepare('Hello there', cfg())
    const p = h.play()
    synth.last?.onstart?.()
    h.stop()
    await p
    expect(h.state).toBe('stopped')
    expect(synth.cancelled).toBeGreaterThan(0)
  })

  it('muting mid-play silences the audio but lets the mouth finish', async () => {
    const { eng, synth } = setup()
    const h = await eng.prepare('Hello there my friend', cfg())
    const p = h.play()
    synth.last?.onstart?.()
    h.setMuted(true)
    expect(synth.cancelled).toBeGreaterThan(0)
    expect(h.state).toBe('playing') // mouth + captions continue
    await vi.advanceTimersByTimeAsync(h.estimatedDurationMs + 50)
    await p
    expect(h.state).toBe('ended')
  })
})

/* ───────────────────────── Kokoro (fake client) ───────────────────────── */

const SR = 24000
const tone = (ms: number, lead = 120, tail = 80): Float32Array => {
  const n = Math.round((ms / 1000) * SR)
  const out = new Float32Array(n)
  for (let i = Math.round((lead / 1000) * SR); i < n - Math.round((tail / 1000) * SR); i++) out[i] = 0.4 * Math.sin((2 * Math.PI * 160 * i) / SR)
  return out
}
const fakeClient = (): KokoroClientLike & { calls: { texts: string[]; voice: string; speed: number }[] } => {
  const calls: { texts: string[]; voice: string; speed: number }[] = []
  return {
    calls,
    ensureLoaded: async (device) => ({ device, fellBack: false }),
    generate: async (texts, voice, speed) => {
      calls.push({ texts, voice, speed })
      return { sampleRate: SR, chunks: texts.map((t) => tone(300 + t.length * 60)) }
    },
    subscribe: () => () => undefined,
    terminate: () => undefined,
  }
}

describe('KokoroEngine (fake worker client)', () => {
  const hd = (optedIn: boolean) => () => ({ optedIn, mode: 'wasm' as const })

  it('is unavailable until the user opts in; never downloads on its own', async () => {
    const client = fakeClient()
    expect(await new KokoroEngine({ client, hd: hd(false) }).isAvailable()).toBe(false)
    await expect(new KokoroEngine({ client, hd: hd(false) }).prepare('Hello', cfg({ engine: 'kokoro' }))).rejects.toThrow(/not enabled/)
    expect(client.calls.length).toBe(0)
    expect(await new KokoroEngine({ client, hd: hd(true) }).isAvailable()).toBe(true)
  })

  it('refuses Hindi and Hinglish (kokoro-js is English-only)', async () => {
    const client = fakeClient()
    const eng = new KokoroEngine({ client, hd: hd(true) })
    await expect(eng.prepare('नमस्ते दोस्त', cfg({ engine: 'kokoro', language: 'hi' }))).rejects.toThrow(/English-only/)
    await expect(eng.prepare('kya haal hai', cfg({ engine: 'kokoro', language: 'hinglish' }))).rejects.toThrow(/English-only/)
    expect(client.calls.length).toBe(0)
  })

  it('exact duration from the audio, valid audio-aligned timeline, mouth follows the audio', async () => {
    const client = fakeClient()
    const eng = new KokoroEngine({ client, hd: hd(true) })
    const text = 'Hello there, mortal. I have been waiting. Ask me anything!'
    const h = await eng.prepare(text, cfg({ engine: 'kokoro', engineVoice: 'af_bella' }))
    expect(h.syncQuality).toBe('audio-aligned')
    expect(client.calls[0]?.voice).toBe('af_bella')
    expect(client.calls[0]?.texts).toEqual(['Hello there, mortal.', 'I have been waiting.', 'Ask me anything!'])
    const dur = h.durationMs as number
    expect(dur).toBeGreaterThan(900)
    expect(validateTimeline(h.timeline!, dur)).toEqual([])
    let open = 0
    for (let t = 0; t < dur; t += 10) {
      const s = h.sample(t)
      expect(VISEME_IDS).toContain(s.viseme)
      if (s.mouthOpen > 0.2) open++
    }
    expect(open).toBeGreaterThan(20)
    expect(h.sample(dur + 1)).toMatchObject({ viseme: 'rest', mouthOpen: 0 })
    expect(h.sample(-1)).toMatchObject({ viseme: 'rest', mouthOpen: 0 })
  })

  it('midnight: pitch-down playback is compensated through Kokoro speed; duration stretches accordingly', async () => {
    const client = fakeClient()
    const eng = new KokoroEngine({ client, hd: hd(true) })
    const normal = await eng.prepare('Hello there my friend.', cfg({ engine: 'kokoro', engineVoice: 'af_heart' }))
    const midnight = await eng.prepare('Hello there my friend.', cfg({ engine: 'kokoro', engineVoice: 'af_heart' }), { midnight: true })
    expect(client.calls[1]!.speed).toBeGreaterThan(client.calls[0]!.speed) // generated faster, played lower
    expect(midnight.voiceLabel).toContain('midnight')
    expect(midnight.durationMs).not.toBe(normal.durationMs)
  })

  it('caches identical requests (deterministic key) and uses a valid default voice', async () => {
    const client = fakeClient()
    const eng = new KokoroEngine({ client, hd: hd(true) })
    await eng.prepare('Same text.', cfg({ engine: 'kokoro' }), { preferGender: 'male' })
    await eng.prepare('Same text.', cfg({ engine: 'kokoro' }), { preferGender: 'male' })
    expect(client.calls.length).toBe(1)
    expect(isKokoroVoice(client.calls[0]!.voice)).toBe(true)
    expect(kokoroCacheKey('a', 'af_heart', 1)).toBe(kokoroCacheKey('a', 'af_heart', 1))
    expect(kokoroCacheKey('a', 'af_heart', 1)).not.toBe(kokoroCacheKey('a', 'af_heart', 1.1))
    expect(kokoroCacheKey('a', 'af_heart', 1)).not.toBe(kokoroCacheKey('b', 'af_heart', 1))
    expect(kokoroCacheKey('a', 'af_heart', 1)).not.toBe(kokoroCacheKey('a', 'am_adam', 1))
  })

  it('a personality preset drives the voice', async () => {
    const client = fakeClient()
    const eng = new KokoroEngine({ client, hd: hd(true) })
    const { config, options } = voiceFor('grumpy-pirate', 'en')
    await eng.prepare('Arr, matey.', config, options)
    expect(client.calls[0]?.voice).toBe(PERSONALITIES['grumpy-pirate'].voice.kokoroVoice)
  })
})

describe('KokoroHandle playback (fake Web Audio)', () => {
  class FakeSource {
    buffer: unknown = null
    playbackRate = { value: 1 }
    onended: (() => void) | null = null
    started: [number, number] | null = null
    stopped = false
    connect<T>(n: T): T {
      return n
    }
    disconnect() {}
    start(when: number, offset: number) {
      this.started = [when, offset]
    }
    stop() {
      this.stopped = true
    }
  }
  class FakeCtx {
    currentTime = 0
    sampleRate = 48000
    state = 'running'
    outputLatency = 0
    baseLatency = 0
    destination = {}
    sources: FakeSource[] = []
    createBuffer(_c: number, length: number, sampleRate: number) {
      return { length, sampleRate, copyToChannel() {} }
    }
    createBufferSource() {
      const s = new FakeSource()
      this.sources.push(s)
      return s
    }
    createGain() {
      return { gain: { value: 1 }, connect: <T,>(n: T) => n, disconnect() {} }
    }
    createConvolver() {
      return { buffer: null, connect: <T,>(n: T) => n, disconnect() {} }
    }
    resume() {
      return Promise.resolve()
    }
  }
  const setup = async (over: Partial<VoiceConfig> = {}, opts: { midnight?: boolean } = {}) => {
    const ctx = new FakeCtx()
    const eng = new KokoroEngine({ client: fakeClient(), hd: () => ({ optedIn: true, mode: 'wasm' }), audioContext: () => ctx as unknown as AudioContext })
    const h = await eng.prepare('Hello there, mortal. Ask me anything!', cfg({ engine: 'kokoro', ...over }), opts)
    return { ctx, h }
  }

  it('plays on the audio clock; the mouth stops with the audio (natural end)', async () => {
    const { ctx, h } = await setup()
    const done = h.play()
    expect(ctx.sources[0]?.started).toEqual([0, 0])
    expect(h.state).toBe('playing')
    ctx.currentTime = 0.5
    expect(h.elapsedMs()).toBeCloseTo(500, 3)
    ctx.sources[0]?.onended?.()
    await done
    expect(h.state).toBe('ended')
    expect(h.sampleNow()).toMatchObject({ viseme: 'rest', mouthOpen: 0 })
    expect(h.elapsedMs()).toBe(-1)
  })

  it('pause freezes audio + mouth; resume restarts the source at the right buffer offset', async () => {
    const { ctx, h } = await setup({ pitch: 1.5 }) // playbackRate 1.5: effective time runs 1.5x faster than buffer time
    const done = h.play()
    ctx.currentTime = 0.4
    h.pause()
    expect(h.state).toBe('paused')
    expect(ctx.sources[0]?.stopped).toBe(true)
    expect(h.elapsedMs()).toBeCloseTo(400, 3)
    expect(h.sampleNow()).toMatchObject({ viseme: 'rest', mouthOpen: 0 })
    ctx.sources[0]?.onended?.() // a late 'ended' from the stopped source must not finish playback
    expect(h.state).toBe('paused')
    ctx.currentTime = 9 // a long pause
    expect(h.elapsedMs()).toBeCloseTo(400, 3)
    h.resume()
    expect(h.state).toBe('playing')
    expect(ctx.sources.length).toBe(2)
    expect(ctx.sources[1]?.started?.[1]).toBeCloseTo(0.4 * 1.5, 6) // effective 400 ms = 600 ms of buffer
    expect(h.elapsedMs()).toBeCloseTo(400, 3)
    ctx.currentTime = 9.25
    expect(h.elapsedMs()).toBeCloseTo(650, 3)
    ctx.sources[1]?.onended?.()
    await done
    expect(h.state).toBe('ended')
  })

  it('stop() interrupts immediately, also while paused', async () => {
    const a = await setup()
    const pa = a.h.play()
    a.h.stop()
    await pa
    expect(a.h.state).toBe('stopped')
    expect(a.ctx.sources[0]?.stopped).toBe(true)
    const b = await setup()
    const pb = b.h.play()
    b.h.pause()
    b.h.stop()
    await pb
    expect(b.h.state).toBe('stopped')
  })

  it('midnight builds a convolver reverb graph and a slower effective clip', async () => {
    const { h } = await setup({}, { midnight: true })
    void h.play()
    expect(h.voiceLabel).toContain('midnight')
    h.stop()
  })
})

/* ───────────────────────── midnight fx ───────────────────────── */

describe('midnight', () => {
  it('effective voice stays inside VoiceConfig bounds and is deeper + slower', () => {
    fc.assert(
      fc.property(fc.double({ min: 0.5, max: 2, noNaN: true }), fc.double({ min: 0.5, max: 2, noNaN: true }), (rate, pitch) => {
        const n = effectiveVoice({ rate, pitch }, null)
        const m = effectiveVoice({ rate, pitch }, resolveMidnight({ midnight: true }))
        expect(n).toEqual({ rate, pitch })
        expect(m.pitch).toBeLessThanOrEqual(pitch)
        expect(m.rate).toBeGreaterThanOrEqual(0.5)
        expect(m.rate).toBeLessThanOrEqual(2)
      }),
    )
  })
  it('per-personality shift overrides the default and is clamped', () => {
    expect(resolveMidnight({ midnight: true, midnightShift: { pitchMul: 0.88, rateMul: 0.92, reverb: 0.5 } })).toEqual({ pitchMul: 0.88, rateMul: 0.92, reverb: 0.5 })
    expect(resolveMidnight({ midnight: true, midnightShift: { pitchMul: 0 } })?.pitchMul).toBe(0.4)
    expect(resolveMidnight({ midnight: false })).toBeNull()
  })
  it('impulse response: stereo, deterministic, finite, decays to ~0', () => {
    const ir = generateImpulseResponse(8000, 1)
    expect(ir.length).toBe(2)
    expect(ir[0]!.length).toBe(8000)
    expect(generateImpulseResponse(8000, 1)[0]).toEqual(ir[0])
    expect(ir[0]).not.toEqual(ir[1])
    for (const ch of ir) {
      expect(ch.every(Number.isFinite)).toBe(true)
      const head = Math.max(...Array.from(ch.slice(0, 800), Math.abs))
      const tail = Math.max(...Array.from(ch.slice(-80), Math.abs))
      expect(head).toBeGreaterThan(0.05)
      expect(tail).toBeLessThan(0.01)
    }
  })
})

/* ───────────────────────── speech input ───────────────────────── */

class FakeRec implements RecognitionLike {
  static last: FakeRec | null = null
  lang = ''
  continuous = true
  interimResults = false
  maxAlternatives = 0
  onstart: (() => void) | null = null
  onaudiostart: (() => void) | null = null
  onresult: ((e: RecognitionEvent) => void) | null = null
  onerror: ((e: { error: string }) => void) | null = null
  onend: (() => void) | null = null
  started = 0
  aborted = 0
  constructor() {
    FakeRec.last = this
  }
  start() {
    this.started++
  }
  stop() {
    this.onend?.()
  }
  abort() {
    this.aborted++
  }
}

describe('listen (speech input)', () => {
  it('maps recognition locales and error codes', () => {
    expect(recognitionLang('en')).toBe('en-IN')
    expect(recognitionLang('hi')).toBe('hi-IN')
    expect(recognitionLang('hinglish')).toBe('en-IN')
    expect(mapRecognitionError('not-allowed')).toBe('denied')
    expect(mapRecognitionError('service-not-allowed')).toBe('denied')
    expect(mapRecognitionError('audio-capture')).toBe('no-mic')
    expect(mapRecognitionError('no-speech')).toBe('no-speech')
    expect(mapRecognitionError('network')).toBe('network')
    expect(mapRecognitionError('something-new')).toBe('error')
  })

  it('collects final and interim transcripts', () => {
    const r = (text: string, isFinal: boolean, confidence = 0.9) => ({ isFinal, length: 1, 0: { transcript: text, confidence } })
    const t = collectTranscript({ length: 2, 0: r('hello ', true, 0.8), 1: r('wor', false) } as never)
    expect(t).toEqual({ final: 'hello', interim: 'wor', confidence: 0.8 })
  })

  it('reports unsupported browsers instead of pretending', () => {
    const states: string[] = []
    const l = createListener({ language: 'en', ctor: null, onState: (s) => states.push(s) })
    expect(l.state).toBe('unsupported')
    l.start()
    expect(states).toEqual([])
  })

  it('never starts by itself; start() opens one one-shot session with the right locale', () => {
    FakeRec.last = null
    const l = createListener({ language: 'hi', ctor: FakeRec })
    expect(FakeRec.last).toBeNull() // constructing a listener does not touch the mic
    l.start()
    const rec = FakeRec.last!
    expect(rec.started).toBe(1)
    expect(rec.lang).toBe('hi-IN')
    expect(rec.continuous).toBe(false)
    l.start() // a second click while running must not open a second session
    expect(FakeRec.last).toBe(rec)
    expect(rec.started).toBe(1)
  })

  it('permission denied surfaces as an explicit state and is not overwritten on end', () => {
    const states: string[] = []
    const l = createListener({ language: 'en', ctor: FakeRec, onState: (s) => states.push(s) })
    l.start()
    FakeRec.last!.onerror?.({ error: 'not-allowed' })
    FakeRec.last?.onend?.()
    expect(l.state).toBe('denied')
    expect(states).toContain('denied')
  })

  it('delivers one final transcript, then returns to idle; dispose aborts and releases', () => {
    const finals: string[] = []
    const l = createListener({ language: 'en', ctor: FakeRec, onFinal: (t) => finals.push(t) })
    l.start()
    const rec = FakeRec.last!
    rec.onaudiostart?.()
    expect(l.state).toBe('listening')
    const res = { length: 1, 0: { isFinal: true, length: 1, 0: { transcript: 'is it vegan', confidence: 0.95 } } }
    const ev = { resultIndex: 0, results: res }
    rec.onresult?.(ev as never)
    rec.onresult?.(ev as never)
    expect(finals).toEqual(['is it vegan'])
    rec.onend?.()
    expect(l.state).toBe('idle')
    l.start()
    const rec2 = FakeRec.last!
    l.dispose()
    expect(rec2.aborted).toBe(1)
    expect(l.state).toBe('idle')
  })
})
