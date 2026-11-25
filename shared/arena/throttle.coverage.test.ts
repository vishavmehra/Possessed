/**
 * Edge paths of shared/arena/throttle.ts not exercised by room.test.ts / engine.test.ts.
 */
import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { ARENA_TALLY_INTERVAL_MS } from './protocol'
import { BUCKET_CAPACITY, BUCKET_REFILL_PER_SEC, initialThrottle, newBucket, planTally, takeToken } from './throttle'

describe('planTally edge paths', () => {
  it('flush with nothing pending is a no-op and keeps the same state object', () => {
    const t = { lastSentAt: 1000, pending: false }
    const p = planTally(t, 'flush', 5000)
    expect(p).toEqual({ next: t, sendNow: false, flushAt: null })
    expect(p.next).toBe(t)
  })

  it('an early flush while pending re-schedules for lastSentAt + interval', () => {
    const t = { lastSentAt: 1000, pending: true }
    const p = planTally(t, 'flush', 1001)
    expect(p.sendNow).toBe(false)
    expect(p.flushAt).toBe(1000 + ARENA_TALLY_INTERVAL_MS)
  })

  it('force clears pending even right after a send', () => {
    const p = planTally({ lastSentAt: 1000, pending: true }, 'force', 1000)
    expect(p).toEqual({ next: { lastSentAt: 1000, pending: false }, sendNow: true, flushAt: null })
  })

  it('honours a custom interval', () => {
    const t = planTally(initialThrottle(), 'dirty', 0, 50).next
    expect(planTally(t, 'dirty', 49, 50).sendNow).toBe(false)
    expect(planTally(t, 'dirty', 50, 50).sendNow).toBe(true)
  })
})

describe('token bucket edge paths', () => {
  const drain = (now: number) => {
    let b = newBucket(now)
    for (let i = 0; i < BUCKET_CAPACITY; i++) b = takeToken(b, now).bucket
    return b
  }

  it('refill is capped at BUCKET_CAPACITY after a long idle period', () => {
    const r = takeToken(drain(0), 3_600_000)
    expect(r.allowed).toBe(true)
    expect(r.bucket.tokens).toBe(BUCKET_CAPACITY - 1)
  })

  it('refills at BUCKET_REFILL_PER_SEC (one token per 1000/rate ms)', () => {
    const b = drain(0)
    const step = 1000 / BUCKET_REFILL_PER_SEC
    expect(takeToken(b, step - 1).allowed).toBe(false)
    expect(takeToken(b, step).allowed).toBe(true)
  })

  it('a clock that goes backwards does not refill or produce negative tokens', () => {
    const b = drain(10_000)
    const r = takeToken(b, 0)
    expect(r.allowed).toBe(false)
    expect(r.bucket.tokens).toBeGreaterThanOrEqual(0)
    expect(r.bucket.tokens).toBeLessThan(1)
  })

  it('warns once, then again only after a full second', () => {
    let b = drain(0)
    const first = takeToken(b, 0)
    expect(first.warn).toBe(true)
    b = first.bucket
    expect(takeToken(b, 50).warn).toBe(false)
    // drained bucket at 50 ms has 0.5 tokens; still denied but warnedAt unchanged
    expect(takeToken(b, 50).bucket.warnedAt).toBe(0)
  })

  it('property: tokens stay within [0, capacity] and allowed count never exceeds capacity + refill', () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 0, max: 400 }), { minLength: 1, maxLength: 200 }), (gaps) => {
        let now = 0
        let b = newBucket(now)
        let allowed = 0
        for (const g of gaps) {
          now += g
          const r = takeToken(b, now)
          b = r.bucket
          if (r.allowed) allowed++
          expect(b.tokens).toBeGreaterThanOrEqual(0)
          expect(b.tokens).toBeLessThanOrEqual(BUCKET_CAPACITY)
        }
        expect(allowed).toBeLessThanOrEqual(BUCKET_CAPACITY + Math.floor((now / 1000) * BUCKET_REFILL_PER_SEC) + 1)
      }),
      { numRuns: 200 },
    )
  })
})
