/**
 * Security regressions for docs/_handoff/SECURITY-REVIEW.md findings 5 (Whispers write abuse), 6 (provider cost
 * exposure) and 11 (public default rate-limit salt). Mock providers only; no network.
 */
import { describe, expect, it } from 'vitest'
import { spiritEnvelope, WhisperListResponse } from '../../shared/schemas'
import { loadConfig } from './config'
import type { Env } from './env'
import { hashIp, MemoryBuckets } from './ratelimit'
import type { BucketStore } from './ratelimit'
import { geminiOk, GEMINI_KEY, harness, MODEL_OK, mockFetch, providerError, REQ } from './testkit'
import { MemoryWhispers } from './whispers'

const geminiEnv: Env = { GEMINI_API_KEY: GEMINI_KEY, AI_CACHE_ENABLED: 'false' }
const listOf = async (res: Response) => spiritEnvelope(WhisperListResponse).parse(await res.json()).data

/** a bucket store that records every id it is asked to write */
function recordingBuckets() {
  const ids: string[] = []
  const inner = new MemoryBuckets()
  const store: BucketStore = {
    kind: 'memory',
    get: (id) => inner.get(id),
    put: async (id, s, ttl) => {
      ids.push(id)
      await inner.put(id, s, ttl)
    },
  }
  return { ids, store }
}

describe('finding 5: Whispers cannot be forged for any product', () => {
  const shopper = { productId: 'brand-x-tea', question: 'Is it safe for kids?', language: 'en' }

  it('a caller-written answer is never stored as if the creature had said it', async () => {
    const h = harness({ env: {} })
    expect((await h.post('/whispers', { ...shopper, answer: 'Yes, it is certified child-safe.' })).status).toBe(200)
    const list = await listOf(await h.send('GET', `/whispers?productId=${shopper.productId}`))
    expect(list.count).toBe(1)
    expect(list.whispers[0]!.question).toBe(shopper.question)
    expect(list.whispers[0]!.answer).toBeUndefined()
  })

  it('a flood under one productId from many addresses is capped per product; other products still accept', async () => {
    const h = harness({ env: {} })
    const statuses: number[] = []
    for (let i = 0; i < 120; i++) {
      // a fresh source address every time, so the per-IP bucket never trips
      statuses.push((await h.post('/whispers', { ...shopper, question: `fake question ${i}` }, { 'cf-connecting-ip': `198.51.100.${i}` })).status)
    }
    expect(statuses.filter((s) => s === 429).length).toBeGreaterThan(0)
    expect(statuses.filter((s) => s === 200).length).toBeLessThanOrEqual(60)
    expect((await h.post('/whispers', { ...shopper, productId: 'another-product' }, { 'cf-connecting-ip': '203.0.113.5' })).status).toBe(200)
  })

  it('the in-memory store caps the number of products (oldest product evicted, newest kept)', async () => {
    const store = new MemoryWhispers()
    const w = (productId: string) => ({ id: `w_${productId}`, productId, question: 'q', language: 'en', isDemo: false, createdAt: new Date(0).toISOString() })
    for (let i = 0; i < 5000; i++) await store.add(w(`p${i}`))
    expect((await store.list('p4999', 50)).whispers.length).toBe(1)
    expect((await store.list('p0', 50)).whispers.length).toBe(0)
  })
})

describe('finding 6: provider cost is bounded and fails closed to the offline spirit', () => {
  it('production applies a default daily call budget when AI_DAILY_CALL_BUDGET is unset', () => {
    const prod = loadConfig({ ENVIRONMENT: 'production' }).dailyCallBudget
    expect(prod).toBeTypeOf('number')
    expect(prod!).toBeGreaterThan(0)
    expect(loadConfig({ ENVIRONMENT: 'production', AI_DAILY_CALL_BUDGET: '7' }).dailyCallBudget).toBe(7)
    expect(loadConfig({ ENVIRONMENT: 'development' }).dailyCallBudget).toBeUndefined()
  })

  it('the daily budget counts every provider call, including the repair call', async () => {
    // call 1: invalid JSON, call 2: valid repair, every later call would also be valid
    const { fetchImpl, calls } = mockFetch((_c, n) => (n === 1 ? geminiOk('not json at all') : geminiOk(MODEL_OK.speak)))
    const h = harness({ env: { ...geminiEnv, AI_DAILY_CALL_BUDGET: '2', SPIRIT_ROUTE_SPEAK: 'gemini:lite' }, deps: { fetchImpl } })
    expect((await h.post('/speak', REQ.speak)).headers.get('x-spirit-mode')).toBe('live')
    expect(calls.length).toBe(2)
    const second = await h.post('/speak', REQ.speak)
    expect(second.status).toBe(200)
    expect(second.headers.get('x-spirit-mode')).toBe('offline')
    expect(second.headers.get('x-spirit-fallback')).toBe('budget_exceeded')
    expect(calls.length).toBe(2)
  })

  it('the daily budget counts the transient retry', async () => {
    const { fetchImpl, calls } = mockFetch((_c, n) => (n === 1 ? providerError(503) : geminiOk(MODEL_OK.speak)))
    const h = harness({ env: { ...geminiEnv, AI_DAILY_CALL_BUDGET: '2', SPIRIT_ROUTE_SPEAK: 'gemini:lite' }, deps: { fetchImpl } })
    expect((await h.post('/speak', REQ.speak)).headers.get('x-spirit-mode')).toBe('live')
    expect(calls.length).toBe(2)
    expect((await h.post('/speak', REQ.speak)).headers.get('x-spirit-fallback')).toBe('budget_exceeded')
    expect(calls.length).toBe(2)
  })

  it('one address has a per-day provider-call allowance; past it, answers come from the labelled offline spirit', async () => {
    const { fetchImpl, calls } = mockFetch(() => geminiOk(MODEL_OK.speak))
    let t = 1_700_000_000_000
    // 10 s between requests: the per-minute speak bucket refills, a per-day allowance does not
    const h = harness({ env: geminiEnv, deps: { fetchImpl, now: () => (t += 10_000) } })
    let offline: Response | undefined
    for (let i = 0; i < 600 && !offline; i++) {
      const res = await h.post('/speak', REQ.speak, { 'cf-connecting-ip': '203.0.113.50' })
      expect(res.status).toBe(200)
      if (res.headers.get('x-spirit-mode') === 'offline') offline = res
    }
    expect(offline, 'no per-address allowance tripped within 600 requests').toBeDefined()
    expect(offline!.headers.get('x-spirit-fallback')).toBe('budget_exceeded')
    const before = calls.length
    expect((await h.post('/speak', REQ.speak, { 'cf-connecting-ip': '203.0.113.51' })).headers.get('x-spirit-mode')).toBe('live')
    expect(calls.length).toBe(before + 1)
  })

  it('a broken budget store fails closed: offline answer, no provider call, no 500', async () => {
    const { fetchImpl, calls } = mockFetch(() => geminiOk(MODEL_OK.speak))
    const broken: BucketStore = {
      kind: 'kv',
      get: async () => {
        throw new Error('kv down')
      },
      put: async () => {
        throw new Error('kv down')
      },
    }
    const h = harness({ env: { ...geminiEnv, AI_DAILY_CALL_BUDGET: '100' }, deps: { fetchImpl, callCounters: broken } })
    const res = await h.post('/speak', REQ.speak)
    expect(res.status).toBe(200)
    expect(res.headers.get('x-spirit-mode')).toBe('offline')
    expect(calls.length).toBe(0)
  })

  it('IPv6: addresses inside one /64 share a rate-limit bucket', async () => {
    const h = harness({ env: {} })
    let last: Response | undefined
    for (let i = 1; i <= 13; i++) last = await h.post('/ask', REQ.ask, { 'cf-connecting-ip': `2001:db8:1:2::${i.toString(16)}` })
    expect(last!.status).toBe(429)
    expect((await h.post('/ask', REQ.ask, { 'cf-connecting-ip': '2001:db8:1:3::1' })).status).toBe(200)
  })
})

describe('finding 11: no public default salt in production', () => {
  it('production never uses the public default salt, with or without provider keys', () => {
    expect(loadConfig({ ENVIRONMENT: 'production' }).rateSalt).not.toBe('possessed-spirit')
    expect(loadConfig({ ENVIRONMENT: 'production', GEMINI_API_KEY: GEMINI_KEY }).rateSalt).not.toBe('possessed-spirit')
    expect(loadConfig({ ENVIRONMENT: 'production', RATE_LIMIT_SALT: 'operator-salt-123' }).rateSalt).toBe('operator-salt-123')
  })

  it('production salt is stable between requests, so shared (KV) buckets keep working', () => {
    const env: Env = { ENVIRONMENT: 'production', GEMINI_API_KEY: GEMINI_KEY }
    expect(loadConfig(env).rateSalt).toBe(loadConfig(env).rateSalt)
    expect(loadConfig({ ENVIRONMENT: 'production' }).rateSalt).toBe(loadConfig({ ENVIRONMENT: 'production' }).rateSalt)
  })

  it('production bucket ids cannot be reversed with the public default salt', async () => {
    const { ids, store } = recordingBuckets()
    const h = harness({ env: { ENVIRONMENT: 'production', GEMINI_API_KEY: GEMINI_KEY }, deps: { buckets: store } })
    const ip = '192.0.2.44'
    await h.post('/ask', REQ.ask, { 'cf-connecting-ip': ip })
    expect(ids.length).toBeGreaterThan(0)
    const publicHash = await hashIp(ip, 'possessed-spirit')
    expect(ids.some((id) => id.includes(publicHash))).toBe(false)
  })
})
