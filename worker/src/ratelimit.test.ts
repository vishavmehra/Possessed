/**
 * Unit and property tests for the cost and bucketing helpers added for security review findings 6 and 11.
 * fast-check prints the seed and the counterexample on failure.
 */
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { DEFAULT_PRODUCTION_DAILY_CALL_BUDGET, loadConfig, resolveRateSalt } from './config'
import { DailyCallBudget, ipBucketKey, MemoryBuckets } from './ratelimit'
import type { BucketStore } from './ratelimit'

const group = fc.integer({ min: 0, max: 0xffff })
const groups8 = fc.array(group, { minLength: 8, maxLength: 8 })
const full = (g: number[]) => g.map((x) => x.toString(16)).join(':')
const padded = (g: number[]) => g.map((x) => x.toString(16).padStart(4, '0').toUpperCase()).join(':')
/** compress the longest run of zero groups (length >= 2) with '::' */
function compressed(g: number[]): string {
  let best = -1
  let bestLen = 0
  for (let i = 0; i < 8; i++) {
    let j = i
    while (j < 8 && g[j] === 0) j++
    if (j - i > bestLen) [best, bestLen] = [i, j - i]
  }
  if (bestLen < 2) return full(g)
  const hex = g.map((x) => x.toString(16))
  return `${hex.slice(0, best).join(':')}::${hex.slice(best + bestLen).join(':')}`
}

describe('ipBucketKey (finding 6: IPv6 bucketed by /64)', () => {
  it('property: every spelling of one address gives one key', () => {
    fc.assert(
      fc.property(groups8, (g) => {
        const k = ipBucketKey(full(g))
        return ipBucketKey(padded(g)) === k && ipBucketKey(compressed(g)) === k && ipBucketKey(`[${full(g)}]`) === k
      }),
      { numRuns: 500 },
    )
  })

  it('property: same /64 prefix => same key; different prefix => different key', () => {
    fc.assert(
      fc.property(groups8, fc.array(group, { minLength: 4, maxLength: 4 }), (a, tail) => {
        fc.pre(!(a[0] === 0 && a[1] === 0 && a[2] === 0 && a[3] === 0 && a[4] === 0)) // keep IPv4-mapped out
        return ipBucketKey(full(a)) === ipBucketKey(full([...a.slice(0, 4), ...tail]))
      }),
      { numRuns: 500 },
    )
    fc.assert(
      fc.property(groups8, groups8, (a, b) => {
        fc.pre(a.slice(0, 4).join() !== b.slice(0, 4).join())
        return ipBucketKey(full(a)) !== ipBucketKey(full(b))
      }),
      { numRuns: 500 },
    )
  })

  it('IPv4 stays per address; IPv4-mapped IPv6 is the IPv4 address; junk passes through trimmed', () => {
    expect(ipBucketKey('203.0.113.7')).toBe('203.0.113.7')
    expect(ipBucketKey('::ffff:203.0.113.7')).toBe('203.0.113.7')
    expect(ipBucketKey('::ffff:cb00:7107')).toBe('203.0.113.7')
    expect(ipBucketKey('2001:db8::1%eth0')).toBe(ipBucketKey('2001:db8::2'))
    expect(ipBucketKey(' unknown ')).toBe('unknown')
    expect(ipBucketKey('1::2::3')).toBe('1::2::3')
    expect(ipBucketKey('1:2:3:4:5:6:7:8:9')).toBe('1:2:3:4:5:6:7:8:9')
  })
})

describe('DailyCallBudget (finding 6: fail-closed global budget)', () => {
  it('property: within one UTC day exactly min(calls, limit) are allowed; the next day starts fresh', async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 0, max: 30 }), fc.integer({ min: 0, max: 40 }), fc.integer({ min: 0, max: 86_399_000 }), async (limit, calls, offset) => {
        const day = Date.UTC(2026, 10, 25)
        let t = day + offset
        const budget = new DailyCallBudget(new MemoryBuckets(), () => t)
        let allowed = 0
        for (let i = 0; i < calls; i++) if (await budget.take(limit)) allowed++
        t = day + 86_400_000 + offset / 2
        const tomorrow = await budget.take(limit)
        return allowed === Math.min(calls, limit) && tomorrow === limit > 0
      }),
      { numRuns: 200 },
    )
  })

  it('no budget configured: always allowed and the store is never touched', async () => {
    const touched: string[] = []
    const store: BucketStore = { kind: 'memory', get: async (id) => (touched.push(id), null), put: async (id) => void touched.push(id) }
    expect(await new DailyCallBudget(store, () => 0).take(undefined)).toBe(true)
    expect(touched).toEqual([])
  })

  it('a failing read or write refuses the call', async () => {
    const readFails: BucketStore = { kind: 'kv', get: () => Promise.reject(new Error('down')), put: async () => undefined }
    const writeFails: BucketStore = { kind: 'kv', get: async () => null, put: () => Promise.reject(new Error('down')) }
    expect(await new DailyCallBudget(readFails, () => 0).take(10)).toBe(false)
    expect(await new DailyCallBudget(writeFails, () => 0).take(10)).toBe(false)
  })
})

describe('resolveRateSalt and the production budget default (findings 6, 11)', () => {
  it('development keeps the documented local salt and no budget; explicit values always win', () => {
    expect(resolveRateSalt({})).toBe('possessed-spirit')
    expect(resolveRateSalt({ ENVIRONMENT: 'development' })).toBe('possessed-spirit')
    expect(resolveRateSalt({ ENVIRONMENT: 'production', RATE_LIMIT_SALT: '  s3cret-salt ' })).toBe('s3cret-salt')
    expect(loadConfig({ ENVIRONMENT: 'production' }).dailyCallBudget).toBe(DEFAULT_PRODUCTION_DAILY_CALL_BUDGET)
    expect(loadConfig({ ENVIRONMENT: 'production', AI_DAILY_CALL_BUDGET: '0' }).dailyCallBudget).toBe(0)
  })

  it('property: a production salt derived from secrets changes when a secret changes', () => {
    fc.assert(
      fc.property(fc.string({ minLength: 16, maxLength: 40 }), fc.string({ minLength: 16, maxLength: 40 }), (a, b) => {
        fc.pre(a.trim() !== b.trim() && a.trim() !== '' && b.trim() !== '')
        const sa = resolveRateSalt({ ENVIRONMENT: 'production', WHISPERS_READ_TOKEN: a })
        const sb = resolveRateSalt({ ENVIRONMENT: 'production', WHISPERS_READ_TOKEN: b })
        return sa !== sb && sa !== 'possessed-spirit'
      }),
      { numRuns: 200 },
    )
  })
})
