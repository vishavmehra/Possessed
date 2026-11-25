import fc from 'fast-check'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MIN_GAIN, applyBreakpoints, mulberry32 } from './dsp'
import {
  INSTRUMENTS,
  LIVE_SEGMENT_BARS,
  auditionBuffer,
  buildBed,
  createMusicPlayer,
  fadeBreakpoints,
  normalizeDuckRanges,
  normalizePeak,
  peakDb,
  renderMusicBed,
  scheduleEvents,
  type DuckRange,
} from './music'
import { MUSIC_MOODS, planMusic, type InstId, type MusicEvent } from './musicPlan'
import { Rig } from './synth'
import { FakeAudioContext, FakeBuffer, FakeGain, FakeParam, auditSources } from './testing/fakeAudio'
import { makeHarness } from './testing/harness'
import { createSfxPlayer, playMeterThreshold } from './sfx'
import { meterThresholdIntensity } from './sfxRegistry'

const factoryTo = (log: FakeOffline[]) => (ch: number, len: number, sr: number) => {
  const c = new FakeOffline(ch, len, sr)
  log.push(c)
  return c as unknown as OfflineAudioContext
}
const SR = 8000 // tiny sample rate keeps the fake noise/impulse generation cheap

class FakeOffline extends FakeAudioContext {
  constructor(
    readonly channels: number,
    readonly length: number,
    sr: number,
    private readonly fill: (i: number) => number = (i) => 0.1 * Math.sin(i * 0.01),
  ) {
    super()
    this.sampleRate = sr
  }
  async startRendering() {
    const b = new FakeBuffer(this.channels, this.length, this.sampleRate)
    for (let c = 0; c < this.channels; c++) {
      const d = b.getChannelData(c)
      for (let i = 0; i < this.length; i++) d[i] = this.fill(i)
    }
    return b
  }
}

/**
 * An offline context that honours suspend(time) like the real one: startRendering walks the suspend points in order,
 * resolves each (so renderMusicBed's handler schedules the next chunk) and records how many voices existed at that moment.
 */
class SuspendableOffline extends FakeOffline {
  pending: { time: number; resolve(): void; reject(e: Error): void }[] = []
  checkpoints: { time: number; count: number }[] = []
  constructor(
    channels: number,
    length: number,
    sr: number,
    private readonly refuse = false,
  ) {
    super(channels, length, sr)
  }
  override suspend(time?: number): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      this.pending.push({ time: time ?? 0, resolve, reject })
      if (this.refuse) reject(new Error('InvalidStateError'))
    })
  }
  override async startRendering() {
    for (const p of [...this.pending].sort((a, b) => a.time - b.time)) {
      this.currentTime = p.time
      this.checkpoints.push({ time: p.time, count: this.sources.length })
      p.resolve()
      for (let i = 0; i < 5; i++) await Promise.resolve() // let the .then handler run
    }
    return super.startRendering()
  }
}

const rigFor = (ctx: FakeAudioContext) =>
  new Rig({ ctx: ctx.asReal(), out: ctx.createGain() as unknown as AudioNode, reverb: ctx.createGain() as unknown as AudioNode, t0: 0, intensity: 1, pitch: 1, rand: mulberry32(3) })

describe('instruments', () => {
  const ids = Object.keys(INSTRUMENTS) as InstId[]

  it.each(ids)('%s schedules valid automation (strict fake) and every source starts and stops', (id) => {
    const ctx = new FakeAudioContext()
    const rig = rigFor(ctx)
    const dry = ctx.createGain()
    const pumped = ctx.createGain()
    const ev: MusicEvent = { t: 0.25, dur: 0.6, track: 'lead', inst: id, midi: 62, vel: 0.8 }
    expect(() => INSTRUMENTS[id](rig, ev, { dry: dry as unknown as AudioNode, pumped: pumped as unknown as GainNode })).not.toThrow()
    const { problems } = auditSources(ctx)
    expect(problems).toEqual([])
  })

  it('every instrument id used by any mood has an implementation', () => {
    for (const m of MUSIC_MOODS) for (const e of planMusic(m, 1, 30).events) expect(INSTRUMENTS[e.inst], `${m}:${e.inst}`).toBeTypeOf('function')
  })
})

describe('buildBed (shared by offline render and tests)', () => {
  it.each(MUSIC_MOODS)('%s: whole bed schedules with valid automation across seeds; sources are bounded by duration + tails', (mood) => {
    for (const seed of [1, 42, 977]) {
      const ctx = new FakeAudioContext()
      ctx.sampleRate = SR
      const plan = planMusic(mood, seed, 12)
      const { endAt } = buildBed(ctx.asReal(), plan, { duck: [{ startSec: 3, endSec: 5 }], fadeInSec: 0.25, fadeOutSec: 1.5, rand: mulberry32(seed) })
      const { problems, lastStop } = auditSources(ctx)
      expect(problems).toEqual([])
      expect(ctx.sources.length).toBeGreaterThan(20)
      expect(lastStop).toBeLessThanOrEqual(12 + 3.5)
      expect(endAt).toBeGreaterThan(0)
    }
  })

  it('hype ducks its pumped bus on each kick (setValue then ramp back), other moods leave it alone', () => {
    const run = (mood: (typeof MUSIC_MOODS)[number]) => {
      const ctx = new FakeAudioContext()
      ctx.sampleRate = SR
      const plan = planMusic(mood, 1, 8)
      buildBed(ctx.asReal(), plan, { fadeInSec: 0.2, fadeOutSec: 0.5, rand: mulberry32(1) })
      return { ctx, kicks: plan.events.filter((e) => e.track === 'kick').length }
    }
    const h = run('hype')
    const pumpedGains = h.ctx.gains.filter((g) => g.gain.events.some((e) => e.kind === 'set' && Math.abs(e.value - 0.35) < 1e-9))
    expect(pumpedGains).toHaveLength(1)
    expect(pumpedGains[0].gain.events.filter((e) => e.kind === 'set' && Math.abs(e.value - 0.35) < 1e-9)).toHaveLength(h.kicks)
    const c = run('cozy')
    expect(c.ctx.gains.some((g) => g.gain.events.some((e) => e.kind === 'set' && Math.abs(e.value - 0.35) < 1e-9))).toBe(false)
  })
})

describe('pure helpers', () => {
  const range = fc.record({ startSec: fc.double({ min: -5, max: 40, noNaN: true }), endSec: fc.double({ min: -5, max: 40, noNaN: true }), depth: fc.option(fc.double({ min: -1, max: 2, noNaN: true }), { nil: undefined }) })

  it('property: normalizeDuckRanges returns sorted, disjoint, in-bounds ranges with sane depth', () => {
    fc.assert(
      fc.property(fc.array(range, { maxLength: 8 }), fc.double({ min: 1, max: 30, noNaN: true }), (rs: DuckRange[], dur) => {
        const out = normalizeDuckRanges(rs, dur)
        for (let i = 0; i < out.length; i++) {
          const r = out[i]
          expect(r.startSec).toBeGreaterThanOrEqual(0)
          expect(r.endSec).toBeLessThanOrEqual(dur)
          expect(r.endSec).toBeGreaterThan(r.startSec)
          expect(r.depth).toBeGreaterThanOrEqual(0)
          expect(r.depth).toBeLessThanOrEqual(0.95)
          if (i) expect(r.startSec).toBeGreaterThan(out[i - 1].endSec)
        }
      }),
    )
  })

  it('normalizeDuckRanges merges overlaps keeping the deeper duck and handles undefined', () => {
    expect(normalizeDuckRanges(undefined, 10)).toEqual([])
    expect(normalizeDuckRanges([{ startSec: 1, endSec: 3, depth: 0.3 }, { startSec: 2, endSec: 5, depth: 0.7 }], 10)).toEqual([{ startSec: 1, endSec: 5, depth: 0.7 }])
  })

  it('property: fade envelope is ordered, bounded in [floor, 1], fades never overlap, and is valid automation', () => {
    fc.assert(
      fc.property(fc.double({ min: 0.5, max: 120, noNaN: true }), fc.double({ min: 0, max: 200, noNaN: true }), fc.double({ min: 0, max: 200, noNaN: true }), (dur, fi, fo) => {
        const pts = fadeBreakpoints(dur, fi, fo)
        for (let i = 1; i < pts.length; i++) expect(pts[i].t).toBeGreaterThanOrEqual(pts[i - 1].t)
        for (const p of pts) {
          expect(p.v).toBeGreaterThanOrEqual(MIN_GAIN)
          expect(p.v).toBeLessThanOrEqual(1)
        }
        expect(pts[pts.length - 1].t).toBeCloseTo(dur, 9)
        expect(pts[0].t).toBe(0)
        expect(() => applyBreakpoints(new FakeParam('g', 0), pts)).not.toThrow()
      }),
    )
  })

  it('normalizePeak hits the target, preserves shape, ignores silence and caps the boost', () => {
    const a = new Float32Array([0.05, -0.1, 0.02])
    const b = new Float32Array([0.01, 0.04, -0.03])
    const g = normalizePeak([a, b], -12)
    expect(peakDb([a, b])).toBeCloseTo(-12, 4)
    expect(a[1] / a[0]).toBeCloseTo(-2, 4) // relative shape preserved
    expect(g).toBeGreaterThan(1)
    const silent = new Float32Array(8)
    expect(normalizePeak([silent], -12)).toBe(1)
    const tiny = new Float32Array([1e-5, -1e-5])
    normalizePeak([tiny], -12)
    expect(Math.abs(tiny[0])).toBeLessThanOrEqual(1e-5 * 10 ** (30 / 20) + 1e-9) // +30 dB cap
  })
})

describe('renderMusicBed (offline, for the reel MP4)', () => {
  const factory = (log: FakeOffline[] = []) => (ch: number, len: number, sr: number) => {
    const c = new FakeOffline(ch, len, sr)
    log.push(c)
    return c as unknown as OfflineAudioContext
  }

  it('renders a stereo buffer of exactly ceil(duration * sampleRate) samples, normalised to -12 dBFS by default', async () => {
    const log: FakeOffline[] = []
    const buf = await renderMusicBed('cozy', 3.2, { seed: 4, sampleRate: SR, createOfflineContext: factory(log) })
    expect(log[0].channels).toBe(2)
    expect(buf.length).toBe(Math.ceil(3.2 * SR))
    expect(buf.numberOfChannels).toBe(2)
    expect(peakDb([buf.getChannelData(0), buf.getChannelData(1)])).toBeCloseTo(-12, 3)
    expect(log[0].sources.length).toBeGreaterThan(10)
  })

  it('respects normalizeDb (custom, and null = raw)', async () => {
    const raw = await renderMusicBed('cozy', 1, { sampleRate: SR, normalizeDb: null, createOfflineContext: factory() })
    expect(peakDb([raw.getChannelData(0)])).toBeCloseTo(20 * Math.log10(0.1), 3)
    const loud = await renderMusicBed('cozy', 1, { sampleRate: SR, normalizeDb: -6, createOfflineContext: factory() })
    expect(peakDb([loud.getChannelData(0)])).toBeCloseTo(-6, 3)
  })

  it('defaults to 48 kHz and clamps silly durations (NaN, 0, huge)', async () => {
    const log: FakeOffline[] = []
    const f = (ch: number, len: number, sr: number) => {
      // never allocate 48 kHz x 300 s in a unit test: record the request, render 1 sample
      const c = new FakeOffline(ch, 1, sr)
      log.push(Object.assign(c, { requestedLength: len }))
      return c as unknown as OfflineAudioContext
    }
    await renderMusicBed('dramatic', Number.NaN, { createOfflineContext: f })
    await renderMusicBed('dramatic', 0, { createOfflineContext: f })
    await renderMusicBed('dramatic', 1e9, { createOfflineContext: f })
    const req = log.map((c) => (c as unknown as { requestedLength: number }).requestedLength)
    expect(log.every((c) => c.sampleRate === 48000)).toBe(true)
    expect(req[0]).toBe(Math.ceil(0.5 * 48000))
    expect(req[1]).toBe(Math.ceil(0.5 * 48000))
    expect(req[2]).toBe(300 * 48000)
  })

  it('is deterministic: same arguments build an identical graph; a different seed builds a different one', async () => {
    const shape = async (seed: number) => {
      const log: FakeOffline[] = []
      await renderMusicBed('spooky-fun', 6, { seed, sampleRate: SR, createOfflineContext: factory(log) })
      const c = log[0]
      return JSON.stringify([c.sources.map((s) => [s.startTime, s.stopTime]), c.gains.map((g) => g.gain.events)])
    }
    expect(await shape(5)).toBe(await shape(5))
    expect(await shape(5)).not.toBe(await shape(6))
  })

  it('ducks under dialogue ranges: duck gain targets drop inside the range and recover after', async () => {
    const log: FakeOffline[] = []
    await renderMusicBed('dramatic', 10, { sampleRate: SR, duck: [{ startSec: 2, endSec: 4, depth: 0.6 }], createOfflineContext: factory(log) })
    const duckGain = log[0].gains.find((g) => g.gain.events.some((e) => e.kind === 'target')) as FakeGain
    const targets = duckGain.gain.events.filter((e) => e.kind === 'target')
    expect(targets.map((t) => [t.time, +t.value.toFixed(3)])).toEqual([
      [2, 0.4],
      [4, 1],
    ])
  })

  describe('just-in-time scheduling (long beds render in chunks)', () => {
    const lazyCtx = (log: SuspendableOffline[], refuse = false) => (ch: number, len: number, sr: number) => {
      const c = new SuspendableOffline(ch, len, sr, refuse)
      log.push(c)
      return c as unknown as OfflineAudioContext
    }
    const shape = (c: FakeOffline) => JSON.stringify([c.sources.map((s) => [s.startTime, s.stopTime]), c.gains.map((g) => g.gain.events)])

    it('suspends on whole render quanta, every chunkSec, and only creates notes just before they are needed', async () => {
      const log: SuspendableOffline[] = []
      await renderMusicBed('hype', 20, { seed: 3, sampleRate: SR, chunkSec: 4, createOfflineContext: lazyCtx(log) })
      const c = log[0]
      expect(c.pending.map((p) => p.time)).toEqual([4, 8, 12, 16])
      expect(c.pending.every((p) => Math.round(p.time * SR) % 128 === 0)).toBe(true)
      // voices created by suspend k (and after) start at or after that boundary: nothing is created in the past
      c.sources.forEach((src, i) => {
        const cp = [...c.checkpoints].reverse().find((k) => k.count <= i)
        if (cp) expect(src.startTime!, `source ${i}`).toBeGreaterThanOrEqual(cp.time - 1e-9)
      })
      expect(c.checkpoints[0].count).toBeGreaterThan(0) // chunk 0 is scheduled before rendering starts
      expect(c.checkpoints[0].count).toBeLessThan(c.sources.length / 2) // ...but not the whole bed
    })

    it('is identical to scheduling every note up front (same voices, same order, same automation)', async () => {
      for (const mood of MUSIC_MOODS) {
        const lazy: SuspendableOffline[] = []
        const eager: SuspendableOffline[] = []
        await renderMusicBed(mood, 18, { seed: 11, sampleRate: SR, chunkSec: 4, createOfflineContext: lazyCtx(lazy) })
        await renderMusicBed(mood, 18, { seed: 11, sampleRate: SR, chunkSec: 0, createOfflineContext: lazyCtx(eager) })
        expect(eager[0].pending).toHaveLength(0)
        expect(lazy[0].pending.length).toBeGreaterThan(0)
        expect(lazy[0].sources.length).toBe(eager[0].sources.length)
        expect(shape(lazy[0]), mood).toBe(shape(eager[0]))
        expect(auditSources(lazy[0]).problems).toEqual([])
      }
    })

    it('short beds, chunkSec 0 and contexts without suspend() schedule everything up front', async () => {
      const short: SuspendableOffline[] = []
      await renderMusicBed('cozy', 5, { sampleRate: SR, chunkSec: 4, createOfflineContext: lazyCtx(short) })
      expect(short[0].pending).toHaveLength(0) // 5 s <= 1.5 chunks
      const plain: FakeOffline[] = []
      const noSuspend = (ch: number, len: number, sr: number) => {
        const c = new FakeOffline(ch, len, sr)
        ;(c as unknown as { suspend?: unknown }).suspend = undefined
        plain.push(c)
        return c as unknown as OfflineAudioContext
      }
      await renderMusicBed('cozy', 20, { seed: 2, sampleRate: SR, createOfflineContext: noSuspend })
      const ref: FakeOffline[] = []
      await renderMusicBed('cozy', 20, { seed: 2, sampleRate: SR, chunkSec: 0, createOfflineContext: factoryTo(ref) })
      expect(shape(plain[0])).toBe(shape(ref[0]))
    })

    it('a browser that refuses suspend() still gets the whole bed (no silent hole)', async () => {
      const refused: SuspendableOffline[] = []
      const eager: SuspendableOffline[] = []
      await renderMusicBed('dramatic', 18, { seed: 5, sampleRate: SR, createOfflineContext: lazyCtx(refused, true) })
      await renderMusicBed('dramatic', 18, { seed: 5, sampleRate: SR, chunkSec: 0, createOfflineContext: lazyCtx(eager) })
      expect(refused[0].sources.length).toBe(eager[0].sources.length)
      expect(shape(refused[0])).toBe(shape(eager[0]))
    })
  })
})

describe('live music player', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  async function setup(opts: Parameters<typeof makeHarness>[0] = {}) {
    const h = makeHarness(opts)
    const player = createMusicPlayer(h.engine)
    return { ...h, player }
  }

  it('is a no-op before unlock, while muted, and while hidden', async () => {
    const s = await setup()
    expect(s.player.play('hype').active).toBe(false)
    expect(s.ctx.sources).toHaveLength(0)
    await s.engine.unlock()
    s.setMuted(true)
    expect(s.player.play('hype').active).toBe(false)
    s.setMuted(false)
    await Promise.resolve()
    s.setHidden(true)
    expect(s.player.play('hype').active).toBe(false)
    expect(s.player.getPlaying()).toBeNull()
  })

  it('plays, schedules ahead only (lookahead), keeps scheduling as time advances, and continues into the next segment', async () => {
    const s = await setup()
    await s.engine.unlock()
    const base = s.ctx.sources.length
    const h = s.player.play('hype', { seed: 3 })
    expect(h.active).toBe(true)
    expect(s.player.getPlaying()).toBe('hype')
    const first = s.ctx.sources.length - base
    expect(first).toBeGreaterThan(0)
    expect(Math.max(...s.ctx.sources.slice(base).map((x) => x.startTime ?? 0))).toBeLessThan(1.7 + 0.2) // only ~1.5 s ahead, not the whole 16 bars

    const plan = planMusic('hype', 3, 0, { bars: LIVE_SEGMENT_BARS })
    const segLen = plan.bars * plan.barSec
    let maxStart = 0
    for (let t = 0; t < segLen + 6; t += 1) {
      s.ctx.currentTime = t
      vi.advanceTimersByTime(250)
      for (const x of s.ctx.sources) if (x.startTime !== null) maxStart = Math.max(maxStart, x.startTime)
    }
    expect(maxStart).toBeGreaterThan(segLen) // scheduled notes of segment 1
    expect(auditSources(s.ctx, { requireStop: false }).problems).toEqual([])
    h.stop(100)
    expect(h.active).toBe(false)
  })

  it('stop() fades the bus to silence, clears the timer and frees the player; a new play replaces the old bed', async () => {
    const s = await setup()
    await s.engine.unlock()
    const a = s.player.play('cozy')
    const b = s.player.play('cursed')
    expect(a.active).toBe(false)
    expect(b.active).toBe(true)
    expect(s.player.getPlaying()).toBe('cursed')
    s.player.stop(200)
    expect(s.player.getPlaying()).toBeNull()
    const busGains = s.ctx.gains.filter((g) => g.gain.events.some((e) => e.kind === 'target' && e.value === 0))
    expect(busGains.length).toBeGreaterThanOrEqual(2)
    const created = s.ctx.sources.length
    vi.advanceTimersByTime(2000)
    expect(s.ctx.sources.length).toBe(created) // timer cleared: nothing more is scheduled
  })

  it('notifies subscribers on start and stop', async () => {
    const s = await setup()
    await s.engine.unlock()
    const spy = vi.fn()
    s.player.subscribe(spy)
    const h = s.player.play('cozy')
    expect(spy).toHaveBeenCalledTimes(1)
    h.stop()
    expect(spy).toHaveBeenCalledTimes(2)
  })

  it('auditionBuffer plays a rendered buffer through the music bus only when audible', async () => {
    const s = await setup()
    const buf = new FakeBuffer(2, 100, SR) as unknown as AudioBuffer
    expect(auditionBuffer(s.engine, buf)).toBeNull() // locked
    await s.engine.unlock()
    const before = s.ctx.sources.length
    const a = auditionBuffer(s.engine, buf)
    expect(a).not.toBeNull()
    expect(s.ctx.sources.length).toBe(before + 1)
    expect(() => a!.stop()).not.toThrow()
    s.setMuted(true)
    expect(auditionBuffer(s.engine, buf)).toBeNull()
  })
})

describe('scheduleEvents', () => {
  it('schedules a whole plan without invalid automation', () => {
    const ctx = new FakeAudioContext()
    ctx.sampleRate = SR
    const rig = rigFor(ctx)
    const dry = ctx.createGain()
    const pumped = ctx.createGain()
    scheduleEvents(rig, planMusic('cursed', 2, 20).events, { dry: dry as unknown as AudioNode, pumped: pumped as unknown as GainNode })
    expect(auditSources(ctx).problems).toEqual([])
  })
})

describe('meter threshold helpers', () => {
  it('meterThresholdIntensity: exact for 50/80/100, proportional otherwise, safe for junk', () => {
    expect(meterThresholdIntensity(50)).toBe(0.5)
    expect(meterThresholdIntensity(80)).toBe(0.8)
    expect(meterThresholdIntensity(100)).toBe(1)
    expect(meterThresholdIntensity(65)).toBeCloseTo(0.65, 10)
    expect(meterThresholdIntensity(250)).toBe(1)
    expect(meterThresholdIntensity(-5)).toBe(0)
    expect(meterThresholdIntensity(Number.NaN)).toBe(0.8)
  })

  it('playMeterThreshold plays the meterThreshold cue at the matching intensity', () => {
    const play = vi.fn()
    playMeterThreshold({ play }, 80)
    playMeterThreshold({ play }, 100)
    expect(play).toHaveBeenNthCalledWith(1, 'meterThreshold', { intensity: 0.8 })
    expect(play).toHaveBeenNthCalledWith(2, 'meterThreshold', { intensity: 1 })
  })

  it('end to end through the real player: 100 is a bigger sound than 50', async () => {
    const h = makeHarness()
    await h.engine.unlock()
    let clock = 0
    const player = createSfxPlayer(h.engine, { now: () => (clock += 1000) })
    const n0 = h.ctx.sources.length
    playMeterThreshold(player, 50)
    const small = h.ctx.sources.length - n0
    const n1 = h.ctx.sources.length
    playMeterThreshold(player, 100)
    expect(h.ctx.sources.length - n1).toBeGreaterThan(small)
  })
})
