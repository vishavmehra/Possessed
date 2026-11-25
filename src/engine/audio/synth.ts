/**
 * Web Audio graph helpers shared by the sfx registry, the ambience scenes and the lab's offline meter.
 * Everything takes a `BaseAudioContext`, so the same builders run live (AudioContext), offline
 * (OfflineAudioContext — used by the lab to measure levels) and in Node tests (a recording fake).
 */
import {
  applyBreakpoints,
  clampPitch,
  generateImpulse,
  generateLoopableNoise,
  makeDistortionCurve,
  mulberry32,
  percEnvelope,
  type NoiseKind,
  type Rand,
} from './dsp'

// ---------------------------------------------------------------------------------------------
// Shared per-context resources
// ---------------------------------------------------------------------------------------------

const NOISE_SECONDS = 2.5
const NOISE_SEEDS: Record<NoiseKind, number> = { white: 0xa11ce, pink: 0xb0b, brown: 0xc0ffee }
// AudioBuffers are not tied to a context, so one set per sample rate is shared by the live and offline contexts.
const noiseCache = new Map<number, Partial<Record<NoiseKind, AudioBuffer>>>()

/** Loop-safe noise buffer, generated once per sample rate. Sources start at a random offset so repeats differ. */
export function getNoiseBuffer(ctx: BaseAudioContext, kind: NoiseKind): AudioBuffer {
  let perCtx = noiseCache.get(ctx.sampleRate)
  if (!perCtx) noiseCache.set(ctx.sampleRate, (perCtx = {}))
  let buf = perCtx[kind]
  if (!buf) {
    const length = Math.floor(ctx.sampleRate * NOISE_SECONDS)
    buf = ctx.createBuffer(1, length, ctx.sampleRate)
    buf.getChannelData(0).set(generateLoopableNoise(kind, length, mulberry32(NOISE_SEEDS[kind])))
    perCtx[kind] = buf
  }
  return buf
}

const curveCache = new Map<number, Float32Array<ArrayBuffer>>()
function distortionCurve(drive: number): Float32Array<ArrayBuffer> {
  const key = Math.round(drive * 100)
  let c = curveCache.get(key)
  if (!c) curveCache.set(key, (c = makeDistortionCurve(drive)))
  return c
}

export interface ReverbBus {
  /** connect sends here */
  input: GainNode
  convolver: ConvolverNode
  /** connect this to wherever the wet signal should go */
  output: GainNode
}

/** A short, dark, generated-impulse room (~1.3 s). The wet return level is set by the caller via `output.gain`. */
export function createReverb(ctx: BaseAudioContext, seconds = 1.3, seed = 7): ReverbBus {
  const input = ctx.createGain()
  const convolver = ctx.createConvolver()
  const output = ctx.createGain()
  const ir = generateImpulse(ctx.sampleRate, seconds, mulberry32(seed))
  const buf = ctx.createBuffer(ir.length, ir[0].length, ctx.sampleRate)
  ir.forEach((ch, i) => buf.getChannelData(i).set(ch))
  convolver.buffer = buf
  convolver.normalize = true
  output.gain.value = 0.7
  input.connect(convolver)
  convolver.connect(output)
  return { input, convolver, output }
}

/**
 * Glide an AudioParam to `target` from wherever it currently is (no jump, cancels pending automation).
 * Used for mute, ducking and live loop modulation. `timeConstant` is seconds (95% reached in ~3x).
 */
export function smoothTo(param: AudioParam, now: number, target: number, timeConstant: number): void {
  param.cancelScheduledValues(now)
  param.setValueAtTime(param.value, now)
  param.setTargetAtTime(target, now, Math.max(0.001, timeConstant))
}

// ---------------------------------------------------------------------------------------------
// Rig: everything a builder needs
// ---------------------------------------------------------------------------------------------

export interface RigInit {
  ctx: BaseAudioContext
  /** destination for this voice (a per-voice gain that is already wired to the bus) */
  out: AudioNode
  /** reverb send input, or null (reverb unavailable) */
  reverb: AudioNode | null
  /** absolute context time the sound starts */
  t0: number
  /** 0..1 */
  intensity: number
  /** frequency ratio */
  pitch: number
  rand: Rand
}

type Source = OscillatorNode | AudioBufferSourceNode

export class Rig {
  readonly ctx: BaseAudioContext
  readonly out: AudioNode
  readonly reverb: AudioNode | null
  readonly t0: number
  readonly intensity: number
  readonly pitch: number
  readonly rand: Rand
  /** latest scheduled source stop time (absolute) */
  endAt: number
  /** sources that run until explicitly stopped (loops, ambience beds) */
  readonly owned: Source[] = []

  constructor(init: RigInit) {
    this.ctx = init.ctx
    this.out = init.out
    this.reverb = init.reverb
    this.t0 = init.t0
    this.intensity = init.intensity
    this.pitch = clampPitch(init.pitch)
    this.rand = init.rand
    this.endAt = init.t0
  }

  /** seconds from t0 to the last scheduled source stop */
  get length(): number {
    return this.endAt - this.t0
  }

  touch(absoluteTime: number): void {
    if (absoluteTime > this.endAt) this.endAt = absoluteTime
  }

  noise(kind: NoiseKind): AudioBuffer {
    return getNoiseBuffer(this.ctx, kind)
  }

  own(src: Source): void {
    this.owned.push(src)
  }

  /** stop every owned (continuous) source at absolute time `at` */
  stopOwned(at: number): void {
    for (const s of this.owned) {
      try {
        s.stop(at)
      } catch {
        /* already stopped */
      }
    }
    this.owned.length = 0
  }
}

// ---------------------------------------------------------------------------------------------
// Voices
// ---------------------------------------------------------------------------------------------

export interface FilterSpec {
  type: BiquadFilterType
  freq: number
  /** sweep target (exponential) */
  freqEnd?: number
  /** sweep time in seconds (default: the voice duration) */
  sweep?: number
  q?: number
}

interface VoiceCommon {
  /** seconds after rig.t0 */
  at?: number
  /** seconds, attack + decay */
  dur: number
  peak: number
  attack?: number
  curve?: 'exp' | 'lin'
  filter?: FilterSpec
  /** soft-clip drive, 0 = none */
  distort?: number
  /** amplitude LFO: depth 0..1 */
  tremolo?: { rate: number; depth: number }
  /** reverb send 0..1 */
  send?: number
  /** -1..1 */
  pan?: number
  /** override destination */
  to?: AudioNode
}

export interface ToneSpec extends VoiceCommon {
  type?: OscillatorType
  freq: number
  freqEnd?: number
  glide?: number
  glideCurve?: 'exp' | 'lin'
  /** cents */
  detune?: number
  /** pitch wobble: depth in Hz */
  vibrato?: { rate: number; depth: number }
  /** ignore rig.pitch (for tuned material that must stay on pitch) */
  fixed?: boolean
}

export interface NoiseSpec extends VoiceCommon {
  kind?: NoiseKind
}

const TAIL = 0.02 // sources stop this long after their envelope ends

function makeFilter(ctx: BaseAudioContext, f: FilterSpec, t: number, dur: number): BiquadFilterNode {
  const bq = ctx.createBiquadFilter()
  bq.type = f.type
  bq.Q.value = f.q ?? 0.707
  bq.frequency.setValueAtTime(f.freq, t)
  if (f.freqEnd !== undefined && f.freqEnd !== f.freq) {
    bq.frequency.exponentialRampToValueAtTime(f.freqEnd, t + (f.sweep ?? dur))
  }
  return bq
}

/** Source -> [filter] -> [shaper] -> [tremolo] -> envelope -> [pan] -> out (+ reverb send). */
function wireVoice(rig: Rig, src: Source, spec: VoiceCommon, t: number, stopAt: number): void {
  const { ctx } = rig
  let node: AudioNode = src
  if (spec.filter) {
    const f = makeFilter(ctx, spec.filter, t, spec.dur)
    node.connect(f)
    node = f
  }
  if (spec.distort) {
    const sh = ctx.createWaveShaper()
    sh.curve = distortionCurve(spec.distort)
    node.connect(sh)
    node = sh
  }
  if (spec.tremolo && spec.tremolo.depth > 0) {
    const d = Math.min(0.95, spec.tremolo.depth)
    const tg = ctx.createGain()
    tg.gain.value = 1 - d
    const lfo = ctx.createOscillator()
    lfo.frequency.value = spec.tremolo.rate
    const lg = ctx.createGain()
    lg.gain.value = d
    lfo.connect(lg)
    lg.connect(tg.gain)
    lfo.start(t)
    lfo.stop(stopAt)
    node.connect(tg)
    node = tg
  }
  const env = ctx.createGain()
  applyBreakpoints(env.gain, percEnvelope({ peak: spec.peak, attack: spec.attack ?? 0.004, dur: spec.dur, curve: spec.curve }, t))
  node.connect(env)
  let tail: AudioNode = env
  if (spec.pan) {
    const p = ctx.createStereoPanner()
    p.pan.value = Math.max(-1, Math.min(1, spec.pan))
    env.connect(p)
    tail = p
  }
  tail.connect(spec.to ?? rig.out)
  if (spec.send && rig.reverb) {
    const s = ctx.createGain()
    s.gain.value = spec.send
    tail.connect(s)
    s.connect(rig.reverb)
  }
}

/** One enveloped oscillator note. */
export function tone(rig: Rig, spec: ToneSpec): OscillatorNode {
  const { ctx } = rig
  const t = rig.t0 + (spec.at ?? 0)
  const stopAt = t + spec.dur + TAIL
  const mul = spec.fixed ? 1 : rig.pitch
  const osc = ctx.createOscillator()
  osc.type = spec.type ?? 'sine'
  osc.frequency.setValueAtTime(spec.freq * mul, t)
  if (spec.freqEnd !== undefined) {
    const when = t + (spec.glide ?? spec.dur)
    if (spec.glideCurve === 'lin') osc.frequency.linearRampToValueAtTime(spec.freqEnd * mul, when)
    else osc.frequency.exponentialRampToValueAtTime(spec.freqEnd * mul, when)
  }
  if (spec.detune) osc.detune.value = spec.detune
  if (spec.vibrato) {
    const lfo = ctx.createOscillator()
    lfo.frequency.value = spec.vibrato.rate
    const lg = ctx.createGain()
    lg.gain.value = spec.vibrato.depth * mul
    lfo.connect(lg)
    lg.connect(osc.frequency)
    lfo.start(t)
    lfo.stop(stopAt)
  }
  wireVoice(rig, osc, spec, t, stopAt)
  osc.start(t)
  osc.stop(stopAt)
  rig.touch(stopAt)
  return osc
}

/** One enveloped burst of (filtered) noise. */
export function noiseHit(rig: Rig, spec: NoiseSpec): AudioBufferSourceNode {
  const { ctx } = rig
  const t = rig.t0 + (spec.at ?? 0)
  const stopAt = t + spec.dur + TAIL
  const src = ctx.createBufferSource()
  const buf = rig.noise(spec.kind ?? 'white')
  src.buffer = buf
  src.loop = true
  wireVoice(rig, src, spec, t, stopAt)
  src.start(t, rig.rand() * Math.max(0.001, buf.duration - 0.01))
  src.stop(stopAt)
  rig.touch(stopAt)
  return src
}

export interface PartialSpec {
  ratio: number
  gain: number
  /** seconds */
  dur: number
}

/** Struck-metal / bell: a set of inharmonic partials, each with its own decay. */
export function strike(
  rig: Rig,
  base: number,
  partials: readonly PartialSpec[],
  opts: { at?: number; peak: number; send?: number; attack?: number; fixed?: boolean; detuneCents?: number } = { peak: 0.2 },
): void {
  for (const p of partials) {
    tone(rig, {
      freq: base * p.ratio,
      at: opts.at,
      dur: p.dur,
      peak: opts.peak * p.gain,
      attack: opts.attack ?? 0.003,
      send: opts.send,
      fixed: opts.fixed,
    })
    if (opts.detuneCents && p.ratio === 1) {
      tone(rig, {
        freq: base * p.ratio,
        at: opts.at,
        dur: p.dur,
        peak: opts.peak * p.gain * 0.7,
        attack: opts.attack ?? 0.003,
        detune: opts.detuneCents,
        send: opts.send,
        fixed: opts.fixed,
      })
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Continuous voices (loops + ambience beds). Run until rig.stopOwned().
// ---------------------------------------------------------------------------------------------

/** A low-frequency oscillator modulating an AudioParam. `depth` is in the param's own units. */
export function lfoTo(rig: Rig, param: AudioParam, opts: { rate: number; depth: number; type?: OscillatorType }): OscillatorNode {
  const { ctx } = rig
  const lfo = ctx.createOscillator()
  lfo.type = opts.type ?? 'sine'
  lfo.frequency.value = opts.rate
  const g = ctx.createGain()
  g.gain.value = opts.depth
  lfo.connect(g)
  g.connect(param)
  lfo.start(rig.t0)
  rig.own(lfo)
  return lfo
}

export interface DroneSpec {
  type?: OscillatorType
  freq: number
  gain: number
  detune?: number
  filter?: FilterSpec
  /** connect here instead of rig.out */
  to?: AudioNode
}

/** A sustained oscillator. Returns its gain node so callers can modulate it. */
export function drone(rig: Rig, spec: DroneSpec): { osc: OscillatorNode; gain: GainNode } {
  const { ctx } = rig
  const osc = ctx.createOscillator()
  osc.type = spec.type ?? 'sine'
  osc.frequency.value = spec.freq
  if (spec.detune) osc.detune.value = spec.detune
  let node: AudioNode = osc
  if (spec.filter) {
    const f = makeFilter(ctx, spec.filter, rig.t0, 1)
    node.connect(f)
    node = f
  }
  const gain = ctx.createGain()
  gain.gain.value = spec.gain
  node.connect(gain)
  gain.connect(spec.to ?? rig.out)
  osc.start(rig.t0)
  rig.own(osc)
  return { osc, gain }
}

export interface BedSpec {
  kind?: NoiseKind
  gain: number
  filter?: FilterSpec
  filter2?: FilterSpec
  to?: AudioNode
}

/** A sustained noise bed. Returns the gain and (last) filter so callers can modulate them. */
export function bed(rig: Rig, spec: BedSpec): { src: AudioBufferSourceNode; gain: GainNode; filter: BiquadFilterNode | null } {
  const { ctx } = rig
  const src = ctx.createBufferSource()
  const buf = rig.noise(spec.kind ?? 'pink')
  src.buffer = buf
  src.loop = true
  let node: AudioNode = src
  let filter: BiquadFilterNode | null = null
  for (const f of [spec.filter, spec.filter2]) {
    if (!f) continue
    filter = makeFilter(ctx, f, rig.t0, 1)
    node.connect(filter)
    node = filter
  }
  const gain = ctx.createGain()
  gain.gain.value = spec.gain
  node.connect(gain)
  gain.connect(spec.to ?? rig.out)
  src.start(rig.t0, rig.rand() * Math.max(0.001, buf.duration - 0.01))
  rig.own(src)
  return { src, gain, filter }
}
