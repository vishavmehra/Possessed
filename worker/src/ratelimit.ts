/**
 * Per-IP token-bucket rate limiting. The IP is hashed with a salt (SHA-256, truncated) and only the hash is
 * used as a bucket id; raw IPs are never stored or logged. Buckets live in KV when bound, else in memory.
 *
 * Honest limit: KV is eventually consistent and read-modify-write is not atomic, so under a burst from many
 * edge locations a determined client can exceed the bucket. It stops casual floods and cost spikes; strict
 * limits need a Durable Object (noted in worker/README.md).
 */
import { sha256Hex } from '../../shared/cacheKey'
import type { KVNamespace } from './env'
import type { RateSpec } from './config'

export interface BucketState {
  tokens: number
  /** ms epoch of the last refill */
  ts: number
}

export interface BucketDecision {
  allowed: boolean
  state: BucketState
  /** whole seconds until one token is available (0 when allowed) */
  retryAfterSec: number
}

/** pure token-bucket step. Property-tested: tokens stay within [0, capacity]; refill is monotonic in time. */
export function consume(prev: BucketState | null, nowMs: number, spec: RateSpec, cost = 1): BucketDecision {
  const last = prev && Number.isFinite(prev.ts) ? Math.min(prev.ts, nowMs) : nowMs
  const base = prev && Number.isFinite(prev.tokens) ? prev.tokens : spec.capacity
  const refilled = Math.min(spec.capacity, base + ((nowMs - last) / 1000) * spec.refillPerSec)
  if (refilled >= cost) {
    return { allowed: true, state: { tokens: refilled - cost, ts: nowMs }, retryAfterSec: 0 }
  }
  const missing = cost - refilled
  return { allowed: false, state: { tokens: refilled, ts: nowMs }, retryAfterSec: Math.max(1, Math.ceil(missing / spec.refillPerSec)) }
}

export interface BucketStore {
  readonly kind: 'kv' | 'memory'
  get(id: string): Promise<BucketState | null>
  put(id: string, state: BucketState, ttlSec: number): Promise<void>
}

export class MemoryBuckets implements BucketStore {
  readonly kind = 'memory' as const
  private map = new Map<string, BucketState>()
  constructor(private readonly maxEntries = 5000) {}
  async get(id: string) {
    return this.map.get(id) ?? null
  }
  async put(id: string, state: BucketState) {
    this.map.delete(id)
    this.map.set(id, state)
    while (this.map.size > this.maxEntries) {
      const oldest = this.map.keys().next().value
      if (oldest === undefined) break
      this.map.delete(oldest)
    }
  }
}

export class KvBuckets implements BucketStore {
  readonly kind = 'kv' as const
  constructor(private readonly kv: KVNamespace) {}
  async get(id: string): Promise<BucketState | null> {
    const raw = await this.kv.get(`rl:${id}`)
    if (!raw) return null
    try {
      const v = JSON.parse(raw) as BucketState
      return typeof v.tokens === 'number' && typeof v.ts === 'number' ? v : null
    } catch {
      return null
    }
  }
  put(id: string, state: BucketState, ttlSec: number): Promise<void> {
    return this.kv.put(`rl:${id}`, JSON.stringify(state), { expirationTtl: Math.max(60, Math.trunc(ttlSec)) })
  }
}

/** client IP as seen by Cloudflare; falls back to the first x-forwarded-for hop (dev / proxies) */
export function clientIp(req: Request): string {
  const cf = req.headers.get('cf-connecting-ip')
  if (cf) return cf.trim()
  const xff = req.headers.get('x-forwarded-for')
  if (xff) return xff.split(',')[0]!.trim()
  return 'unknown'
}

/** salted, truncated hash used as the bucket owner id (64 bits of SHA-256) */
export async function hashIp(ip: string, salt: string): Promise<string> {
  return (await sha256Hex(`${salt}|${ip}`)).slice(0, 16)
}

export class RateLimiter {
  constructor(
    private readonly store: BucketStore,
    private readonly now: () => number,
    private readonly salt: string,
  ) {}

  get kind() {
    return this.store.kind
  }

  /** returns the decision; persists the new bucket state */
  async check(ip: string, klass: string, spec: RateSpec): Promise<BucketDecision> {
    const id = `${klass}:${await hashIp(ip, this.salt)}`
    const prev = await this.store.get(id)
    const decision = consume(prev, this.now(), spec)
    // keep the bucket until it would be full again (at least 60 s so KV accepts it)
    const ttl = Math.ceil(spec.capacity / spec.refillPerSec) + 60
    await this.store.put(id, decision.state, ttl)
    return decision
  }
}
