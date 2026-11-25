/**
 * Procedural ambience scenes. Each scene is a set of *continuous* sources (drones, filtered noise beds,
 * slow LFOs) plus sparse random one-shot *events* (drips, creaks, relay ticks...). The ambience manager
 * (ambience.ts) starts/stops/crossfades them; this file only describes them.
 *
 * Levels are deliberately low: the ambience bus sits at 0.45 and the beds sum to roughly -20 dBFS.
 * Nothing here is musical enough to need a licence; there are no samples.
 */
import { randRange, pick } from './dsp'
import { bellPartials } from './sfxRegistry'
import { Rig, bed, drone, lfoTo, noiseHit, strike, tone } from './synth'

export const SCENE_NAMES = ['lab', 'crypt', 'operating', 'seance', 'midnight'] as const
export type SceneName = (typeof SCENE_NAMES)[number]

export interface AmbientEvent {
  id: string
  minGapSec: number
  maxGapSec: number
  fire(rig: Rig): void
}

export interface SceneDef {
  name: SceneName
  label: string
  description: string
  /** start the continuous layers; every source must be registered through rig.own (the helpers do this) */
  build(rig: Rig): void
  events: AmbientEvent[]
}

/** Longest any ambient event may ring (seconds) — checked in tests. */
export const MAX_EVENT_SECONDS = 4

const drip = (low: number, send: number, peak: number) => (rig: Rig) => {
  const f = randRange(rig.rand, 0.8, 1.25)
  tone(rig, { freq: low * f, freqEnd: low * f * 2.1, glide: 0.035, dur: 0.14, attack: 0.002, peak, send, fixed: true, pan: randRange(rig.rand, -0.5, 0.5) })
}

const whisperBreath = (rig: Rig) => {
  noiseHit(rig, { kind: 'pink', dur: 1.2, attack: 0.5, peak: 0.03, filter: { type: 'bandpass', freq: 1200, freqEnd: 2400, sweep: 1.0, q: 4 }, send: 0.8, pan: randRange(rig.rand, -0.8, 0.8) })
}

export const SCENES: Record<SceneName, SceneDef> = {
  lab: {
    name: 'lab',
    label: 'Laboratory',
    description: 'Mains hum, ventilation, relay ticks, a distant drip. The Crypt entrance and Summon.',
    build(rig) {
      drone(rig, { freq: 50, gain: 0.12 })
      drone(rig, { freq: 100, gain: 0.07 })
      drone(rig, { type: 'sawtooth', freq: 150.4, gain: 0.025, filter: { type: 'lowpass', freq: 420, q: 0.7 } })
      const vent = bed(rig, { kind: 'brown', gain: 0.16, filter: { type: 'bandpass', freq: 240, q: 0.6 } })
      lfoTo(rig, vent.gain.gain, { rate: 0.07, depth: 0.04 })
      bed(rig, { kind: 'pink', gain: 0.012, filter: { type: 'highpass', freq: 5000 } })
    },
    events: [
      {
        id: 'relayTick',
        minGapSec: 5,
        maxGapSec: 12,
        fire(rig) {
          noiseHit(rig, { dur: 0.012, attack: 0.001, peak: 0.06, filter: { type: 'bandpass', freq: 2200, q: 2 } })
          tone(rig, { freq: 160, dur: 0.05, attack: 0.002, peak: 0.05, fixed: true })
        },
      },
      { id: 'drip', minGapSec: 7, maxGapSec: 16, fire: drip(700, 0.5, 0.07) },
      {
        id: 'sparkZap',
        minGapSec: 14,
        maxGapSec: 30,
        fire(rig) {
          noiseHit(rig, { dur: 0.06, attack: 0.001, peak: 0.06, filter: { type: 'highpass', freq: 3500 }, distort: 4, pan: randRange(rig.rand, -0.6, 0.6) })
          tone(rig, { type: 'sawtooth', freq: 3200, freqEnd: 400, dur: 0.08, attack: 0.001, peak: 0.025, fixed: true, filter: { type: 'highpass', freq: 800 } })
        },
      },
    ],
  },

  crypt: {
    name: 'crypt',
    label: 'Crypt',
    description: 'Cold wind through stone, a beating low drone, slow drips and the odd creak.',
    build(rig) {
      drone(rig, { freq: 55, gain: 0.1 })
      drone(rig, { freq: 55.7, gain: 0.1 }) // 0.7 Hz beating
      const fifth = drone(rig, { freq: 82.4, gain: 0.04 })
      lfoTo(rig, fifth.gain.gain, { rate: 0.05, depth: 0.03 })
      const wind = bed(rig, { kind: 'pink', gain: 0.2, filter: { type: 'bandpass', freq: 400, q: 1.5 } })
      if (wind.filter) lfoTo(rig, wind.filter.frequency, { rate: 0.06, depth: 250 })
      lfoTo(rig, wind.gain.gain, { rate: 0.09, depth: 0.08 })
      const hiss = bed(rig, { kind: 'white', gain: 0.006, filter: { type: 'highpass', freq: 3000 } })
      lfoTo(rig, hiss.gain.gain, { rate: 0.13, depth: 0.004 })
    },
    events: [
      { id: 'drip', minGapSec: 4, maxGapSec: 11, fire: drip(500, 0.9, 0.06) },
      {
        id: 'creak',
        minGapSec: 20,
        maxGapSec: 40,
        fire(rig) {
          tone(rig, { type: 'sawtooth', freq: 80, freqEnd: 110, glide: 0.8, dur: 1.0, attack: 0.1, peak: 0.035, filter: { type: 'bandpass', freq: 400, q: 8 }, vibrato: { rate: 22, depth: 15 }, send: 0.5, fixed: true })
        },
      },
      {
        id: 'stoneScrape',
        minGapSec: 35,
        maxGapSec: 80,
        fire(rig) {
          noiseHit(rig, { kind: 'brown', dur: 0.9, attack: 0.3, peak: 0.05, filter: { type: 'bandpass', freq: 300, freqEnd: 180, sweep: 0.9, q: 2 }, send: 0.6 })
        },
      },
    ],
  },

  operating: {
    name: 'operating',
    label: 'Operating table',
    description: 'Heavy 60 Hz machinery, rumble, a charging-capacitor whine, steam and arcs.',
    build(rig) {
      drone(rig, { freq: 60, gain: 0.14 })
      drone(rig, { freq: 120, gain: 0.1 })
      drone(rig, { type: 'sawtooth', freq: 180.2, gain: 0.04, filter: { type: 'lowpass', freq: 500, q: 0.8 } })
      bed(rig, { kind: 'brown', gain: 0.2, filter: { type: 'lowpass', freq: 140 } })
      const whine = drone(rig, { freq: 3100, gain: 0.004 })
      lfoTo(rig, whine.osc.frequency, { rate: 0.2, depth: 120 })
    },
    events: [
      {
        id: 'steam',
        minGapSec: 6,
        maxGapSec: 14,
        fire(rig) {
          noiseHit(rig, { dur: 0.7, attack: 0.05, peak: 0.06, filter: { type: 'bandpass', freq: 3000, freqEnd: 1800, sweep: 0.7, q: 0.8 }, send: 0.1, pan: randRange(rig.rand, -0.7, 0.7) })
        },
      },
      {
        id: 'arc',
        minGapSec: 9,
        maxGapSec: 22,
        fire(rig) {
          for (let i = 0; i < 4; i++) {
            noiseHit(rig, { at: i * 0.03 + rig.rand() * 0.02, dur: 0.012, attack: 0.001, peak: 0.05, filter: { type: 'highpass', freq: 3000 } })
          }
          tone(rig, { type: 'sawtooth', freq: 3000, freqEnd: 300, dur: 0.08, attack: 0.001, peak: 0.03, distort: 5, fixed: true, filter: { type: 'highpass', freq: 700 } })
        },
      },
      {
        id: 'clank',
        minGapSec: 12,
        maxGapSec: 30,
        fire(rig) {
          strike(rig, 300, [{ ratio: 1, gain: 1, dur: 0.3 }, { ratio: 2.53, gain: 0.5, dur: 0.22 }], { peak: 0.04, fixed: true })
          tone(rig, { freq: 100, freqEnd: 55, dur: 0.12, attack: 0.003, peak: 0.07, fixed: true })
        },
      },
    ],
  },

  seance: {
    name: 'seance',
    label: 'Séance room',
    description: 'A warm minor drone, candle crackle, a breath of draught, rare table raps.',
    build(rig) {
      const root = drone(rig, { freq: 73.4, gain: 0.1 })
      lfoTo(rig, root.gain.gain, { rate: 0.05, depth: 0.03 })
      drone(rig, { freq: 110, gain: 0.06 })
      drone(rig, { type: 'triangle', freq: 174.6, gain: 0.035, detune: 7 })
      const draught = bed(rig, { kind: 'pink', gain: 0.09, filter: { type: 'bandpass', freq: 600, q: 1 } })
      if (draught.filter) lfoTo(rig, draught.filter.frequency, { rate: 0.08, depth: 200 })
    },
    events: [
      {
        id: 'candleCrackle',
        minGapSec: 0.35,
        maxGapSec: 2.2,
        fire(rig) {
          const n = 1 + Math.floor(rig.rand() * 3)
          for (let i = 0; i < n; i++) {
            noiseHit(rig, { at: rig.rand() * 0.08, dur: 0.006 + rig.rand() * 0.014, attack: 0.001, peak: randRange(rig.rand, 0.03, 0.08), filter: { type: 'highpass', freq: 3500 }, pan: randRange(rig.rand, -0.4, 0.4) })
          }
        },
      },
      {
        id: 'tableRap',
        minGapSec: 18,
        maxGapSec: 45,
        fire(rig) {
          const knocks = rig.rand() < 0.4 ? [0, 0.18, 0.4] : [0, 0.25]
          for (const at of knocks) {
            tone(rig, { freq: 130, freqEnd: 90, at, dur: 0.08, attack: 0.002, peak: 0.1, send: 0.3, fixed: true })
            noiseHit(rig, { at, dur: 0.03, attack: 0.001, peak: 0.09, filter: { type: 'lowpass', freq: 600 }, send: 0.3 })
          }
        },
      },
      { id: 'whisperBreath', minGapSec: 25, maxGapSec: 60, fire: whisperBreath },
    ],
  },

  midnight: {
    name: 'midnight',
    label: 'Midnight',
    description: 'Tritone drone, cold wind, a slow heartbeat, a distant toll. Midnight Mode.',
    build(rig) {
      drone(rig, { freq: 41.2, gain: 0.14 })
      const tri = drone(rig, { freq: 58.3, gain: 0.09 })
      lfoTo(rig, tri.osc.detune, { rate: 0.07, depth: 15 })
      drone(rig, { type: 'sawtooth', freq: 82.4, gain: 0.03, filter: { type: 'lowpass', freq: 180, q: 0.7 } })
      const wind = bed(rig, { kind: 'pink', gain: 0.16, filter: { type: 'bandpass', freq: 300, q: 2 } })
      if (wind.filter) lfoTo(rig, wind.filter.frequency, { rate: 0.04, depth: 200 })
      const s1 = drone(rig, { freq: 1318.5, gain: 0.004 })
      const s2 = drone(rig, { freq: 1396.9, gain: 0.004 }) // a minor second above: faint, eerie
      lfoTo(rig, s1.gain.gain, { rate: 0.13, depth: 0.003 })
      lfoTo(rig, s2.gain.gain, { rate: 0.11, depth: 0.003 })
    },
    events: [
      {
        id: 'heartbeat',
        minGapSec: 1.1,
        maxGapSec: 1.25,
        fire(rig) {
          tone(rig, { freq: 70, freqEnd: 40, glide: 0.1, dur: 0.14, attack: 0.004, peak: 0.07, fixed: true })
          tone(rig, { freq: 66, freqEnd: 38, glide: 0.1, at: 0.16, dur: 0.12, attack: 0.004, peak: 0.05, fixed: true })
        },
      },
      {
        id: 'distantToll',
        minGapSec: 35,
        maxGapSec: 70,
        fire(rig) {
          strike(rig, 110, bellPartials(2.0), { peak: 0.06, send: 0.9, fixed: true })
        },
      },
      { id: 'whisperBreath', minGapSec: 15, maxGapSec: 35, fire: whisperBreath },
      {
        id: 'glitchTick',
        minGapSec: 20,
        maxGapSec: 50,
        fire(rig) {
          tone(rig, { type: 'square', freq: pick(rig.rand, [440, 660, 880, 1320]), dur: 0.03, attack: 0.001, peak: 0.03, distort: 6, fixed: true, pan: randRange(rig.rand, -0.6, 0.6) })
          noiseHit(rig, { at: 0.01, dur: 0.02, attack: 0.001, peak: 0.04, filter: { type: 'bandpass', freq: 2500, q: 5 } })
        },
      },
    ],
  },
}
