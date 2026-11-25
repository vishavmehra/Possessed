/**
 * Reel audio mix: an OfflineAudioContext renders dialogue clips (where a voice engine produced AudioBuffers),
 * an original procedural music bed and transition SFX into ONE AudioBuffer, ducking the music under speech.
 *
 * HONESTY: the browser Web Speech API speaks through the OS and cannot be captured. Scenes without a
 * dialogue AudioBuffer are silent here (captions still run) — `ReelPlan.audio` says so and the UI must show it.
 * Only the Kokoro engine yields AudioBuffers (CLAUDE.md §3.2 / docs/07).
 */
import { mulberry32 } from './math'
import { renderReelMusicBed } from './musicBed'
import { midiToHz, planAudio, type AudioSchedule, type MusicEvent, type SfxEvent } from './audioPlan'
import type { ReelPlan } from './types'

export const MIX_SAMPLE_RATE = 48000

export interface MixOptions {
  sampleRate?: number
  /** linear volumes, 0..1 */
  voiceVolume?: number
  musicVolume?: number
  sfxVolume?: number
  includeMusic?: boolean
  /**
   * AudioBuffer = use this bed (looped / trimmed to the reel). `null` = the built-in procedural bed (audioPlan.ts), never the
   * audio engine. `undefined` (default) = render a bed with the audio engine (musicBed.ts) and fall back to the built-in bed.
   */
  musicBed?: AudioBuffer | null
  includeSfx?: boolean
}

export interface ReelMix {
  buffer: AudioBuffer
  schedule: AudioSchedule
  sampleRate: number
  /** true when at least one dialogue clip is in the mix */
  hasDialogue: boolean
  /** UI-ready label of the music that was mixed in, e.g. 'hype bed (audio engine)' */
  musicSource: string
}

type Ctx = BaseAudioContext

const sec = (ms: number) => ms / 1000

const makeNoise = (ctx: Ctx, seconds: number, seed: number): AudioBuffer => {
  const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate)
  const d = buf.getChannelData(0)
  const r = mulberry32(seed)
  for (let i = 0; i < d.length; i++) d[i] = r() * 2 - 1
  return buf
}

const env = (g: GainNode, t0: number, peak: number, attack: number, _unused: number, endAt: number) => {
  g.gain.setValueAtTime(0.0001, t0)
  g.gain.linearRampToValueAtTime(peak, t0 + attack)
  g.gain.exponentialRampToValueAtTime(0.0001, Math.max(t0 + attack + 0.01, endAt))
}

const noiseSrc = (ctx: Ctx, noise: AudioBuffer, t0: number, dur: number, offset = 0) => {
  const s = ctx.createBufferSource()
  s.buffer = noise
  s.start(t0, offset % Math.max(0.1, noise.duration - dur - 0.01), dur)
  return s
}

/* ───────────────────────── music voices ───────────────────────── */

const playMusic = (ctx: Ctx, out: AudioNode, noise: AudioBuffer, e: MusicEvent) => {
  const t0 = sec(e.tMs)
  const dur = Math.max(0.03, sec(e.durMs))
  const g = ctx.createGain()
  g.connect(out)
  switch (e.voice) {
    case 'kick': {
      const o = ctx.createOscillator()
      o.type = 'sine'
      o.frequency.setValueAtTime(150, t0)
      o.frequency.exponentialRampToValueAtTime(42, t0 + 0.14)
      o.connect(g)
      env(g, t0, e.gain, 0.003, 0, t0 + 0.24)
      o.start(t0)
      o.stop(t0 + 0.26)
      break
    }
    case 'snare': {
      const s = noiseSrc(ctx, noise, t0, 0.16, e.tMs * 0.37)
      const f = ctx.createBiquadFilter()
      f.type = 'bandpass'
      f.frequency.value = 1900
      f.Q.value = 0.8
      s.connect(f).connect(g)
      env(g, t0, e.gain, 0.002, 0, t0 + 0.15)
      break
    }
    case 'hat': {
      const s = noiseSrc(ctx, noise, t0, 0.06, e.tMs * 0.11)
      const f = ctx.createBiquadFilter()
      f.type = 'highpass'
      f.frequency.value = 7200
      s.connect(f).connect(g)
      env(g, t0, e.gain, 0.001, 0, t0 + 0.05)
      break
    }
    case 'bass': {
      const o = ctx.createOscillator()
      o.type = 'sawtooth'
      o.frequency.value = midiToHz(e.midi)
      const f = ctx.createBiquadFilter()
      f.type = 'lowpass'
      f.frequency.setValueAtTime(900, t0)
      f.frequency.exponentialRampToValueAtTime(180, t0 + Math.min(dur, 0.4))
      o.connect(f).connect(g)
      g.gain.setValueAtTime(0.0001, t0)
      g.gain.linearRampToValueAtTime(e.gain, t0 + 0.012)
      g.gain.setValueAtTime(e.gain, t0 + Math.max(0.02, dur - 0.08))
      g.gain.linearRampToValueAtTime(0.0001, t0 + dur)
      o.start(t0)
      o.stop(t0 + dur + 0.02)
      break
    }
    case 'lead': {
      const o = ctx.createOscillator()
      o.type = 'square'
      o.frequency.value = midiToHz(e.midi)
      const f = ctx.createBiquadFilter()
      f.type = 'lowpass'
      f.frequency.value = 2400
      o.connect(f).connect(g)
      env(g, t0, e.gain, 0.004, 0, t0 + dur)
      o.start(t0)
      o.stop(t0 + dur + 0.02)
      break
    }
    case 'bell': {
      // two inharmonic partials: glassy, slightly haunted
      for (const [ratio, amp] of [[1, 1], [2.76, 0.45]] as const) {
        const o = ctx.createOscillator()
        o.type = 'sine'
        o.frequency.value = midiToHz(e.midi) * ratio
        const gg = ctx.createGain()
        gg.connect(out)
        o.connect(gg)
        env(gg, t0, e.gain * amp, 0.004, 0, t0 + dur)
        o.start(t0)
        o.stop(t0 + dur + 0.02)
      }
      break
    }
    case 'pad': {
      for (const detune of [-7, 7]) {
        const o = ctx.createOscillator()
        o.type = 'sawtooth'
        o.frequency.value = midiToHz(e.midi)
        o.detune.value = detune
        const f = ctx.createBiquadFilter()
        f.type = 'lowpass'
        f.frequency.value = 800
        const gg = ctx.createGain()
        gg.connect(out)
        o.connect(f).connect(gg)
        gg.gain.setValueAtTime(0.0001, t0)
        gg.gain.linearRampToValueAtTime(e.gain * 0.5, t0 + Math.min(1.2, dur * 0.3))
        gg.gain.setValueAtTime(e.gain * 0.5, t0 + dur * 0.7)
        gg.gain.linearRampToValueAtTime(0.0001, t0 + dur)
        o.start(t0)
        o.stop(t0 + dur + 0.02)
      }
      break
    }
  }
}

/* ───────────────────────── sfx ───────────────────────── */

const playSfx = (ctx: Ctx, out: AudioNode, noise: AudioBuffer, e: SfxEvent) => {
  const t0 = sec(e.tMs)
  const dur = Math.max(0.04, sec(e.durMs))
  const g = ctx.createGain()
  g.connect(out)
  switch (e.kind) {
    case 'boom': {
      const o = ctx.createOscillator()
      o.type = 'sine'
      o.frequency.setValueAtTime(110, t0)
      o.frequency.exponentialRampToValueAtTime(30, t0 + 0.5)
      o.connect(g)
      env(g, t0, e.gain, 0.004, 0, t0 + dur)
      o.start(t0)
      o.stop(t0 + dur + 0.05)
      break
    }
    case 'pop': {
      const o = ctx.createOscillator()
      o.type = 'triangle'
      o.frequency.setValueAtTime(520, t0)
      o.frequency.exponentialRampToValueAtTime(190, t0 + 0.07)
      o.connect(g)
      env(g, t0, e.gain * 0.5, 0.002, 0, t0 + 0.09)
      o.start(t0)
      o.stop(t0 + 0.12)
      break
    }
    case 'whoosh':
    case 'riser': {
      const s = noiseSrc(ctx, noise, t0, dur, e.tMs * 0.21)
      const f = ctx.createBiquadFilter()
      f.type = 'bandpass'
      f.Q.value = 1.4
      const rising = e.kind === 'riser'
      f.frequency.setValueAtTime(rising ? 300 : 3600, t0)
      f.frequency.exponentialRampToValueAtTime(rising ? 5200 : 260, t0 + dur)
      s.connect(f).connect(g)
      g.gain.setValueAtTime(0.0001, t0)
      g.gain.linearRampToValueAtTime(e.gain * 0.6, t0 + dur * (rising ? 0.95 : 0.4))
      g.gain.linearRampToValueAtTime(0.0001, t0 + dur)
      break
    }
    case 'zap': {
      const o = ctx.createOscillator()
      o.type = 'sawtooth'
      o.frequency.setValueAtTime(1800, t0)
      o.frequency.exponentialRampToValueAtTime(90, t0 + dur * 0.8)
      const f = ctx.createBiquadFilter()
      f.type = 'lowpass'
      f.frequency.value = 3000
      o.connect(f).connect(g)
      env(g, t0, e.gain * 0.45, 0.003, 0, t0 + dur)
      o.start(t0)
      o.stop(t0 + dur + 0.02)
      break
    }
    case 'glitch': {
      for (let k = 0; k < 6; k++) {
        const o = ctx.createOscillator()
        o.type = 'square'
        o.frequency.value = 180 + ((k * 337 + e.tMs) % 1400)
        const gg = ctx.createGain()
        gg.connect(out)
        o.connect(gg)
        const a = t0 + (k * dur) / 6
        gg.gain.setValueAtTime(0.0001, a)
        gg.gain.linearRampToValueAtTime(e.gain * 0.18, a + 0.004)
        gg.gain.linearRampToValueAtTime(0.0001, a + dur / 8)
        o.start(a)
        o.stop(a + dur / 6)
      }
      break
    }
    case 'stitch-tick': {
      const o = ctx.createOscillator()
      o.type = 'triangle'
      o.frequency.value = 600 + e.variant * 700
      o.connect(g)
      env(g, t0, e.gain * 0.4, 0.001, 0, t0 + 0.05)
      o.start(t0)
      o.stop(t0 + 0.07)
      break
    }
    case 'sting': {
      // major-triad chime for the brand end card
      ;[0, 4, 7, 12].forEach((iv, i) => {
        const o = ctx.createOscillator()
        o.type = 'sine'
        o.frequency.value = midiToHz(72 + iv)
        const gg = ctx.createGain()
        gg.connect(out)
        o.connect(gg)
        env(gg, t0 + i * 0.07, e.gain * 0.3, 0.006, 0, t0 + i * 0.07 + dur)
        o.start(t0 + i * 0.07)
        o.stop(t0 + i * 0.07 + dur + 0.05)
      })
      break
    }
  }
}

/* ───────────────────────── mix ───────────────────────── */

/** Render the full reel soundtrack. Rejects if OfflineAudioContext is unavailable (callers decide how to degrade). */
export const mixReelAudio = async (plan: ReelPlan, opts: MixOptions = {}): Promise<ReelMix> => {
  if (typeof OfflineAudioContext === 'undefined') throw new Error('OfflineAudioContext is not available in this browser.')
  const sampleRate = opts.sampleRate ?? MIX_SAMPLE_RATE
  const schedule = planAudio(plan)
  const totalSec = sec(schedule.totalMs)

  // music: explicit bed > audio-engine bed > built-in procedural bed (an external bed is already normalised, so it runs hotter)
  let bed: AudioBuffer | null = null
  let musicSource = 'no music'
  if (opts.includeMusic !== false) {
    if (opts.musicBed) {
      bed = opts.musicBed
      musicSource = 'supplied bed'
    } else if (opts.musicBed === undefined) {
      const r = await renderReelMusicBed(plan)
      if (r) {
        bed = r.buffer
        musicSource = `${r.mood} bed (audio engine)`
      }
    }
    if (!bed) musicSource = 'built-in procedural bed'
  }

  const ctx = new OfflineAudioContext(2, Math.ceil(totalSec * sampleRate), sampleRate)
  const noise = makeNoise(ctx, 2, plan.seed ^ 0xa5a5)

  const master = ctx.createGain()
  const comp = ctx.createDynamicsCompressor()
  comp.threshold.value = -14
  comp.ratio.value = 3
  comp.attack.value = 0.005
  comp.release.value = 0.2
  master.connect(comp).connect(ctx.destination)

  // music bus with ducking automation + fade in / out
  const musicBus = ctx.createGain()
  musicBus.connect(master)
  // the audio engine's bed is peak-normalised to -12 dBFS (it is meant to sit under speech), so give it +8 dB on the bus: measured in
  // the exported MP4 this puts the reel at the same loudness as the built-in bed (mean about -21 dB) with peaks below -3 dB
  const musicVol = opts.musicVolume ?? (bed ? 2.4 : 0.3)
  const duckVol = musicVol * 0.38
  const bus = musicBus.gain
  bus.setValueAtTime(0.0001, 0)
  bus.linearRampToValueAtTime(musicVol, 0.5)
  for (const d of schedule.duck) {
    const a = sec(d.startMs)
    const b = sec(d.endMs)
    bus.setValueAtTime(musicVol, Math.max(0.5, a - 0.08))
    bus.linearRampToValueAtTime(duckVol, a)
    bus.setValueAtTime(duckVol, b)
    bus.linearRampToValueAtTime(musicVol, b + 0.2)
  }
  bus.setValueAtTime(musicVol, Math.max(0.6, totalSec - 1.1))
  bus.linearRampToValueAtTime(0.0001, totalSec)
  if (opts.includeMusic !== false) {
    if (bed) {
      const src = ctx.createBufferSource()
      src.buffer = bed
      src.loop = true
      src.connect(musicBus)
      src.start(0)
      src.stop(totalSec)
    } else for (const e of schedule.music) playMusic(ctx, musicBus, noise, e)
  }

  const sfxBus = ctx.createGain()
  sfxBus.gain.value = opts.sfxVolume ?? 0.5
  sfxBus.connect(master)
  if (opts.includeSfx !== false) for (const e of schedule.sfx) playSfx(ctx, sfxBus, noise, e)

  const voiceBus = ctx.createGain()
  voiceBus.gain.value = opts.voiceVolume ?? 1
  voiceBus.connect(master)
  let hasDialogue = false
  for (const d of schedule.dialogue) {
    const buf = plan.dialogueBuffers[d.sceneIndex]
    if (!buf) continue
    hasDialogue = true
    const src = ctx.createBufferSource()
    src.buffer = buf
    const g = ctx.createGain()
    src.connect(g).connect(voiceBus)
    const t0 = sec(d.startMs)
    const maxDur = sec(d.stopMs - d.startMs)
    const playDur = Math.min(buf.duration, maxDur)
    g.gain.setValueAtTime(1, t0)
    if (buf.duration > maxDur) {
      // clip would run into the next scene: trim with a short fade instead of a click
      g.gain.setValueAtTime(1, t0 + Math.max(0, playDur - 0.06))
      g.gain.linearRampToValueAtTime(0, t0 + playDur)
    }
    src.start(t0, 0, playDur)
  }

  const buffer = await ctx.startRendering()
  return { buffer, schedule, sampleRate, hasDialogue, musicSource }
}
