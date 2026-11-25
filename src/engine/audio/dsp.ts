/**
 * Pure DSP maths for the Possessed sound engine. No DOM, no Web Audio types at runtime —
 * everything here is unit/property-testable in Node (CLAUDE.md §15, brief §4).
 *
 * All sound in the app is generated from these primitives (oscillators, noise, envelopes,
 * impulse responses). There are NO sample files: nothing to license, nothing to download.
 */

export type Rand = () => number

export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v)
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t
export const semitoneRatio = (semitones: number): number => 2 ** (semitones / 12)
export const dbToGain = (db: number): number => 10 ** (db / 20)
export const gainToDb = (gain: number): number => 20 * Math.log10(Math.max(gain, 1e-9))

/** exponentialRampToValueAtTime cannot target 0 (RangeError) — every envelope floors here (-80 dB). */
export const MIN_GAIN = 1e-4

/** Deterministic PRNG so tests (and the lab's offline meter) are reproducible. */
export function mulberry32(seed: number): Rand {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export const randRange = (rand: Rand, lo: number, hi: number): number => lo + (hi - lo) * rand()
export const pick = <T>(rand: Rand, items: readonly T[]): T => items[Math.min(items.length - 1, Math.floor(rand() * items.length))]

// ---------------------------------------------------------------------------------------------
// User-facing parameters
// ---------------------------------------------------------------------------------------------

export const DEFAULT_INTENSITY = 0.8
export const MIN_PITCH = 0.25
export const MAX_PITCH = 4

/**
 * Intensity 0..1 -> linear gain. 1 = 0 dB (the loudest a sound is designed to be), 0 = -18 dB.
 * A dB curve keeps quiet intensities audible and loud ones from clipping.
 */
export const intensityGain = (intensity: number): number => dbToGain(-18 * (1 - clamp(intensity, 0, 1)))

/** Pitch is a frequency ratio (1 = as designed). Clamped so a bad caller can never produce ultrasound. */
export const clampPitch = (pitch: number): number => (Number.isFinite(pitch) ? clamp(pitch, MIN_PITCH, MAX_PITCH) : 1)

export const clampPan = (pan: number): number => (Number.isFinite(pan) ? clamp(pan, -1, 1) : 0)

// ---------------------------------------------------------------------------------------------
// Envelopes — expressed as breakpoints so they can be both scheduled on an AudioParam and
// evaluated in tests (the property tests check the *same* curve the audio graph receives).
// ---------------------------------------------------------------------------------------------

export type RampKind = 'set' | 'lin' | 'exp'
export interface Breakpoint {
  t: number
  v: number
  /** how the value ARRIVES at this point: 'set' = step, 'lin'/'exp' = ramp from the previous point */
  kind: RampKind
}

export interface PercSpec {
  peak: number
  /** seconds to reach peak (linear) */
  attack: number
  /** total length in seconds (attack + decay) */
  dur: number
  floor?: number
  /** decay shape; exponential sounds natural, linear is for gates/swells */
  curve?: 'exp' | 'lin'
}

/** Percussive envelope: floor -> (linear) peak -> (exponential) floor. */
export function percEnvelope(spec: PercSpec, t0 = 0): Breakpoint[] {
  const floor = Math.max(spec.floor ?? MIN_GAIN, MIN_GAIN)
  const peak = Math.max(spec.peak, floor)
  const dur = Math.max(spec.dur, 0.002)
  const attack = clamp(spec.attack, 0.0005, dur * 0.95)
  return [
    { t: t0, v: floor, kind: 'set' },
    { t: t0 + attack, v: peak, kind: 'lin' },
    { t: t0 + dur, v: floor, kind: spec.curve === 'lin' ? 'lin' : 'exp' },
  ]
}

export interface AdsrSpec {
  peak: number
  attack: number
  decay: number
  /** 0..1 fraction of peak */
  sustain: number
  /** seconds spent at the sustain level */
  hold: number
  release: number
  floor?: number
}

/** ADSR with a fixed hold time (used by the loops and sustained tones). */
export function adsrEnvelope(spec: AdsrSpec, t0 = 0): Breakpoint[] {
  const floor = Math.max(spec.floor ?? MIN_GAIN, MIN_GAIN)
  const peak = Math.max(spec.peak, floor)
  const sustain = Math.max(peak * clamp(spec.sustain, 0, 1), floor)
  const a = Math.max(spec.attack, 0.0005)
  const d = Math.max(spec.decay, 0.0005)
  const h = Math.max(spec.hold, 0)
  const r = Math.max(spec.release, 0.001)
  return [
    { t: t0, v: floor, kind: 'set' },
    { t: t0 + a, v: peak, kind: 'lin' },
    { t: t0 + a + d, v: sustain, kind: 'exp' },
    { t: t0 + a + d + h, v: sustain, kind: 'lin' },
    { t: t0 + a + d + h + r, v: floor, kind: 'exp' },
  ]
}

/** Evaluates breakpoints exactly like the Web Audio spec evaluates the ramps they are turned into. */
export function evalEnvelope(points: readonly Breakpoint[], t: number): number {
  if (points.length === 0) return 0
  if (t <= points[0].t) return points[0].v
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]
    const b = points[i]
    if (t < b.t) {
      if (b.kind === 'set') return a.v
      const f = (t - a.t) / (b.t - a.t)
      return b.kind === 'lin' ? lerp(a.v, b.v, f) : a.v * (b.v / a.v) ** f
    }
  }
  return points[points.length - 1].v
}

export interface RampTarget {
  setValueAtTime(value: number, time: number): unknown
  linearRampToValueAtTime(value: number, time: number): unknown
  exponentialRampToValueAtTime(value: number, time: number): unknown
}

/** Schedules breakpoints onto an AudioParam (or a test double). */
export function applyBreakpoints(param: RampTarget, points: readonly Breakpoint[]): void {
  for (const p of points) {
    if (p.kind === 'set') param.setValueAtTime(p.v, p.t)
    else if (p.kind === 'lin') param.linearRampToValueAtTime(p.v, p.t)
    else param.exponentialRampToValueAtTime(p.v, p.t)
  }
}

// ---------------------------------------------------------------------------------------------
// Noise
// ---------------------------------------------------------------------------------------------

export type NoiseKind = 'white' | 'pink' | 'brown'
/** Every noise buffer is normalised to this RMS so gains are comparable across kinds. */
export const NOISE_RMS = 0.3

function rawNoise(kind: NoiseKind, length: number, rand: Rand): Float32Array {
  const out = new Float32Array(length)
  if (kind === 'white') {
    for (let i = 0; i < length; i++) out[i] = rand() * 2 - 1
  } else if (kind === 'pink') {
    // Paul Kellet's economy pink filter
    let b0 = 0,
      b1 = 0,
      b2 = 0,
      b3 = 0,
      b4 = 0,
      b5 = 0,
      b6 = 0
    for (let i = 0; i < length; i++) {
      const w = rand() * 2 - 1
      b0 = 0.99886 * b0 + w * 0.0555179
      b1 = 0.99332 * b1 + w * 0.0750759
      b2 = 0.969 * b2 + w * 0.153852
      b3 = 0.8665 * b3 + w * 0.3104856
      b4 = 0.55 * b4 + w * 0.5329522
      b5 = -0.7616 * b5 - w * 0.016898
      out[i] = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362
      b6 = w * 0.115926
    }
  } else {
    let last = 0
    for (let i = 0; i < length; i++) {
      const w = rand() * 2 - 1
      last = (last + 0.02 * w) / 1.02
      out[i] = last
    }
  }
  return out
}

function normaliseRms(data: Float32Array, targetRms: number): void {
  let sum = 0
  for (let i = 0; i < data.length; i++) sum += data[i] * data[i]
  const rms = Math.sqrt(sum / Math.max(1, data.length)) || 1
  const g = targetRms / rms
  for (let i = 0; i < data.length; i++) data[i] = clamp(data[i] * g, -1, 1)
}

/** `length` samples of noise at NOISE_RMS, bounded to [-1, 1]. */
export function generateNoise(kind: NoiseKind, length: number, rand: Rand): Float32Array {
  const d = rawNoise(kind, length, rand)
  normaliseRms(d, NOISE_RMS)
  return d
}

/**
 * Noise that loops without a click: generates `length + fade` samples and equal-power crossfades the
 * extra tail onto the head, so the sample after the last one is the natural continuation of the generator.
 */
export function generateLoopableNoise(kind: NoiseKind, length: number, rand: Rand, fade = 2048): Float32Array {
  const f = Math.max(1, Math.min(Math.floor(fade), Math.floor(length / 4)))
  const raw = rawNoise(kind, length + f, rand)
  const out = new Float32Array(length)
  for (let i = 0; i < length; i++) out[i] = raw[i]
  for (let i = 0; i < f; i++) {
    const theta = (Math.PI / 2) * (i / f)
    out[i] = raw[length + i] * Math.cos(theta) + raw[i] * Math.sin(theta)
  }
  normaliseRms(out, NOISE_RMS)
  return out
}

// ---------------------------------------------------------------------------------------------
// Reverb impulse response (generated — no IR files)
// ---------------------------------------------------------------------------------------------

/**
 * Stereo exponentially-decaying noise with a darkening tail (one-pole low-pass whose cutoff falls over time)
 * and a short pre-delay. ConvolverNode normalises it, so only the shape matters.
 */
export function generateImpulse(
  sampleRate: number,
  seconds: number,
  rand: Rand,
  opts: { channels?: number; preDelaySec?: number; decaySec?: number } = {},
): Float32Array[] {
  const channels = opts.channels ?? 2
  const len = Math.max(1, Math.floor(sampleRate * seconds))
  const pre = Math.floor(sampleRate * (opts.preDelaySec ?? 0.012))
  const tau = (opts.decaySec ?? seconds / 4.2) * sampleRate // -60 dB at ~6.9 tau, so tail is inaudible by `seconds`
  const out: Float32Array[] = []
  for (let c = 0; c < channels; c++) {
    const d = new Float32Array(len)
    let y = 0
    for (let n = pre; n < len; n++) {
      const x = rand() * 2 - 1
      const age = (n - pre) / (len - pre)
      const alpha = lerp(0.85, 0.12, age) // darker as it decays
      y += (x - y) * alpha
      d[n] = y * Math.exp(-(n - pre) / tau)
    }
    out.push(d)
  }
  return out
}

// ---------------------------------------------------------------------------------------------
// Misc pure helpers
// ---------------------------------------------------------------------------------------------

/** Soft-clip transfer curve for WaveShaperNode. Odd-symmetric, monotone, bounded to [-1, 1]. */
export function makeDistortionCurve(drive: number, samples = 257): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(samples)
  const k = Math.max(0.01, drive)
  const norm = Math.tanh(k)
  for (let i = 0; i < samples; i++) {
    const x = (i / (samples - 1)) * 2 - 1
    curve[i] = Math.tanh(x * k) / norm
  }
  return curve
}

/** Ducking: each active duck asks for a gain reduction (0..1). The deepest one wins. */
export function duckGainFor(depths: Iterable<number>): number {
  let deepest = 0
  for (const d of depths) deepest = Math.max(deepest, clamp(d, 0, 0.95))
  return 1 - deepest
}

/** Random wait (seconds) for ambient one-shot events. Always positive and inside [min, max]. */
export function nextGapSeconds(minSec: number, maxSec: number, rand: Rand): number {
  const lo = Math.max(0.05, Math.min(minSec, maxSec))
  const hi = Math.max(lo, maxSec)
  return lo + (hi - lo) * rand()
}
