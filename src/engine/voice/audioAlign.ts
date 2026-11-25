/**
 * Audio-derived timing for TTS engines that hand us real PCM (Kokoro). Pure + DOM-free.
 *
 *  1. splitIntoChunks   sentence/clause chunks (also keeps every chunk under the model's token limit)
 *  2. assembleChunks    concatenate chunk audio with natural gaps, remembering each chunk's span
 *  3. computeEnvelope   RMS envelope (0..1) + speech onset/offset measured from the waveform
 *  4. buildChunkedTimeline  lay each chunk's words into the chunk's MEASURED speech window
 *  5. sampleHybrid      viseme from the timeline, gated and scaled by the live RMS envelope (docs/07 §13.4 "C hybrid")
 *
 * What this is NOT: forced phoneme alignment. Inside one chunk, words are spread by syllable weight.
 * What it IS: exact total/chunk timing, silence trimmed, mouth closes when the audio is silent.
 */
import type { SpeechSample, VisemeKey, VisemeTimeline } from '../contracts'
import {
  MIN_SEGMENT_MS,
  VISEME_OPENNESS,
  finalizeTimeline,
  layoutTimeline,
  sampleTimeline,
  segmentAt,
  type SpeechPlan,
} from './visemes'

/* ───────────────────────── 1. chunking ───────────────────────── */

export interface TextChunk {
  text: string
  /** char offsets in the source text, [start, end) */
  start: number
  end: number
}

const SENTENCE_END = /[.!?…।॥]/
const HAS_CONTENT = /[\p{L}\p{N}]/u

/** Sentence-first splitting, then clause/space splitting for anything longer than maxChars. Offsets stay exact. */
export const splitIntoChunks = (text: string, maxChars = 220): TextChunk[] => {
  const ranges: [number, number][] = []
  let start = 0
  const n = text.length
  for (let i = 0; i < n; i++) {
    const ch = text[i] as string
    const endsSentence = SENTENCE_END.test(ch) && (i + 1 >= n || /[\s"')\]]/.test(text[i + 1] as string))
    if (endsSentence || ch === '\n') {
      // swallow a run of terminators / closing quotes
      let j = i + 1
      while (j < n && (SENTENCE_END.test(text[j] as string) || /["')\]]/.test(text[j] as string))) j++
      ranges.push([start, j])
      start = j
      i = j - 1
    }
  }
  if (start < n) ranges.push([start, n])

  const out: TextChunk[] = []
  const push = (a: number, b: number) => {
    let s = a
    let e = b
    while (s < e && /\s/.test(text[s] as string)) s++
    while (e > s && /\s/.test(text[e - 1] as string)) e--
    if (e > s && HAS_CONTENT.test(text.slice(s, e))) out.push({ text: text.slice(s, e), start: s, end: e })
  }
  for (const [a, b] of ranges) {
    let s = a
    while (b - s > maxChars) {
      const window = text.slice(s, s + maxChars)
      let cut = Math.max(window.lastIndexOf(','), window.lastIndexOf(';'), window.lastIndexOf(':'))
      if (cut < maxChars * 0.4) cut = window.lastIndexOf(' ')
      if (cut <= 0) cut = maxChars - 1
      push(s, s + cut + 1)
      s = s + cut + 1
    }
    push(s, b)
  }
  return out
}

/* ───────────────────────── 2. assembly ───────────────────────── */

/** Silence inserted after a chunk, from its trailing punctuation. */
export const chunkGapMs = (chunkText: string): number => {
  const t = chunkText.trimEnd()
  if (/[.!?…।॥]["')\]]*$/.test(t)) return 170
  if (/[,;:—–]$/.test(t)) return 90
  return 60
}

export interface ClipChunk extends TextChunk {
  samples: Float32Array
}
export interface AssembledChunk extends TextChunk {
  startMs: number
  endMs: number
  onsetMs: number
  offsetMs: number
}
export interface AssembledClip {
  samples: Float32Array
  sampleRate: number
  totalMs: number
  chunks: AssembledChunk[]
}

export const assembleChunks = (chunks: readonly ClipChunk[], sampleRate: number): AssembledClip => {
  const gaps = chunks.map((c, i) => (i === chunks.length - 1 ? 0 : Math.round((chunkGapMs(c.text) * sampleRate) / 1000)))
  const total = chunks.reduce((s, c, i) => s + c.samples.length + (gaps[i] as number), 0)
  const samples = new Float32Array(total)
  const out: AssembledChunk[] = []
  let at = 0
  chunks.forEach((c, i) => {
    samples.set(c.samples, at)
    const startMs = (at / sampleRate) * 1000
    const endMs = ((at + c.samples.length) / sampleRate) * 1000
    const env = computeEnvelope(c.samples, sampleRate)
    out.push({
      text: c.text,
      start: c.start,
      end: c.end,
      startMs,
      endMs,
      onsetMs: startMs + env.onsetMs,
      offsetMs: startMs + env.offsetMs,
    })
    at += c.samples.length + (gaps[i] as number)
  })
  return { samples, sampleRate, totalMs: (total / sampleRate) * 1000, chunks: out }
}

/* ───────────────────────── 3. envelope ───────────────────────── */

export interface Envelope {
  hopMs: number
  /** smoothed, normalised 0..1 loudness, one value per hop */
  values: Float32Array
  totalMs: number
  /** first / last moment above the silence threshold, ms from clip start (0 / totalMs when the clip is silent) */
  onsetMs: number
  offsetMs: number
}

export const computeEnvelope = (samples: ArrayLike<number>, sampleRate: number, hopMs = 20): Envelope => {
  const hop = Math.max(1, Math.round((sampleRate * hopMs) / 1000))
  const frames = Math.ceil(samples.length / hop)
  const totalMs = (samples.length / sampleRate) * 1000
  const rms = new Float32Array(frames)
  for (let f = 0; f < frames; f++) {
    const a = f * hop
    const b = Math.min(samples.length, a + hop)
    let sum = 0
    for (let i = a; i < b; i++) {
      const v = samples[i] as number
      sum += v * v
    }
    rms[f] = Math.sqrt(sum / Math.max(1, b - a))
  }
  // robust reference level: 95th percentile of non-trivial frames
  const sorted = Array.from(rms).sort((x, y) => x - y)
  const ref = sorted.length ? (sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] as number) : 0
  const values = new Float32Array(frames)
  if (ref <= 1e-5) return { hopMs, values, totalMs, onsetMs: 0, offsetMs: totalMs }
  const thr = Math.max(0.06 * ref, 1e-4)
  let first = -1
  let last = -1
  for (let f = 0; f < frames; f++) {
    if ((rms[f] as number) >= thr) {
      if (first < 0) first = f
      last = f
    }
  }
  // attack/release smoothing so the mouth does not flicker
  let s = 0
  for (let f = 0; f < frames; f++) {
    const x = Math.min(1, (rms[f] as number) / ref)
    s += (x - s) * (x > s ? 0.7 : 0.35)
    values[f] = s
  }
  if (first < 0) return { hopMs, values, totalMs, onsetMs: 0, offsetMs: totalMs }
  return {
    hopMs,
    values,
    totalMs,
    onsetMs: Math.max(0, first * hopMs - hopMs / 2),
    offsetMs: Math.min(totalMs, (last + 1) * hopMs + hopMs / 2),
  }
}

export const envelopeAt = (env: Envelope, tMs: number): number => {
  const n = env.values.length
  if (n === 0 || tMs < 0 || tMs >= env.totalMs) return 0
  const pos = tMs / env.hopMs - 0.5
  const i = Math.floor(pos)
  const frac = pos - i
  const a = env.values[Math.min(n - 1, Math.max(0, i))] as number
  const b = env.values[Math.min(n - 1, Math.max(0, i + 1))] as number
  return a + (b - a) * frac
}

/* ───────────────────────── 4. timeline ───────────────────────── */

/**
 * One layout per chunk inside that chunk's measured speech window, silence (rest) elsewhere.
 * The trailing punctuation pause of each chunk is dropped from the plan: it already exists as real silence.
 */
export const buildChunkedTimeline = (plan: SpeechPlan, chunks: readonly AssembledChunk[], totalMs: number): VisemeTimeline => {
  if (!(totalMs > 0)) return []
  const keys: VisemeKey[] = []
  let cursor = 0
  for (const c of chunks) {
    const startMs = Math.min(Math.max(c.onsetMs, cursor), totalMs)
    const endMs = Math.min(Math.max(c.offsetMs, startMs), totalMs)
    if (startMs > cursor) keys.push({ viseme: 'rest', startMs: cursor, endMs: startMs, wordIndex: -1 })
    const words = plan.words.filter((w) => w.start >= c.start && w.start < c.end)
    const sub: SpeechPlan = {
      ...plan,
      leadPauseMs: 0,
      words: words.map((w, i) => (i === words.length - 1 ? { ...w, pauseMs: 0 } : w)),
    }
    if (endMs - startMs >= MIN_SEGMENT_MS && words.length > 0) {
      for (const k of layoutTimeline(sub, { totalMs: endMs - startMs })) keys.push({ ...k, startMs: k.startMs + startMs, endMs: k.endMs + startMs })
    } else if (endMs > startMs) {
      keys.push({ viseme: 'rest', startMs, endMs, wordIndex: -1 })
    }
    cursor = Math.max(cursor, endMs)
  }
  if (cursor < totalMs) keys.push({ viseme: 'rest', startMs: cursor, endMs: totalMs, wordIndex: -1 })
  return finalizeTimeline(keys)
}

/* ───────────────────────── 5. hybrid sampling ───────────────────────── */

/** envelope level below which the audio is silent: the mouth closes even if the text model says "open" */
export const SPEECH_GATE = 0.08

const REST: SpeechSample = { viseme: 'rest', mouthOpen: 0, wordIndex: -1 }

/** nearest non-rest segment to tMs (audio is clearly speaking but the text model thought "pause") */
const nearestSpeechIndex = (timeline: VisemeTimeline, tMs: number): number => {
  let i = segmentAt(timeline, tMs)
  if (i < 0) i = tMs < 0 ? 0 : timeline.length - 1
  for (let d = 0; d < timeline.length; d++) {
    const a = timeline[i - d]
    if (a && a.viseme !== 'rest') return i - d
    const b = timeline[i + d]
    if (b && b.viseme !== 'rest') return i + d
  }
  return -1
}

export const sampleHybrid = (timeline: VisemeTimeline, env: Envelope, tMs: number): SpeechSample => {
  if (tMs < 0 || tMs >= env.totalMs || timeline.length === 0) return REST
  const base = sampleTimeline(timeline, tMs)
  const e = envelopeAt(env, tMs)
  let viseme = base.viseme
  let wordIndex = base.wordIndex
  if (e < SPEECH_GATE) {
    if (viseme !== 'closed') viseme = 'rest'
  } else if (viseme === 'rest') {
    const idx = nearestSpeechIndex(timeline, tMs)
    const k = timeline[idx]
    if (k) {
      viseme = k.viseme
      wordIndex = k.wordIndex
    }
  }
  const open = viseme === 'rest' ? 0 : VISEME_OPENNESS[viseme] * (0.35 + 0.65 * Math.pow(Math.min(1, e), 0.7))
  return { viseme, mouthOpen: Math.min(1, Math.max(0, open)), wordIndex }
}
