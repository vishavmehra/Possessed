/**
 * WebSpeechEngine - `speechSynthesis`. Zero download, works offline with local OS voices.
 *
 * Sync: text-derived viseme timeline, paced by a per-voice calibrated speaking-rate model, RE-TIMED LIVE from
 * `boundary` word events when the voice emits them (local voices on Chrome/Edge/Safari generally do; Chrome's
 * network "Google ..." voices do not). `syncQuality` says which of the two you are looking at.
 * `durationMs` is null until the utterance ends (then it is the measured duration).
 */
import type { VoiceConfig } from '@shared/schemas'
import type { VisemeTimeline, VoiceEngine } from '../contracts'
import { BaseVoiceHandle, VoiceUnavailableError, type SyncQuality, type VoiceHandle } from './handle'
import { getPace, paceKey, recordPace } from './calibration'
import { effectiveVoice, resolveMidnight, type MidnightShift, type PrepareOptions } from './midnight'
import { fitScale, layoutTimeline, planText, wordIndexAtChar, type SpeechPlan } from './visemes'
import { getVoicesAsync, normaliseGender, pickVoice, type GenderPref, type VoiceLike } from './voices'

/* Minimal structural types so the engine can be exercised with fakes in node tests. */
export interface UtteranceLike {
  text: string
  lang: string
  rate: number
  pitch: number
  volume: number
  voice: unknown
  onstart: ((e?: unknown) => void) | null
  onend: ((e?: unknown) => void) | null
  onerror: ((e: { error?: string }) => void) | null
  onboundary: ((e: { name?: string; charIndex: number }) => void) | null
}
export interface SynthLike {
  speaking: boolean
  pending: boolean
  speak(u: UtteranceLike): void
  cancel(): void
  pause?(): void
  resume?(): void
  getVoices(): VoiceLike[]
  addEventListener?: (t: 'voiceschanged', cb: () => void) => void
  removeEventListener?: (t: 'voiceschanged', cb: () => void) => void
}

export interface WebSpeechOptions {
  synth?: SynthLike | null
  makeUtterance?: (text: string) => UtteranceLike
  now?: () => number
  /** how long to wait for audio to actually start before declaring the engine blocked */
  startTimeoutMs?: number
  voicesTimeoutMs?: number
}

const defaultSynth = (): SynthLike | null =>
  typeof window !== 'undefined' && 'speechSynthesis' in window ? (window.speechSynthesis as unknown as SynthLike) : null
const defaultMake = (text: string): UtteranceLike => new SpeechSynthesisUtterance(text) as unknown as UtteranceLike
const defaultNow = () => (typeof performance !== 'undefined' ? performance.now() : Date.now())

export interface WebSpeechPrepareOptions extends PrepareOptions {
  preferGender?: GenderPref | string
  /** explicit voiceURI chosen in a voice picker */
  voiceURI?: string
}

class WebSpeechHandle extends BaseVoiceHandle {
  readonly engineId = 'webspeech' as const
  readonly estimatedDurationMs: number
  readonly voiceLabel: string

  private readonly plan: SpeechPlan
  private readonly anchors = new Map<number, number>()
  private tl: VisemeTimeline
  private dur: number | null = null
  private t0: number | null = null
  private lastWord = -1
  private muted: boolean
  private silentTail = false
  private pausedAt: number | null = null
  private tailRemaining = 0
  private timers: ReturnType<typeof setTimeout>[] = []
  private run: Promise<void> | null = null
  private settle: { resolve: () => void; reject: (e: Error) => void } | null = null
  private readonly paceId: string
  private readonly rate: number
  private readonly pitchEff: number
  private readonly pace: number

  constructor(
    text: string,
    config: VoiceConfig,
    private readonly voice: VoiceLike,
    opts: { midnight: MidnightShift | null; muted: boolean },
    private readonly deps: Required<Pick<WebSpeechOptions, 'synth' | 'makeUtterance' | 'now' | 'startTimeoutMs'>> & { synth: SynthLike },
  ) {
    super(text)
    this.muted = opts.muted
    const eff = effectiveVoice(config, opts.midnight)
    this.rate = eff.rate
    this.pitchEff = eff.pitch
    this.plan = planText(text, config.language)
    this.paceId = paceKey(voice.voiceURI, voice.lang)
    this.pace = getPace(this.paceId)
    this.estimatedDurationMs = Math.round((this.plan.nominalMs * this.pace) / this.rate)
    this.voiceLabel = `${voice.name} (${voice.lang})`
    this.tl = layoutTimeline(this.plan, { totalMs: this.estimatedDurationMs || null, scale: this.pace / this.rate })
  }

  get durationMs(): number | null {
    return this.dur
  }
  get timeline(): VisemeTimeline | null {
    return this.tl
  }
  get syncQuality(): SyncQuality {
    return this.anchors.size >= 2 ? 'boundary-anchored' : 'estimated'
  }
  /** number of word-boundary events received (0 => voice does not emit them) */
  get boundaryCount(): number {
    return this.anchors.size
  }

  elapsedMs(): number {
    if (this.t0 === null) return -1
    if (this._state === 'paused') return (this.pausedAt ?? this.deps.now()) - this.t0
    return this._state === 'playing' ? this.deps.now() - this.t0 : -1
  }

  /** speaking time still ahead on the current timeline */
  private remainingMs(): number {
    return Math.max(0, (this.tl[this.tl.length - 1]?.endMs ?? this.estimatedDurationMs) - Math.max(0, this.elapsedMs()))
  }

  private startTail(remaining: number) {
    this.timers.push(setTimeout(() => this.finish('ended'), remaining))
  }

  private retime() {
    const scale = fitScale(this.plan, this.anchors, this.pace / this.rate)
    this.tl = layoutTimeline(this.plan, { anchors: this.anchors, totalMs: null, scale })
  }

  private clearTimers() {
    for (const t of this.timers) clearTimeout(t)
    this.timers = []
  }

  private finish(state: 'ended' | 'stopped') {
    if (this._state === 'ended' || this._state === 'stopped' || this._state === 'error') return
    this.clearTimers()
    if (this.t0 !== null) {
      const measured = Math.max(1, (this.pausedAt ?? this.deps.now()) - this.t0)
      this.dur = measured
      if (state === 'ended' && !this.silentTail) {
        // remember how this voice actually paces (matters for voices with no boundary events),
        // then fix the timeline to the measured duration
        if (this.plan.nominalMs > 0) recordPace(this.paceId, (measured * this.rate) / this.plan.nominalMs)
        this.tl = layoutTimeline(this.plan, { anchors: this.anchors, totalMs: measured })
      }
    }
    this.setState(state)
    this.settle?.resolve()
    this.settle = null
  }

  private fail(message: string) {
    if (this._state === 'ended' || this._state === 'stopped' || this._state === 'error') return
    this.clearTimers()
    this.setState('error')
    this.settle?.reject(new VoiceUnavailableError(message, 'webspeech'))
    this.settle = null
  }

  play(): Promise<void> {
    if (this.run) return this.run
    const { synth, makeUtterance, now, startTimeoutMs } = this.deps
    this.setState('generating')
    this.run = new Promise<void>((resolve, reject) => {
      this.settle = { resolve, reject }
      const u = makeUtterance(this.text)
      u.voice = this.voice
      u.lang = this.voice.lang
      u.rate = this.rate
      u.pitch = this.pitchEff
      u.volume = this.muted ? 0 : 1
      u.onstart = () => {
        if (this.t0 !== null) return
        this.t0 = now()
        this.setState('playing')
      }
      u.onboundary = (e) => {
        if (this.t0 === null || this.silentTail || this._state === 'paused') return
        if (e.name !== undefined && e.name !== 'word') return
        const idx = wordIndexAtChar(this.plan, e.charIndex)
        if (idx < 0 || idx <= this.lastWord) return
        this.lastWord = idx
        this.anchors.set(idx, now() - this.t0)
        this.retime()
      }
      u.onend = () => {
        if (this.silentTail) return // the silent-tail timer ends the run
        this.finish('ended')
      }
      u.onerror = (e) => {
        const code = e?.error
        if (code === 'interrupted' || code === 'canceled') {
          if (!this.silentTail) this.finish('stopped')
          return
        }
        this.fail(`speechSynthesis error: ${code ?? 'unknown'}`)
      }
      try {
        if (synth.speaking || synth.pending) synth.cancel()
        synth.speak(u)
      } catch (err) {
        this.fail(err instanceof Error ? err.message : 'speechSynthesis threw')
        return
      }
      // Autoplay policy / no usable audio device: speech never starts. Do not hang the UI.
      this.timers.push(
        setTimeout(() => {
          if (this.t0 === null) {
            this.fail('speech did not start (blocked by the browser or no audio output)')
            try {
              synth.cancel() // after fail(): the resulting 'canceled' event must not turn this into a clean stop
            } catch {
              /* ignore */
            }
          }
        }, startTimeoutMs),
      )
    })
    // an unhandled rejection must not crash callers that only read state
    this.run.catch(() => undefined)
    return this.run
  }

  stop(): void {
    if (this._state === 'generating' || this._state === 'playing' || this._state === 'paused') {
      try {
        this.deps.synth.cancel()
      } catch {
        /* ignore */
      }
      this.finish('stopped')
    }
  }

  /** Freezes audio AND the mouth clock. (Some platforms, e.g. Android Chrome, implement pause() as cancel.) */
  pause(): void {
    if (this._state !== 'playing') return
    this.pausedAt = this.deps.now()
    if (this.silentTail) {
      this.clearTimers()
      this.tailRemaining = this.remainingMs()
    } else {
      try {
        this.deps.synth.pause?.()
      } catch {
        /* ignore */
      }
    }
    this.setState('paused')
  }

  resume(): void {
    if (this._state !== 'paused') return
    const now = this.deps.now()
    this.t0 = (this.t0 ?? now) + (now - (this.pausedAt ?? now))
    this.pausedAt = null
    if (this.silentTail) this.startTail(this.tailRemaining)
    else {
      try {
        this.deps.synth.resume?.()
      } catch {
        /* ignore */
      }
    }
    this.setState('playing')
  }

  setMuted(muted: boolean): void {
    this.muted = muted
    if (!muted || this.silentTail || (this._state !== 'playing' && this._state !== 'paused')) return
    // Web Speech volume cannot change mid-utterance: cancel the audio and let the mouth/captions run out.
    this.silentTail = true
    try {
      this.deps.synth.cancel()
    } catch {
      /* ignore */
    }
    if (this._state === 'paused') this.tailRemaining = this.remainingMs()
    else this.startTail(this.remainingMs())
  }
}

export class WebSpeechEngine implements VoiceEngine {
  readonly id = 'webspeech' as const
  private readonly synth: SynthLike | null
  private readonly makeUtterance: (text: string) => UtteranceLike
  private readonly now: () => number
  private readonly startTimeoutMs: number
  private readonly voicesTimeoutMs: number

  constructor(opts: WebSpeechOptions = {}) {
    this.synth = opts.synth === undefined ? defaultSynth() : opts.synth
    this.makeUtterance = opts.makeUtterance ?? defaultMake
    this.now = opts.now ?? defaultNow
    this.startTimeoutMs = opts.startTimeoutMs ?? 6000
    this.voicesTimeoutMs = opts.voicesTimeoutMs ?? 1500
  }

  async isAvailable(): Promise<boolean> {
    if (!this.synth) return false
    if (this.makeUtterance === defaultMake && typeof SpeechSynthesisUtterance === 'undefined') return false
    return true
  }

  /** All voices the browser offers (after `voiceschanged`), for a voice picker. */
  async listVoices(): Promise<VoiceLike[]> {
    return this.synth ? getVoicesAsync(this.synth, this.voicesTimeoutMs) : []
  }

  async prepare(text: string, config: VoiceConfig, opts: WebSpeechPrepareOptions = {}): Promise<VoiceHandle> {
    const synth = this.synth
    if (!synth) throw new VoiceUnavailableError('speechSynthesis is not supported in this browser', 'webspeech')
    const voices = await getVoicesAsync(synth, this.voicesTimeoutMs)
    const voice = pickVoice(voices, {
      language: config.language,
      preferGender: normaliseGender(opts.preferGender),
      preferredVoiceURI: opts.voiceURI ?? config.engineVoice,
    })
    if (!voice) {
      throw new VoiceUnavailableError(
        config.language === 'hi'
          ? 'no Hindi (hi-IN) voice is installed in this browser/OS'
          : 'no matching speech voice is installed in this browser/OS',
        'webspeech',
      )
    }
    return new WebSpeechHandle(
      text,
      config,
      voice,
      { midnight: resolveMidnight(opts), muted: opts.muted === true },
      { synth, makeUtterance: this.makeUtterance, now: this.now, startTimeoutMs: this.startTimeoutMs },
    )
  }
}
