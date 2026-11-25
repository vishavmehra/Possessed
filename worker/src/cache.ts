/**
 * Cache stores: KV when bound, otherwise a per-isolate in-memory LRU. Values are JSON strings.
 * Keys are opaque SHA-256 hashes from shared/cacheKey.ts, so no user text is ever stored in a key.
 */
import type { KVNamespace } from './env'

export interface CacheStore {
  readonly kind: 'kv' | 'memory'
  get(key: string): Promise<string | null>
  put(key: string, value: string, ttlSec: number): Promise<void>
}

export class MemoryLru implements CacheStore {
  readonly kind = 'memory' as const
  private map = new Map<string, { value: string; expires: number }>()
  constructor(
    private readonly maxEntries = 500,
    private readonly now: () => number = Date.now,
  ) {}

  async get(key: string): Promise<string | null> {
    const hit = this.map.get(key)
    if (!hit) return null
    if (hit.expires <= this.now()) {
      this.map.delete(key)
      return null
    }
    // refresh recency
    this.map.delete(key)
    this.map.set(key, hit)
    return hit.value
  }

  async put(key: string, value: string, ttlSec: number): Promise<void> {
    this.map.delete(key)
    this.map.set(key, { value, expires: this.now() + ttlSec * 1000 })
    while (this.map.size > this.maxEntries) {
      const oldest = this.map.keys().next().value
      if (oldest === undefined) break
      this.map.delete(oldest)
    }
  }

  get size(): number {
    return this.map.size
  }
}

/**
 * KV-backed cache that never throws (security review finding 4): a KV outage or exhausted write quota degrades to
 * the optional `fallback` store (or a miss / dropped write), instead of failing the request with a 500.
 */
export class KvCache implements CacheStore {
  readonly kind = 'kv' as const
  constructor(
    private readonly kv: KVNamespace,
    private readonly fallback?: CacheStore,
  ) {}
  async get(key: string): Promise<string | null> {
    try {
      return await this.kv.get(`c:${key}`)
    } catch {
      return this.fallback ? this.fallback.get(key).catch(() => null) : null
    }
  }
  async put(key: string, value: string, ttlSec: number): Promise<void> {
    try {
      await this.kv.put(`c:${key}`, value, { expirationTtl: Math.max(60, Math.trunc(ttlSec)) })
    } catch {
      await this.fallback?.put(key, value, ttlSec).catch(() => undefined)
    }
  }
}
