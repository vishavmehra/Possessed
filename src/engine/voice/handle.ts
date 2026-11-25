/**
 * Shared base for every playing utterance. Implements the contracts.ts `SpeechHandle` and adds what
 * the UI needs to be HONEST about audio state and sync quality (docs/06 §5.8 voice states).
 */
import type { SpeechHandle, SpeechSample, VisemeTimeline } from '../contracts'
import { sampleTimeline } from './visemes'

/** docs/06 §5.8 / docs/07 §11.5. `ended` = Completed, `stopped` = Cancelled. */
export type VoiceState = 'idle' | 'generating' | 'ready' | 'playing' | 'paused' | 'ended' | 'stopped' | 'error'

/**
 * How trustworthy the mouth timing is. UI must show this; never call `estimated` "lip-sync":
 *  - estimated          text-derived visemes paced by a speaking-rate model (no timing feedback from the audio)
 *  - boundary-anchored  text-derived visemes re-timed live from the voice's word-boundary events
 *  - audio-aligned      text-derived visemes laid into the measured speech windows of the real audio,
 *                       mouth opening driven by the audio's RMS envelope (Kokoro)
 */
export type SyncQuality = 'estimated' | 'boundary-anchored' | 'audio-aligned'

export type EngineId = 'webspeech' | 'kokoro' | 'silent'

export interface VoiceHandle extends SpeechHandle {
  readonly engineId: EngineId
  readonly state: VoiceState
  readonly syncQuality: SyncQuality
  /** speaking time estimated from the text/pace model (always known; for progress bars) */
  readonly estimatedDurationMs: number
  /** human label of the concrete voice, e.g. "Microsoft Zira (en-US)" or "Kokoro af_bella" */
  readonly voiceLabel: string
  /** why a fallback engine was used, if one was */
  note?: string
  /** ms since audible start on the engine's own clock (frozen while paused); -1 when not playing */
  elapsedMs(): number
  /** `sample(elapsedMs())` - rest when nothing is playing, so the creature never keeps talking */
  sampleNow(): SpeechSample
  onStateChange(cb: (s: VoiceState) => void): () => void
  /** Freeze audio AND the mouth clock. The creature is not speaking while paused (sampleNow() = rest). */
  pause(): void
  /** Continue exactly where `pause()` stopped. */
  resume(): void
  /** Best-effort live mute: audio goes silent, mouth + captions continue. */
  setMuted(muted: boolean): void
  dispose(): void
}

const REST: SpeechSample = { viseme: 'rest', mouthOpen: 0, wordIndex: -1 }

export abstract class BaseVoiceHandle implements VoiceHandle {
  abstract readonly engineId: EngineId
  abstract readonly syncQuality: SyncQuality
  abstract readonly voiceLabel: string
  abstract readonly estimatedDurationMs: number
  abstract readonly durationMs: number | null
  abstract readonly timeline: VisemeTimeline | null
  abstract elapsedMs(): number
  abstract play(): Promise<void>
  abstract stop(): void
  abstract pause(): void
  abstract resume(): void
  abstract setMuted(muted: boolean): void
  note?: string

  protected _state: VoiceState
  private readonly listeners = new Set<(s: VoiceState) => void>()

  constructor(
    readonly text: string,
    initial: VoiceState = 'ready',
  ) {
    this._state = initial
  }

  get state(): VoiceState {
    return this._state
  }
  get playing(): boolean {
    return this._state === 'playing'
  }

  protected setState(next: VoiceState): void {
    if (next === this._state) return
    this._state = next
    for (const cb of [...this.listeners]) {
      try {
        cb(next)
      } catch {
        /* a listener must never break playback */
      }
    }
  }

  onStateChange(cb: (s: VoiceState) => void): () => void {
    this.listeners.add(cb)
    return () => this.listeners.delete(cb)
  }

  sample(elapsedMs: number): SpeechSample {
    const tl = this.timeline
    return tl ? sampleTimeline(tl, elapsedMs) : REST
  }

  sampleNow(): SpeechSample {
    if (!this.playing) return REST
    return this.sample(this.elapsedMs())
  }

  dispose(): void {
    this.stop()
    this.listeners.clear()
  }
}

export class VoiceUnavailableError extends Error {
  constructor(
    message: string,
    readonly engine: EngineId,
  ) {
    super(message)
    this.name = 'VoiceUnavailableError'
  }
}
