import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import {
  DEFAULT_TRACK_CONFIG as C,
  hintMessage,
  initialTrackState,
  presenceAlpha,
  presenceScale,
  stepTrack,
  type TrackInput,
  type TrackState,
} from './tracking'

const run = (s: TrackState, ...inputs: TrackInput[]) => inputs.reduce((acc, i) => stepTrack(acc, i), s)
const started = (t = 0) => stepTrack(initialTrackState(), { type: 'start', now: t })

describe('tracking presence machine', () => {
  it('starts idle and invisible; start enters searching with the guidance hint', () => {
    expect(initialTrackState()).toMatchObject({ phase: 'idle', presence: 0, hint: null })
    expect(started(100)).toMatchObject({ phase: 'searching', presence: 0, hint: 'point-at-packaging' })
  })

  it('ignores found/lost/tick while idle', () => {
    const s = initialTrackState()
    expect(stepTrack(s, { type: 'found', now: 5 })).toBe(s)
    expect(stepTrack(s, { type: 'tick', now: 5 })).toBe(s)
    expect(stepTrack(s, { type: 'lost', now: 5 })).toBe(s)
  })

  it('found -> presence ramps 0..1 over emergeMs and clears the hint', () => {
    let s = run(started(0), { type: 'found', now: 0 })
    expect(s).toMatchObject({ phase: 'tracking', hint: null, everFound: true })
    s = stepTrack(s, { type: 'tick', now: C.emergeMs / 2 })
    expect(s.presence).toBeCloseTo(0.5, 6)
    s = stepTrack(s, { type: 'tick', now: C.emergeMs * 2 })
    expect(s.presence).toBe(1)
  })

  it('lost freezes then fades over lostFadeMs, then returns to searching with a re-acquire hint', () => {
    let s = run(started(0), { type: 'found', now: 0 }, { type: 'tick', now: 1000 })
    expect(s.presence).toBe(1)
    s = stepTrack(s, { type: 'lost', now: 1000 })
    expect(s).toMatchObject({ phase: 'lost', hint: 'lost-reacquire', presence: 1 })
    s = stepTrack(s, { type: 'tick', now: 1000 + C.lostFadeMs / 2 })
    expect(s.phase).toBe('lost')
    expect(s.presence).toBeCloseTo(0.5, 6)
    s = stepTrack(s, { type: 'tick', now: 1000 + C.lostFadeMs })
    expect(s).toMatchObject({ phase: 'searching', presence: 0, hint: 'lost-reacquire' })
  })

  it('re-found during the fade resumes from the current presence (no re-emerge from zero)', () => {
    let s = run(started(0), { type: 'found', now: 0 }, { type: 'tick', now: 1000 }, { type: 'lost', now: 1000 })
    s = stepTrack(s, { type: 'tick', now: 1000 + C.lostFadeMs / 2 })
    const mid = s.presence
    s = stepTrack(s, { type: 'found', now: 1000 + C.lostFadeMs / 2 })
    expect(s.phase).toBe('tracking')
    expect(s.presence).toBe(mid)
    s = stepTrack(s, { type: 'tick', now: 1000 + C.lostFadeMs / 2 + 50 })
    expect(s.presence).toBeGreaterThan(mid)
  })

  it('escalates to not-recognised after notRecognisedAfterMs of searching, once', () => {
    let s = started(0)
    s = stepTrack(s, { type: 'tick', now: C.notRecognisedAfterMs - 1 })
    expect(s.hint).toBe('point-at-packaging')
    s = stepTrack(s, { type: 'tick', now: C.notRecognisedAfterMs })
    expect(s.hint).toBe('not-recognised')
    expect(stepTrack(s, { type: 'tick', now: C.notRecognisedAfterMs * 3 }).hint).toBe('not-recognised')
  })

  it('stop resets everything', () => {
    const s = run(started(0), { type: 'found', now: 0 }, { type: 'tick', now: 500 }, { type: 'stop', now: 600 })
    expect(s).toEqual(initialTrackState())
  })

  it('property: presence always stays within [0,1] and only changes in the direction of the phase', () => {
    const input = fc.oneof(
      fc.constant<'found'>('found'),
      fc.constant<'lost'>('lost'),
      fc.constant<'tick'>('tick'),
    )
    fc.assert(
      fc.property(fc.array(fc.tuple(input, fc.integer({ min: 0, max: 700 })), { minLength: 1, maxLength: 120 }), (steps) => {
        let s = started(0)
        let t = 0
        for (const [type, dt] of steps) {
          t += dt
          const before = s
          s = stepTrack(s, { type, now: t })
          expect(s.presence).toBeGreaterThanOrEqual(0)
          expect(s.presence).toBeLessThanOrEqual(1)
          if (type === 'tick' && before.phase === 'tracking') expect(s.presence).toBeGreaterThanOrEqual(before.presence)
          if (type === 'tick' && before.phase === 'lost') expect(s.presence).toBeLessThanOrEqual(before.presence)
          // never visible while searching
          if (s.phase === 'searching') expect(s.presence).toBe(0)
        }
      }),
    )
  })
})

describe('presence curves and hints', () => {
  it('alpha is 0..1, monotone and clamped', () => {
    expect(presenceAlpha(-1)).toBe(0)
    expect(presenceAlpha(2)).toBe(1)
    let prev = 0
    for (let p = 0; p <= 1; p += 0.05) {
      expect(presenceAlpha(p)).toBeGreaterThanOrEqual(prev)
      prev = presenceAlpha(p)
    }
  })
  it('scale starts small and settles at exactly 1', () => {
    expect(presenceScale(0)).toBeCloseTo(0.65, 6)
    expect(presenceScale(1)).toBeCloseTo(1, 6)
  })
  it('every hint has user-facing copy; null has none', () => {
    expect(hintMessage('not-recognised')).toMatch(/closer/i)
    expect(hintMessage('point-at-packaging')).toBeTruthy()
    expect(hintMessage('lost-reacquire')).toBeTruthy()
    expect(hintMessage(null)).toBeNull()
  })
})
