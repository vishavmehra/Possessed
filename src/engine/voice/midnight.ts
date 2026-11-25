/**
 * Midnight Mode voice treatment (CLAUDE.md §4.7: "Deeper voice. Reverb."). Pure parameter helpers +
 * a generated impulse response (no audio asset needed, so nothing to license).
 */
import type { VoiceConfig } from '@shared/schemas'

export interface MidnightShift {
  /** multiplier on pitch (Web Speech pitch / Kokoro playback pitch) */
  pitchMul: number
  /** multiplier on speaking rate */
  rateMul: number
  /** reverb amount 0..1 (Kokoro only: Web Speech cannot be post-processed) */
  reverb: number
}

export interface PrepareOptions {
  /** Midnight / cursed voice: deeper, slower, reverberant (Kokoro). */
  midnight?: boolean
  /** per-personality override of the Midnight treatment (PersonalityPreset.cursed.voiceShift) */
  midnightShift?: Partial<MidnightShift>
  /** Muted sessions never reach an audible engine; kept here for engines used directly. */
  muted?: boolean
}

/** Default Midnight treatment when a personality does not supply its own. */
export const MIDNIGHT = {
  pitchMul: 0.74,
  rateMul: 0.92,
  reverb: 0.5,
  reverbSeconds: 1.8,
} as const

export const resolveMidnight = (opts: PrepareOptions): MidnightShift | null =>
  opts.midnight
    ? {
        pitchMul: clamp(opts.midnightShift?.pitchMul ?? MIDNIGHT.pitchMul, 0.4, 1.2),
        rateMul: clamp(opts.midnightShift?.rateMul ?? MIDNIGHT.rateMul, 0.5, 1.3),
        reverb: clamp(opts.midnightShift?.reverb ?? MIDNIGHT.reverb, 0, 1),
      }
    : null

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/** Effective rate/pitch after the Midnight treatment, kept inside VoiceConfig's own bounds (0.5..2). */
export const effectiveVoice = (config: Pick<VoiceConfig, 'rate' | 'pitch'>, shift: MidnightShift | null) => ({
  rate: clamp(config.rate * (shift ? shift.rateMul : 1), 0.5, 2),
  pitch: clamp(config.pitch * (shift ? shift.pitchMul : 1), 0.1, 2),
})

/** Small deterministic PRNG (mulberry32) so the impulse - and therefore tests - are reproducible. */
const rng = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

/**
 * Stereo exponentially-decaying noise: a cheap, convincing "empty crypt" reverb tail.
 * Returns one Float32Array per channel; the Web Audio layer copies them into an AudioBuffer.
 */
export const generateImpulseResponse = (sampleRate: number, seconds: number = MIDNIGHT.reverbSeconds, seed = 0xc0ffee): Float32Array[] => {
  const length = Math.max(1, Math.floor(sampleRate * seconds))
  const out: Float32Array[] = []
  for (let ch = 0; ch < 2; ch++) {
    const r = rng(seed + ch * 7919)
    const data = new Float32Array(length)
    let lp = 0
    for (let i = 0; i < length; i++) {
      const decay = Math.pow(1 - i / length, 3.2) // smooth fade to exactly 0
      const noise = r() * 2 - 1
      lp += (noise - lp) * 0.55 // gentle low-pass: dark, hollow tail
      data[i] = lp * decay
    }
    out.push(data)
  }
  return out
}
