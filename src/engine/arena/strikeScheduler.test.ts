import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { MIDNIGHT_DURATION_MS, type MidnightMsg } from '@shared/arena/protocol'
import { createStrikeScheduler, type StrikeTimers } from './strikeScheduler'

/** a clock and a timer queue the test advances by hand */
function fakeTimers(start = 1_000_000) {
  let now = start
  let id = 0
  const pending = new Map<number, { at: number; fn: () => void }>()
  const timers: StrikeTimers = {
    now: () => now,
    setTimeout: (fn, ms) => {
      pending.set(++id, { at: now + ms, fn })
      return id
    },
    clearTimeout: (h) => void pending.delete(h as number),
  }
  const advance = (ms: number) => {
    const target = now + ms
    for (;;) {
      const next = [...pending.entries()].filter(([, t]) => t.at <= target).sort((a, b) => a[1].at - b[1].at)[0]
      if (!next) break
      pending.delete(next[0])
      now = Math.max(now, next[1].at)
      next[1].fn()
    }
    now = target
  }
  return { timers, advance, pending: () => pending.size, at: () => now }
}

const strike = (n: number, at: number, durationMs = MIDNIGHT_DURATION_MS): MidnightMsg => ({ t: 'midnight', n, at, durationMs })

function rig() {
  const f = fakeTimers()
  const log: Array<{ ev: 'start' | 'end'; n: number; atMs: number }> = []
  const s = createStrikeScheduler(f.timers, {
    onStart: (m) => log.push({ ev: 'start', n: m.n, atMs: f.at() }),
    onEnd: (m) => log.push({ ev: 'end', n: m.n, atMs: f.at() }),
  })
  return { f, s, log }
}

describe('createStrikeScheduler', () => {
  it('starts exactly at the server time and ends one duration later', () => {
    const { f, s, log } = rig()
    const t0 = f.at()
    expect(s.receive(strike(1, t0 + 500), 0)).toBe(true)
    f.advance(499)
    expect(log).toEqual([])
    f.advance(1)
    expect(log).toEqual([{ ev: 'start', n: 1, atMs: t0 + 500 }])
    expect(s.active?.n).toBe(1)
    f.advance(MIDNIGHT_DURATION_MS)
    expect(log[1]).toEqual({ ev: 'end', n: 1, atMs: t0 + 500 + MIDNIGHT_DURATION_MS })
    expect(s.active).toBeNull()
    expect(f.pending()).toBe(0)
  })

  it('uses the clock offset: a phone whose clock is 30 s behind flips at the same server time', () => {
    const { f, s, log } = rig()
    const serverNow = f.at() + 30_000
    s.receive(strike(1, serverNow + 600), 30_000)
    f.advance(600)
    expect(log).toHaveLength(1)
    expect(log[0]!.atMs).toBe(f.at())
  })

  it('a strike that is already due starts inside the receive call (same frame as the haptic)', () => {
    const { f, s, log } = rig()
    s.receive(strike(1, f.at() - 200), 0)
    expect(log).toEqual([{ ev: 'start', n: 1, atMs: f.at() }])
    f.advance(MIDNIGHT_DURATION_MS - 200)
    expect(log.at(-1)?.ev).toBe('end') // only what was left of the window
  })

  it('drops a stale strike without a flash, and does not remember it as seen', () => {
    const { f, s, log } = rig()
    expect(s.receive(strike(5, f.at() - 5000), 0)).toBe(false)
    expect(log).toEqual([])
    expect(s.receive(strike(4, f.at() + 100), 0)).toBe(true) // an older counter is still fine: the stale one never counted
  })

  it('ignores a repeat or an older counter', () => {
    const { f, s, log } = rig()
    s.receive(strike(7, f.at() + 100), 0)
    f.advance(100)
    expect(s.receive(strike(7, f.at() + 100), 0)).toBe(false)
    expect(s.receive(strike(6, f.at() + 100), 0)).toBe(false)
    f.advance(5000)
    expect(log.filter((l) => l.ev === 'start')).toHaveLength(1)
  })

  it('a newer strike ends the one showing first, then takes over', () => {
    const { f, s, log } = rig()
    s.receive(strike(1, f.at()), 0)
    f.advance(300)
    s.receive(strike(2, f.at() + 100), 0)
    expect(log.map((l) => `${l.ev}${l.n}`)).toEqual(['start1', 'end1'])
    f.advance(100)
    expect(log.map((l) => `${l.ev}${l.n}`)).toEqual(['start1', 'end1', 'start2'])
    f.advance(MIDNIGHT_DURATION_MS)
    expect(log.at(-1)).toMatchObject({ ev: 'end', n: 2 })
  })

  it('cancel while waiting never flashes; cancel while showing ends it so the screen is never left Cursed', () => {
    const waiting = rig()
    waiting.s.receive(strike(1, waiting.f.at() + 400), 0)
    waiting.s.cancel()
    waiting.f.advance(5000)
    expect(waiting.log).toEqual([])
    expect(waiting.f.pending()).toBe(0)

    const showing = rig()
    showing.s.receive(strike(1, showing.f.at()), 0)
    showing.s.cancel()
    expect(showing.log.map((l) => l.ev)).toEqual(['start', 'end'])
    expect(showing.f.pending()).toBe(0)
    showing.s.cancel() // idempotent
    expect(showing.log).toHaveLength(2)
  })

  it('ignores a strike scheduled absurdly far ahead (a broken clock estimate)', () => {
    const { f, s, log } = rig()
    expect(s.receive(strike(1, f.at() + 60_000), 0)).toBe(false)
    f.advance(120_000)
    expect(log).toEqual([])
  })

  it('property: every start is matched by exactly one end, never two screens Cursed at once, and nothing is left pending', () => {
    fc.assert(
      fc.property(
        fc.array(fc.record({ gap: fc.integer({ min: 0, max: 3000 }), lead: fc.integer({ min: -1500, max: 1500 }), n: fc.integer({ min: 0, max: 12 }) }), { minLength: 1, maxLength: 20 }),
        (events) => {
          const { f, s, log } = rig()
          for (const e of events) {
            f.advance(e.gap)
            s.receive(strike(e.n, f.at() + e.lead), 0)
          }
          f.advance(10_000)
          let open = 0
          for (const l of log) {
            open += l.ev === 'start' ? 1 : -1
            expect(open).toBeGreaterThanOrEqual(0)
            expect(open).toBeLessThanOrEqual(1)
          }
          expect(open).toBe(0)
          expect(s.active).toBeNull()
          expect(f.pending()).toBe(0)
        },
      ),
      { seed: 20261128, numRuns: 200 },
    )
  })
})
