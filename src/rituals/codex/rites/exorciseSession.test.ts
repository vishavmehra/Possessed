import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fc from 'fast-check'
import { RESURRECTION_MS } from '@/engine/possession/exorcise'
import { PERSONALITY_LIST } from '@shared/personalities'
import { LANGUAGES } from '@shared/schemas'
import { exorciseSession, pleaFor, SLEEP_PLEAS } from './exorciseSession'

const flush = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve()
}

describe('pleaFor modes', () => {
  const as = (personalityCardId: string, language: string, id?: string) => ({ personalityCardId, voiceConfig: { language }, id }) as unknown as Parameters<typeof pleaFor>[0]

  it('banish is the default and returns the preset plea', () => {
    for (const p of PERSONALITY_LIST)
      for (const language of LANGUAGES) {
        expect(pleaFor(as(p.id, language))).toBe(p.exorcismPlea[language])
        expect(pleaFor(as(p.id, language), 'banish')).toBe(p.exorcismPlea[language])
      }
  })

  it('sleep never pleads about deletion: non-empty, never the banish plea, deterministic, no em dash (12 x 3 x ids)', () => {
    fc.assert(
      fc.property(fc.constantFrom(...PERSONALITY_LIST), fc.constantFrom(...LANGUAGES), fc.string({ maxLength: 24 }), (p, language, id) => {
        const c = as(p.id, language, `creature_${id}`)
        const sleep = pleaFor(c, 'sleep')
        expect(sleep.trim().length).toBeGreaterThan(0)
        expect(sleep).not.toBe(p.exorcismPlea[language])
        expect(sleep).not.toContain(p.exorcismPlea[language])
        expect(p.exorcismPlea[language]).not.toContain(sleep)
        expect(pleaFor(c, 'sleep')).toBe(sleep)
        expect(sleep).not.toMatch(/\u2014|\u2013/)
        expect(sleep).not.toMatch(/delete|erase|gone for good/i)
      }),
      { numRuns: 200 },
    )
  })

  it('every authored sleep line is non-empty and free of em dashes', () => {
    for (const language of LANGUAGES) {
      expect(SLEEP_PLEAS[language].length).toBeGreaterThanOrEqual(3)
      for (const line of SLEEP_PLEAS[language]) {
        expect(line.trim().length).toBeGreaterThan(0)
        expect(line).not.toMatch(/\u2014/)
      }
    }
  })

  it('a creature without an id still gets a stable sleep line', () => {
    const c = as('dramatic-diva', 'en')
    expect(pleaFor(c, 'sleep')).toBe(pleaFor(c, 'sleep'))
  })
})

describe('exorciseSession', () => {
  beforeEach(() => vi.useFakeTimers({ now: 1_000_000 }))
  afterEach(() => {
    exorciseSession.abort()
    vi.useRealTimers()
  })

  it('commits exactly once when the window closes', async () => {
    const commit = vi.fn()
    const onCommitted = vi.fn()
    expect(exorciseSession.begin({ id: 'a', mode: 'banish', name: 'A', commit, onCommitted })).toBe(true)
    vi.advanceTimersByTime(RESURRECTION_MS - 1)
    expect(commit).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    await flush()
    vi.advanceTimersByTime(10_000)
    await flush()
    expect(commit).toHaveBeenCalledTimes(1)
    expect(onCommitted).toHaveBeenCalledTimes(1)
    expect(exorciseSession.get().state.phase).toBe('idle')
  })

  it('undo inside the window restores and never commits; undo at 5000 ms is too late', async () => {
    const commit = vi.fn()
    const onResurrected = vi.fn()
    exorciseSession.begin({ id: 'a', mode: 'sleep', name: 'A', commit, onResurrected })
    vi.advanceTimersByTime(RESURRECTION_MS - 1)
    expect(exorciseSession.undo()).toBe('resurrected')
    vi.advanceTimersByTime(10_000)
    await flush()
    expect(commit).not.toHaveBeenCalled()
    expect(onResurrected).toHaveBeenCalledTimes(1)

    exorciseSession.begin({ id: 'b', mode: 'banish', name: 'B', commit })
    expect(exorciseSession.undo(Date.now() + RESURRECTION_MS)).toBe('too-late')
    await flush()
    expect(commit).toHaveBeenCalledTimes(1)
  })

  it('abort never commits and a second begin is refused while busy', async () => {
    const commit = vi.fn()
    exorciseSession.begin({ id: 'a', mode: 'banish', name: 'A', commit })
    expect(exorciseSession.begin({ id: 'b', mode: 'banish', name: 'B', commit })).toBe(false)
    exorciseSession.abort()
    vi.advanceTimersByTime(10_000)
    await flush()
    expect(commit).not.toHaveBeenCalled()
  })

  it('a failing commit reports and returns to idle', async () => {
    const onFailed = vi.fn()
    exorciseSession.begin({ id: 'a', mode: 'banish', name: 'A', commit: () => Promise.reject(new Error('quota')), onFailed })
    vi.advanceTimersByTime(RESURRECTION_MS)
    await flush()
    expect(onFailed).toHaveBeenCalledTimes(1)
    expect(exorciseSession.get().state.phase).toBe('idle')
  })

  it('any interleaving of undo / time never commits AND restores, and commits at most once', async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(fc.oneof(fc.constant('undo' as const), fc.integer({ min: 1, max: 3000 })), { maxLength: 12 }), async (events) => {
        const commit = vi.fn()
        const onResurrected = vi.fn()
        exorciseSession.begin({ id: 'x', mode: 'banish', name: 'X', commit, onResurrected })
        for (const e of events) {
          if (e === 'undo') exorciseSession.undo()
          else vi.advanceTimersByTime(e)
          await flush()
        }
        vi.advanceTimersByTime(RESURRECTION_MS * 2)
        await flush()
        expect(commit.mock.calls.length + onResurrected.mock.calls.length).toBe(1)
        exorciseSession.abort()
      }),
      { numRuns: 60 },
    )
  })
})
