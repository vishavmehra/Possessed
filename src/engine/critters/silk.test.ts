import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { addThread, catenary, createSilk, crossRect, setMaxThreads } from './silk'

const c = fc.double({ min: -2000, max: 2000, noNaN: true })
const slack = fc.double({ min: 0, max: 0.3, noNaN: true })

describe('catenary', () => {
  it('starts and ends exactly on its pins, stays finite and hangs below the chord', () => {
    fc.assert(
      fc.property(c, c, c, c, slack, (ax, ay, bx, by, s) => {
        const n = 16
        const out = new Float64Array(n * 2)
        catenary(ax, ay, bx, by, s, n, out)
        expect([out[0], out[1], out[n * 2 - 2], out[n * 2 - 1]]).toEqual([ax, ay, bx, by])
        for (let i = 0; i < n; i++) {
          const x = out[i * 2]
          const y = out[i * 2 + 1]
          expect(Number.isFinite(x) && Number.isFinite(y)).toBe(true)
          // screen space: +y is down, so a hanging thread is never above its chord
          const t = i / (n - 1)
          const chordY = ay + (by - ay) * t
          expect(y).toBeGreaterThanOrEqual(chordY - 1e-6 * (1 + Math.abs(ay) + Math.abs(by)))
        }
      }),
      { numRuns: 1000 },
    )
  })

  it('has the rope length of a true catenary: sqrt(v² + (span·(1+slack))²)', () => {
    fc.assert(
      fc.property(c, c, fc.double({ min: 20, max: 1500, noNaN: true }), fc.double({ min: -800, max: 800, noNaN: true }), fc.double({ min: 0.005, max: 0.3, noNaN: true }), (ax, ay, h, v, s) => {
        const n = 600
        const out = new Float64Array(n * 2)
        catenary(ax, ay, ax + h, ay + v, s, n, out)
        let len = 0
        for (let i = 1; i < n; i++) len += Math.hypot(out[i * 2] - out[i * 2 - 2], out[i * 2 + 1] - out[i * 2 - 1])
        const expected = Math.sqrt(v * v + (h * (1 + s)) ** 2)
        expect(Math.abs(len - expected) / expected).toBeLessThan(2e-3)
      }),
      { numRuns: 300 },
    )
  })
})

describe('thread cap', () => {
  it('never holds more threads than the cap, whatever is added or how the cap changes', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 60 }),
        fc.array(fc.oneof(fc.constant<'add'>('add'), fc.integer({ min: 1, max: 80 })), { maxLength: 400 }),
        (cap, ops) => {
          const silk = createSilk(cap, 3)
          let t = 0
          for (const op of ops) {
            if (op === 'add') addThread(silk, { ax: 0, ay: 0, bx: 10, by: 0, slack: 0.03, born: (t += 0.1), life: 30, grow: 1, discA: true, discB: true })
            else setMaxThreads(silk, op)
            expect(silk.threads.length).toBeLessThanOrEqual(silk.maxThreads)
          }
        },
      ),
    )
  })
})

describe('crossRect', () => {
  it('finds the entry point of a segment into a rect on its border', () => {
    const hit = crossRect(0, 5, 20, 5, { x: 10, y: 0, w: 10, h: 10 })
    expect(hit).toEqual({ x: 10, y: 5 })
    expect(crossRect(0, 50, 20, 50, { x: 10, y: 0, w: 10, h: 10 })).toBeNull()
  })
})
