/**
 * Security regressions for worker/src/cache.ts (docs/_handoff/SECURITY-REVIEW.md finding 4): a failing KV namespace
 * must degrade the cache, never turn a request into a 500.
 */
import { describe, expect, it } from 'vitest'
import { SpiritErrorBody } from '../../shared/schemas'
import { KvCache, MemoryLru } from './cache'
import type { KVNamespace } from './env'
import { GEMINI_KEY, geminiOk, harness, MODEL_OK, mockFetch, REQ } from './testkit'

/** a KV namespace that rejects every operation, like one over its write quota or in an outage */
function brokenKv(): KVNamespace & { calls: number } {
  const fail = () => {
    kv.calls++
    return Promise.reject(new Error('KV PUT failed: 429 Too Many Requests'))
  }
  const kv = { calls: 0, get: fail, put: fail, delete: fail, list: fail }
  return kv
}

describe('KvCache when KV fails (finding 4)', () => {
  it('get resolves to a miss and put resolves instead of throwing', async () => {
    const kv = brokenKv()
    const cache = new KvCache(kv)
    await expect(cache.get('k')).resolves.toBeNull()
    await expect(cache.put('k', 'v', 60)).resolves.toBeUndefined()
    expect(kv.calls).toBe(2)
  })

  it('falls back to the given memory store while KV is down', async () => {
    const cache = new KvCache(brokenKv(), new MemoryLru(10, () => 0))
    await cache.put('k', 'v', 60)
    expect(await cache.get('k')).toBe('v')
  })

  it('a KV cache that throws does not turn POST /speak into a 500 (daily budget path)', async () => {
    const { fetchImpl } = mockFetch(() => geminiOk(MODEL_OK.speak))
    const h = harness({ env: { GEMINI_API_KEY: GEMINI_KEY, AI_DAILY_CALL_BUDGET: '100' }, deps: { fetchImpl, cache: new KvCache(brokenKv()) } })
    const res = await h.post('/speak', REQ.speak)
    const text = await res.text()
    expect(res.status, text).toBe(200)
    expect(SpiritErrorBody.safeParse(JSON.parse(text)).success).toBe(false)
    expect(res.headers.get('x-spirit-mode')).toBe('live')
  })
})
