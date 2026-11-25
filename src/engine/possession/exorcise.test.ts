import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { canUndo, exorciseReducer, IDLE, RESURRECTION_MS, secondsLeft, type ExorciseEvent, type ExorciseState } from './exorcise'

const T0 = 1_000_000
const started = () => exorciseReducer(IDLE, { type: 'start', now: T0 })

describe('exorcise resurrection window', () => {
  it('idle -> exorcising with a 5 s window', () => {
    const s = started()
    expect(s).toEqual({ phase: 'exorcising', startedAt: T0, endsAt: T0 + 5000, remainingMs: 5000 })
    expect(RESURRECTION_MS).toBe(5000)
    expect(secondsLeft(s)).toBe(5)
  })

  it('ticks count down; countdown labels run 5..1', () => {
    let s = started()
    const labels: number[] = []
    for (let t = 0; t < 5000; t += 1000) {
      s = exorciseReducer(s, { type: 'tick', now: T0 + t })
      labels.push(secondsLeft(s))
    }
    expect(labels).toEqual([5, 4, 3, 2, 1])
    expect(secondsLeft(exorciseReducer(s, { type: 'tick', now: T0 + 4999 }))).toBe(1)
  })

  it('undo inside the window resurrects; undo at/after the end is too late and commits', () => {
    expect(exorciseReducer(started(), { type: 'undo', now: T0 + 4999 }).phase).toBe('resurrected')
    expect(exorciseReducer(started(), { type: 'undo', now: T0 + 5000 }).phase).toBe('committed')
    expect(exorciseReducer(started(), { type: 'undo', now: T0 + 9000 }).phase).toBe('committed')
    expect(canUndo(started(), T0 + 4999)).toBe(true)
    expect(canUndo(started(), T0 + 5000)).toBe(false)
  })

  it('a tick at or past the end commits, stamped at the window end (not the late tick time)', () => {
    expect(exorciseReducer(started(), { type: 'tick', now: T0 + 5000 })).toEqual({ phase: 'committed', at: T0 + 5000 })
    expect(exorciseReducer(started(), { type: 'tick', now: T0 + 99999 })).toEqual({ phase: 'committed', at: T0 + 5000 })
  })

  it('terminal phases stay terminal until reset; reset aborts without committing', () => {
    const resurrected = exorciseReducer(started(), { type: 'undo', now: T0 + 10 })
    const committed = exorciseReducer(started(), { type: 'tick', now: T0 + 6000 })
    for (const s of [resurrected, committed]) {
      for (const e of [{ type: 'start', now: T0 }, { type: 'tick', now: T0 + 1 }, { type: 'undo', now: T0 + 1 }] as ExorciseEvent[]) {
        expect(exorciseReducer(s, e)).toBe(s)
      }
      expect(exorciseReducer(s, { type: 'reset' })).toBe(IDLE)
    }
    expect(exorciseReducer(started(), { type: 'reset' })).toBe(IDLE)
    expect(exorciseReducer(IDLE, { type: 'tick', now: T0 })).toBe(IDLE)
    expect(exorciseReducer(IDLE, { type: 'undo', now: T0 })).toBe(IDLE)
  })

  it('ignores a second start while exorcising and non-finite times', () => {
    const s = started()
    expect(exorciseReducer(s, { type: 'start', now: T0 + 100 })).toBe(s)
    expect(exorciseReducer(s, { type: 'tick', now: NaN })).toBe(s)
    expect(exorciseReducer(IDLE, { type: 'start', now: Infinity })).toBe(IDLE)
  })

  it('custom window honoured; invalid window falls back to 5 s', () => {
    expect((exorciseReducer(IDLE, { type: 'start', now: 0, windowMs: 1000 }) as { endsAt: number }).endsAt).toBe(1000)
    expect((exorciseReducer(IDLE, { type: 'start', now: 0, windowMs: -3 }) as { endsAt: number }).endsAt).toBe(5000)
  })

  it('property: any event stream — remainingMs never increases, stays in [0,5000], commit happens at most once and only after the window', () => {
    const ev = fc.oneof(
      fc.record({ type: fc.constant('tick' as const), dt: fc.integer({ min: -2000, max: 3000 }) }),
      fc.record({ type: fc.constant('undo' as const), dt: fc.integer({ min: -2000, max: 3000 }) }),
      fc.record({ type: fc.constant('start' as const), dt: fc.integer({ min: 0, max: 100 }) }),
    )
    fc.assert(
      fc.property(fc.array(ev, { maxLength: 40 }), (stream) => {
        let s: ExorciseState = started()
        let clock = T0
        let lastRemaining = 5000
        let commits = 0
        for (const e of stream) {
          clock += e.dt // dt may be negative: clock can jump backwards
          const next = exorciseReducer(s, { type: e.type, now: clock })
          if (next.phase === 'exorcising') {
            expect(next.remainingMs).toBeLessThanOrEqual(lastRemaining)
            expect(next.remainingMs).toBeGreaterThanOrEqual(0)
            expect(next.remainingMs).toBeLessThanOrEqual(5000)
            lastRemaining = next.remainingMs
          }
          if (next.phase === 'committed' && s.phase !== 'committed') {
            commits++
            expect(clock).toBeGreaterThanOrEqual(T0 + 5000) // never committed early
          }
          if (next.phase === 'resurrected' && s.phase !== 'resurrected') expect(clock).toBeLessThan(T0 + 5000) // never resurrected late
          s = next
        }
        expect(commits).toBeLessThanOrEqual(1)
      }),
    )
  })
})
