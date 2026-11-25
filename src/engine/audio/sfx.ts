/**
 * Sfx player: turns a registry name into sound. Safe to call from anywhere, any time:
 * it silently no-ops before the audio context is unlocked, while muted, while the tab is hidden,
 * when Web Audio is unavailable, or when the sound is rate-limited. It never throws into UI code.
 *
 *   sfx.play('uiPress')
 *   sfx.play('poke', { pitch: 1.2, pan: -0.3 })
 *   const hum = sfx.play('ritualHum'); hum.setIntensity(0.9); hum.stop(800)
 */
import { DEFAULT_INTENSITY, clamp, clampPan, clampPitch, dbToGain, intensityGain } from './dsp'
import type { AudioEngine } from './engine'
import { SFX_DEFS, meterThresholdIntensity, type LoopControls, type SfxName } from './sfxRegistry'
import { Rig } from './synth'

export interface PlayOptions {
  /** 0..1, default per sound (usually 0.8). Scales loudness (and brightness for a few sounds). */
  intensity?: number
  /** frequency ratio, 1 = as designed (0.5 = an octave down). Clamped to 0.25..4. */
  pitch?: number
  /** -1 (left) .. 1 (right) */
  pan?: number
  /** start this many seconds from now */
  delaySec?: number
}

export interface SfxHandle {
  readonly name: SfxName
  /** true while the sound is still playing (always false for no-op handles) */
  readonly active: boolean
  /** live modulation of loops (ritualHum). No-op for one-shots. */
  setIntensity(intensity: number): void
  /** fade out and stop. Loops default to 600 ms, one-shots to 40 ms. */
  stop(fadeMs?: number): void
}

export type PlayFn = (name: SfxName, options?: PlayOptions) => SfxHandle

export interface SfxPlayer {
  play: PlayFn
  /** stop every running instance of `name` */
  stop(name: SfxName, fadeMs?: number): void
  stopAll(fadeMs?: number): void
  readonly activeVoices: number
}

export interface SfxPlayerOptions {
  now?: () => number
  /** soft polyphony limit; low-priority sounds are dropped beyond it, everything is dropped beyond +8 */
  maxVoices?: number
}

const NOOP_HANDLES = new Map<SfxName, SfxHandle>()
function noopHandle(name: SfxName): SfxHandle {
  let h = NOOP_HANDLES.get(name)
  if (!h) {
    h = { name, active: false, setIntensity() {}, stop() {} }
    NOOP_HANDLES.set(name, h)
  }
  return h
}

interface Voice {
  name: SfxName
  out: GainNode
  panner: StereoPannerNode | null
  rig: Rig
  loop: LoopControls | null
  timer: ReturnType<typeof setTimeout> | null
  stopping: boolean
  done: boolean
  handle: SfxHandle
}

const warned = new Set<string>()

export function createSfxPlayer(engine: AudioEngine, options: SfxPlayerOptions = {}): SfxPlayer {
  const now = options.now ?? (() => (typeof performance !== 'undefined' ? performance.now() : Date.now()))
  const maxVoices = options.maxVoices ?? 28
  const voices = new Set<Voice>()
  const loops = new Map<SfxName, Voice>()
  const lastStart = new Map<SfxName, number>()

  const cleanup = (v: Voice) => {
    if (v.done) return
    v.done = true
    if (v.timer) clearTimeout(v.timer)
    v.timer = null
    try {
      v.panner?.disconnect()
      v.out.disconnect()
    } catch {
      /* already disconnected */
    }
    voices.delete(v)
    if (loops.get(v.name) === v) loops.delete(v.name)
  }

  const scheduleCleanup = (v: Voice, ms: number) => {
    if (v.timer) clearTimeout(v.timer)
    v.timer = setTimeout(() => cleanup(v), Math.max(0, ms))
  }

  const stopVoice = (v: Voice, fadeMs?: number) => {
    if (v.done || v.stopping) return
    v.stopping = true
    if (loops.get(v.name) === v) loops.delete(v.name)
    const g = engine.graph()
    if (v.loop) {
      const fade = fadeMs ?? 600
      try {
        v.loop.stop(fade / 1000)
      } catch {
        /* ignore */
      }
      scheduleCleanup(v, fade * 1.3 + 150)
    } else {
      const fade = fadeMs ?? 40
      if (g) {
        const t = g.ctx.currentTime
        v.out.gain.cancelScheduledValues(t)
        v.out.gain.setValueAtTime(v.out.gain.value, t)
        v.out.gain.linearRampToValueAtTime(0, t + Math.max(0.005, fade / 1000))
      }
      scheduleCleanup(v, fade + 60)
    }
  }

  const play: PlayFn = (name, opts = {}) => {
    const def = SFX_DEFS[name]
    if (!def) return noopHandle(name)
    if (!engine.canPlay()) return noopHandle(name)
    const g = engine.graph()
    if (!g) return noopHandle(name)

    const existing = loops.get(name)
    if (def.kind === 'loop' && existing && !existing.stopping) {
      if (opts.intensity !== undefined) existing.handle.setIntensity(opts.intensity)
      return existing.handle
    }

    const t = now()
    if (def.minGapMs > 0) {
      const last = lastStart.get(name)
      if (last !== undefined && t - last < def.minGapMs) return noopHandle(name)
    }
    const busy = voices.size
    if (def.kind === 'oneshot' && ((def.priority === 'low' && busy >= maxVoices) || busy >= maxVoices + 8)) {
      return noopHandle(name)
    }

    const { ctx } = g
    const intensity = clamp(opts.intensity ?? def.defaultIntensity ?? DEFAULT_INTENSITY, 0, 1)
    const pan = clampPan(opts.pan ?? 0)
    const startAt = ctx.currentTime + 0.005 + Math.max(0, opts.delaySec ?? 0)

    const out = ctx.createGain()
    out.gain.value = def.kind === 'loop' ? 1 : intensityGain(intensity) * dbToGain(def.trimDb ?? 0)
    let panner: StereoPannerNode | null = null
    if (pan !== 0 && typeof ctx.createStereoPanner === 'function') {
      panner = ctx.createStereoPanner()
      panner.pan.value = pan
      out.connect(panner)
      panner.connect(g.sfxIn)
    } else {
      out.connect(g.sfxIn)
    }

    const rig = new Rig({
      ctx,
      out,
      reverb: g.reverbIn,
      t0: startAt,
      intensity,
      pitch: clampPitch(opts.pitch ?? 1),
      rand: engine.rand,
    })

    const voice: Voice = {
      name,
      out,
      panner,
      rig,
      loop: null,
      timer: null,
      stopping: false,
      done: false,
      handle: undefined as unknown as SfxHandle,
    }
    voice.handle = {
      name,
      get active() {
        return !voice.done && !voice.stopping
      },
      setIntensity(i) {
        if (!voice.done && !voice.stopping) voice.loop?.setIntensity(clamp(i, 0, 1))
      },
      stop: (fadeMs) => stopVoice(voice, fadeMs),
    }

    try {
      if (def.kind === 'loop') {
        voice.loop = def.build(rig)
        loops.set(name, voice)
      } else {
        def.build(rig)
        scheduleCleanup(voice, (rig.endAt - ctx.currentTime) * 1000 + 200)
      }
    } catch (err) {
      cleanup(voice)
      if (!warned.has(name)) {
        warned.add(name)
        console.warn(`[audio] sfx "${name}" failed to build`, err)
      }
      return noopHandle(name)
    }
    voices.add(voice)
    lastStart.set(name, t)
    return voice.handle
  }

  return {
    play,
    stop(name, fadeMs) {
      for (const v of [...voices]) if (v.name === name) stopVoice(v, fadeMs)
    },
    stopAll(fadeMs) {
      for (const v of [...voices]) stopVoice(v, fadeMs)
    },
    get activeVoices() {
      return voices.size
    },
  }
}

/** Possession Meter helper: plays the threshold cue at the right intensity (50 / 80 / 100). Each threshold fires once; that is the meter's job. */
export function playMeterThreshold(player: Pick<SfxPlayer, 'play'>, threshold: number): SfxHandle {
  return player.play('meterThreshold', { intensity: meterThresholdIntensity(threshold) })
}
