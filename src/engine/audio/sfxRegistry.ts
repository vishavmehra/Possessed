/**
 * Typed registry of every procedural sound effect. Each entry is a *builder*: given a Rig (context + output +
 * start time + intensity/pitch + rand) it schedules a small graph of oscillators / noise / filters / envelopes.
 * No samples, no network, no licensing: everything is synthesised (CLAUDE.md §20 — no unlicensed music).
 *
 * Contract (enforced by sfxRegistry.test.ts):
 *  - every SfxName has exactly one definition;
 *  - one-shots end within their declared `maxDurationSec`, and that is always < 2.5 s;
 *  - builders never produce invalid automation (exponential ramps to <= 0, NaN, stop-before-start...).
 */
import { MIN_GAIN, clamp, pick, randRange, semitoneRatio } from './dsp'
import { Rig, bed, drone, lfoTo, noiseHit, smoothTo, strike, tone, type PartialSpec } from './synth'

export const SFX_NAMES = [
  'ritualHum',
  'summonWhoosh',
  'scanPing',
  'liftOff',
  'possessionGlitch',
  'poke',
  'blinkTick',
  'eyeOpen',
  'lightningCrack',
  'thunderRumble',
  'stitchTick',
  'leverClunk',
  'machinePowerUp',
  'saltSizzle',
  'dissolve',
  'cardFlip',
  'holoShimmer',
  'uiHover',
  'uiPress',
  'uiError',
  'successChime',
  'midnightBell',
  'meterThreshold',
] as const
export type SfxName = (typeof SFX_NAMES)[number]

export type SfxCategory = 'ritual' | 'creature' | 'machine' | 'storm' | 'ui' | 'meter'

/** Hard ceiling for any one-shot (brief: each < 2.5 s except loops). */
export const MAX_ONESHOT_SECONDS = 2.5

export interface LoopControls {
  /** 0..1 — live modulation (e.g. ritual circle charging up) */
  setIntensity(intensity: number): void
  /** fade out then stop all sources */
  stop(fadeSec: number): void
}

interface SfxBase {
  label: string
  category: SfxCategory
  /** one line: what it is and when to use it */
  description: string
  /** minimum ms between two plays of this sound (anti-spam) */
  minGapMs: number
  /** static level trim in dB, balancing this sound against the rest of the mix (measured in the lab; see measure.ts) */
  trimDb?: number
  /** intensity used when the caller does not pass one */
  defaultIntensity?: number
  /** low-priority sounds are dropped first when the voice pool is busy */
  priority?: 'low' | 'normal'
}
export interface OneShotDef extends SfxBase {
  kind: 'oneshot'
  /** the longest this sound may ring (seconds, source end - start), always < MAX_ONESHOT_SECONDS */
  maxDurationSec: number
  build(rig: Rig): void
}
export interface LoopDef extends SfxBase {
  kind: 'loop'
  build(rig: Rig): LoopControls
}
export type SfxDef = OneShotDef | LoopDef

/** Intensity to pass to `meterThreshold` for each Possession Meter threshold (CLAUDE.md §4.6). */
export const METER_THRESHOLD_INTENSITY = { 50: 0.5, 80: 0.8, 100: 1 } as const

/** Intensity for a Possession Meter threshold. The three documented thresholds are exact; anything else maps to threshold/100. */
export function meterThresholdIntensity(threshold: number): number {
  const known = (METER_THRESHOLD_INTENSITY as Record<number, number>)[threshold]
  return known ?? clamp(Number.isFinite(threshold) ? threshold / 100 : 0.8, 0, 1)
}

// ---------------------------------------------------------------------------------------------
// Builders
// ---------------------------------------------------------------------------------------------

export const bellPartials = (decay: number): PartialSpec[] => [
  { ratio: 0.5, gain: 0.5, dur: decay },
  { ratio: 1, gain: 1, dur: decay * 0.98 },
  { ratio: 1.2, gain: 0.6, dur: decay * 0.82 },
  { ratio: 1.5, gain: 0.5, dur: decay * 0.7 },
  { ratio: 2, gain: 0.55, dur: decay * 0.6 },
  { ratio: 2.5, gain: 0.3, dur: decay * 0.45 },
  { ratio: 3, gain: 0.25, dur: decay * 0.35 },
  { ratio: 4.2, gain: 0.15, dur: decay * 0.22 },
]

function ritualHum(rig: Rig): LoopControls {
  const { ctx, t0 } = rig
  const level = (i: number) => 0.05 + 0.3 * clamp(i, 0, 1)
  const cutoff = (i: number) => 320 + 1100 * clamp(i, 0, 1)
  const p = rig.pitch

  const master = ctx.createGain()
  master.gain.setValueAtTime(MIN_GAIN, t0)
  master.gain.linearRampToValueAtTime(level(rig.intensity), t0 + 0.9)
  master.connect(rig.out)

  const lp = ctx.createBiquadFilter()
  lp.type = 'lowpass'
  lp.Q.value = 1.2
  lp.frequency.value = cutoff(rig.intensity)
  lp.connect(master)

  drone(rig, { type: 'sine', freq: 55 * p, gain: 0.5, to: lp })
  drone(rig, { type: 'triangle', freq: 110.3 * p, gain: 0.28, to: lp })
  drone(rig, { type: 'sawtooth', freq: 164.8 * p, gain: 0.1, detune: -6, to: lp })

  // airy shimmer that blooms with intensity
  const shimmer = ctx.createGain()
  shimmer.gain.value = 0.02 + 0.05 * rig.intensity
  shimmer.connect(master)
  drone(rig, { type: 'sine', freq: 880 * p, gain: 1, to: shimmer })
  drone(rig, { type: 'sine', freq: 1318.5 * p, gain: 0.6, detune: 5, to: shimmer })
  lfoTo(rig, shimmer.gain, { rate: 4.6, depth: 0.012 })
  bed(rig, { kind: 'pink', gain: 0.05, filter: { type: 'bandpass', freq: 700 * p, q: 5 }, to: master })

  lfoTo(rig, master.gain, { rate: 0.18, depth: 0.025 })
  lfoTo(rig, lp.frequency, { rate: 0.11, depth: 160 })

  return {
    setIntensity(i) {
      const now = ctx.currentTime
      smoothTo(master.gain, now, level(i), 0.12)
      lp.frequency.setTargetAtTime(cutoff(i), now, 0.2)
      shimmer.gain.setTargetAtTime(0.02 + 0.05 * clamp(i, 0, 1), now, 0.2)
    },
    stop(fadeSec) {
      const now = ctx.currentTime
      const fade = Math.max(0.02, fadeSec)
      smoothTo(master.gain, now, 0, fade / 4)
      const end = now + fade * 1.3 + 0.05
      rig.stopOwned(end)
      rig.touch(end)
    },
  }
}

function summonWhoosh(rig: Rig): void {
  // rising wind
  noiseHit(rig, { kind: 'white', dur: 1.35, attack: 0.9, peak: 0.3, filter: { type: 'bandpass', freq: 180, freqEnd: 3200, sweep: 1.1, q: 1.4 }, send: 0.25 })
  noiseHit(rig, { kind: 'pink', dur: 1.3, attack: 0.9, peak: 0.1, filter: { type: 'highpass', freq: 400, freqEnd: 5000, sweep: 1.2 } })
  // ghostly voice-tone riding the wind
  tone(rig, { type: 'triangle', freq: 196, freqEnd: 392, glide: 1.1, dur: 1.3, attack: 0.9, peak: 0.07, vibrato: { rate: 5.2, depth: 5 }, send: 0.4 })
  // the arrival: sub drop
  tone(rig, { type: 'sine', freq: 140, freqEnd: 38, glide: 0.85, at: 0.95, dur: 0.9, attack: 0.02, peak: 0.42, fixed: true })
  noiseHit(rig, { kind: 'brown', at: 0.95, dur: 0.35, attack: 0.005, peak: 0.25, filter: { type: 'lowpass', freq: 380 } })
}

function scanPing(rig: Rig): void {
  tone(rig, { freq: 1480, freqEnd: 1420, glide: 0.4, dur: 0.5, attack: 0.003, peak: 0.2, send: 0.35 })
  tone(rig, { freq: 2960, dur: 0.22, attack: 0.002, peak: 0.045 })
  noiseHit(rig, { dur: 0.012, attack: 0.001, peak: 0.08, filter: { type: 'highpass', freq: 5000 } })
}

function liftOff(rig: Rig): void {
  tone(rig, { freq: 196, freqEnd: 784, glide: 1.3, dur: 1.45, attack: 0.25, peak: 0.2, vibrato: { rate: 5.5, depth: 6 }, send: 0.3 })
  tone(rig, { type: 'triangle', freq: 392, freqEnd: 1568, glide: 1.3, dur: 1.45, attack: 0.3, peak: 0.055 })
  noiseHit(rig, { kind: 'pink', dur: 1.5, attack: 0.5, peak: 0.15, filter: { type: 'bandpass', freq: 500, freqEnd: 4200, sweep: 1.4, q: 2.5 } })
  const sparkle = [1, 1.25, 1.5, 2, 2.5]
  sparkle.forEach((r, i) => tone(rig, { freq: 1760 * r, at: 1.0 + i * 0.1, dur: 0.35, attack: 0.002, peak: 0.055, send: 0.5 }))
}

function possessionGlitch(rig: Rig): void {
  const { rand } = rig
  const blips = 6 + Math.round(4 * rig.intensity)
  const freqs = [110, 165, 220, 330, 440, 660, 880, 1320]
  for (let i = 0; i < blips; i++) {
    tone(rig, {
      type: pick(rand, ['square', 'sawtooth'] as const),
      freq: pick(rand, freqs) * randRange(rand, 0.92, 1.08),
      at: i * 0.055 + rand() * 0.02,
      dur: 0.035 + rand() * 0.03,
      attack: 0.002,
      peak: 0.09,
      distort: 8,
      pan: randRange(rand, -0.7, 0.7),
    })
  }
  for (let i = 0; i < 5; i++) {
    noiseHit(rig, {
      at: rand() * 0.42,
      dur: 0.03 + rand() * 0.03,
      attack: 0.002,
      peak: 0.16,
      filter: { type: 'bandpass', freq: randRange(rand, 800, 6000), q: 6 },
      pan: randRange(rand, -0.8, 0.8),
    })
  }
  tone(rig, { type: 'sawtooth', freq: 70, freqEnd: 35, dur: 0.55, attack: 0.01, peak: 0.14, distort: 3, filter: { type: 'lowpass', freq: 400 }, fixed: true })
}

function poke(rig: Rig): void {
  const v = semitoneRatio(randRange(rig.rand, -3.5, 4))
  const f = 300 * v
  tone(rig, { type: 'triangle', freq: f, freqEnd: f * 1.6, glide: 0.05, dur: 0.06, attack: 0.004, peak: 0.2 })
  tone(rig, { freq: f * 1.6, freqEnd: f * 0.7, glide: 0.12, at: 0.05, dur: 0.13, attack: 0.004, peak: 0.17 })
  noiseHit(rig, { kind: 'brown', dur: 0.05, attack: 0.002, peak: 0.12, filter: { type: 'lowpass', freq: 400 } })
}

function blinkTick(rig: Rig): void {
  noiseHit(rig, { dur: 0.008, attack: 0.001, peak: 0.05, filter: { type: 'highpass', freq: 4500 } })
  tone(rig, { freq: 2400 * randRange(rig.rand, 0.9, 1.1), dur: 0.012, attack: 0.001, peak: 0.03 })
}

function eyeOpen(rig: Rig): void {
  noiseHit(rig, { kind: 'pink', dur: 0.18, attack: 0.03, peak: 0.06, filter: { type: 'bandpass', freq: 2000, freqEnd: 5000, sweep: 0.12, q: 3 } })
  tone(rig, { freq: 330, freqEnd: 660, glide: 0.25, dur: 0.35, attack: 0.01, peak: 0.1, send: 0.3 })
  tone(rig, { freq: 900, freqEnd: 1400, glide: 0.08, at: 0.12, dur: 0.08, attack: 0.004, peak: 0.05 })
}

function lightningCrack(rig: Rig): void {
  const { rand } = rig
  noiseHit(rig, { dur: 0.09, attack: 0.001, peak: 0.55, distort: 4 })
  tone(rig, { type: 'sawtooth', freq: 5200, freqEnd: 180, glide: 0.14, dur: 0.16, attack: 0.001, peak: 0.16, distort: 6, filter: { type: 'highpass', freq: 600 }, fixed: true })
  for (let i = 0; i < 9; i++) {
    noiseHit(rig, {
      at: 0.05 + i * 0.045 + rand() * 0.03,
      dur: 0.02 + rand() * 0.03,
      attack: 0.002,
      peak: 0.22 * (1 - i / 10),
      filter: { type: 'bandpass', freq: randRange(rand, 1500, 7000), q: 3 },
      pan: randRange(rand, -0.5, 0.5),
    })
  }
  noiseHit(rig, { kind: 'pink', dur: 0.8, attack: 0.003, peak: 0.28, filter: { type: 'lowpass', freq: 2500, freqEnd: 300, sweep: 0.8 }, send: 0.35 })
}

function thunderRumble(rig: Rig): void {
  noiseHit(rig, { kind: 'brown', dur: 2.3, attack: 0.35, peak: 0.9, filter: { type: 'lowpass', freq: 160, freqEnd: 70, sweep: 2.3 }, tremolo: { rate: 3.5, depth: 0.3 } })
  tone(rig, { freq: 52, freqEnd: 34, glide: 2, dur: 2.25, attack: 0.3, peak: 0.3, fixed: true })
  noiseHit(rig, { kind: 'pink', at: 0.1, dur: 1.6, attack: 0.3, peak: 0.2, filter: { type: 'bandpass', freq: 220, q: 1 } })
}

function stitchTick(rig: Rig): void {
  const v = randRange(rig.rand, 0.95, 1.15)
  noiseHit(rig, { dur: 0.03, attack: 0.001, peak: 0.2, filter: { type: 'bandpass', freq: 2800, q: 5 } })
  tone(rig, { freq: 1000 * v, freqEnd: 700 * v, dur: 0.05, attack: 0.001, peak: 0.11 })
  noiseHit(rig, { at: 0.02, dur: 0.04, attack: 0.002, peak: 0.045, filter: { type: 'highpass', freq: 5000 } })
}

function leverClunk(rig: Rig): void {
  tone(rig, { freq: 120, freqEnd: 48, glide: 0.22, dur: 0.26, attack: 0.003, peak: 0.5, fixed: true })
  noiseHit(rig, { kind: 'pink', dur: 0.08, attack: 0.002, peak: 0.34, filter: { type: 'lowpass', freq: 1400 } })
  strike(
    rig,
    340,
    [
      { ratio: 1, gain: 1, dur: 0.35 },
      { ratio: 2.68, gain: 0.6, dur: 0.28 },
      { ratio: 4.63, gain: 0.35, dur: 0.2 },
      { ratio: 6.74, gain: 0.2, dur: 0.15 },
    ],
    { peak: 0.12 },
  )
  // the latch catching
  noiseHit(rig, { at: 0.13, dur: 0.03, attack: 0.001, peak: 0.28, filter: { type: 'bandpass', freq: 2600, q: 4 } })
  tone(rig, { type: 'square', freq: 780, freqEnd: 520, at: 0.13, dur: 0.04, attack: 0.001, peak: 0.07 })
  // rattle settling
  strike(
    rig,
    560,
    [
      { ratio: 1, gain: 1, dur: 0.2 },
      { ratio: 2.14, gain: 0.5, dur: 0.14 },
    ],
    { at: 0.3, peak: 0.05 },
  )
}

function machinePowerUp(rig: Rig): void {
  const { rand } = rig
  tone(rig, { type: 'sawtooth', freq: 38, freqEnd: 165, glide: 1.9, dur: 2.3, attack: 1.8, peak: 0.26, filter: { type: 'lowpass', freq: 120, freqEnd: 2400, sweep: 1.9, q: 4 } })
  tone(rig, { freq: 180, freqEnd: 1500, glide: 1.9, dur: 2.3, attack: 1.8, peak: 0.06, vibrato: { rate: 7, depth: 8 } })
  noiseHit(rig, { kind: 'pink', dur: 2.3, attack: 1.8, peak: 0.11, filter: { type: 'bandpass', freq: 300, freqEnd: 1800, sweep: 1.9, q: 1.5 } })
  for (let i = 0; i < 6; i++) {
    noiseHit(rig, { at: randRange(rand, 1.2, 2.0), dur: 0.015, attack: 0.001, peak: 0.12, filter: { type: 'highpass', freq: 3500 } })
  }
  // relay: ka-chunk
  noiseHit(rig, { at: 1.85, dur: 0.04, attack: 0.001, peak: 0.32, filter: { type: 'bandpass', freq: 1800, q: 3 } })
  tone(rig, { freq: 150, freqEnd: 60, at: 1.85, dur: 0.12, attack: 0.002, peak: 0.34, fixed: true })
}

function saltSizzle(rig: Rig): void {
  const { rand } = rig
  noiseHit(rig, { dur: 1.25, attack: 0.02, peak: 0.13, filter: { type: 'highpass', freq: 5500 }, tremolo: { rate: 38, depth: 0.5 }, send: 0.15 })
  for (let i = 0; i < 28; i++) {
    noiseHit(rig, {
      at: 1.1 * rand() ** 1.6,
      dur: 0.006 + rand() * 0.009,
      attack: 0.001,
      peak: randRange(rand, 0.06, 0.18),
      filter: { type: 'highpass', freq: 2500 },
      pan: randRange(rand, -0.6, 0.6),
    })
  }
}

function dissolve(rig: Rig): void {
  const { rand } = rig
  noiseHit(rig, { kind: 'pink', dur: 1.6, attack: 0.08, peak: 0.15, filter: { type: 'bandpass', freq: 4500, freqEnd: 350, sweep: 1.5, q: 5 }, send: 0.3 })
  tone(rig, { freq: 220, freqEnd: 90, glide: 1.6, dur: 1.7, attack: 0.05, peak: 0.1 })
  for (let i = 0; i < 12; i++) {
    const at = 1.2 * (i / 12) ** 0.9 + rand() * 0.03
    tone(rig, {
      freq: (4200 - 3000 * (at / 1.2)) * randRange(rand, 0.9, 1.1),
      at,
      dur: 0.18 + rand() * 0.12,
      attack: 0.002,
      peak: 0.05 * (1 - at / 1.5),
      send: 0.5,
      pan: randRange(rand, -0.7, 0.7),
    })
  }
}

function cardFlip(rig: Rig): void {
  noiseHit(rig, { kind: 'pink', dur: 0.14, attack: 0.015, peak: 0.16, filter: { type: 'bandpass', freq: 900, freqEnd: 4200, sweep: 0.1, q: 1.2 } })
  noiseHit(rig, { at: 0.13, dur: 0.03, attack: 0.001, peak: 0.22, filter: { type: 'highpass', freq: 1800 } })
  tone(rig, { freq: 180, at: 0.13, dur: 0.06, attack: 0.002, peak: 0.15, fixed: true })
  noiseHit(rig, { at: 0.2, dur: 0.04, attack: 0.002, peak: 0.05, filter: { type: 'bandpass', freq: 1500, q: 1 } })
}

function holoShimmer(rig: Rig): void {
  const parts = [2093, 2637, 3136, 3951, 4699]
  parts.forEach((f, i) =>
    tone(rig, { freq: f * (1 + i * 0.0007), at: i * 0.06, dur: 0.9 + (i % 3) * 0.1, attack: 0.15, peak: 0.035, tremolo: { rate: 9 + i * 2.3, depth: 0.5 }, send: 0.6 }),
  )
  const arp = [1568, 1976, 2349, 2637, 3136, 3951]
  arp.forEach((f, i) => tone(rig, { freq: f, at: i * 0.1, dur: 0.35, attack: 0.002, peak: 0.05, send: 0.6 }))
  noiseHit(rig, { kind: 'pink', dur: 1.1, attack: 0.3, peak: 0.03, filter: { type: 'highpass', freq: 6000 } })
}

function uiHover(rig: Rig): void {
  tone(rig, { freq: 1700, dur: 0.035, attack: 0.002, peak: 0.09 })
  tone(rig, { freq: 3400, dur: 0.02, attack: 0.001, peak: 0.03 })
}

function uiPress(rig: Rig): void {
  tone(rig, { freq: 560, freqEnd: 300, glide: 0.07, dur: 0.1, attack: 0.002, peak: 0.28 })
  noiseHit(rig, { kind: 'pink', dur: 0.03, attack: 0.001, peak: 0.18, filter: { type: 'lowpass', freq: 1800 } })
  tone(rig, { freq: 2200, dur: 0.02, attack: 0.001, peak: 0.05 })
}

function uiError(rig: Rig): void {
  const pulse = (at: number, k: number) => {
    tone(rig, { type: 'sawtooth', freq: 196 * k, freqEnd: 147 * k, dur: 0.13, at, attack: 0.005, peak: 0.17, filter: { type: 'lowpass', freq: 900 }, distort: 2 })
    tone(rig, { type: 'square', freq: 98 * k, dur: 0.13, at, attack: 0.005, peak: 0.09, filter: { type: 'lowpass', freq: 600 } })
  }
  pulse(0, 1)
  pulse(0.15, 0.89)
}

function successChime(rig: Rig): void {
  const notes = [523.25, 659.25, 783.99, 1046.5]
  notes.forEach((f, i) => {
    const at = i * 0.075
    const last = i === notes.length - 1
    tone(rig, { freq: f, at, dur: last ? 1.05 : 0.8, attack: 0.004, peak: 0.13, send: 0.5 })
    tone(rig, { freq: f * 2, at, dur: 0.5, attack: 0.003, peak: 0.035, send: 0.4 })
    tone(rig, { type: 'triangle', freq: f * 3.01, at, dur: 0.3, attack: 0.002, peak: 0.014 })
  })
}

function midnightBell(rig: Rig): void {
  strike(rig, 146.8, bellPartials(2.3), { peak: 0.22, send: 0.55, detuneCents: 4 })
  noiseHit(rig, { dur: 0.03, attack: 0.001, peak: 0.14, filter: { type: 'bandpass', freq: 1500, q: 1 } })
  noiseHit(rig, { kind: 'brown', dur: 0.12, attack: 0.002, peak: 0.2, filter: { type: 'lowpass', freq: 300 } })
}

function meterThreshold(rig: Rig): void {
  const i = clamp(rig.intensity, 0, 1)
  const thump = (at: number, k: number) =>
    tone(rig, { freq: 80, freqEnd: 42, glide: 0.12, at, dur: 0.16, attack: 0.004, peak: 0.45 * (0.6 + 0.4 * i) * k, fixed: true })
  thump(0, 1)
  thump(0.17, 0.7)
  // tritone swell: the dread
  tone(rig, { freq: 220, dur: 0.85, attack: 0.6, peak: 0.06 * (0.5 + i), vibrato: { rate: 5, depth: 3 }, send: 0.3 })
  tone(rig, { freq: 311.13, dur: 0.85, attack: 0.6, peak: 0.05 * (0.5 + i), vibrato: { rate: 5.5, depth: 3 }, send: 0.3 })
  if (i >= 0.7) {
    noiseHit(rig, { kind: 'pink', dur: 0.9, attack: 0.7, peak: 0.08 * i, filter: { type: 'bandpass', freq: 300, freqEnd: 2500, sweep: 0.85, q: 1.5 } })
  }
  if (i >= 0.95) {
    for (let k = 0; k < 4; k++) {
      tone(rig, { type: 'square', freq: pick(rig.rand, [110, 165, 330, 660]), at: 0.5 + k * 0.07, dur: 0.05, attack: 0.002, peak: 0.08, distort: 8, pan: k % 2 ? 0.5 : -0.5 })
    }
    tone(rig, { type: 'sawtooth', freq: 70, freqEnd: 35, at: 0.3, dur: 0.55, attack: 0.01, peak: 0.12, distort: 3, filter: { type: 'lowpass', freq: 400 }, fixed: true })
  }
}

// ---------------------------------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------------------------------

export const SFX_DEFS: Record<SfxName, SfxDef> = {
  ritualHum: {
    kind: 'loop',
    label: 'Ritual hum',
    category: 'ritual',
    description: 'Loop. Start when the ritual circle opens; setIntensity() as it charges; stop() on completion.',
    minGapMs: 0,
    build: ritualHum,
  },
  summonWhoosh: { kind: 'oneshot', label: 'Summon whoosh', category: 'ritual', description: 'Rising wind into a sub drop. The ritual triggers.', minGapMs: 200, maxDurationSec: 2.0, build: summonWhoosh },
  scanPing: { kind: 'oneshot', label: 'Scan ping', category: 'ritual', description: 'Sonar ping per recognised feature. Vary pitch per detection.', minGapMs: 90, maxDurationSec: 0.6, trimDb: 3, priority: 'low', build: scanPing },
  liftOff: { kind: 'oneshot', label: 'Lift-off', category: 'ritual', description: 'Segmented object rises out of the photo.', minGapMs: 300, maxDurationSec: 1.95, trimDb: 3, build: liftOff },
  possessionGlitch: { kind: 'oneshot', label: 'Possession glitch', category: 'creature', description: 'Digital stutter when a soul takes hold (and on Possession Meter 100).', minGapMs: 150, maxDurationSec: 0.65, trimDb: 7, build: possessionGlitch },
  poke: { kind: 'oneshot', label: 'Poke', category: 'creature', description: 'Squishy boop when a creature is prodded. Pitch varies each time.', minGapMs: 70, maxDurationSec: 0.25, trimDb: 4, defaultIntensity: 0.7, priority: 'low', build: poke },
  blinkTick: { kind: 'oneshot', label: 'Blink tick', category: 'creature', description: 'Barely-there tick on blink. Use sparingly (it is meant to be felt, not heard).', minGapMs: 250, maxDurationSec: 0.05, defaultIntensity: 0.5, priority: 'low', build: blinkTick },
  eyeOpen: { kind: 'oneshot', label: 'Eye open', category: 'creature', description: 'Soft wet bloom when the eyes open at the end of possession.', minGapMs: 300, maxDurationSec: 0.5, trimDb: 4, build: eyeOpen },
  lightningCrack: { kind: 'oneshot', label: 'Lightning crack', category: 'storm', description: 'Crack + crackle. Fusion lightning strike.', minGapMs: 150, maxDurationSec: 1.0, build: lightningCrack },
  thunderRumble: { kind: 'oneshot', label: 'Thunder rumble', category: 'storm', description: 'Low roll after a strike. Layer ~0.1 s after lightningCrack.', minGapMs: 400, maxDurationSec: 2.45, build: thunderRumble },
  stitchTick: { kind: 'oneshot', label: 'Stitch tick', category: 'machine', description: 'One thread pull per seam stitch. Rate-limited; vary pitch along the seam.', minGapMs: 28, maxDurationSec: 0.1, trimDb: 3, defaultIntensity: 0.65, priority: 'low', build: stitchTick },
  leverClunk: { kind: 'oneshot', label: 'Lever clunk', category: 'machine', description: 'The operating-table lever being thrown.', minGapMs: 250, maxDurationSec: 0.6, build: leverClunk },
  machinePowerUp: { kind: 'oneshot', label: 'Machine power-up', category: 'machine', description: 'Rising whine into a relay. Hands off to the "operating" ambience.', minGapMs: 500, maxDurationSec: 2.4, build: machinePowerUp },
  saltSizzle: { kind: 'oneshot', label: 'Salt sizzle', category: 'ritual', description: 'Exorcism salt circle being drawn.', minGapMs: 200, maxDurationSec: 1.3, trimDb: 4, build: saltSizzle },
  dissolve: { kind: 'oneshot', label: 'Dissolve', category: 'ritual', description: 'Particle dissolution (exorcise, object lift-off residue).', minGapMs: 300, maxDurationSec: 1.75, trimDb: 4, build: dissolve },
  cardFlip: { kind: 'oneshot', label: 'Card flip', category: 'ui', description: 'Personality / calling card flip or select.', minGapMs: 120, maxDurationSec: 0.3, trimDb: 3, build: cardFlip },
  holoShimmer: { kind: 'oneshot', label: 'Holo shimmer', category: 'ui', description: 'Holographic foil catching the light (rare card, tilt peak).', minGapMs: 400, maxDurationSec: 1.35, trimDb: 6, defaultIntensity: 0.6, build: holoShimmer },
  uiHover: { kind: 'oneshot', label: 'UI hover', category: 'ui', description: 'Hover / focus tick. Keep rare; gated to 45 ms.', minGapMs: 45, maxDurationSec: 0.06, trimDb: 2, defaultIntensity: 0.5, priority: 'low', build: uiHover },
  uiPress: { kind: 'oneshot', label: 'UI press', category: 'ui', description: 'Button press: a sticker slapped on a table.', minGapMs: 30, maxDurationSec: 0.15, trimDb: 3, defaultIntensity: 0.7, build: uiPress },
  uiError: { kind: 'oneshot', label: 'UI error', category: 'ui', description: 'Two descending buzzes. Always paired with visible error text.', minGapMs: 200, maxDurationSec: 0.4, trimDb: 3, build: uiError },
  successChime: { kind: 'oneshot', label: 'Success chime', category: 'ui', description: 'Four-note rising chime. Ritual step complete.', minGapMs: 250, maxDurationSec: 1.4, trimDb: 3, build: successChime },
  midnightBell: { kind: 'oneshot', label: 'Midnight bell', category: 'ritual', description: 'Deep bell toll. Midnight Mode switches on.', minGapMs: 600, maxDurationSec: 2.4, build: midnightBell },
  meterThreshold: { kind: 'oneshot', label: 'Meter threshold', category: 'meter', description: 'Possession Meter crosses 50 / 80 / 100. Use METER_THRESHOLD_INTENSITY.', minGapMs: 300, maxDurationSec: 1.0, build: meterThreshold },
}
