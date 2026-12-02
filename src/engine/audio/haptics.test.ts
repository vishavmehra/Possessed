import fc from 'fast-check'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useSession } from '@/state/session'
import {
  HAPTIC_MEANINGS,
  HAPTIC_PATTERNS,
  HAPTIC_SOFT_PULSE,
  MAX_HAPTIC_MS,
  createHaptics,
  hapticDurationMs,
  hapticPatternFor,
  haptics,
  type HapticMeaning,
  type HapticQuiet,
  type VibrateTarget,
} from './haptics'

/** A fake navigator that, like a real one, throws when `vibrate` is called detached from it. */
function fakeNavigator(accept = true) {
  const calls: Array<number | number[]> = []
  const nav = {
    vibrate(this: unknown, p: number | number[]) {
      if (this !== nav) throw new TypeError('Illegal invocation')
      calls.push(p)
      return accept
    },
  }
  return { nav, calls }
}

const LOUD: HapticQuiet = { muted: false, reducedMotion: false }
const meaning = fc.constantFrom<HapticMeaning>(...HAPTIC_MEANINGS)

const make = (nav: VibrateTarget | null | undefined, quiet: HapticQuiet = LOUD) =>
  createHaptics({ getNavigator: () => nav, getQuiet: () => quiet })

describe('haptic patterns', () => {
  it('has exactly the four meanings', () => {
    expect([...HAPTIC_MEANINGS]).toEqual(['wake', 'lock', 'vote', 'strike'])
    expect(Object.keys(HAPTIC_PATTERNS).sort()).toEqual(['lock', 'strike', 'vote', 'wake'])
  })

  it('keeps the shipped wake heartbeat and vote tap', () => {
    expect([...HAPTIC_PATTERNS.wake]).toEqual([14, 90, 26])
    expect([...HAPTIC_PATTERNS.vote]).toEqual([35])
    expect([...HAPTIC_PATTERNS.lock]).toEqual([32])
  })

  it('the four meanings feel different from each other', () => {
    const keys = HAPTIC_MEANINGS.map((m) => HAPTIC_PATTERNS[m].join(','))
    expect(new Set(keys).size).toBe(4)
    expect(hapticDurationMs(HAPTIC_PATTERNS.strike)).toBeGreaterThan(hapticDurationMs(HAPTIC_PATTERNS.wake))
  })

  it('patterns are frozen', () => {
    expect(Object.isFrozen(HAPTIC_PATTERNS)).toBe(true)
    for (const m of HAPTIC_MEANINGS) expect(Object.isFrozen(HAPTIC_PATTERNS[m])).toBe(true)
    expect(Object.isFrozen(HAPTIC_SOFT_PULSE)).toBe(true)
  })

  it('every pattern is a valid short vibration: odd length, positive, bounded', () => {
    for (const m of HAPTIC_MEANINGS) {
      const p = HAPTIC_PATTERNS[m]
      expect(p.length % 2).toBe(1)
      expect(p.every((n) => Number.isInteger(n) && n > 0)).toBe(true)
      expect(hapticDurationMs(p)).toBeLessThanOrEqual(MAX_HAPTIC_MS)
    }
  })

  it('mute wins over everything', () => {
    for (const m of HAPTIC_MEANINGS) {
      expect(hapticPatternFor(m, { muted: true, reducedMotion: false })).toBeNull()
      expect(hapticPatternFor(m, { muted: true, reducedMotion: true })).toBeNull()
    }
  })

  it('reduced motion: one soft pulse for wake and vote, nothing for strike', () => {
    const q = { muted: false, reducedMotion: true }
    expect(hapticPatternFor('wake', q)).toEqual([15])
    expect(hapticPatternFor('vote', q)).toEqual([15])
    expect(hapticPatternFor('strike', q)).toBeNull()
  })

  it('property: the pattern follows the quiet rules for every combination', () => {
    fc.assert(
      fc.property(meaning, fc.boolean(), fc.boolean(), (m, muted, reducedMotion) => {
        const p = hapticPatternFor(m, { muted, reducedMotion })
        if (muted) return p === null
        if (reducedMotion) return m === 'strike' ? p === null : p !== null && p.length === 1 && p[0] === 15
        return p === HAPTIC_PATTERNS[m]
      }),
      { seed: 20261128, numRuns: 100 },
    )
  })

  it('property: reduced motion never buzzes harder or longer than full strength', () => {
    fc.assert(
      fc.property(meaning, (m) => {
        const soft = hapticPatternFor(m, { muted: false, reducedMotion: true })
        return soft === null || hapticDurationMs(soft) <= hapticDurationMs(HAPTIC_PATTERNS[m])
      }),
      { seed: 20261128, numRuns: 30 },
    )
  })
})

describe('createHaptics with a fake navigator', () => {
  it('plays the pattern as a method call and reports played', () => {
    const { nav, calls } = fakeNavigator()
    const h = make(nav)
    expect(h.buzz('wake')).toBe('played')
    expect(h.buzz('vote')).toBe('played')
    expect(h.buzz('strike')).toBe('played')
    expect(calls).toEqual([[14, 90, 26], [35], [60, 40, 60, 40, 140]])
  })

  it('hands vibrate a copy, so a caller mutating it cannot change the shipped pattern', () => {
    const { nav, calls } = fakeNavigator()
    make(nav).buzz('wake')
    ;(calls[0] as number[]).push(999)
    expect([...HAPTIC_PATTERNS.wake]).toEqual([14, 90, 26])
  })

  it('muted: no vibrate call and says muted', () => {
    const { nav, calls } = fakeNavigator()
    const h = make(nav, { muted: true, reducedMotion: false })
    for (const m of HAPTIC_MEANINGS) expect(h.buzz(m)).toBe('muted')
    expect(calls).toEqual([])
  })

  it('reduced motion: soft pulse for wake and vote, strike stays silent and says reduced', () => {
    const { nav, calls } = fakeNavigator()
    const h = make(nav, { muted: false, reducedMotion: true })
    expect(h.buzz('wake')).toBe('played')
    expect(h.buzz('vote')).toBe('played')
    expect(h.buzz('strike')).toBe('reduced')
    expect(calls).toEqual([[15], [15]])
  })

  it('reads mute and motion fresh on every call', () => {
    const { nav, calls } = fakeNavigator()
    let quiet: HapticQuiet = LOUD
    const h = createHaptics({ getNavigator: () => nav, getQuiet: () => quiet })
    expect(h.buzz('vote')).toBe('played')
    quiet = { muted: true, reducedMotion: false }
    expect(h.buzz('vote')).toBe('muted')
    quiet = LOUD
    expect(h.buzz('vote')).toBe('played')
    expect(calls).toHaveLength(2)
  })

  it('no Vibration API (iOS Safari): every call is a quiet no-op', () => {
    const h = make({})
    expect(h.supported()).toBe(false)
    for (const m of HAPTIC_MEANINGS) expect(h.buzz(m)).toBe('unsupported')
    expect(() => h.cancel()).not.toThrow()
  })

  it('no navigator at all (server, worker): no-op', () => {
    for (const nav of [null, undefined]) {
      const h = make(nav)
      expect(h.supported()).toBe(false)
      expect(h.buzz('wake')).toBe('unsupported')
      expect(() => h.cancel()).not.toThrow()
    }
  })

  it('vibrate returning false means blocked, not played', () => {
    const { nav } = fakeNavigator(false)
    expect(make(nav).buzz('wake')).toBe('blocked')
  })

  it('vibrate throwing is swallowed and reported as blocked', () => {
    const nav = {
      vibrate() {
        throw new Error('NotAllowedError')
      },
    }
    const h = make(nav)
    expect(h.buzz('strike')).toBe('blocked')
    expect(() => h.cancel()).not.toThrow()
  })

  it('a non-function vibrate property counts as unsupported', () => {
    const h = make({ vibrate: 'yes' as unknown as VibrateTarget['vibrate'] })
    expect(h.supported()).toBe(false)
    expect(h.buzz('vote')).toBe('unsupported')
  })

  it('supported() reflects the API only, not mute', () => {
    const { nav } = fakeNavigator()
    expect(make(nav, { muted: true, reducedMotion: true }).supported()).toBe(true)
  })

  it('cancel() sends vibrate(0) when supported', () => {
    const { nav, calls } = fakeNavigator()
    make(nav).cancel()
    expect(calls).toEqual([0])
  })

  it('property: buzz never throws and only plays when audible and supported', () => {
    fc.assert(
      fc.property(meaning, fc.boolean(), fc.boolean(), fc.boolean(), fc.boolean(), (m, muted, reducedMotion, hasApi, accept) => {
        const { nav, calls } = fakeNavigator(accept)
        const r = make(hasApi ? nav : {}, { muted, reducedMotion }).buzz(m)
        const silent = muted || (reducedMotion && m === 'strike')
        if (silent) return calls.length === 0 && (r === 'muted' || r === 'reduced')
        if (!hasApi) return r === 'unsupported' && calls.length === 0
        return calls.length === 1 && r === (accept ? 'played' : 'blocked')
      }),
      { seed: 20261128, numRuns: 200 },
    )
  })
})

describe('session-bound haptics singleton', () => {
  const initial = useSession.getState()
  afterEach(() => {
    useSession.setState({ muted: initial.muted, reducedMotionOverride: initial.reducedMotionOverride })
    vi.unstubAllGlobals()
  })

  it('follows the session store mute switch', () => {
    const { nav, calls } = fakeNavigator()
    vi.stubGlobal('navigator', nav)
    useSession.setState({ muted: false, reducedMotionOverride: false })
    expect(haptics.buzz('vote')).toBe('played')
    useSession.setState({ muted: true })
    expect(haptics.buzz('vote')).toBe('muted')
    expect(calls).toEqual([[35]])
  })

  it('the in-app reduced-motion override beats the OS setting', () => {
    const { nav, calls } = fakeNavigator()
    vi.stubGlobal('navigator', nav)
    vi.stubGlobal('window', { matchMedia: () => ({ matches: true }) })
    useSession.setState({ muted: false, reducedMotionOverride: false })
    expect(haptics.buzz('strike')).toBe('played')
    useSession.setState({ reducedMotionOverride: null })
    expect(haptics.buzz('strike')).toBe('reduced')
    useSession.setState({ reducedMotionOverride: true })
    expect(haptics.buzz('wake')).toBe('played')
    expect(calls).toEqual([[60, 40, 60, 40, 140], [15]])
  })

  it('is a no-op without a navigator', () => {
    vi.stubGlobal('navigator', undefined)
    useSession.setState({ muted: false, reducedMotionOverride: false })
    expect(haptics.supported()).toBe(false)
    expect(haptics.buzz('wake')).toBe('unsupported')
  })
})
