import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import {
  advanceMeter,
  EVENT_WEIGHTS,
  initialMeter,
  parseMeterState,
  POSSESSION_EVENTS,
  reduceMeter,
  THRESHOLDS,
  type MeterState,
  type PossessionEvent,
  type Threshold,
} from './meter'

const events = fc.array(fc.constantFrom(...POSSESSION_EVENTS), { maxLength: 80 })
// hostile amounts: negatives, fractions, NaN, Infinity, huge
const amounts = fc.array(
  fc.oneof(fc.integer({ min: -500, max: 500 }), fc.double({ noNaN: false }), fc.constantFrom(NaN, Infinity, -Infinity)),
  { maxLength: 60 },
)

function run(seq: PossessionEvent[]) {
  let state = initialMeter()
  const trace: MeterState[] = [state]
  const fired: Threshold[] = []
  for (const e of seq) {
    const step = reduceMeter(state, e)
    state = step.state
    fired.push(...step.fired)
    trace.push(state)
  }
  return { state, trace, fired }
}

describe('possession meter', () => {
  it('weights are positive integers (every interaction deepens the possession)', () => {
    for (const w of Object.values(EVENT_WEIGHTS)) expect(Number.isInteger(w) && w > 0).toBe(true)
  })

  it('value stays an integer in [0,100] and never decreases for any event sequence', () => {
    fc.assert(
      fc.property(events, (seq) => {
        const { trace } = run(seq)
        for (let i = 0; i < trace.length; i++) {
          expect(Number.isInteger(trace[i].value)).toBe(true)
          expect(trace[i].value).toBeGreaterThanOrEqual(0)
          expect(trace[i].value).toBeLessThanOrEqual(100)
          if (i > 0) expect(trace[i].value).toBeGreaterThanOrEqual(trace[i - 1].value)
        }
      }),
    )
  })

  it('stays bounded and monotone even for hostile amounts (negative, NaN, Infinity, fractions)', () => {
    fc.assert(
      fc.property(amounts, (seq) => {
        let s = initialMeter()
        for (const a of seq) {
          const next = advanceMeter(s, a).state
          expect(next.value).toBeGreaterThanOrEqual(s.value)
          expect(next.value).toBeLessThanOrEqual(100)
          expect(Number.isInteger(next.value)).toBe(true)
          s = next
        }
      }),
    )
  })

  it('each threshold fires exactly once across a session, iff the value reached it, in ascending order', () => {
    fc.assert(
      fc.property(events, (seq) => {
        const { state, fired } = run(seq)
        for (const t of THRESHOLDS) {
          const times = fired.filter((f) => f === t).length
          expect(times).toBe(state.value >= t ? 1 : 0)
        }
        expect(fired).toEqual([...fired].sort((a, b) => a - b))
        expect(state.fired).toEqual(THRESHOLDS.filter((t) => state.value >= t)) // state.fired == thresholds <= value
      }),
    )
  })

  it('a single big jump fires every crossed threshold once, in order; then nothing more', () => {
    const jump = advanceMeter(initialMeter(), 1000)
    expect(jump.state.value).toBe(100)
    expect(jump.fired).toEqual([50, 80, 100])
    const again = advanceMeter(jump.state, 5)
    expect(again.fired).toEqual([])
    expect(again.state).toBe(jump.state)
  })

  it('crossing exactly on a threshold fires it; one below does not', () => {
    expect(advanceMeter({ value: 40, fired: [] }, 10).fired).toEqual([50])
    expect(advanceMeter({ value: 40, fired: [] }, 9).fired).toEqual([])
    expect(advanceMeter({ value: 49, fired: [] }, 1).fired).toEqual([50])
  })

  it('is pure: does not mutate its input and a replay is identical (re-render safe)', () => {
    const start = Object.freeze({ value: 49, fired: Object.freeze([]) as readonly Threshold[] })
    const a = reduceMeter(start, 'chat')
    const b = reduceMeter(start, 'chat')
    expect(a).toEqual(b)
    expect(start.value).toBe(49)
    // feeding the already-advanced state with a no-op never re-fires 50
    expect(advanceMeter(a.state, 0).fired).toEqual([])
  })

  it('state is JSON-serialisable and round-trips through parseMeterState', () => {
    fc.assert(
      fc.property(events, (seq) => {
        const { state } = run(seq)
        expect(parseMeterState(JSON.parse(JSON.stringify(state)))).toEqual(state)
      }),
    )
  })

  it('parseMeterState survives garbage (fresh session) and clamps out-of-range values', () => {
    for (const bad of [null, undefined, 42, 'x', {}, { value: 'a' }, { value: NaN }, { value: -5 }, { value: Infinity }, []]) {
      expect(parseMeterState(bad)).toEqual(initialMeter())
    }
    expect(parseMeterState({ value: 250 })).toEqual({ value: 100, fired: [50, 80, 100] })
    // a restored value derives `fired`, so a reload can never re-fire an old threshold
    expect(parseMeterState({ value: 60, fired: [] }).fired).toEqual([50])
  })

  it('reset (a fresh initialMeter) starts a clean session where thresholds can fire again', () => {
    const first = advanceMeter(initialMeter(), 60)
    expect(first.fired).toEqual([50])
    const second = advanceMeter(initialMeter(), 60)
    expect(second.fired).toEqual([50])
  })
})
