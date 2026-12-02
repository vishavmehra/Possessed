import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { KvCache, MemoryLru } from './cache'
import { extractJson, ModelOutputError } from './coerce'
import { looksLikeKey, loadConfig, parseRoute, resolveRoute } from './config'
import { consume } from './ratelimit'
import { KvBuckets, MemoryBuckets, hashIp } from './ratelimit'
import { rescaleDurations } from './tasks'
import { KvWhispers, MemoryWhispers, safeEqual } from './whispers'
import type { KVNamespace } from './env'

function fakeKv(): KVNamespace & { store: Map<string, { v: string; ttl?: number }> } {
  const store = new Map<string, { v: string; ttl?: number }>()
  return {
    store,
    get: async (k) => store.get(k)?.v ?? null,
    put: async (k, v, o) => void store.set(k, { v, ttl: o?.expirationTtl }),
    delete: async (k) => void store.delete(k),
    list: async ({ prefix = '', limit = 1000 } = {}) => {
      const keys = [...store.keys()].filter((k) => k.startsWith(prefix)).sort().slice(0, limit + 0)
      const total = [...store.keys()].filter((k) => k.startsWith(prefix)).length
      return { keys: keys.map((name) => ({ name })), list_complete: total <= limit }
    },
  }
}

describe('token bucket (pure)', () => {
  const spec = { capacity: 5, refillPerSec: 0.5 }
  it('tokens stay within [0, capacity] and a denied request reports a positive wait', () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 0, max: 20_000 }), { minLength: 1, maxLength: 60 }), (gaps) => {
        let state = null as ReturnType<typeof consume>['state'] | null
        let t = 1_000_000
        for (const g of gaps) {
          t += g
          const d = consume(state, t, spec)
          expect(d.state.tokens).toBeGreaterThanOrEqual(0)
          expect(d.state.tokens).toBeLessThanOrEqual(spec.capacity)
          if (!d.allowed) expect(d.retryAfterSec).toBeGreaterThanOrEqual(1)
          state = d.state
        }
      }),
      { numRuns: 100 },
    )
  })
  it('allows a burst of `capacity`, then refills over time', () => {
    let s = null as ReturnType<typeof consume>['state'] | null
    for (let i = 0; i < 5; i++) {
      const d = consume(s, 0, spec)
      expect(d.allowed).toBe(true)
      s = d.state
    }
    expect(consume(s, 0, spec).allowed).toBe(false)
    expect(consume(s, 2000, spec).allowed).toBe(true) // 2 s * 0.5/s = 1 token
  })
  it('a clock that goes backwards never mints tokens', () => {
    const d1 = consume({ tokens: 0, ts: 10_000 }, 5_000, spec)
    expect(d1.allowed).toBe(false)
  })
})

describe('stores', () => {
  it('MemoryLru honours TTL and evicts the least recently used', async () => {
    let t = 0
    const c = new MemoryLru(2, () => t)
    await c.put('a', '1', 10)
    await c.put('b', '2', 10)
    await c.get('a') // a is now most recent
    await c.put('c', '3', 10)
    expect(await c.get('b')).toBeNull()
    expect(await c.get('a')).toBe('1')
    t = 11_000
    expect(await c.get('a')).toBeNull()
  })
  it('KvCache namespaces keys and clamps the KV minimum TTL to 60 s', async () => {
    const kv = fakeKv()
    await new KvCache(kv).put('k', 'v', 5)
    expect([...kv.store.keys()]).toEqual(['c:k'])
    expect(kv.store.get('c:k')!.ttl).toBe(60)
  })
  it('KvBuckets round-trips and ignores corrupt entries; IPs are hashed with the salt', async () => {
    const kv = fakeKv()
    const b = new KvBuckets(kv)
    await b.put('x', { tokens: 1, ts: 2 }, 100)
    expect(await b.get('x')).toEqual({ tokens: 1, ts: 2 })
    kv.store.set('rl:bad', { v: '{nope' })
    expect(await b.get('bad')).toBeNull()
    const h1 = await hashIp('1.2.3.4', 'salt-a')
    expect(h1).toMatch(/^[0-9a-f]{16}$/)
    expect(h1).not.toBe(await hashIp('1.2.3.4', 'salt-b'))
    expect(h1).not.toContain('1.2.3.4')
  })
  it('KvWhispers stores newest first and only returns records of the requested product', async () => {
    const kv = fakeKv()
    const w = new KvWhispers(kv)
    const mk = (id: string, productId: string, at: number) => ({ id, productId, question: id, language: 'en', isDemo: false, createdAt: new Date(at).toISOString() })
    await w.add(mk('old', 'p1', 1_000_000), 100)
    await w.add(mk('new', 'p1', 2_000_000), 100)
    await w.add(mk('lossy', 'p 1', 3_000_000), 100) // same KV segment after sanitising, different product
    const out = await w.list('p1', 10)
    expect(out.whispers.map((x) => x.id)).toEqual(['new', 'old'])
    expect(out.truncated).toBe(false)
  })
  it('KvWhispers reads from the per-product index (one get, no list) once a whisper was added', async () => {
    const kv = fakeKv()
    let lists = 0
    const list = kv.list.bind(kv)
    kv.list = (async (o: Parameters<typeof list>[0]) => (lists++, list(o))) as typeof kv.list
    const mk = (id: string, at: number) => ({ id, productId: 'p1', question: id, language: 'en' as const, isDemo: false, createdAt: new Date(at).toISOString() })
    // a whisper stored before the index existed is picked up when the index is seeded
    kv.store.set(`w:p1:${String(9_999_999_999_999 - 1_000_000).padStart(13, '0')}:legacy`, { v: JSON.stringify(mk('legacy', 1_000_000)) })
    const w = new KvWhispers(kv, undefined, () => 5_000_000)
    await w.add(mk('a', 2_000_000), 86_400)
    await w.add(mk('b', 3_000_000), 86_400)
    const seededLists = lists
    for (let i = 0; i < 5; i++) expect((await w.list('p1', 10)).whispers.map((x) => x.id)).toEqual(['b', 'a', 'legacy'])
    expect(lists).toBe(seededLists) // reads never list
    expect(seededLists).toBe(1) // only the first add seeded the index
  })
  it('KV failures fall back to memory instead of throwing (free-plan quota, outage)', async () => {
    const broken = fakeKv()
    broken.put = async () => {
      throw new Error('KV put() limit exceeded for the day')
    }
    const mem = new MemoryBuckets()
    const b = new KvBuckets(broken, mem)
    await b.put('x', { tokens: 3, ts: 9 }, 60)
    expect(await b.get('x')).toEqual({ tokens: 3, ts: 9 }) // KV read works, but the write failed: memory answers
    const memW = new MemoryWhispers()
    const w = new KvWhispers(broken, memW)
    await w.add({ id: 'q', productId: 'p1', question: 'q', language: 'en', isDemo: false, createdAt: new Date(0).toISOString() }, 60)
    expect((await w.list('p1', 5)).whispers.map((x) => x.id)).toEqual(['q'])
  })
  it('safeEqual compares strings of any length', () => {
    expect(safeEqual('abc', 'abc')).toBe(true)
    expect(safeEqual('abc', 'abd')).toBe(false)
    expect(safeEqual('abc', 'abcd')).toBe(false)
  })
})

describe('config', () => {
  it('parseRoute ignores invalid steps', () => {
    expect(parseRoute('gemini:flash, anthropic:sonnet')).toEqual([{ provider: 'gemini', tier: 'flash' }, { provider: 'anthropic', tier: 'sonnet' }])
    expect(parseRoute('gemini:sonnet,foo:bar')).toBeUndefined()
    expect(parseRoute('')).toBeUndefined()
  })
  it('looksLikeKey rejects blanks and obvious placeholders', () => {
    expect(looksLikeKey(undefined)).toBe(false)
    expect(looksLikeKey('')).toBe(false)
    expect(looksLikeKey('your-api-key-goes-here')).toBe(false)
    expect(looksLikeKey('AIzaSyReal_looking_key_0123456789')).toBe(true)
  })
  it('resolveRoute only returns providers that have a key', () => {
    const cfg = loadConfig({ GEMINI_API_KEY: 'AIzaSyReal_looking_key_0123456789' })
    for (const t of ['identify', 'speak', 'fuse', 'script', 'ask'] as const) {
      expect(resolveRoute(cfg, t).every((s) => s.provider === 'gemini')).toBe(true)
    }
    expect(resolveRoute(loadConfig({}), 'ask')).toEqual([])
  })
})

describe('model output helpers', () => {
  it('extractJson tolerates fences and surrounding prose, rejects non-JSON', () => {
    expect(extractJson('{"a":1}')).toEqual({ a: 1 })
    expect(extractJson('```json\n{"a":1}\n```')).toEqual({ a: 1 })
    expect(extractJson('Sure! {"a":{"b":2}} hope that helps')).toEqual({ a: { b: 2 } })
    expect(() => extractJson('nope')).toThrow(ModelOutputError)
  })
  it('rescaleDurations always sums to the target with every scene in 0.5..15 s', () => {
    fc.assert(
      fc.property(fc.array(fc.double({ min: 0.5, max: 15, noNaN: true }), { minLength: 2, maxLength: 8 }), fc.integer({ min: 15, max: 30 }), (ds, total) => {
        const out = rescaleDurations(ds, total)
        expect(out.length).toBe(ds.length)
        expect(out.reduce((s, d) => s + d, 0)).toBeCloseTo(total, 1)
        for (const d of out) {
          expect(d).toBeGreaterThanOrEqual(0.5)
          expect(d).toBeLessThanOrEqual(15)
        }
      }),
      { numRuns: 150 },
    )
  })
})
