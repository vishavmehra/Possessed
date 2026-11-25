/**
 * Offline (render-to-buffer) helpers for the Kokoro HD voice. Used by `KokoroEngine.renderToBuffer` so a line can be
 * recorded into an AudioBuffer for the reel export instead of being played. Pure parts are DOM-free and unit-tested.
 *
 * Honest timing: the clip's total length and each sentence's speech window are MEASURED from the generated PCM
 * (audioAlign.ts). Inside one sentence, words are spread by the same syllable weights the mouth uses. That is
 * audio-aligned per sentence, NOT forced phoneme or word alignment (kokoro-js exposes no word timestamps).
 *
 * Pitch: live playback changes pitch with `playbackRate` (which also changes tempo). The offline path bakes the same
 * effect by resampling, so a recorded line sounds and lasts exactly like the line the user heard in Possess.
 */
import type { VisemeTimeline } from '../contracts'
import type { AssembledChunk } from './audioAlign'
import { MIN_SEGMENT_MS, type SpeechPlan } from './visemes'
import { VoiceUnavailableError } from './handle'

/** One spoken word of the rendered line, times in ms from the start of the buffer. */
export interface RenderedWord {
  /** index into planText(text).words */
  index: number
  text: string
  /** char offsets into the rendered text, [start, end) */
  start: number
  end: number
  startMs: number
  endMs: number
}

export interface RenderedSpeech {
  engineId: 'kokoro'
  /** mono AudioBuffer holding the whole line (pitch and Midnight treatment baked in) */
  buffer: AudioBuffer
  /** === buffer.duration * 1000 */
  durationMs: number
  sampleRate: number
  /** the exact text that was rendered */
  text: string
  /** ordered, non-overlapping, all inside [0, durationMs] */
  words: RenderedWord[]
  /** how `words` were derived (see file header); never claim word-level alignment */
  wordTiming: 'audio-sentence-aligned'
  /** audio-aligned viseme timeline over [0, durationMs] (same model as live Kokoro playback) */
  visemes: VisemeTimeline
  voiceId: string
  voiceLabel: string
  /** 'skipped' = Midnight reverb wanted but OfflineAudioContext is missing; the line is recorded dry */
  reverb: 'none' | 'applied' | 'skipped'
}

/** Minimal factory so tests can supply a fake AudioBuffer. */
export type CreateMonoBuffer = (samples: Float32Array, sampleRate: number) => AudioBuffer

export const defaultCreateMonoBuffer: CreateMonoBuffer = (samples, sampleRate) => {
  const Ctor = (globalThis as { AudioBuffer?: typeof AudioBuffer }).AudioBuffer
  if (!Ctor) throw new VoiceUnavailableError('Web Audio buffers are not supported in this browser', 'kokoro')
  const buf = new Ctor({ numberOfChannels: 1, length: Math.max(1, samples.length), sampleRate })
  buf.copyToChannel(new Float32Array(samples), 0)
  return buf
}

/**
 * Linear-interpolation resample equivalent to playing `samples` at `playbackRate` (pitch and tempo both scale).
 * Output length = round(n / rate). rate 1 returns a copy.
 */
export const resampleForPlaybackRate = (samples: Float32Array, rate: number): Float32Array => {
  if (!(rate > 0) || !Number.isFinite(rate)) throw new RangeError(`invalid playback rate ${rate}`)
  if (rate === 1) return new Float32Array(samples)
  const n = samples.length
  const outLen = Math.max(n > 0 ? 1 : 0, Math.round(n / rate))
  const out = new Float32Array(outLen)
  for (let i = 0; i < outLen; i++) {
    const pos = i * rate
    const a = Math.floor(pos)
    if (a >= n - 1) {
      out[i] = (samples[n - 1] as number) ?? 0
      continue
    }
    const frac = pos - a
    const x = samples[a] as number
    const y = samples[a + 1] as number
    out[i] = x + (y - x) * frac
  }
  return out
}

/**
 * Word times from the measured sentence windows. Mirrors buildChunkedTimeline: each chunk's words are spread over
 * [onset, offset] by nominal phoneme weight (the trailing pause of the last word is real silence, so it is dropped).
 * Chunks whose window is too short for a viseme get zero-length words at the window start.
 * Result is ordered and non-overlapping, every word inside [0, totalMs]. Times are in the SAME (pre-resample) clock
 * as `chunks`; scale them with the playback rate afterwards.
 */
export const wordTimesFromChunks = (plan: SpeechPlan, chunks: readonly AssembledChunk[], totalMs: number): RenderedWord[] => {
  const out: RenderedWord[] = []
  if (!(totalMs > 0)) return out
  let cursor = 0
  for (const c of chunks) {
    const startMs = Math.min(Math.max(c.onsetMs, cursor), totalMs)
    const endMs = Math.min(Math.max(c.offsetMs, startMs), totalMs)
    const words = plan.words.filter((w) => w.start >= c.start && w.start < c.end)
    const weights = words.map((w, i) => w.units.reduce((s, u) => s + u.ms, 0) + (i === words.length - 1 ? 0 : w.pauseMs))
    const total = weights.reduce((s, x) => s + x, 0)
    const usable = endMs - startMs >= MIN_SEGMENT_MS && total > 0
    let cum = 0
    let prev = startMs
    words.forEach((w, i) => {
      cum += weights[i] as number
      const end = !usable ? startMs : i === words.length - 1 ? endMs : Math.min(endMs, startMs + (cum / total) * (endMs - startMs))
      out.push({ index: w.index, text: w.text, start: w.start, end: w.end, startMs: prev, endMs: Math.max(prev, end) })
      prev = Math.max(prev, end)
    })
    cursor = Math.max(cursor, endMs)
  }
  // words outside every chunk (should not happen; chunks cover all speakable text) are pinned to the end, zero-length
  const seen = new Set(out.map((w) => w.index))
  for (const w of plan.words) {
    if (!seen.has(w.index)) out.push({ index: w.index, text: w.text, start: w.start, end: w.end, startMs: cursor, endMs: cursor })
  }
  return out.sort((a, b) => a.index - b.index)
}

/** Scale word times by k (k = 1 / playbackRate) and clamp to [0, durationMs]. Keeps order and non-overlap. */
export const scaleWords = (words: readonly RenderedWord[], k: number, durationMs: number): RenderedWord[] => {
  let prev = 0
  return words.map((w) => {
    const startMs = Math.min(durationMs, Math.max(prev, w.startMs * k))
    const endMs = Math.min(durationMs, Math.max(startMs, w.endMs * k))
    prev = endMs
    return { ...w, startMs, endMs }
  })
}

/** Extra recorded tail for the Midnight reverb, so the echo is not cut at the last word. */
export const REVERB_TAIL_MS = 600

/**
 * Bake the Midnight reverb with an OfflineAudioContext (same impulse + dry/wet mix as live playback).
 * Returns null when OfflineAudioContext is unavailable: the caller records the line dry and says so.
 */
export const renderReverb = async (
  samples: Float32Array,
  sampleRate: number,
  reverb: number,
  impulse: Float32Array[],
  offline?: (channels: number, length: number, sampleRate: number) => OfflineAudioContext,
): Promise<Float32Array | null> => {
  const make =
    offline ??
    ((typeof OfflineAudioContext !== 'undefined'
      ? (ch: number, len: number, sr: number) => new OfflineAudioContext(ch, len, sr)
      : undefined) as ((ch: number, len: number, sr: number) => OfflineAudioContext) | undefined)
  if (!make) return null
  const tail = Math.round((REVERB_TAIL_MS / 1000) * sampleRate)
  const ctx = make(1, samples.length + tail, sampleRate)
  const src = ctx.createBufferSource()
  const dryBuf = ctx.createBuffer(1, Math.max(1, samples.length), sampleRate)
  dryBuf.copyToChannel(new Float32Array(samples), 0)
  src.buffer = dryBuf
  const conv = ctx.createConvolver()
  const irLen = (impulse[0] as Float32Array).length
  const ir = ctx.createBuffer(2, irLen, sampleRate)
  ir.copyToChannel(new Float32Array(impulse[0] as Float32Array), 0)
  ir.copyToChannel(new Float32Array((impulse[1] ?? impulse[0]) as Float32Array), 1)
  conv.buffer = ir
  const wetAmount = Math.min(1, Math.max(0, reverb)) * 0.6
  const dry = ctx.createGain()
  dry.gain.value = 1 - wetAmount * 0.5
  const wet = ctx.createGain()
  wet.gain.value = wetAmount
  src.connect(dry).connect(ctx.destination)
  src.connect(conv).connect(wet).connect(ctx.destination)
  src.start(0)
  const rendered = await ctx.startRendering()
  return new Float32Array(rendered.getChannelData(0))
}

/** AbortError compatible with fetch-style cancellation, without depending on DOMException in Node. */
export const abortError = (): Error => {
  const e = new Error('Voice recording was cancelled')
  e.name = 'AbortError'
  return e
}

export const throwIfAborted = (signal?: AbortSignal): void => {
  if (signal?.aborted) throw abortError()
}

/** Resolve with `p` unless `signal` aborts first (the worker keeps generating; its result is discarded). */
export const raceAbort = <T>(p: Promise<T>, signal?: AbortSignal): Promise<T> => {
  if (!signal) return p
  throwIfAborted(signal)
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(abortError())
    signal.addEventListener('abort', onAbort, { once: true })
    p.then(
      (v) => {
        signal.removeEventListener('abort', onAbort)
        if (signal.aborted) reject(abortError())
        else resolve(v)
      },
      (e: unknown) => {
        signal.removeEventListener('abort', onAbort)
        reject(e instanceof Error ? e : new Error(String(e)))
      },
    )
  })
}
