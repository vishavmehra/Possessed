/**
 * Offline level metering for the lab page: renders a sound (or a few seconds of an ambience scene) through the
 * exact builders and bus gains used live, via OfflineAudioContext, and reports peak / RMS in dBFS.
 * This is how levels are verified without ears. Browser-only (OfflineAudioContext); not imported by the app.
 * Measured BEFORE the master compressor, at the default master volume.
 */
import { DEFAULT_INTENSITY, dbToGain, gainToDb, intensityGain, mulberry32 } from './dsp'
import { AMBIENCE_BUS, DEFAULT_MASTER_VOLUME, SFX_BUS } from './engine'
import { SCENES, type SceneName } from './scenes'
import { SFX_DEFS, type SfxName } from './sfxRegistry'
import { Rig, createReverb } from './synth'

export interface Measurement {
  /** dBFS (post bus + default master volume, pre compressor) */
  peakDb: number
  rmsDb: number
  /** seconds from start to the last scheduled source stop; null for loops / beds */
  lengthSec: number | null
}

const SAMPLE_RATE = 44100
const REVERB_TAIL = 1.4

function analyse(buf: AudioBuffer, fromSec: number, toSec: number): { peakDb: number; rmsDb: number } {
  let peak = 0
  let sum = 0
  let n = 0
  const a = Math.max(0, Math.floor(fromSec * buf.sampleRate))
  const b = Math.min(buf.length, Math.floor(toSec * buf.sampleRate))
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c)
    for (let i = 0; i < buf.length; i++) {
      const v = Math.abs(d[i])
      if (v > peak) peak = v
    }
    for (let i = a; i < b; i++) {
      sum += d[i] * d[i]
      n++
    }
  }
  return { peakDb: gainToDb(peak), rmsDb: gainToDb(Math.sqrt(sum / Math.max(1, n))) }
}

export async function measureSfx(name: SfxName, opts: { intensity?: number; pitch?: number } = {}): Promise<Measurement> {
  const def = SFX_DEFS[name]
  const intensity = opts.intensity ?? def.defaultIntensity ?? DEFAULT_INTENSITY
  const loop = def.kind === 'loop'
  const seconds = loop ? 2 : def.maxDurationSec + REVERB_TAIL
  const ctx = new OfflineAudioContext(2, Math.ceil(SAMPLE_RATE * (seconds + 0.1)), SAMPLE_RATE)
  const bus = ctx.createGain()
  bus.gain.value = SFX_BUS * DEFAULT_MASTER_VOLUME
  bus.connect(ctx.destination)
  const reverb = createReverb(ctx)
  reverb.output.connect(bus)
  const out = ctx.createGain()
  out.gain.value = loop ? 1 : intensityGain(intensity) * dbToGain(def.trimDb ?? 0)
  out.connect(bus)
  const rig = new Rig({ ctx, out, reverb: reverb.input, t0: 0.01, intensity, pitch: opts.pitch ?? 1, rand: mulberry32(1) })
  def.build(rig)
  const rendered = await ctx.startRendering()
  const end = loop ? seconds : rig.endAt
  return { ...analyse(rendered, 0, end), lengthSec: loop ? null : rig.length }
}

export async function measureScene(name: SceneName, seconds = 4): Promise<Measurement> {
  const ctx = new OfflineAudioContext(2, Math.ceil(SAMPLE_RATE * seconds), SAMPLE_RATE)
  const bus = ctx.createGain()
  bus.gain.value = AMBIENCE_BUS * DEFAULT_MASTER_VOLUME
  bus.connect(ctx.destination)
  const out = ctx.createGain()
  out.connect(bus)
  const reverb = createReverb(ctx)
  reverb.output.connect(bus)
  const rig = new Rig({ ctx, out, reverb: reverb.input, t0: 0, intensity: 0.8, pitch: 1, rand: mulberry32(2) })
  SCENES[name].build(rig)
  const rendered = await ctx.startRendering()
  return { ...analyse(rendered, 1, seconds), lengthSec: null }
}
