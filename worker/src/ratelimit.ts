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

/**
 * KV-backed buckets. A KV failure (daily write quota reached on the free plan, an outage) must not turn every limited
 * route into a 500, so reads and writes fall back to the per-isolate `fallback` store: limits still hold per isolate.
 */
export class KvBuckets implements BucketStore {
  readonly kind = 'kv' as const
  constructor(
    private readonly kv: KVNamespace,
    private readonly fallback: BucketStore = new MemoryBuckets(),
  ) {}
  async get(id: string): Promise<BucketState | null> {
    let raw: string | null
    try {
      raw = await this.kv.get(`rl:${id}`)
    } catch {
      return this.fallback.get(id)
    }
    if (!raw) return this.fallback.get(id)
    try {
      const v = JSON.parse(raw) as BucketState
      return typeof v.tokens === 'number' && typeof v.ts === 'number' ? v : null
    } catch {
      return null
    }
  }
  async put(id: string, state: BucketState, ttlSec: number): Promise<void> {
    try {
      await this.kv.put(`rl:${id}`, JSON.stringify(state), { expirationTtl: Math.max(60, Math.trunc(ttlSec)) })
    } catch {
      await this.fallback.put(id, state, ttlSec)
    }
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

/** 16-bit groups of an IPv6 address (embedded dotted IPv4 tail allowed), or null when it is not one */
function ipv6Groups(ip: string): number[] | null {
  let s = ip.trim().toLowerCase().replace(/^\[|\]$/g, '')
  const zone = s.indexOf('%')
  if (zone >= 0) s = s.slice(0, zone)
  if (!s.includes(':')) return null
  const v4 = /(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s)
  if (v4) {
    const o = v4.slice(1).map(Number)
    if (o.some((n) => n > 255)) return null
    s = `${s.slice(0, v4.index)}${((o[0]! << 8) | o[1]!).toString(16)}:${((o[2]! << 8) | o[3]!).toString(16)}`
  }
  const halves = s.split('::')
  if (halves.length > 2) return null
  const part = (h: string) => (h === '' ? [] : h.split(':'))
  const head = part(halves[0]!)
  const tail = halves.length === 2 ? part(halves[1]!) : []
  const missing = 8 - head.length - tail.length
  if (halves.length === 2 ? missing < 1 : missing !== 0) return null
  const groups = [...head, ...Array<string>(halves.length === 2 ? missing : 0).fill('0'), ...tail]
  if (!groups.every((g) => /^[0-9a-f]{1,4}$/.test(g))) return null
  return groups.map((g) => parseInt(g, 16))
}

/**
 * Bucket owner for an address (security review finding 6). IPv6 hosts usually control a whole /64, so IPv6 is
 * bucketed by its /64 prefix; IPv4-mapped IPv6 becomes the plain IPv4 address; anything else is used as given.
 */
export function ipBucketKey(ip: string): string {
  const g = ipv6Groups(ip)
  if (!g) return ip.trim()
  if (g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff) return `${g[6]! >> 8}.${g[6]! & 255}.${g[7]! >> 8}.${g[7]! & 255}`
  return `${g.slice(0, 4).map((x) => x.toString(16)).join(':')}::/64`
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

  /** per-address limit (IPv6 by /64, see ipBucketKey); returns the decision and persists the new bucket state */
  check(ip: string, klass: string, spec: RateSpec): Promise<BucketDecision> {
    return this.checkKey(ipBucketKey(ip), klass, spec)
  }

  /** same, for an owner that is not an address (e.g. a productId); the owner is salted and hashed too */
  async checkKey(owner: string, klass: string, spec: RateSpec): Promise<BucketDecision> {
    const id = `${klass}:${await hashIp(owner, this.salt)}`
    const prev = await this.store.get(id)
    const decision = consume(prev, this.now(), spec)
    // keep the bucket until it would be full again (at least 60 s so KV accepts it)
    const ttl = Math.ceil(spec.capacity / spec.refillPerSec) + 60
    await this.store.put(id, decision.state, ttl)
    return decision
  }
}

/**
 * Best-effort global counter of live provider calls per UTC day (finding 6). Stored as a BucketState whose `tokens`
 * is the number of calls used and `ts` the start of the day. Fails CLOSED: if the store cannot be read or written
 * the call is refused, so callers fall back to the offline spirit. Not atomic on KV (documented, like the limiter).
 */
export class DailyCallBudget {
  constructor(
    private readonly store: BucketStore,
    private readonly now: () => number,
  ) {}

  /** true when one more call fits under `limit`; `undefined` = no budget configured */
  async take(limit: number | undefined): Promise<boolean> {
    if (limit === undefined) return true
    const nowMs = this.now()
    const dayStart = nowMs - (((nowMs % 86_400_000) + 86_400_000) % 86_400_000)
    const id = `ai_day:${new Date(dayStart).toISOString().slice(0, 10)}`
    try {
      const prev = await this.store.get(id)
      const used = prev && prev.ts === dayStart && Number.isFinite(prev.tokens) ? Math.max(0, prev.tokens) : 0
      if (used >= limit) return false
      await this.store.put(id, { tokens: used + 1, ts: dayStart }, 2 * 86_400)
      return true
    } catch {
      return false
    }
  }
}
