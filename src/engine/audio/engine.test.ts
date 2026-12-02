import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_MASTER_VOLUME } from './engine'
import { FakeCompressor, type FakeGain } from './testing/fakeAudio'
import { findMaster, makeHarness } from './testing/harness'
import { armUnlock, UNLOCK_EVENTS } from './unlock'

const ambDuckOf = (h: ReturnType<typeof makeHarness>) => (h.engine.graph()!.ambienceIn as unknown as FakeGain).connections[0] as FakeGain

describe('audio engine: lazy context + unlock', () => {
  it('creates nothing before a gesture', () => {
    const h = makeHarness()
    expect(h.engine.getStatus()).toBe('locked')
    expect(h.engine.graph()).toBeNull()
    expect(h.engine.canPlay()).toBe(false)
    expect(h.ctx.resumeCalls).toBe(0)
    expect(h.ctx.gains).toHaveLength(0)
  })

  it('unlock() builds the graph, resumes, and reports running', async () => {
    const h = makeHarness()
    const ok = await h.engine.unlock()
    expect(ok).toBe(true)
    expect(h.engine.getStatus()).toBe('running')
    expect(h.engine.canPlay()).toBe(true)
    expect(h.engine.graph()).not.toBeNull()
    expect(h.ctx.resumeCalls).toBe(1)
    // master feeds the compressor, which feeds the destination
    const master = findMaster(h.ctx)
    const comp = master.connections.find((c) => c instanceof FakeCompressor) as FakeCompressor
    expect(comp.connections).toContain(h.ctx.destination)
  })

  it('unlock() without a real user gesture (resume refused) stays locked and silent', async () => {
    const h = makeHarness({ allowResume: false })
    expect(await h.engine.unlock()).toBe(false)
    expect(h.engine.getStatus()).toBe('locked')
    expect(h.engine.canPlay()).toBe(false)
  })

  it('an unsupported environment is reported, never throws', async () => {
    const h = makeHarness({ supported: false })
    expect(h.engine.getStatus()).toBe('unsupported')
    expect(await h.engine.unlock()).toBe(false)
    expect(h.engine.canPlay()).toBe(false)
  })

  it('defaults to a conservative master volume', async () => {
    const h = makeHarness()
    await h.engine.unlock()
    expect(h.engine.getMasterVolume()).toBe(DEFAULT_MASTER_VOLUME)
    expect(DEFAULT_MASTER_VOLUME).toBeLessThanOrEqual(0.6)
    expect(findMaster(h.ctx).gain.value).toBe(DEFAULT_MASTER_VOLUME)
  })
})

describe('audio engine: instant mute', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('mute silences within one fast time-constant, blocks playback, then suspends the context; unmute resumes', async () => {
    const h = makeHarness()
    await h.engine.unlock()
    const master = findMaster(h.ctx)
    h.setMuted(true)
    expect(h.engine.getStatus()).toBe('muted')
    expect(h.engine.canPlay()).toBe(false)
    expect(master.gain.lastTarget()).toBe(0)
    const tc = master.gain.events.filter((e) => e.kind === 'target').at(-1)!.extra!
    expect(tc).toBeLessThanOrEqual(0.01)
    expect(h.ctx.suspendCalls).toBe(0)
    vi.advanceTimersByTime(250)
    expect(h.ctx.suspendCalls).toBe(1)
    expect(h.ctx.state).toBe('suspended')

    h.setMuted(false)
    expect(h.ctx.resumeCalls).toBeGreaterThanOrEqual(2)
    expect(master.gain.lastTarget()).toBe(DEFAULT_MASTER_VOLUME)
    await Promise.resolve()
    expect(h.engine.getStatus()).toBe('running')
    expect(h.engine.canPlay()).toBe(true)
  })

  it('unmuting before the delayed suspend fires cancels it', async () => {
    const h = makeHarness()
    await h.engine.unlock()
    h.setMuted(true)
    h.setMuted(false)
    vi.advanceTimersByTime(500)
    expect(h.ctx.suspendCalls).toBe(0)
    expect(h.ctx.state).toBe('running')
  })

  it('starting muted: unlock keeps it silent and status stays muted', async () => {
    const h = makeHarness({ muted: true })
    expect(h.engine.getStatus()).toBe('muted')
    await h.engine.unlock()
    expect(h.engine.getStatus()).toBe('muted')
    expect(h.engine.canPlay()).toBe(false)
    expect(findMaster(h.ctx).gain.value).toBe(0)
    vi.advanceTimersByTime(250)
    expect(h.ctx.state).toBe('suspended')
  })

  it('notifies subscribers only when the status actually changes', async () => {
    const h = makeHarness()
    const spy = vi.fn()
    h.engine.subscribe(spy)
    await h.engine.unlock() // locked -> running
    expect(spy).toHaveBeenCalledTimes(1)
    h.setMuted(true) // running -> muted
    expect(spy).toHaveBeenCalledTimes(2)
    h.setMuted(true) // no change
    expect(spy).toHaveBeenCalledTimes(2)
  })
})

describe('audio engine: hidden tab', () => {
  it('suspends while hidden and resumes when visible again', async () => {
    const h = makeHarness()
    await h.engine.unlock()
    h.setHidden(true)
    expect(h.ctx.state).toBe('suspended')
    expect(h.engine.canPlay()).toBe(false)
    expect(h.engine.getStatus()).toBe('suspended')
    h.setHidden(false)
    await Promise.resolve()
    expect(h.ctx.state).toBe('running')
    expect(h.engine.getStatus()).toBe('running')
  })
})

describe('audio engine: volume', () => {
  it('clamps, persists and applies', async () => {
    const h = makeHarness()
    await h.engine.unlock()
    h.engine.setMasterVolume(7)
    expect(h.engine.getMasterVolume()).toBe(1)
    h.engine.setMasterVolume(-2)
    expect(h.engine.getMasterVolume()).toBe(0)
    h.engine.setMasterVolume(0.3)
    expect(h.saveVolume).toHaveBeenLastCalledWith(0.3)
    expect(findMaster(h.ctx).gain.lastTarget()).toBe(0.3)
  })

  it('restores a saved volume', async () => {
    const h = makeHarness({ volume: 0.2 })
    await h.engine.unlock()
    expect(h.engine.getMasterVolume()).toBe(0.2)
  })

  it('subscribeVolume fires on a real change only, clamped, and stops after unsubscribe', () => {
    const h = makeHarness()
    const seen: number[] = []
    const off = h.engine.subscribeVolume(() => seen.push(h.engine.getMasterVolume()))
    h.engine.setMasterVolume(0.3)
    h.engine.setMasterVolume(0.3) // unchanged: no notification
    h.engine.setMasterVolume(9)
    expect(seen).toEqual([0.3, 1])
    off()
    h.engine.setMasterVolume(0.1)
    expect(seen).toEqual([0.3, 1])
  })

  it('mute overrides volume: the master gain stays 0 while muted, and the chosen volume returns on unmute', async () => {
    vi.useFakeTimers()
    try {
      const h = makeHarness({ muted: true })
      await h.engine.unlock()
      h.engine.setMasterVolume(0.8)
      expect(h.engine.getMasterVolume()).toBe(0.8)
      expect(findMaster(h.ctx).gain.lastTarget()).toBe(0)
      h.setMuted(false)
      expect(findMaster(h.ctx).gain.lastTarget()).toBe(0.8)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('audio engine: ducking', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('ducks ambience (sfx get half) and the deepest active duck wins', async () => {
    const h = makeHarness()
    await h.engine.unlock()
    const amb = ambDuckOf(h)
    const sfxDuck = (h.engine.graph()!.sfxIn as unknown as FakeGain).connections[0] as FakeGain
    const a = h.engine.duck('speech', { depth: 0.5 })
    expect(amb.gain.lastTarget()).toBeCloseTo(0.5, 10)
    expect(sfxDuck.gain.lastTarget()).toBeCloseTo(0.75, 10)
    const b = h.engine.duck('lab', { depth: 0.8 })
    expect(amb.gain.lastTarget()).toBeCloseTo(0.2, 10)
    b()
    expect(amb.gain.lastTarget()).toBeCloseTo(0.5, 10)
    a()
    expect(amb.gain.lastTarget()).toBe(1)
    expect(sfxDuck.gain.lastTarget()).toBe(1)
  })

  it('release functions are idempotent and cannot release a newer duck under the same key', async () => {
    const h = makeHarness()
    await h.engine.unlock()
    const amb = ambDuckOf(h)
    const first = h.engine.duck('speech', { depth: 0.4 })
    const second = h.engine.duck('speech', { depth: 0.7 })
    first() // stale: must not undo `second`
    expect(amb.gain.lastTarget()).toBeCloseTo(0.3, 10)
    second()
    second()
    expect(amb.gain.lastTarget()).toBe(1)
  })

  it('a forgotten duck auto-releases so the app can never stay ducked', async () => {
    const h = makeHarness()
    await h.engine.unlock()
    const amb = ambDuckOf(h)
    h.engine.duck('speech', { depth: 0.6, maxMs: 5000 })
    expect(amb.gain.lastTarget()).toBeCloseTo(0.4, 10)
    vi.advanceTimersByTime(5001)
    expect(amb.gain.lastTarget()).toBe(1)
  })

  it('ducks requested before unlock are applied once the graph exists', async () => {
    const h = makeHarness()
    h.engine.duck('speech', { depth: 0.6 })
    await h.engine.unlock()
    expect(ambDuckOf(h).gain.lastTarget()).toBeCloseTo(0.4, 10)
  })
})

describe('armUnlock (first-interaction listener)', () => {
  it('calls unlock inside the gesture event, then disarms after success', async () => {
    const target = new EventTarget()
    const unlock = vi.fn(async () => true)
    armUnlock(target, { unlock })
    target.dispatchEvent(new Event('pointerdown'))
    expect(unlock).toHaveBeenCalledTimes(1) // synchronous: still inside the activation
    await Promise.resolve()
    await Promise.resolve()
    for (const e of UNLOCK_EVENTS) target.dispatchEvent(new Event(e))
    expect(unlock).toHaveBeenCalledTimes(1)
  })

  it('stays armed while unlock fails (e.g. the first event was not an activation)', async () => {
    const target = new EventTarget()
    const unlock = vi.fn(async () => false)
    armUnlock(target, { unlock })
    target.dispatchEvent(new Event('keydown'))
    await Promise.resolve()
    await Promise.resolve()
    target.dispatchEvent(new Event('click'))
    expect(unlock).toHaveBeenCalledTimes(2)
  })

  it('the returned disarm function removes every listener', () => {
    const target = new EventTarget()
    const unlock = vi.fn(async () => true)
    const disarm = armUnlock(target, { unlock })
    disarm()
    for (const e of UNLOCK_EVENTS) target.dispatchEvent(new Event(e))
    expect(unlock).not.toHaveBeenCalled()
  })
})
