import fc from 'fast-check'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createAmbience, resolveScene, type AmbienceRequest } from './ambience'
import { mulberry32 } from './dsp'
import { MAX_EVENT_SECONDS, SCENES, SCENE_NAMES, type SceneName } from './scenes'
import { Rig } from './synth'
import { FakeAudioContext, FakeGain, auditSources } from './testing/fakeAudio'
import { makeHarness } from './testing/harness'

const rigFor = (ctx: FakeAudioContext, seed = 1) =>
  new Rig({
    ctx: ctx.asReal(),
    out: ctx.createGain() as unknown as AudioNode,
    reverb: ctx.createGain() as unknown as AudioNode,
    t0: 1,
    intensity: 0.8,
    pitch: 1,
    rand: mulberry32(seed),
  })

describe('resolveScene (pure request stack)', () => {
  const req = (id: number, scene: SceneName): AmbienceRequest => ({ id, scene })
  it('empty stack = no scene; the most recent request wins', () => {
    expect(resolveScene([])).toBeNull()
    expect(resolveScene([req(1, 'lab'), req(2, 'crypt')])).toBe('crypt')
  })
  it('property: result is always null or the last requested scene', () => {
    fc.assert(
      fc.property(fc.array(fc.constantFrom(...SCENE_NAMES), { maxLength: 10 }), (names) => {
        const stack = names.map((n, i) => req(i, n))
        return resolveScene(stack) === (names.length ? names[names.length - 1] : null)
      }),
    )
  })
})

describe('scene registry', () => {
  it('has exactly the five required scenes, each with a build function and events', () => {
    expect([...SCENE_NAMES].sort()).toEqual(['crypt', 'lab', 'midnight', 'operating', 'seance'])
    expect(Object.keys(SCENES).sort()).toEqual([...SCENE_NAMES].sort())
    for (const n of SCENE_NAMES) {
      expect(SCENES[n].name).toBe(n)
      expect(typeof SCENES[n].build).toBe('function')
      expect(SCENES[n].events.length).toBeGreaterThan(0)
    }
  })

  it.each(SCENE_NAMES)('%s: continuous layers start, every one is owned (stoppable), and all stop on teardown', (name) => {
    const ctx = new FakeAudioContext()
    const rig = rigFor(ctx)
    SCENES[name].build(rig)
    expect(ctx.sources.length).toBeGreaterThan(4)
    expect(ctx.sources.every((s) => s.startTime !== null && s.stopTime === null)).toBe(true)
    expect(rig.owned.length).toBe(ctx.sources.length)
    rig.stopOwned(5)
    expect(auditSources(ctx).problems).toEqual([])
  })

  it.each(SCENE_NAMES)('%s: events have sane gaps and fire valid, bounded one-shots', (name) => {
    const ids = new Set<string>()
    for (const ev of SCENES[name].events) {
      expect(ids.has(ev.id), `duplicate event id ${ev.id}`).toBe(false)
      ids.add(ev.id)
      expect(ev.minGapSec).toBeGreaterThan(0)
      expect(ev.maxGapSec).toBeGreaterThanOrEqual(ev.minGapSec)
    }
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 0xffffff }), (seed) => {
        for (const ev of SCENES[name].events) {
          const ctx = new FakeAudioContext()
          const rig = rigFor(ctx, seed)
          ev.fire(rig)
          const { problems } = auditSources(ctx)
          if (problems.length || ctx.sources.length === 0 || rig.length > MAX_EVENT_SECONDS) return false
        }
        return true
      }),
      { numRuns: 60 },
    )
  })

  it('beds are quiet: summed continuous-layer gains stay small enough for a background', () => {
    for (const n of SCENE_NAMES) {
      const ctx = new FakeAudioContext()
      SCENES[n].build(rigFor(ctx))
      const sum = ctx.gains.reduce((s, g) => s + (g.gain.value > 0 && g.gain.value < 1 ? g.gain.value : 0), 0)
      expect(sum, n).toBeLessThan(1)
    }
  })
})

async function amb(opts: Parameters<typeof makeHarness>[0] = {}) {
  const h = makeHarness(opts)
  const manager = createAmbience(h.engine, { fadeMs: 1000, graceMs: 150 })
  return { ...h, manager }
}

describe('ambience manager', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('remembers a scene requested before unlock and starts it the moment audio unlocks', async () => {
    const a = await amb()
    a.manager.acquire('crypt')
    expect(a.manager.getRequested()).toBe('crypt')
    expect(a.manager.getPlaying()).toBeNull()
    expect(a.ctx.sources).toHaveLength(0)
    await a.engine.unlock()
    expect(a.manager.getPlaying()).toBe('crypt')
    expect(a.ctx.sources.length).toBeGreaterThan(4)
  })

  it('crossfades: the old scene fades to silence while the new one fades in; releasing falls back', async () => {
    const a = await amb()
    await a.engine.unlock()
    const gainsBefore = a.ctx.gains.length
    a.manager.acquire('lab')
    const labGain = a.ctx.gains[gainsBefore] as FakeGain // first gain created by a scene is its crossfade gain
    const releaseOp = a.manager.acquire('operating')
    expect(a.manager.getPlaying()).toBe('operating')
    // old scene gain was told to fade to 0 (smooth target), not hard-cut
    expect(labGain.gain.lastTarget()).toBe(0)
    // new scene gain fades up
    const opGain = a.ctx.gains.find((g) => g.gain.events.some((e) => e.kind === 'lin' && e.value === 1) && g !== labGain)
    expect(opGain).toBeDefined()
    releaseOp()
    expect(a.manager.getPlaying()).toBe('lab')
  })

  it('does not rebuild the scene when a route change releases and re-acquires it within the grace period', async () => {
    const a = await amb()
    await a.engine.unlock()
    const build = vi.spyOn(SCENES.seance, 'build')
    try {
      const r1 = a.manager.acquire('seance')
      r1()
      a.manager.acquire('seance') // the next route mounts before the grace period ends
      vi.advanceTimersByTime(1000)
      expect(a.manager.getPlaying()).toBe('seance')
      expect(build).toHaveBeenCalledTimes(1)
    } finally {
      build.mockRestore()
    }
  })

  it('tears down after the grace period when nothing wants a scene any more', async () => {
    const a = await amb()
    await a.engine.unlock()
    const release = a.manager.acquire('crypt')
    release()
    expect(a.manager.getPlaying()).toBe('crypt')
    vi.advanceTimersByTime(200)
    expect(a.manager.getPlaying()).toBeNull()
    vi.advanceTimersByTime(3000)
    expect(a.ctx.sources.every((s) => s.stopTime !== null || s.startTime === 0)).toBe(true)
  })

  it('release functions are idempotent', async () => {
    const a = await amb()
    await a.engine.unlock()
    const rel = a.manager.acquire('lab')
    rel()
    rel()
    vi.advanceTimersByTime(300)
    expect(a.manager.getPlaying()).toBeNull()
  })

  it('stops immediately when the tab is hidden and restarts when it is visible again', async () => {
    const a = await amb()
    await a.engine.unlock()
    a.manager.acquire('midnight')
    expect(a.manager.getPlaying()).toBe('midnight')
    a.setHidden(true)
    expect(a.manager.getPlaying()).toBeNull()
    expect(a.manager.getRequested()).toBe('midnight') // still wanted
    const sourcesWhileHidden = a.ctx.sources.length
    a.setHidden(false)
    await Promise.resolve()
    expect(a.manager.getPlaying()).toBe('midnight')
    expect(a.ctx.sources.length).toBeGreaterThan(sourcesWhileHidden)
  })

  it('keeps the scene alive while muted (silent) so unmuting is instant', async () => {
    const a = await amb()
    await a.engine.unlock()
    a.manager.acquire('crypt')
    a.setMuted(true)
    expect(a.manager.getPlaying()).toBe('crypt')
    a.setMuted(false)
    expect(a.manager.getPlaying()).toBe('crypt')
  })

  it('fires random ambient events over time, but not while muted', async () => {
    const a = await amb()
    await a.engine.unlock()
    a.manager.acquire('seance')
    const base = a.ctx.sources.length
    vi.advanceTimersByTime(30_000)
    expect(a.ctx.sources.length).toBeGreaterThan(base) // candle crackle etc.

    a.setMuted(true)
    const mutedBase = a.ctx.sources.length
    vi.advanceTimersByTime(30_000)
    expect(a.ctx.sources.length).toBe(mutedBase)
  })

  it('setScene replaces the previous setScene request and null clears it', async () => {
    const a = await amb()
    await a.engine.unlock()
    a.manager.setScene('lab')
    a.manager.setScene('crypt')
    expect(a.manager.getPlaying()).toBe('crypt')
    a.manager.setScene(null)
    vi.advanceTimersByTime(300)
    expect(a.manager.getPlaying()).toBeNull()
  })

  it('notifies subscribers when the playing scene changes', async () => {
    const a = await amb()
    const spy = vi.fn()
    a.manager.subscribe(spy)
    await a.engine.unlock()
    a.manager.acquire('lab')
    expect(spy).toHaveBeenCalled()
    spy.mockClear()
    a.manager.acquire('lab') // same scene again: nothing changes
    expect(spy).not.toHaveBeenCalled()
  })

  it('dispose stops everything and ignores later requests', async () => {
    const a = await amb()
    await a.engine.unlock()
    a.manager.acquire('lab')
    a.manager.dispose()
    expect(a.manager.getPlaying()).toBeNull()
    a.manager.acquire('crypt')
    expect(a.manager.getPlaying()).toBeNull()
  })
})
