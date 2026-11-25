/**
 * Procedural music beds: the SYNTHESIS half (see musicPlan.ts for the pure note planning).
 *
 *   OFFLINE (reel export):  const buf = await renderMusicBed('hype', 20, { seed: 7 })   // AudioBuffer, stereo, 48 kHz
 *   LIVE (preview):         const h = music.play('hype', { seed: 7 }); h.stop(800)      // endless, never repeats exactly
 *
 * Both paths use the same instruments and the same plan, so what you preview is what the reel exports
 * (same seed + mood = same notes; two offline renders of the same arguments agree to float noise, about -140 dB, measured
 * in Chromium; the convolution reverb is not bit-exact. The live one plays the same score).
 */
import { MIN_GAIN, applyBreakpoints, clamp, dbToGain, gainToDb, mulberry32, randRange, type Breakpoint, type Rand } from './dsp'
import type { AudioEngine } from './engine'
import { MAX_BED_SECONDS, MIN_BED_SECONDS, MOODS, midiToFreq, planMusic, type InstId, type MusicEvent, type MusicMood, type MusicPlan } from './musicPlan'
import { bellPartials } from './sfxRegistry'
import { Rig, createReverb, noiseHit, smoothTo, strike, tone } from './synth'

export { MUSIC_MOODS, MOODS, planMusic, type MusicMood, type MusicPlan, type MusicEvent } from './musicPlan'

// ---------------------------------------------------------------------------------------------
// Instruments. Each schedules a few oscillators/noise bursts starting at rig.t0 + ev.t.
// `o.pumped` is the bus that the hype mood ducks on every kick; drums go to `o.dry`.
// ---------------------------------------------------------------------------------------------

export interface Outs {
  dry: AudioNode
  pumped: GainNode
}
type Inst = (rig: Rig, ev: MusicEvent, o: Outs) => void

const pad = (type: OscillatorType, cutoff: number, peak: number, attackFrac: number, spread: number): Inst => (rig, ev, o) => {
  for (const d of [-spread, spread]) {
    tone(rig, { type, freq: midiToFreq(ev.midi), detune: d, at: ev.t, dur: ev.dur, attack: ev.dur * attackFrac, peak: peak * ev.vel, filter: { type: 'lowpass', freq: cutoff, q: 0.7 }, to: o.pumped, send: 0.25 })
  }
}

export const INSTRUMENTS: Record<InstId, Inst> = {
  pluckBass: (rig, ev, o) =>
    tone(rig, { type: 'triangle', freq: midiToFreq(ev.midi), at: ev.t, dur: Math.min(ev.dur, 0.4), attack: 0.004, peak: 0.3 * ev.vel, filter: { type: 'lowpass', freq: 900, freqEnd: 260, sweep: 0.25 }, to: o.pumped }),
  subBass: (rig, ev, o) => tone(rig, { freq: midiToFreq(ev.midi), at: ev.t, dur: ev.dur, attack: 0.03, peak: 0.34 * ev.vel, to: o.pumped }),
  sawBass: (rig, ev, o) =>
    tone(rig, { type: 'sawtooth', freq: midiToFreq(ev.midi), at: ev.t, dur: Math.min(ev.dur, 0.4), attack: 0.005, peak: 0.2 * ev.vel, filter: { type: 'lowpass', freq: 1400, freqEnd: 300, sweep: 0.3, q: 3 }, to: o.pumped }),
  padSoft: pad('triangle', 1400, 0.045, 0.3, 6),
  padString: pad('sawtooth', 1100, 0.03, 0.4, 9),
  padDark: pad('sawtooth', 600, 0.035, 0.5, 18),
  bell: (rig, ev) => strike(rig, midiToFreq(ev.midi), [{ ratio: 1, gain: 1, dur: 0.7 }, { ratio: 2.76, gain: 0.4, dur: 0.35 }, { ratio: 5.4, gain: 0.18, dur: 0.18 }], { at: ev.t, peak: 0.16 * ev.vel, send: 0.35, fixed: true }),
  keys: (rig, ev, o) => {
    const f = midiToFreq(ev.midi)
    tone(rig, { freq: f, at: ev.t, dur: Math.max(ev.dur, 0.5) * 1.3, attack: 0.006, peak: 0.12 * ev.vel, tremolo: { rate: 4.5, depth: 0.15 }, to: o.pumped, send: 0.3 })
    tone(rig, { freq: f * 2, at: ev.t, dur: 0.3, attack: 0.003, peak: 0.04 * ev.vel, to: o.pumped })
    tone(rig, { freq: f * 4.02, at: ev.t, dur: 0.08, attack: 0.002, peak: 0.02 * ev.vel, to: o.pumped })
  },
  pluck: (rig, ev, o) => tone(rig, { type: 'triangle', freq: midiToFreq(ev.midi), at: ev.t, dur: Math.max(ev.dur, 0.12), attack: 0.003, peak: 0.1 * ev.vel, filter: { type: 'lowpass', freq: 3200 }, to: o.pumped, send: 0.15 }),
  stab: (rig, ev, o) => {
    tone(rig, { type: 'sawtooth', freq: midiToFreq(ev.midi), at: ev.t, dur: Math.max(ev.dur, 0.12), attack: 0.004, peak: 0.1 * ev.vel, detune: 7, filter: { type: 'lowpass', freq: 2600, freqEnd: 700, sweep: 0.2, q: 2 }, to: o.pumped, send: 0.15 })
    tone(rig, { type: 'square', freq: midiToFreq(ev.midi), at: ev.t, dur: Math.max(ev.dur, 0.12), attack: 0.004, peak: 0.05 * ev.vel, detune: -7, filter: { type: 'lowpass', freq: 1800 }, to: o.pumped })
  },
  strings: (rig, ev, o) =>
    tone(rig, { type: 'sawtooth', freq: midiToFreq(ev.midi), at: ev.t, dur: Math.max(ev.dur, 0.3), attack: Math.max(ev.dur, 0.3) * 0.35, peak: 0.08 * ev.vel, vibrato: { rate: 5.2, depth: 4 }, filter: { type: 'lowpass', freq: 1800, q: 0.8 }, to: o.pumped, send: 0.4 }),
  darkLead: (rig, ev, o) => {
    const f = midiToFreq(ev.midi)
    tone(rig, { freq: f, at: ev.t, dur: Math.max(ev.dur, 0.4), attack: ev.dur * 0.3, peak: 0.09 * ev.vel, vibrato: { rate: 4, depth: 6 }, to: o.pumped, send: 0.6 })
    tone(rig, { freq: f * 1.0595, at: ev.t, dur: Math.max(ev.dur, 0.4), attack: ev.dur * 0.5, peak: 0.03 * ev.vel, to: o.pumped, send: 0.6 }) // a semitone above: unease
  },
  kick: (rig, ev, o) => {
    tone(rig, { freq: 160, freqEnd: 46, glide: 0.09, at: ev.t, dur: 0.28, attack: 0.002, peak: 0.6 * ev.vel, to: o.dry })
    noiseHit(rig, { at: ev.t, dur: 0.012, attack: 0.001, peak: 0.1 * ev.vel, filter: { type: 'highpass', freq: 3000 }, to: o.dry })
  },
  kickSoft: (rig, ev, o) => tone(rig, { freq: 130, freqEnd: 50, glide: 0.1, at: ev.t, dur: 0.25, attack: 0.003, peak: 0.4 * ev.vel, to: o.dry }),
  timpani: (rig, ev, o) => {
    tone(rig, { freq: 110, freqEnd: 68, glide: 0.14, at: ev.t, dur: 0.9, attack: 0.004, peak: 0.45 * ev.vel, to: o.dry, send: 0.35 })
    tone(rig, { freq: 165, freqEnd: 102, glide: 0.14, at: ev.t, dur: 0.5, attack: 0.004, peak: 0.12 * ev.vel, to: o.dry })
    noiseHit(rig, { kind: 'brown', at: ev.t, dur: 0.08, attack: 0.002, peak: 0.2 * ev.vel, filter: { type: 'lowpass', freq: 500 }, to: o.dry })
  },
  heart: (rig, ev, o) => tone(rig, { freq: 72, freqEnd: 40, glide: 0.11, at: ev.t, dur: 0.18, attack: 0.004, peak: 0.42 * ev.vel, to: o.dry }),
  clap: (rig, ev, o) => {
    for (const d of [0, 0.012, 0.024]) noiseHit(rig, { at: ev.t + d, dur: 0.02, attack: 0.001, peak: 0.12 * ev.vel, filter: { type: 'bandpass', freq: 1500, q: 1.2 }, to: o.dry })
    noiseHit(rig, { at: ev.t + 0.03, dur: 0.14, attack: 0.002, peak: 0.12 * ev.vel, filter: { type: 'bandpass', freq: 1300, q: 1 }, to: o.dry, send: 0.2 })
  },
  rim: (rig, ev, o) => {
    tone(rig, { type: 'square', freq: 1750, at: ev.t, dur: 0.03, attack: 0.001, peak: 0.05 * ev.vel, to: o.dry })
    noiseHit(rig, { at: ev.t, dur: 0.02, attack: 0.001, peak: 0.1 * ev.vel, filter: { type: 'bandpass', freq: 2200, q: 2 }, to: o.dry })
  },
  hat: (rig, ev, o) => noiseHit(rig, { at: ev.t, dur: 0.045, attack: 0.001, peak: 0.07 * ev.vel, filter: { type: 'highpass', freq: 7000 }, to: o.dry }),
  hatSoft: (rig, ev, o) => noiseHit(rig, { kind: 'pink', at: ev.t, dur: 0.07, attack: 0.004, peak: 0.05 * ev.vel, filter: { type: 'bandpass', freq: 6500, q: 0.8 }, to: o.dry }),
  riser: (rig, ev, o) => {
    noiseHit(rig, { kind: 'pink', at: ev.t, dur: ev.dur, attack: ev.dur * 0.95, peak: 0.12 * ev.vel, filter: { type: 'bandpass', freq: 300, freqEnd: 6000, sweep: ev.dur, q: 2 }, to: o.dry, send: 0.2 })
    tone(rig, { type: 'triangle', freq: 200, freqEnd: 1600, glide: ev.dur, at: ev.t, dur: ev.dur, attack: ev.dur * 0.95, peak: 0.05 * ev.vel, to: o.dry })
  },
  glitch: (rig, ev, o) => {
    tone(rig, { type: 'square', freq: midiToFreq(ev.midi), at: ev.t, dur: ev.dur, attack: 0.001, peak: 0.05 * ev.vel, distort: 8, pan: randRange(rig.rand, -0.6, 0.6), to: o.dry })
  },
  toll: (rig, ev) => strike(rig, midiToFreq(ev.midi), bellPartials(2.3), { at: ev.t, peak: 0.1 * ev.vel, send: 0.6, fixed: true }),
  drone: (rig, ev, o) =>
    tone(rig, { freq: midiToFreq(ev.midi), at: ev.t, dur: ev.dur, attack: Math.min(ev.dur * 0.4, 2), peak: 0.12 * ev.vel, detune: 4, to: o.pumped, send: 0.3 }),
  pump: (rig, ev, o) => {
    const t = rig.t0 + ev.t
    o.pumped.gain.setValueAtTime(0.35, t)
    o.pumped.gain.linearRampToValueAtTime(1, t + ev.dur)
  },
}

/** Schedule `events` (times relative to rig.t0). Exposed for tests. */
export function scheduleEvents(rig: Rig, events: readonly MusicEvent[], outs: Outs): void {
  for (const ev of events) INSTRUMENTS[ev.inst](rig, ev, outs)
}

// ---------------------------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------------------------

export interface DuckRange {
  startSec: number
  endSec: number
  /** gain reduction 0..0.95 (0.5 = half volume) while the range is active. Default 0.55 */
  depth?: number
}

/** Clamp, sort and merge duck ranges (overlaps merge, deepest wins). Invalid/empty ranges are dropped. */
export function normalizeDuckRanges(ranges: readonly DuckRange[] | undefined, durationSec: number): Required<DuckRange>[] {
  const clean = (ranges ?? [])
    .map((r) => ({ startSec: clamp(r.startSec, 0, durationSec), endSec: clamp(r.endSec, 0, durationSec), depth: clamp(r.depth ?? 0.55, 0, 0.95) }))
    .filter((r) => Number.isFinite(r.startSec) && Number.isFinite(r.endSec) && r.endSec - r.startSec > 0.01)
    .sort((a, b) => a.startSec - b.startSec)
  const out: Required<DuckRange>[] = []
  for (const r of clean) {
    const last = out[out.length - 1]
    if (last && r.startSec <= last.endSec) {
      last.endSec = Math.max(last.endSec, r.endSec)
      last.depth = Math.max(last.depth, r.depth)
    } else out.push({ ...r })
  }
  return out
}

/** Fade in / hold / fade out envelope for a bed of `durationSec` (fades never overlap). */
export function fadeBreakpoints(durationSec: number, fadeInSec: number, fadeOutSec: number): Breakpoint[] {
  const fi = clamp(fadeInSec, 0.001, durationSec * 0.45)
  const fo = clamp(fadeOutSec, 0.001, durationSec * 0.45)
  return [
    { t: 0, v: MIN_GAIN, kind: 'set' },
    { t: fi, v: 1, kind: 'lin' },
    { t: durationSec - fo, v: 1, kind: 'lin' },
    { t: durationSec, v: MIN_GAIN, kind: 'lin' },
  ]
}

/**
 * Scales `channels` in place so the loudest sample sits at `targetDb` dBFS. Returns the gain applied
 * (1 when the signal is silent). Boost is capped at +30 dB so near-silence is never amplified into noise.
 */
export function normalizePeak(channels: readonly Float32Array[], targetDb: number): number {
  let peak = 0
  for (const c of channels) for (let i = 0; i < c.length; i++) peak = Math.max(peak, Math.abs(c[i]))
  if (peak < 1e-6) return 1
  const gain = Math.min(dbToGain(targetDb) / peak, dbToGain(30))
  for (const c of channels) for (let i = 0; i < c.length; i++) c[i] *= gain
  return gain
}

export function peakDb(channels: readonly Float32Array[]): number {
  let peak = 0
  for (const c of channels) for (let i = 0; i < c.length; i++) peak = Math.max(peak, Math.abs(c[i]))
  return gainToDb(peak)
}

// ---------------------------------------------------------------------------------------------
// OFFLINE render (reel export)
// ---------------------------------------------------------------------------------------------

/** default seconds of notes created per OfflineAudioContext suspend (see RenderMusicOptions.chunkSec) */
export const RENDER_CHUNK_SEC = 4

export interface RenderMusicOptions {
  /** same seed + mood = same score. Default 1. */
  seed?: number
  /** default 48000 (AAC/MP4 friendly) */
  sampleRate?: number
  /** peak level of the returned buffer in dBFS (default -12, a sensible bed under dialogue). `null` = raw, un-normalised. */
  normalizeDb?: number | null
  /** duck the bed under dialogue: ranges in seconds from the start of the bed */
  duck?: DuckRange[]
  fadeInSec?: number
  /** default: min(1.5 s, 20% of the duration) */
  fadeOutSec?: number
  /**
   * Notes are created just in time, this many seconds at a time (the context is suspended at each boundary), because a
   * context holding thousands of not-yet-started voices renders much slower than real time. 0 = create every note up front.
   * Output is identical either way. Default 4.
   */
  chunkSec?: number
  /** injection point for tests */
  createOfflineContext?: (channels: number, length: number, sampleRate: number) => OfflineAudioContext
}

/**
 * Builds the bed graph on `ctx` and returns the node the music is summed into (connect it onward). Shared by offline + tests.
 * By default every note is scheduled up front. With `eager: false` nothing is scheduled until `scheduleUntil(sec)` is
 * called (in plan order, so the seeded random choices are identical): renderMusicBed uses that to create notes just in
 * time, because an OfflineAudioContext that holds thousands of not-yet-started voices renders far slower than real time.
 */
export function buildBed(
  ctx: BaseAudioContext,
  plan: MusicPlan,
  opts: { duck?: DuckRange[]; fadeInSec: number; fadeOutSec: number; rand: Rand; destination?: AudioNode; eager?: boolean },
): { output: GainNode; endAt: number; scheduleUntil(sec: number): void } {
  const fade = ctx.createGain()
  applyBreakpoints(fade.gain, fadeBreakpoints(plan.durationSec, opts.fadeInSec, opts.fadeOutSec))
  fade.connect(opts.destination ?? ctx.destination)

  const duck = ctx.createGain()
  duck.connect(fade)
  const g = duck.gain
  g.setValueAtTime(1, 0)
  for (const r of normalizeDuckRanges(opts.duck, plan.durationSec)) {
    g.setTargetAtTime(1 - r.depth, r.startSec, 0.06)
    g.setTargetAtTime(1, r.endSec, 0.25)
  }

  const reverb = createReverb(ctx, 1.4, 11)
  reverb.output.gain.value = 0.5
  reverb.output.connect(duck)
  const dry = ctx.createGain()
  dry.connect(duck)
  const pumped = ctx.createGain()
  pumped.connect(dry)

  const rig = new Rig({ ctx, out: dry, reverb: reverb.input, t0: 0, intensity: 1, pitch: 1, rand: opts.rand })
  const outs = { dry, pumped }
  let cursor = 0
  const scheduleUntil = (sec: number) => {
    const { events } = plan
    while (cursor < events.length && events[cursor].t < sec) {
      const ev = events[cursor++]
      INSTRUMENTS[ev.inst](rig, ev, outs)
    }
  }
  if (opts.eager !== false) scheduleUntil(Infinity)
  return {
    output: fade,
    get endAt() {
      return rig.endAt
    },
    scheduleUntil,
  }
}

/**
 * Renders a music bed of exactly `durationSec` (0.5..300 s) to a stereo AudioBuffer. Reproducible for a given
 * (mood, seed, duration, sampleRate) to within float noise (about -140 dB). Mix it into the reel's audio track (it is already faded in/out and, if
 * `duck` was given, ducked under the dialogue ranges).
 */
export async function renderMusicBed(mood: MusicMood, durationSec: number, opts: RenderMusicOptions = {}): Promise<AudioBuffer> {
  const duration = clamp(Number.isFinite(durationSec) ? durationSec : MIN_BED_SECONDS, MIN_BED_SECONDS, MAX_BED_SECONDS)
  const sampleRate = opts.sampleRate ?? 48000
  const seed = opts.seed ?? 1
  const plan = planMusic(mood, seed, duration)
  const make = opts.createOfflineContext ?? ((ch, len, sr) => new OfflineAudioContext(ch, len, sr))
  const frames = Math.ceil(duration * sampleRate)
  const ctx = make(2, frames, sampleRate)
  // suspend points sit on 128-frame render quanta so currentTime equals the boundary exactly when we resume
  const stepFrames = Math.max(1, Math.round(((opts.chunkSec ?? RENDER_CHUNK_SEC) * sampleRate) / 128)) * 128
  const lazy = (opts.chunkSec ?? RENDER_CHUNK_SEC) > 0 && frames > stepFrames * 1.5 && typeof ctx.suspend === 'function'
  const bed = buildBed(ctx, plan, {
    duck: opts.duck,
    fadeInSec: opts.fadeInSec ?? 0.25,
    fadeOutSec: opts.fadeOutSec ?? Math.min(1.5, duration * 0.2),
    rand: mulberry32((Math.floor(seed) ^ 0x9e3779b9) >>> 0),
    eager: !lazy,
  })
  if (lazy) {
    bed.scheduleUntil(stepFrames / sampleRate)
    for (let f = stepFrames; f < frames; f += stepFrames) {
      ctx
        .suspend(f / sampleRate)
        .then(() => {
          bed.scheduleUntil((f + stepFrames) / sampleRate)
          return ctx.resume()
        })
        // a refused suspend (exotic browser) must not leave a silent hole: create every remaining note now
        .catch(() => bed.scheduleUntil(Infinity))
    }
  }
  const buffer = await ctx.startRendering()
  const target = opts.normalizeDb === undefined ? -12 : opts.normalizeDb
  if (target !== null) {
    const chans: Float32Array[] = []
    for (let c = 0; c < buffer.numberOfChannels; c++) chans.push(buffer.getChannelData(c))
    normalizePeak(chans, target)
  }
  return buffer
}

// ---------------------------------------------------------------------------------------------
// LIVE player (preview)
// ---------------------------------------------------------------------------------------------

export interface MusicHandle {
  readonly mood: MusicMood
  readonly active: boolean
  stop(fadeMs?: number): void
}
export interface PlayMusicOptions {
  seed?: number
  /** 0..1.5 extra gain on top of the mood trim (default 1) */
  level?: number
  /** fade-in in ms (default 600) */
  fadeInMs?: number
}
export interface MusicPlayer {
  /** Starts an endless bed, replacing any bed already playing. No-ops (inactive handle) while locked / muted / hidden. */
  play(mood: MusicMood, options?: PlayMusicOptions): MusicHandle
  stop(fadeMs?: number): void
  getPlaying(): MusicMood | null
  subscribe(listener: () => void): () => void
}

const LOOKAHEAD_SEC = 1.5
const TICK_MS = 250
/** bars per live segment; each segment re-plans melody/fx from (seed, segment) but keeps tempo/key/chords */
export const LIVE_SEGMENT_BARS = 16

const NOOP: MusicHandle = { mood: 'cozy', active: false, stop() {} }
const noopFor = (mood: MusicMood): MusicHandle => ({ ...NOOP, mood })

interface Live {
  mood: MusicMood
  seed: number
  bus: GainNode
  segment: number
  segStart: number
  plan: MusicPlan
  rig: Rig
  outs: Outs
  idx: number
  timer: ReturnType<typeof setInterval>
  stopping: boolean
  done: boolean
}

export function createMusicPlayer(engine: AudioEngine): MusicPlayer {
  let live: Live | null = null
  const listeners = new Set<() => void>()
  const notify = () => listeners.forEach((l) => l())

  const startSegment = (s: Live, segment: number, start: number) => {
    const g = engine.graph()!
    s.segment = segment
    s.segStart = start
    s.plan = planMusic(s.mood, s.seed, 0, { bars: LIVE_SEGMENT_BARS, segment, intro: segment === 0 })
    const pumped = g.ctx.createGain()
    pumped.connect(s.bus)
    s.outs = { dry: s.bus, pumped }
    s.rig = new Rig({ ctx: g.ctx, out: s.bus, reverb: g.reverbIn, t0: start, intensity: 1, pitch: 1, rand: engine.rand })
    s.idx = 0
  }

  const release = (s: Live, fadeMs: number) => {
    if (s.done) return
    s.stopping = true
    clearInterval(s.timer)
    const g = engine.graph()
    if (g) smoothTo(s.bus.gain, g.ctx.currentTime, 0, Math.max(0.01, fadeMs / 4000))
    const t = setTimeout(() => {
      s.done = true
      s.bus.disconnect()
    }, fadeMs * 1.3 + 100)
    ;(t as unknown as { unref?: () => void }).unref?.()
    if (live === s) {
      live = null
      notify()
    }
  }

  const tick = (s: Live) => {
    const g = engine.graph()
    if (!g || s.stopping || !engine.canPlay()) return
    const now = g.ctx.currentTime
    for (;;) {
      const { events } = s.plan
      while (s.idx < events.length && s.segStart + events[s.idx].t < now + LOOKAHEAD_SEC) {
        const ev = events[s.idx++]
        if (s.segStart + ev.t < now - 0.05) continue // missed (stalled timer): skip rather than burst
        INSTRUMENTS[ev.inst](s.rig, ev, s.outs)
      }
      const next = s.segStart + s.plan.bars * s.plan.barSec
      if (s.idx >= events.length && next < now + LOOKAHEAD_SEC) {
        startSegment(s, s.segment + 1, next)
        continue
      }
      break
    }
  }

  const play: MusicPlayer['play'] = (mood, options = {}) => {
    if (!MOODS[mood] || !engine.canPlay()) return noopFor(mood)
    const g = engine.graph()
    if (!g) return noopFor(mood)
    if (live) release(live, 400)
    const bus = g.ctx.createGain()
    const level = MOODS[mood].trim * clamp(options.level ?? 1, 0, 1.5)
    const t = g.ctx.currentTime
    bus.gain.setValueAtTime(MIN_GAIN, t)
    bus.gain.linearRampToValueAtTime(Math.max(level, MIN_GAIN), t + Math.max(0.05, (options.fadeInMs ?? 600) / 1000))
    bus.connect(g.musicIn)
    const s = { mood, seed: options.seed ?? 1, bus, stopping: false, done: false, idx: 0, segment: 0 } as unknown as Live
    startSegment(s, 0, t + 0.1)
    s.timer = setInterval(() => tick(s), TICK_MS)
    ;(s.timer as unknown as { unref?: () => void }).unref?.()
    live = s
    tick(s)
    notify()
    return {
      mood,
      get active() {
        return !s.stopping && !s.done
      },
      stop: (fadeMs = 800) => release(s, fadeMs),
    }
  }

  return {
    play,
    stop: (fadeMs = 800) => live && release(live, fadeMs),
    getPlaying: () => (live && !live.stopping ? live.mood : null),
    subscribe(l) {
      listeners.add(l)
      return () => listeners.delete(l)
    },
  }
}

/** Lab/test helper: plays an already-rendered AudioBuffer (e.g. from renderMusicBed) through the music bus, respecting mute. */
export function auditionBuffer(engine: AudioEngine, buffer: AudioBuffer): { stop(): void } | null {
  const g = engine.graph()
  if (!g || !engine.canPlay()) return null
  const src = g.ctx.createBufferSource()
  src.buffer = buffer
  src.connect(g.musicIn)
  src.start()
  return {
    stop() {
      try {
        src.stop()
      } catch {
        /* already stopped */
      }
    },
  }
}
