/**
 * KokoroEngine - opt-in "HD voice". kokoro-js (Kokoro-82M ONNX) runs in a Web Worker (src/workers/kokoro.worker.ts),
 * WebGPU -> WASM. It is dynamically loaded by the worker only after the user enables HD voice (hdVoice.ts).
 *
 * Sync (honest description): the real PCM gives us the EXACT total duration, per-sentence spans and measured
 * speech onset/offset; visemes come from the text and are laid into those measured windows; mouth opening is
 * driven by the audio's RMS envelope and closes when the audio is silent. It is audio-aligned per sentence,
 * not phoneme-aligned (kokoro-js does not expose phoneme durations).
 *
 * Midnight: playbackRate pitch-down (tempo compensated through Kokoro's `speed`) + a generated-impulse
 * ConvolverNode reverb. English only: kokoro-js 1.2.1 cannot phonemise Hindi or Hinglish, those use the browser voice (Web Speech).
 */
import type { Language, VoiceConfig } from '@shared/schemas'
import type { VisemeTimeline, VoiceEngine } from '../contracts'
import { assembleChunks, buildChunkedTimeline, computeEnvelope, sampleHybrid, splitIntoChunks, type AssembledClip, type Envelope } from './audioAlign'
import { BaseVoiceHandle, VoiceUnavailableError, type VoiceHandle } from './handle'
import { getKokoroClient, kokoroSupported, type KokoroClientLike } from './kokoroClient'
import { useHdVoice } from './hdVoice'
import { defaultKokoroVoice, isKokoroVoice } from './kokoroVoices'
import { MIDNIGHT, clamp, effectiveVoice, generateImpulseResponse, resolveMidnight, type MidnightShift, type PrepareOptions } from './midnight'
import type { KokoroDevice } from './kokoroProtocol'
import { planText, type SpeechPlan } from './visemes'
import {
  defaultCreateMonoBuffer,
  raceAbort,
  renderReverb,
  resampleForPlaybackRate,
  scaleWords,
  throwIfAborted,
  wordTimesFromChunks,
  type CreateMonoBuffer,
  type RenderedSpeech,
} from './offlineRender'
import { normaliseGender } from './voices'
import type { SpeechSample } from '../contracts'

export interface KokoroPrepareOptions extends PrepareOptions {
  /** Kokoro voice id from the personality preset (e.g. 'af_bella'); validated against kokoroVoices.ts */
  kokoroVoice?: string
  preferGender?: string
}

export interface RenderToBufferOptions extends KokoroPrepareOptions {
  signal?: AbortSignal
  /** test seam: build the output AudioBuffer (default: new AudioBuffer) */
  createBuffer?: CreateMonoBuffer
  /** test seam: OfflineAudioContext factory for the Midnight reverb */
  offlineContext?: (channels: number, length: number, sampleRate: number) => OfflineAudioContext
}

export interface KokoroEngineOptions {
  client?: KokoroClientLike
  /** override for tests / alternate audio hosts */
  audioContext?: () => AudioContext
  hd?: () => { optedIn: boolean; mode: KokoroDevice }
}

let sharedCtx: AudioContext | null = null
/** One AudioContext for the whole app (browsers cap them). Created on first use, after a user gesture. */
export const getSharedAudioContext = (): AudioContext => {
  if (!sharedCtx || sharedCtx.state === 'closed') {
    const Ctor = (globalThis as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }).AudioContext ??
      (globalThis as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctor) throw new VoiceUnavailableError('Web Audio is not supported', 'kokoro')
    sharedCtx = new Ctor()
  }
  return sharedCtx
}

const scaleEnvelope = (e: Envelope, k: number): Envelope => ({
  hopMs: e.hopMs * k,
  values: e.values,
  totalMs: e.totalMs * k,
  onsetMs: e.onsetMs * k,
  offsetMs: e.offsetMs * k,
})

const scaleClip = (clip: AssembledClip, k: number): AssembledClip => ({
  ...clip,
  totalMs: clip.totalMs * k,
  chunks: clip.chunks.map((c) => ({ ...c, startMs: c.startMs * k, endMs: c.endMs * k, onsetMs: c.onsetMs * k, offsetMs: c.offsetMs * k })),
})

class KokoroHandle extends BaseVoiceHandle {
  readonly engineId = 'kokoro' as const
  readonly syncQuality = 'audio-aligned' as const
  readonly voiceLabel: string
  readonly durationMs: number
  readonly estimatedDurationMs: number
  readonly timeline: VisemeTimeline
  private readonly envelope: Envelope

  /** AudioContext time at which effective position 0 would have started (shifts on resume) */
  private t0 = 0
  /** effective-time position (ms) frozen by pause() */
  private pausedAt = 0
  private ctx: AudioContext | null = null
  private buffer: AudioBuffer | null = null
  private nodes: AudioNode[] = []
  private src: AudioBufferSourceNode | null = null
  private master: GainNode | null = null
  private muted: boolean
  private run: Promise<void> | null = null
  private endResolve: (() => void) | null = null

  constructor(
    text: string,
    plan: SpeechPlan,
    private readonly clip: AssembledClip,
    voiceId: string,
    device: KokoroDevice | null,
    private readonly fx: { playbackRate: number; midnight: MidnightShift | null },
    muted: boolean,
    private readonly getCtx: () => AudioContext,
  ) {
    super(text)
    this.muted = muted
    const k = 1 / fx.playbackRate
    const eff = scaleClip(clip, k)
    this.durationMs = eff.totalMs
    this.estimatedDurationMs = eff.totalMs
    this.timeline = buildChunkedTimeline(plan, eff.chunks, eff.totalMs)
    this.envelope = scaleEnvelope(computeEnvelope(clip.samples, clip.sampleRate), k)
    this.voiceLabel = `Kokoro ${voiceId}${device ? ` · ${device}` : ''}${fx.midnight ? ' · midnight' : ''}`
  }

  /** Mouth timing from the shared audio clock, minus the output latency so the lips match what is HEARD. */
  elapsedMs(): number {
    if (this._state === 'paused') return this.pausedAt
    if (!this.playing || !this.ctx) return -1
    const latency = (this.ctx.outputLatency || this.ctx.baseLatency || 0) * 1000
    return (this.ctx.currentTime - this.t0) * 1000 - latency
  }

  override sample(elapsedMs: number): SpeechSample {
    return sampleHybrid(this.timeline, this.envelope, elapsedMs)
  }

  play(): Promise<void> {
    if (this.run) return this.run
    this.run = this.start().catch((err) => {
      this.setState('error')
      throw err instanceof Error ? err : new Error(String(err))
    })
    this.run.catch(() => undefined)
    return this.run
  }

  private async start(): Promise<void> {
    this.setState('generating')
    const ctx = this.getCtx()
    this.ctx = ctx
    if (ctx.state === 'suspended') await ctx.resume()
    const { samples, sampleRate } = this.clip
    const buffer = ctx.createBuffer(1, samples.length, sampleRate)
    buffer.copyToChannel(new Float32Array(samples), 0)
    this.buffer = buffer

    const ended = new Promise<void>((resolve) => {
      this.endResolve = resolve
    })
    this.connect(0)
    this.setState('playing')
    await ended
    this.teardown()
    if (this._state === 'playing') this.setState('ended')
  }

  /** Build the graph and start the source at `offsetMs` of EFFECTIVE (post-playbackRate) time. */
  private connect(offsetMs: number): void {
    const ctx = this.ctx as AudioContext
    const src = ctx.createBufferSource()
    src.buffer = this.buffer
    src.playbackRate.value = this.fx.playbackRate
    const master = ctx.createGain()
    master.gain.value = this.muted ? 0 : 1
    master.connect(ctx.destination)
    this.nodes.push(master)
    const midnight = this.fx.midnight
    if (midnight) {
      const conv = ctx.createConvolver()
      const ir = generateImpulseResponse(ctx.sampleRate, MIDNIGHT.reverbSeconds)
      const irBuf = ctx.createBuffer(2, (ir[0] as Float32Array).length, ctx.sampleRate)
      irBuf.copyToChannel(new Float32Array(ir[0] as Float32Array), 0)
      irBuf.copyToChannel(new Float32Array(ir[1] as Float32Array), 1)
      conv.buffer = irBuf
      const dry = ctx.createGain()
      const wetAmount = clamp(midnight.reverb, 0, 1) * 0.6
      dry.gain.value = 1 - wetAmount * 0.5
      const wet = ctx.createGain()
      wet.gain.value = wetAmount
      src.connect(dry).connect(master)
      src.connect(conv).connect(wet).connect(master)
      this.nodes.push(conv, dry, wet)
    } else {
      src.connect(master)
    }
    this.src = src
    this.master = master
    src.onended = () => this.endResolve?.()
    this.t0 = ctx.currentTime - offsetMs / 1000
    // buffer offset is in source seconds: effective ms * playbackRate
    src.start(0, (offsetMs / 1000) * this.fx.playbackRate)
  }

  pause(): void {
    if (this._state !== 'playing' || !this.ctx) return
    this.pausedAt = Math.min(this.durationMs, Math.max(0, (this.ctx.currentTime - this.t0) * 1000))
    if (this.src) this.src.onended = null // a manual stop must not read as "finished"
    try {
      this.src?.stop()
    } catch {
      /* already stopped */
    }
    this.teardown()
    this.setState('paused')
  }

  resume(): void {
    if (this._state !== 'paused' || !this.ctx) return
    if (this.ctx.state === 'suspended') void this.ctx.resume()
    this.connect(this.pausedAt)
    this.setState('playing')
  }

  private teardown() {
    for (const n of [this.src, ...this.nodes]) {
      try {
        n?.disconnect()
      } catch {
        /* already disconnected */
      }
    }
    this.nodes = []
    this.src = null
    this.master = null
  }

  stop(): void {
    if (this._state !== 'playing' && this._state !== 'paused') return
    this.setState('stopped')
    try {
      this.src?.stop()
    } catch {
      /* not started */
    }
    this.endResolve?.()
  }

  setMuted(muted: boolean): void {
    this.muted = muted
    if (this.master) this.master.gain.value = muted ? 0 : 1
  }

  override dispose(): void {
    super.dispose()
    this.teardown()
  }
}

/** Deterministic cache key over everything that changes the generated audio (docs/07 §11.6). */
export const kokoroCacheKey = (text: string, voiceId: string, speed: number): string => `${voiceId}|${speed.toFixed(3)}|${text}`

const CLIP_CACHE_MAX = 8

export class KokoroEngine implements VoiceEngine {
  readonly id = 'kokoro' as const
  private readonly clientOverride: KokoroClientLike | undefined
  private readonly getCtx: () => AudioContext
  private readonly hd: () => { optedIn: boolean; mode: KokoroDevice }
  private readonly clips = new Map<string, { clip: AssembledClip; device: KokoroDevice | null }>()

  constructor(opts: KokoroEngineOptions = {}) {
    this.clientOverride = opts.client
    this.getCtx = opts.audioContext ?? getSharedAudioContext
    this.hd = opts.hd ?? (() => useHdVoice.getState())
  }

  supportsLanguage(l: Language): boolean {
    // kokoro-js 1.2.1 phonemises American/British English only: Hindi AND romanised Hinglish go to the browser voice
    return l === 'en'
  }

  /** True only when the user opted in AND the browser can run it. Never triggers a download. */
  async isAvailable(): Promise<boolean> {
    return this.hd().optedIn && (this.clientOverride !== undefined || kokoroSupported())
  }

  /** Validate, pick the voice, and fetch (or reuse) the generated clip. Shared by live playback and offline render. */
  private async resolveClip(text: string, config: VoiceConfig, opts: KokoroPrepareOptions, signal?: AbortSignal) {
    const hd = this.hd()
    if (!hd.optedIn) throw new VoiceUnavailableError('HD voice is not enabled (the Kokoro model has not been downloaded)', 'kokoro')
    if (!this.supportsLanguage(config.language)) {
      throw new VoiceUnavailableError('Kokoro (kokoro-js 1.2.1) is English-only; Hindi and Hinglish use the browser voice', 'kokoro')
    }
    const chunks = splitIntoChunks(text)
    if (chunks.length === 0) throw new VoiceUnavailableError('nothing to speak', 'kokoro')

    const gender = normaliseGender(opts.preferGender)
    const voiceId = isKokoroVoice(opts.kokoroVoice)
      ? opts.kokoroVoice
      : isKokoroVoice(config.engineVoice)
        ? config.engineVoice
        : defaultKokoroVoice(gender === 'any' ? 'any' : gender)

    const midnight = resolveMidnight(opts)
    const eff = effectiveVoice(config, midnight)
    const playbackRate = clamp(eff.pitch, 0.6, 1.6)
    const speed = clamp(eff.rate / playbackRate, 0.5, 2)

    const key = kokoroCacheKey(text, voiceId, speed)
    let entry = this.clips.get(key)
    if (entry) {
      this.clips.delete(key) // refresh LRU position
    } else {
      const client = this.clientOverride ?? getKokoroClient()
      if (!this.clientOverride) useHdVoice.getState()._attach(client)
      const loaded = await raceAbort(client.ensureLoaded(hd.mode), signal)
      const gen = await raceAbort(client.generate(chunks.map((c) => c.text), voiceId, speed), signal)
      if (gen.chunks.length !== chunks.length) throw new VoiceUnavailableError('Kokoro returned an unexpected number of audio chunks', 'kokoro')
      entry = {
        clip: assembleChunks(
          chunks.map((c, i) => ({ ...c, samples: gen.chunks[i] as Float32Array })),
          gen.sampleRate,
        ),
        device: loaded.device,
      }
    }
    this.clips.set(key, entry)
    while (this.clips.size > CLIP_CACHE_MAX) this.clips.delete(this.clips.keys().next().value as string)
    return { entry, voiceId, playbackRate, midnight, plan: planText(text, 'en') }
  }

  async prepare(text: string, config: VoiceConfig, opts: KokoroPrepareOptions = {}): Promise<VoiceHandle> {
    const { entry, voiceId, playbackRate, midnight, plan } = await this.resolveClip(text, config, opts)
    return new KokoroHandle(text, plan, entry.clip, voiceId, entry.device, { playbackRate, midnight }, opts.muted === true, this.getCtx)
  }

  /**
   * Record the line into an AudioBuffer WITHOUT playing it (reel export). Same voice, pitch, speed, cache entry and
   * Midnight treatment as `prepare`, so the file sounds like the preview. Mute does not apply: it governs playback.
   * Rejects with VoiceUnavailableError (HD voice off, non-English, no Web Audio) or an AbortError.
   */
  async renderToBuffer(text: string, config: VoiceConfig, opts: RenderToBufferOptions = {}): Promise<RenderedSpeech> {
    throwIfAborted(opts.signal)
    const { entry, voiceId, playbackRate, midnight, plan } = await this.resolveClip(text, config, opts, opts.signal)
    throwIfAborted(opts.signal)
    const { clip } = entry
    let samples = resampleForPlaybackRate(clip.samples, playbackRate)
    const k = 1 / playbackRate
    let reverb: RenderedSpeech['reverb'] = 'none'
    if (midnight && midnight.reverb > 0) {
      const wet = await renderReverb(samples, clip.sampleRate, midnight.reverb, generateImpulseResponse(clip.sampleRate, MIDNIGHT.reverbSeconds), opts.offlineContext)
      throwIfAborted(opts.signal)
      if (wet) {
        samples = wet
        reverb = 'applied'
      } else reverb = 'skipped'
    }
    const buffer = (opts.createBuffer ?? defaultCreateMonoBuffer)(samples, clip.sampleRate)
    const durationMs = buffer.duration * 1000
    const speechMs = clip.totalMs * k
    const eff = scaleClip(clip, k)
    const words = scaleWords(wordTimesFromChunks(plan, clip.chunks, clip.totalMs), k, durationMs)
    const visemes = buildChunkedTimeline(plan, eff.chunks, Math.min(speechMs, durationMs))
    const tailMs = durationMs - Math.min(speechMs, durationMs)
    const last = visemes[visemes.length - 1]
    if (last && tailMs > 0) {
      // reverb tail: the mouth rests while the echo rings out
      if (last.viseme === 'rest') last.endMs = durationMs
      else visemes.push({ viseme: 'rest', startMs: last.endMs, endMs: durationMs, wordIndex: -1 })
    }
    return {
      engineId: 'kokoro',
      buffer,
      durationMs,
      sampleRate: clip.sampleRate,
      text,
      words,
      wordTiming: 'audio-sentence-aligned',
      visemes,
      voiceId,
      voiceLabel: `Kokoro ${voiceId}${entry.device ? ` · ${entry.device}` : ''}${midnight ? ' · midnight' : ''}`,
      reverb,
    }
  }
}

let sharedEngine: KokoroEngine | null = null
/** App-wide engine so live playback (createSpeech) and reel recording share one clip cache. */
export const getSharedKokoroEngine = (): KokoroEngine => (sharedEngine ??= new KokoroEngine())