/**
 * SilentEngine - muted / no-audio fallback. NOT a "no-op": it produces a viseme timeline paced at a
 * realistic speaking rate so the mouth still moves with the captions (docs/06 §5.8 "no unrelated fallback audio").
 */
import type { VoiceConfig } from '@shared/schemas'
import type { VisemeTimeline, VoiceEngine } from '../contracts'
import { BaseVoiceHandle, type VoiceHandle } from './handle'
import { effectiveVoice, resolveMidnight, type MidnightShift, type PrepareOptions } from './midnight'
import { buildTimeline, estimateDurationMs } from './visemes'

export interface SilentOptions {
  now?: () => number
}

class SilentHandle extends BaseVoiceHandle {
  readonly engineId = 'silent' as const
  readonly syncQuality = 'estimated' as const
  readonly voiceLabel = 'silent (captions only)'
  readonly estimatedDurationMs: number
  readonly durationMs: number
  readonly timeline: VisemeTimeline

  private t0 = -1
  private pausedElapsed = 0
  private timer: ReturnType<typeof setTimeout> | null = null
  private resolveRun: (() => void) | null = null
  private run: Promise<void> | null = null

  constructor(
    text: string,
    config: VoiceConfig,
    midnight: MidnightShift | null,
    private readonly now: () => number,
  ) {
    super(text)
    const { rate } = effectiveVoice(config, midnight)
    this.estimatedDurationMs = estimateDurationMs(text, config.language, rate)
    this.durationMs = this.estimatedDurationMs
    this.timeline = buildTimeline(text, this.durationMs, config.language)
  }

  elapsedMs(): number {
    if (this._state === 'paused') return this.pausedElapsed
    return this.playing ? this.now() - this.t0 : -1
  }

  play(): Promise<void> {
    if (this.run) return this.run
    if (this.durationMs <= 0) {
      this.setState('ended')
      return (this.run = Promise.resolve())
    }
    this.t0 = this.now()
    this.setState('playing')
    this.run = new Promise<void>((resolve) => {
      this.resolveRun = resolve
      this.arm(this.durationMs)
    })
    return this.run
  }

  private arm(ms: number) {
    this.timer = setTimeout(() => this.finish('ended'), ms)
  }

  private finish(state: 'ended' | 'stopped') {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    this.setState(state)
    this.resolveRun?.()
    this.resolveRun = null
  }

  pause(): void {
    if (!this.playing) return
    this.pausedElapsed = this.now() - this.t0
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    this.setState('paused')
  }

  resume(): void {
    if (this._state !== 'paused') return
    this.t0 = this.now() - this.pausedElapsed
    this.arm(Math.max(0, this.durationMs - this.pausedElapsed))
    this.setState('playing')
  }

  stop(): void {
    if (this.playing || this._state === 'paused') this.finish('stopped')
  }

  setMuted(): void {
    /* already silent */
  }
}

export class SilentEngine implements VoiceEngine {
  readonly id = 'silent' as const
  constructor(private readonly opts: SilentOptions = {}) {}
  isAvailable(): Promise<boolean> {
    return Promise.resolve(true)
  }
  prepare(text: string, config: VoiceConfig, opts: PrepareOptions = {}): Promise<VoiceHandle> {
    const now = this.opts.now ?? (() => (typeof performance !== 'undefined' ? performance.now() : Date.now()))
    return Promise.resolve(new SilentHandle(text, config, resolveMidnight(opts), now))
  }
}
