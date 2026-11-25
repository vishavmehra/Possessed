import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { createStepPacer } from './stepPacer'

/** Deterministic fake clock: timers run in due order when time advances. */
function fakeClock() {
  let t = 0
  let id = 0
  let timers: Array<{ id: number; at: number; fn: () => void }> = []
  return {
    now: () => t,
    setTimer: (fn: () => void, ms: number) => {
      id += 1
      timers.push({ id, at: t + ms, fn })
      return id
    },
    clearTimer: (h: number) => {
      timers = timers.filter((x) => x.id !== h)
    },
    advanceTo(target: number) {
      for (;;) {
        const due = timers.filter((x) => x.at <= target).sort((a, b) => a.at - b.at || a.id - b.id)[0]
        if (!due) break
        timers = timers.filter((x) => x !== due)
        t = due.at
        due.fn()
      }
      t = Math.max(t, target)
    },
  }
}

const MIN = 250

describe('stepPacer', () => {
  it('shows the first step at once and holds the next until the first has been visible for minMs', () => {
    const clock = fakeClock()
    const log: Array<[number, number]> = []
    const p = createStepPacer((s) => log.push([s, clock.now()]), { minMs: MIN, ...clock })
    p.push(0)
    p.push(1)
    p.push(2)
    expect(log).toEqual([[0, 0]])
    clock.advanceTo(1000)
    expect(log).toEqual([
      [0, 0],
      [1, 250],
      [2, 500],
    ])
  })

  it('settled() waits for the last step to be visible for minMs, and cancel() releases it', async () => {
    const clock = fakeClock()
    const p = createStepPacer(() => {}, { minMs: MIN, ...clock })
    p.push(0)
    let done = false
    void p.settled().then(() => (done = true))
    clock.advanceTo(249)
    await Promise.resolve()
    expect(done).toBe(false)
    clock.advanceTo(250)
    await Promise.resolve()
    expect(done).toBe(true)

    const q = createStepPacer(() => {}, { minMs: MIN, ...clock })
    q.push(3)
    let released = false
    void q.settled().then(() => (released = true))
    q.cancel()
    await Promise.resolve()
    expect(released).toBe(true)
  })

  it('property: shown steps strictly increase, each stays >= minMs, every new step is shown, settle is after the last hold', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.record({ gap: fc.integer({ min: 0, max: 600 }), step: fc.integer({ min: 0, max: 6 }) }), { minLength: 1, maxLength: 12 }),
        async (events) => {
          const clock = fakeClock()
          const log: Array<[number, number]> = []
          const p = createStepPacer((s) => log.push([s, clock.now()]), { minMs: MIN, ...clock })
          let at = 0
          let top = -Infinity
          const expected: number[] = []
          for (const e of events) {
            at += e.gap
            clock.advanceTo(at)
            p.push(e.step)
            if (e.step > top) {
              top = e.step
              expected.push(e.step)
            }
          }
          let settledAt = -1
          void p.settled().then(() => (settledAt = clock.now()))
          clock.advanceTo(at + 10_000)
          await Promise.resolve()
          expect(log.map(([s]) => s)).toEqual(expected)
          for (let i = 1; i < log.length; i++) expect(log[i]![1] - log[i - 1]![1]).toBeGreaterThanOrEqual(MIN)
          expect(settledAt).toBeGreaterThanOrEqual(log[log.length - 1]![1] + MIN)
        },
      ),
      { seed: 20261125, numRuns: 200 },
    )
  })
})
