import { describe, expect, it, vi } from 'vitest'
import { FALLBACK_DELAY_MS, IDLE_TIMEOUT_MS, INTERACTION_EVENTS, scheduleOnce, type ScheduleEnv } from './schedule'

function fakeEnv(withIdle: boolean) {
  const listeners = new Map<string, () => void>()
  let idle: (() => void) | null = null
  let timer: { cb: () => void; ms: number } | null = null
  const env: ScheduleEnv = {
    requestIdleCallback: withIdle
      ? (cb, opts) => {
          expect(opts.timeout).toBe(IDLE_TIMEOUT_MS)
          idle = cb
          return 7
        }
      : undefined,
    cancelIdleCallback: withIdle ? vi.fn(() => (idle = null)) : undefined,
    setTimeout: (cb, ms) => {
      timer = { cb, ms }
      return 9
    },
    clearTimeout: vi.fn(() => (timer = null)),
    addEventListener: (type, cb, opts) => {
      expect(opts).toMatchObject({ capture: true, passive: true })
      listeners.set(type, cb)
    },
    removeEventListener: (type, cb) => {
      if (listeners.get(type) === cb) listeners.delete(type)
    },
  }
  return {
    env,
    listeners,
    fireIdle: () => idle?.(),
    fireTimer: () => timer?.cb(),
    get timer() {
      return timer
    },
    get idle() {
      return idle
    },
  }
}

describe('scheduleOnce', () => {
  it('listens for every interaction event until it runs', () => {
    const f = fakeEnv(true)
    scheduleOnce(f.env, () => {})
    expect([...f.listeners.keys()].sort()).toEqual([...INTERACTION_EVENTS].sort())
  })

  it('runs on idle and cleans up every listener', () => {
    const f = fakeEnv(true)
    const run = vi.fn()
    scheduleOnce(f.env, run)
    expect(run).not.toHaveBeenCalled()
    f.fireIdle()
    expect(run).toHaveBeenCalledTimes(1)
    expect(f.listeners.size).toBe(0)
  })

  it('falls back to a timeout when requestIdleCallback is missing', () => {
    const f = fakeEnv(false)
    const run = vi.fn()
    scheduleOnce(f.env, run)
    expect(f.timer?.ms).toBe(FALLBACK_DELAY_MS)
    f.fireTimer()
    expect(run).toHaveBeenCalledTimes(1)
    expect(f.listeners.size).toBe(0)
  })

  it.each(INTERACTION_EVENTS)('runs on the first %s and cancels the idle callback', (type) => {
    const f = fakeEnv(true)
    const run = vi.fn()
    scheduleOnce(f.env, run)
    f.listeners.get(type)?.()
    expect(run).toHaveBeenCalledTimes(1)
    expect(f.env.cancelIdleCallback).toHaveBeenCalledWith(7)
    expect(f.listeners.size).toBe(0)
  })

  it('runs exactly once even when idle and interactions race', () => {
    const f = fakeEnv(false)
    const run = vi.fn()
    scheduleOnce(f.env, run)
    const handlers = [...f.listeners.values()]
    handlers.forEach((h) => h())
    f.fireTimer()
    handlers.forEach((h) => h())
    expect(run).toHaveBeenCalledTimes(1)
    expect(f.env.clearTimeout).toHaveBeenCalledWith(9)
  })

  it('cancel() removes everything and run never fires', () => {
    const f = fakeEnv(true)
    const run = vi.fn()
    const handlers = (() => {
      scheduleOnce(f.env, run)()
      return f.listeners
    })()
    expect(handlers.size).toBe(0)
    expect(f.env.cancelIdleCallback).toHaveBeenCalledWith(7)
    f.fireIdle()
    expect(run).not.toHaveBeenCalled()
  })
})
