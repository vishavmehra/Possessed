/**
 * Procedural music beds: the PURE half. `planMusic(mood, seed, durationSec)` turns (mood, seed, duration)
 * into a deterministic list of note events. No audio, no DOM: fully unit/property-testable.
 * The synthesis half (instruments, offline render, live player) is music.ts.
 *
 * Originality: nothing here is taken from any existing recording or melody. Tempo, key, chord progression,
 * rhythms and melodies are generated from a seeded PRNG using generic common-practice harmony
 * (diatonic triads on standard scales) and drum grids. No samples are used anywhere.
 */
import { mulberry32, pick, randRange, type Rand } from './dsp'

export const MUSIC_MOODS = ['spooky-fun', 'hype', 'dramatic', 'cozy', 'cursed'] as const
export type MusicMood = (typeof MUSIC_MOODS)[number]

export type MusicTrack = 'bass' | 'pad' | 'lead' | 'arp' | 'kick' | 'snare' | 'hat' | 'fx' | 'pump'
export type InstId =
  | 'pluckBass'
  | 'subBass'
  | 'sawBass'
  | 'padSoft'
  | 'padString'
  | 'padDark'
  | 'bell'
  | 'keys'
  | 'pluck'
  | 'stab'
  | 'strings'
  | 'darkLead'
  | 'kick'
  | 'kickSoft'
  | 'timpani'
  | 'heart'
  | 'clap'
  | 'rim'
  | 'hat'
  | 'hatSoft'
  | 'riser'
  | 'glitch'
  | 'toll'
  | 'drone'
  | 'pump'

export interface MusicEvent {
  /** seconds from the start of the bed */
  t: number
  dur: number
  track: MusicTrack
  inst: InstId
  /** MIDI note number for pitched events, 0 for unpitched */
  midi: number
  /** 0..1 */
  vel: number
}

export interface MusicPlan {
  mood: MusicMood
  seed: number
  bpm: number
  beatSec: number
  barSec: number
  bars: number
  /** requested length (events never start after it) */
  durationSec: number
  rootMidi: number
  /** pitch classes (0..11, relative to rootMidi) of the mood's scale */
  scalePcs: number[]
  events: MusicEvent[]
}

export interface PlanOptions {
  /** start with a thinner 1-2 bar intro (default true) */
  intro?: boolean
  /** live endless playback: which loop segment this is. Same seed keeps tempo/key/chords, varies melody and fx. */
  segment?: number
  /** plan exactly this many bars instead of deriving them from durationSec */
  bars?: number
}

export const MIN_BED_SECONDS = 0.5
export const MAX_BED_SECONDS = 300

interface MoodDef {
  label: string
  description: string
  bpm: [number, number]
  root: number
  scale: number[]
  /** scale-degree (mod 7) subset the melody may use; undefined = whole scale */
  melodyDegrees?: number[]
  progressions: number[][]
  /** 0..0.3, delays off-beat eighths */
  swing: number
  /** 16-step drum grids per bar: x = hit, o = ghost (soft), . = rest */
  kick: string
  snare: string
  hat: string
  /** 8 eighth-note slots per bar */
  bass: string
  bassAlt: 'none' | 'fifth' | 'octave'
  /** 16-step arpeggio grid, '' = no arpeggio */
  arp: string
  /** melody rhythm templates, [startSixteenth, lengthSixteenths] */
  leadRhythms: [number, number][][]
  /** probability a "breathing" bar (every 4th) is left empty */
  leadRest: number
  inst: Record<'bass' | 'pad' | 'lead' | 'arp' | 'kick' | 'snare' | 'hat', InstId>
  pump: boolean
  /**
   * gain trim applied by the LIVE player so every mood sits at about -26.5 dBFS RMS at the output of the music bus (after MUSIC_BUS). Measured live in
   * headless Chromium with trim 1 (seed 1): spooky-fun -28.3, hype -25.2, dramatic -25.2, cozy -27.9, cursed -26.4 dB.
   */
  trim: number
}

const MAJOR = [0, 2, 4, 5, 7, 9, 11]
const MINOR = [0, 2, 3, 5, 7, 8, 10]
const HARMONIC_MINOR = [0, 2, 3, 5, 7, 8, 11]
const PHRYGIAN = [0, 1, 3, 5, 7, 8, 10]

export const MOODS: Record<MusicMood, MoodDef> = {
  'spooky-fun': {
    label: 'Spooky-fun',
    description: 'Plucked bass, glockenspiel melody, finger-snap claps, a little swing. Haunted-house cartoon energy.',
    bpm: [108, 120],
    root: 50,
    scale: HARMONIC_MINOR,
    progressions: [
      [0, 5, 3, 4],
      [0, 3, 5, 4],
      [0, 0, 5, 4],
    ],
    swing: 0.18,
    kick: 'x.......x.x.....',
    snare: '....x.......x...',
    hat: 'x.x.x.x.x.x.x.x.',
    bass: 'x.x.x.x.',
    bassAlt: 'fifth',
    arp: 'x...x...x...x...',
    leadRhythms: [
      [[0, 2], [2, 2], [4, 4], [8, 2], [10, 2], [12, 4]],
      [[0, 4], [4, 2], [6, 2], [8, 4], [12, 2], [14, 2]],
      [[2, 2], [4, 2], [8, 4], [12, 4]],
    ],
    leadRest: 0.4,
    inst: { bass: 'pluckBass', pad: 'padSoft', lead: 'bell', arp: 'pluck', kick: 'kickSoft', snare: 'clap', hat: 'hatSoft' },
    pump: false,
    trim: 1.23,
  },
  hype: {
    label: 'Hype',
    description: 'Four-on-the-floor, pumping saw bass, 16th arpeggios and stabs. Launch-teaser energy.',
    bpm: [124, 134],
    root: 54,
    scale: MINOR,
    progressions: [
      [0, 5, 2, 6],
      [0, 6, 5, 6],
      [0, 3, 5, 6],
    ],
    swing: 0,
    kick: 'x...x...x...x...',
    snare: '....x.......x...',
    hat: '..x...x...x...x.',
    bass: 'xxxxxxxx',
    bassAlt: 'octave',
    arp: 'x.xxx.xxx.xxx.xx',
    leadRhythms: [
      [[0, 2], [3, 1], [6, 2], [8, 2], [11, 1], [14, 2]],
      [[0, 1], [2, 2], [4, 2], [8, 1], [10, 2], [12, 4]],
    ],
    leadRest: 0.25,
    inst: { bass: 'sawBass', pad: 'padString', lead: 'stab', arp: 'pluck', kick: 'kick', snare: 'clap', hat: 'hat' },
    pump: true,
    trim: 0.86,
  },
  dramatic: {
    label: 'Dramatic',
    description: 'Timpani, sustained strings and a slow, searching melody with risers. Reveal / roast-verdict moments.',
    bpm: [76, 88],
    root: 48,
    scale: MINOR,
    progressions: [
      [0, 5, 2, 6],
      [0, 5, 3, 4],
    ],
    swing: 0,
    kick: 'x.......x.....x.',
    snare: '',
    hat: '',
    bass: 'x.......',
    bassAlt: 'none',
    arp: '',
    leadRhythms: [
      [[0, 8], [8, 6]],
      [[0, 12], [12, 4]],
      [[0, 6], [6, 2], [8, 8]],
    ],
    leadRest: 0.3,
    inst: { bass: 'subBass', pad: 'padString', lead: 'strings', arp: 'pluck', kick: 'timpani', snare: 'clap', hat: 'hatSoft' },
    pump: false,
    trim: 0.86,
  },
  cozy: {
    label: 'Cozy',
    description: 'Soft electric-piano chords, a pentatonic melody, brushed percussion. Customer-Q&A / confession warmth.',
    bpm: [88, 98],
    root: 53,
    scale: MAJOR,
    melodyDegrees: [0, 1, 2, 4, 5],
    progressions: [
      [0, 5, 3, 4],
      [0, 3, 0, 4],
      [0, 5, 1, 4],
    ],
    swing: 0.12,
    kick: 'x.......x...x...',
    snare: '....o.......o...',
    hat: 'o.o.o.o.o.o.o.o.',
    bass: 'x.....x.',
    bassAlt: 'none',
    arp: '',
    leadRhythms: [
      [[0, 4], [6, 2], [8, 4], [12, 2]],
      [[2, 2], [4, 4], [10, 2], [12, 4]],
      [[0, 2], [4, 2], [8, 6]],
    ],
    leadRest: 0.5,
    inst: { bass: 'subBass', pad: 'keys', lead: 'keys', arp: 'keys', kick: 'kickSoft', snare: 'rim', hat: 'hatSoft' },
    pump: false,
    trim: 1.17,
  },
  cursed: {
    label: 'Cursed',
    description: 'Phrygian drone, slow heartbeat, tolling bells and glitch ticks. Midnight / possession.',
    bpm: [64, 74],
    root: 52,
    scale: PHRYGIAN,
    progressions: [
      [0, 1, 0, 6],
      [0, 0, 1, 0],
    ],
    swing: 0,
    kick: 'x.x.............',
    snare: '',
    hat: '',
    bass: 'x.......',
    bassAlt: 'none',
    arp: '',
    leadRhythms: [[[0, 16]], [[4, 8]], [[0, 6], [10, 6]]],
    leadRest: 0.55,
    inst: { bass: 'subBass', pad: 'padDark', lead: 'darkLead', arp: 'pluck', kick: 'heart', snare: 'clap', hat: 'hatSoft' },
    pump: false,
    trim: 1,
  },
}

// ---------------------------------------------------------------------------------------------

export const midiToFreq = (m: number): number => 440 * 2 ** ((m - 69) / 12)

const mod = (n: number, m: number) => ((n % m) + m) % m

/** Scale degree (any integer, 7-note scale) to MIDI note. */
export function degreeToMidi(root: number, scale: readonly number[], degree: number): number {
  const n = scale.length
  const oct = Math.floor(degree / n)
  return root + scale[degree - oct * n] + 12 * oct
}

function seedFor(mood: MusicMood, seed: number): number {
  return ((Math.floor(seed) >>> 0) ^ (MUSIC_MOODS.indexOf(mood) * 0x9e3779b1)) >>> 0
}

/** The chord tone (root, third, fifth in any octave) closest to `degree`. */
function nearestChordDegree(degree: number, chordRoot: number): number {
  let best = chordRoot
  let bestDist = Infinity
  for (let o = -2; o <= 3; o++) {
    for (const i of [0, 2, 4]) {
      const c = chordRoot + i + 7 * o
      const d = Math.abs(c - degree)
      if (d < bestDist) {
        bestDist = d
        best = c
      }
    }
  }
  return best
}

export function planMusic(mood: MusicMood, seed: number, durationSec: number, opts: PlanOptions = {}): MusicPlan {
  const def = MOODS[mood]
  const base = seedFor(mood, Number.isFinite(seed) ? seed : 1)
  // global choices depend on the seed only, so every live loop segment keeps the same tempo, key and chords
  const rg: Rand = mulberry32(base)
  const bpm = Math.round(randRange(rg, def.bpm[0], def.bpm[1]))
  const root = def.root + pick(rg, [-2, -1, 0, 1, 2])
  const prog = pick(rg, def.progressions)
  // per-segment choices (melody, rests, fx)
  const segment = opts.segment ?? 0
  const rand: Rand = mulberry32((base ^ 0x5bd1e995 ^ Math.imul(segment, 0x85ebca6b)) >>> 0)

  const beat = 60 / bpm
  const bar = beat * 4
  const sixteenth = beat / 4
  const wanted = Number.isFinite(durationSec) ? durationSec : MIN_BED_SECONDS
  const requested = opts.bars !== undefined ? Math.max(1, Math.floor(opts.bars)) * bar : Math.min(MAX_BED_SECONDS, Math.max(MIN_BED_SECONDS, wanted))
  const bars = opts.bars !== undefined ? Math.max(1, Math.floor(opts.bars)) : Math.max(1, Math.ceil(requested / bar))

  const introBars = opts.intro === false ? 0 : Math.min(2, Math.floor(bars / 4))
  const leadFrom = introBars + (introBars > 0 ? 1 : 0)
  const events: MusicEvent[] = []
  const push = (e: MusicEvent) => {
    // notes may ring ~0.5 s past the end (the render fades out); nothing sustains for bars beyond it
    if (e.t < requested) events.push({ ...e, dur: Math.max(0.02, Math.min(e.dur, requested - e.t + 0.5)) })
  }
  const dm = (deg: number) => degreeToMidi(root, def.scale, deg)
  const allowed = def.melodyDegrees ? new Set(def.melodyDegrees) : null
  const fitMelody = (deg: number) => {
    if (!allowed) return deg
    while (!allowed.has(mod(deg, 7))) deg += 1
    return deg
  }
  const stepT = (b: number, step: number) => b * bar + step * sixteenth + (step % 4 === 2 ? def.swing * beat * 0.5 : 0)

  let template: [number, number][] | null = null
  let leadDeg = 9
  let arpCount = 0
  for (let b = 0; b < bars; b++) {
    const t0 = b * bar
    const rootDeg = prog[b % prog.length]
    const tones = [rootDeg, rootDeg + 2, rootDeg + 4]

    tones.forEach((d, i) => push({ t: t0, dur: bar * 1.04, track: 'pad', inst: def.inst.pad, midi: dm(d + 7), vel: 0.85 - i * 0.07 }))

    const sustainedBass = def.bass === 'x.......'
    for (let i = 0; i < 8; i++) {
      if (def.bass[i] !== 'x') continue
      const odd = i % 2 === 1
      let midi = dm(rootDeg - 7)
      if (def.bassAlt === 'fifth' && i % 4 === 2) midi = dm(rootDeg - 7 + 4)
      if (def.bassAlt === 'octave' && odd) midi += 12
      push({ t: t0 + i * (beat / 2) + (odd ? def.swing * beat * 0.5 : 0), dur: beat * (sustainedBass ? 3.8 : 0.45), track: 'bass', inst: def.inst.bass, midi, vel: 0.9 })
    }

    if (b >= introBars) {
      for (let s = 0; s < 16; s++) {
        const k = def.kick[s]
        if (k === 'x' || k === 'o') {
          push({ t: stepT(b, s), dur: beat * 0.5, track: 'kick', inst: def.inst.kick, midi: 0, vel: k === 'x' ? 1 : 0.55 })
          if (def.pump) push({ t: stepT(b, s), dur: beat * 0.85, track: 'pump', inst: 'pump', midi: 0, vel: 1 })
        }
        const sn = def.snare[s]
        if (sn === 'x' || sn === 'o') push({ t: stepT(b, s), dur: 0.2, track: 'snare', inst: def.inst.snare, midi: 0, vel: sn === 'x' ? 1 : 0.55 })
        const h = def.hat[s]
        if (h === 'x' || h === 'o') push({ t: stepT(b, s), dur: 0.08, track: 'hat', inst: def.inst.hat, midi: 0, vel: h === 'x' ? 0.9 : 0.5 })
        if (def.arp[s] === 'x') {
          const idx = [0, 1, 2, 1][arpCount++ % 4]
          push({ t: stepT(b, s), dur: sixteenth * 1.6, track: 'arp', inst: def.inst.arp, midi: dm(tones[idx] + 7), vel: 0.6 })
        }
      }
    }

    if (b >= leadFrom && !(b % 4 === 3 && rand() < def.leadRest)) {
      if (!template || rand() > 0.55) template = pick(rand, def.leadRhythms)
      template.forEach(([s, l], k) => {
        const strong = s % 4 === 0
        if (strong && rand() < 0.7) leadDeg = nearestChordDegree(leadDeg, rootDeg)
        else leadDeg += pick(rand, [-2, -1, -1, 1, 1, 2])
        if (b % 2 === 1 && k === template!.length - 1) leadDeg = nearestChordDegree(leadDeg, rootDeg)
        leadDeg = Math.max(7, Math.min(16, leadDeg))
        leadDeg = fitMelody(leadDeg)
        push({ t: stepT(b, s), dur: l * sixteenth * 0.95, track: 'lead', inst: def.inst.lead, midi: dm(leadDeg), vel: strong ? 1 : 0.8 })
      })
    }

    // mood-specific fx
    if ((mood === 'hype' || mood === 'dramatic') && b % 8 === 7 && b + 1 < bars) {
      push({ t: t0, dur: bar, track: 'fx', inst: 'riser', midi: 0, vel: 0.9 })
    }
    if (mood === 'cursed') {
      if (b % 4 === 0) {
        push({ t: t0, dur: bar * 4, track: 'fx', inst: 'drone', midi: dm(-7), vel: 0.8 })
        push({ t: t0, dur: bar * 4, track: 'fx', inst: 'drone', midi: dm(-7) + 6, vel: 0.5 })
      }
      if (b % 4 === 2 && rand() < 0.5) push({ t: t0 + beat, dur: 2.4, track: 'fx', inst: 'toll', midi: dm(-7), vel: 0.7 })
      const glitches = rand() < 0.4 ? 1 + Math.floor(rand() * 2) : 0
      for (let g = 0; g < glitches; g++) push({ t: t0 + Math.floor(rand() * 16) * sixteenth, dur: 0.05, track: 'fx', inst: 'glitch', midi: dm(7 + Math.floor(rand() * 6)), vel: 0.6 })
    }
  }

  events.sort((a, b) => a.t - b.t)
  return {
    mood,
    seed,
    bpm,
    beatSec: beat,
    barSec: bar,
    bars,
    durationSec: requested,
    rootMidi: root,
    scalePcs: [...def.scale],
    events,
  }
}
