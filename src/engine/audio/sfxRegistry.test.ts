import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { mulberry32 } from './dsp'
import { MAX_ONESHOT_SECONDS, METER_THRESHOLD_INTENSITY, SFX_DEFS, SFX_NAMES, type LoopDef, type OneShotDef, type SfxName } from './sfxRegistry'
import { Rig } from './synth'
import { FakeAudioContext, FakeGain, auditSources } from './testing/fakeAudio'

/** The sounds the brief asked for. If one is renamed or dropped this fails loudly. */
const REQUIRED: SfxName[] = [
  'ritualHum',
  'summonWhoosh',
  'scanPing',
  'liftOff',
  'possessionGlitch',
  'poke',
  'blinkTick',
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
]

const oneShots = SFX_NAMES.filter((n) => SFX_DEFS[n].kind === 'oneshot')

function makeRig(opts: { intensity?: number; pitch?: number; seed?: number } = {}) {
  const ctx = new FakeAudioContext()
  const out = ctx.createGain()
  const rig = new Rig({
    ctx: ctx.asReal(),
    out: out as unknown as AudioNode,
    reverb: ctx.createGain() as unknown as AudioNode,
    t0: 1,
    intensity: opts.intensity ?? 0.8,
    pitch: opts.pitch ?? 1,
    rand: mulberry32(opts.seed ?? 1),
  })
  return { ctx, rig, out }
}

describe('registry completeness', () => {
  it('SFX_NAMES has no duplicates and matches the registry keys exactly', () => {
    expect(new Set(SFX_NAMES).size).toBe(SFX_NAMES.length)
    expect([...Object.keys(SFX_DEFS)].sort()).toEqual([...SFX_NAMES].sort())
  })

  it('contains every sound the brief asked for', () => {
    for (const n of REQUIRED) expect(SFX_NAMES).toContain(n)
  })

  it('every name has a builder, a label and a description', () => {
    for (const n of SFX_NAMES) {
      const d = SFX_DEFS[n]
      expect(typeof d.build, n).toBe('function')
      expect(d.label.length, n).toBeGreaterThan(0)
      expect(d.description.length, n).toBeGreaterThan(10)
      expect(d.minGapMs, n).toBeGreaterThanOrEqual(0)
    }
  })

  it('ritualHum is the only loop', () => {
    expect(SFX_NAMES.filter((n) => SFX_DEFS[n].kind === 'loop')).toEqual(['ritualHum'])
  })

  it('declared one-shot durations are within the 2.5 s limit', () => {
    for (const n of oneShots) {
      const d = SFX_DEFS[n] as OneShotDef
      expect(d.maxDurationSec, n).toBeGreaterThan(0)
      expect(d.maxDurationSec, n).toBeLessThan(MAX_ONESHOT_SECONDS)
    }
  })

  it('static level trims are small balancing tweaks, not hidden gain staging', () => {
    for (const n of SFX_NAMES) expect(Math.abs(SFX_DEFS[n].trimDb ?? 0), n).toBeLessThanOrEqual(9)
  })

  it('meter threshold intensities are ordered 50 < 80 < 100', () => {
    expect(METER_THRESHOLD_INTENSITY[50]).toBeLessThan(METER_THRESHOLD_INTENSITY[80])
    expect(METER_THRESHOLD_INTENSITY[80]).toBeLessThan(METER_THRESHOLD_INTENSITY[100])
  })
})

describe('one-shot builders', () => {
  it.each(oneShots)('%s: builds valid automation, stays within its declared duration, every source starts and stops', (name) => {
    const def = SFX_DEFS[name] as OneShotDef
    const { ctx, rig } = makeRig()
    def.build(rig)
    expect(ctx.sources.length, 'makes sound').toBeGreaterThan(0)
    const { lastStop, problems } = auditSources(ctx)
    expect(problems).toEqual([])
    expect(rig.length).toBeGreaterThan(0)
    expect(rig.length).toBeLessThanOrEqual(def.maxDurationSec)
    expect(lastStop - 1).toBeCloseTo(rig.length, 6)
  })

  it('property: any intensity / pitch / random seed builds without invalid automation and respects the duration limit', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...oneShots),
        fc.double({ min: 0, max: 1, noNaN: true }),
        fc.double({ min: 0.25, max: 4, noNaN: true }),
        fc.integer({ min: 0, max: 0xffffff }),
        (name, intensity, pitch, seed) => {
          const def = SFX_DEFS[name] as OneShotDef
          const { ctx, rig } = makeRig({ intensity, pitch, seed })
          def.build(rig)
          const { problems } = auditSources(ctx)
          return problems.length === 0 && rig.length <= def.maxDurationSec && rig.length < MAX_ONESHOT_SECONDS
        },
      ),
      { numRuns: 400 },
    )
  })

  it('property: the same seed gives the same sound (deterministic builders)', () => {
    fc.assert(
      fc.property(fc.constantFrom(...oneShots), fc.integer({ min: 0, max: 0xffffff }), (name, seed) => {
        const a = makeRig({ seed })
        const b = makeRig({ seed })
        ;(SFX_DEFS[name] as OneShotDef).build(a.rig)
        ;(SFX_DEFS[name] as OneShotDef).build(b.rig)
        return a.ctx.sources.length === b.ctx.sources.length && a.rig.endAt === b.rig.endAt
      }),
    )
  })

  it('poke varies its pitch between plays (and only through the injected rand)', () => {
    const firstFreq = (seed: number) => {
      const { ctx, rig } = makeRig({ seed })
      ;(SFX_DEFS.poke as OneShotDef).build(rig)
      return (ctx.sources[0] as unknown as { frequency: { events: { value: number }[] } }).frequency.events[0].value
    }
    const freqs = new Set([1, 2, 3, 4, 5, 6].map(firstFreq))
    expect(freqs.size).toBeGreaterThan(3)
  })

  it('the pitch option transposes tuned sounds', () => {
    const f = (pitch: number) => {
      const { ctx, rig } = makeRig({ pitch })
      ;(SFX_DEFS.scanPing as OneShotDef).build(rig)
      return (ctx.sources[0] as unknown as { frequency: { events: { value: number }[] } }).frequency.events[0].value
    }
    expect(f(2) / f(1)).toBeCloseTo(2, 6)
    expect(f(0.5) / f(1)).toBeCloseTo(0.5, 6)
  })

  it('meterThreshold gets bigger with intensity (more layers at 80 and 100)', () => {
    const count = (i: number) => {
      const { ctx, rig } = makeRig({ intensity: i })
      ;(SFX_DEFS.meterThreshold as OneShotDef).build(rig)
      return ctx.sources.length
    }
    expect(count(0.5)).toBeLessThan(count(0.8))
    expect(count(0.8)).toBeLessThan(count(1))
  })

  it('blinkTick is very quiet and uiPress is not', () => {
    const peakOf = (name: SfxName) => {
      const { ctx, rig } = makeRig()
      ;(SFX_DEFS[name] as OneShotDef).build(rig)
      let peak = 0
      for (const g of ctx.gains) for (const e of g.gain.events) if (e.kind === 'lin') peak = Math.max(peak, e.value)
      return peak
    }
    expect(peakOf('blinkTick')).toBeLessThan(0.06)
    expect(peakOf('uiPress')).toBeGreaterThan(0.1)
  })
})

describe('ritualHum (loop)', () => {
  it('builds, can be modulated live, and stop() ends every source', () => {
    const def = SFX_DEFS.ritualHum as LoopDef
    const { ctx, rig } = makeRig()
    const controls = def.build(rig)
    expect(ctx.sources.length).toBeGreaterThan(5)
    // running: everything started, nothing has a stop time yet
    expect(ctx.sources.every((s) => s.startTime !== null && s.stopTime === null)).toBe(true)
    expect(() => controls.setIntensity(0.2)).not.toThrow()
    expect(() => controls.setIntensity(1)).not.toThrow()
    ctx.currentTime = 1.5
    controls.stop(0.6)
    const { problems, lastStop } = auditSources(ctx)
    expect(problems).toEqual([])
    expect(lastStop).toBeGreaterThan(1.5)
    expect(lastStop).toBeLessThan(1.5 + 0.6 * 1.3 + 0.1)
  })

  it('stays modest in level at full intensity (master gain target <= 0.4)', () => {
    const { ctx, rig } = makeRig({ intensity: 1 })
    ;(SFX_DEFS.ritualHum as LoopDef).build(rig)
    const peakTargets = ctx.gains.flatMap((g: FakeGain) => g.gain.events.filter((e) => e.kind === 'lin').map((e) => e.value))
    expect(Math.max(...peakTargets)).toBeLessThanOrEqual(0.4)
  })
})
