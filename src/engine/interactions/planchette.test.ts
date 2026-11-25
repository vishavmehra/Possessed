import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { BOARD, REST, targetForChar, type BoardTarget } from './ouija'
import { DEFAULT_PLANCHETTE_CONFIG, createPlanchette, type PlanchetteState } from './planchette'

const T = (ch: string): BoardTarget => targetForChar(ch)!

/** Tick in 16 ms frames until settled (or `maxMs`). Returns every distinct activeKey seen, in order. */
function run(p: ReturnType<typeof createPlanchette>, maxMs = 5000) {
  const seen: string[] = []
  let s: PlanchetteState = p.snapshot()
  for (let t = 0; t < maxMs; t += 16) {
    s = p.tick(16)
    if (s.activeKey && seen[seen.length - 1] !== s.activeKey) seen.push(s.activeKey)
    if (s.settled) break
  }
  return { seen, state: s }
}

describe('planchette driver', () => {
  it('starts settled at rest', () => {
    const p = createPlanchette()
    expect(p.snapshot()).toMatchObject({ x: REST.x, y: REST.y, settled: true, activeKey: null, backlog: 0 })
  })

  it('glides to a letter, settles on it and reports it as active', () => {
    const p = createPlanchette()
    p.enqueue([T('Q')])
    const { seen, state } = run(p)
    expect(seen).toEqual(['Q'])
    expect(state.settled).toBe(true)
    expect(state.x).toBeCloseTo(T('Q').x, 1)
    expect(state.y).toBeCloseTo(T('Q').y, 1)
    expect(state.activeKey).toBe('Q')
  })

  it('visits queued letters in order when not backlogged (spells H-I)', () => {
    const p = createPlanchette()
    p.enqueue([T('H')])
    const first = run(p)
    p.enqueue([T('I')])
    const second = run(p)
    expect(first.seen).toEqual(['H'])
    expect(second.seen).toEqual(['I'])
    expect(second.state.x).toBeCloseTo(T('I').x, 1)
  })

  it('typing faster than the glide drops old hops and still ends on the LAST letter', () => {
    const p = createPlanchette()
    p.enqueue('SPELLTHEWORD'.split('').map(T))
    expect(p.snapshot().backlog).toBeLessThanOrEqual(DEFAULT_PLANCHETTE_CONFIG.maxBacklog)
    const { state } = run(p)
    expect(state.settled).toBe(true)
    expect(state.activeKey).toBe('D')
    expect(state.x).toBeCloseTo(T('D').x, 1)
  })

  it('the same letter twice produces a visible tap (velocity kick), not silence', () => {
    const p = createPlanchette()
    p.enqueue([T('L')])
    run(p)
    p.enqueue([T('L')])
    const s = p.snapshot()
    expect(s.vy).toBeLessThan(0)
  })

  it('leans into its movement and stays within the tilt limit', () => {
    const p = createPlanchette()
    p.enqueue([T('Z')]) // far right of the board
    let maxTilt = 0
    for (let t = 0; t < 600; t += 16) maxTilt = Math.max(maxTilt, Math.abs(p.tick(16).tilt))
    expect(maxTilt).toBeGreaterThan(1)
    expect(maxTilt).toBeLessThanOrEqual(DEFAULT_PLANCHETTE_CONFIG.maxTiltDeg)
  })

  it('jumpTo teleports, clears the queue and marks the key active (reduced motion)', () => {
    const p = createPlanchette()
    p.enqueue('ABCDEF'.split('').map(T))
    const s = p.jumpTo(BOARD.get('YES')!)
    expect(s).toMatchObject({ x: BOARD.get('YES')!.x, y: BOARD.get('YES')!.y, activeKey: 'YES', backlog: 0, settled: true })
    expect(p.tick(16).activeKey).toBe('YES')
  })

  it('enqueue([]) is a no-op', () => {
    const p = createPlanchette()
    const before = p.snapshot()
    p.enqueue([])
    expect(p.snapshot()).toEqual(before)
  })

  it('property: stays finite and ends on the final target for any hops and frame times', () => {
    const keysArb = fc.array(fc.constantFrom(...Array.from(BOARD.values())), { minLength: 1, maxLength: 20 })
    fc.assert(
      fc.property(keysArb, fc.array(fc.double({ min: 0, max: 200, noNaN: true }), { minLength: 1, maxLength: 40 }), (targets, dts) => {
        const p = createPlanchette()
        p.enqueue(targets.slice(0, 5))
        for (const dt of dts) {
          const s = p.tick(dt)
          expect(Number.isFinite(s.x) && Number.isFinite(s.y) && Number.isFinite(s.tilt)).toBe(true)
          expect(s.x).toBeGreaterThan(-0.5)
          expect(s.x).toBeLessThan(1.5)
          expect(s.y).toBeGreaterThan(-0.5)
          expect(s.y).toBeLessThan(1.5)
        }
        for (let i = 0; i < 400; i++) p.tick(16)
        const end = targets.slice(0, 5)[Math.min(4, targets.length - 1)]
        const s = p.snapshot()
        expect(Math.hypot(s.x - end.x, s.y - end.y)).toBeLessThan(0.02)
      }),
      { numRuns: 80 },
    )
  })
})
