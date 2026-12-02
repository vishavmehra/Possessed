/**
 * Whispers: anonymous shopper question log (docs/16 §5.5, §18.7). A record holds the scrubbed question, a language
 * tag and a timestamp. Never an IP, user agent, token or any identifier. POST /whispers does NOT store a
 * caller-written answer (security review finding 5): the Worker cannot vouch that the creature said it.
 * Storage: KV when bound (one key per whisper plus a per-product index of the newest rows, TTL = retention), otherwise
 * per-isolate memory.
 * ponytail: KV lists cost one subrequest per item, so GET is capped at 50; add D1 for real analytics later.
 */
import type { Whisper } from '../../shared/schemas'
import type { KVNamespace } from './env'

export interface WhisperStore {
  readonly kind: 'kv' | 'memory'
  add(w: Whisper, ttlSec: number): Promise<void>
  list(productId: string, limit: number): Promise<{ whispers: Whisper[]; truncated: boolean }>
}

/** KV-safe product id segment */
const seg = (productId: string) => productId.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 80)

export class MemoryWhispers implements WhisperStore {
  readonly kind = 'memory' as const
  private byProduct = new Map<string, Whisper[]>()
  /**
   * Bounded per isolate (security review finding 5): at most `maxProducts` products (least recently written is
   * evicted first) and `perProductCap` newest whispers each, so posts under random productIds cannot grow memory.
   */
  constructor(
    private readonly perProductCap = 200,
    private readonly maxProducts = 100,
  ) {}
  async add(w: Whisper): Promise<void> {
    const arr = this.byProduct.get(w.productId) ?? []
    arr.unshift(w)
    if (arr.length > this.perProductCap) arr.length = this.perProductCap
    this.byProduct.delete(w.productId)
    this.byProduct.set(w.productId, arr)
    while (this.byProduct.size > this.maxProducts) {
      const oldest = this.byProduct.keys().next().value
      if (oldest === undefined) break
      this.byProduct.delete(oldest)
    }
  }
  async list(productId: string, limit: number) {
    const arr = this.byProduct.get(productId) ?? []
    return { whispers: arr.slice(0, limit), truncated: arr.length > limit }
  }
}

/** Newest whispers kept in a product's index key (GET is capped at 50 anyway). */
export const WHISPER_INDEX_CAP = 50
type IndexRow = { w: Whisper; exp: number }

/**
 * One key per whisper (the record) plus one index key per product holding its newest rows. Reads cost one KV get
 * instead of a list plus N gets: KV lists are the scarcest quota (about 1,000 a day on the free plan) and the Live
 * wall polls. A product with no index yet (whispers stored before it existed) is listed once and the index seeded.
 * A KV failure falls back to the per-isolate `fallback` store instead of a 500.
 * ponytail: index read-modify-write is not atomic; two posts in the same instant can drop one row from the index
 * (the record itself stays). Fine for a question log; move to D1 or a Durable Object if exact counts matter.
 */
export class KvWhispers implements WhisperStore {
  readonly kind = 'kv' as const
  constructor(
    private readonly kv: KVNamespace,
    private readonly fallback?: WhisperStore,
    private readonly now: () => number = Date.now,
  ) {}
  private indexKey = (productId: string) => `wi:${seg(productId)}`
  private async readIndex(productId: string): Promise<IndexRow[] | null> {
    const raw = await this.kv.get(this.indexKey(productId))
    if (raw === null) return null
    try {
      const rows = JSON.parse(raw) as IndexRow[]
      const t = this.now()
      return Array.isArray(rows) ? rows.filter((r) => r?.w?.productId === productId && r.exp > t) : []
    } catch {
      return []
    }
  }
  async add(w: Whisper, ttlSec: number): Promise<void> {
    const ttl = Math.max(60, Math.trunc(ttlSec))
    try {
      // reverse timestamp so KV's lexicographic list order is newest first
      const rev = String(9_999_999_999_999 - Date.parse(w.createdAt)).padStart(13, '0')
      await this.kv.put(`w:${seg(w.productId)}:${rev}:${w.id}`, JSON.stringify(w), { expirationTtl: ttl })
      let rows = await this.readIndex(w.productId)
      if (rows === null) {
        const seeded = await this.listByScan(w.productId, WHISPER_INDEX_CAP)
        rows = seeded.whispers.filter((x) => x.id !== w.id).map((x) => ({ w: x, exp: Date.parse(x.createdAt) + ttl * 1000 }))
      }
      const next = [{ w, exp: this.now() + ttl * 1000 }, ...rows.filter((r) => r.w.id !== w.id)]
        .sort((a, b) => Date.parse(b.w.createdAt) - Date.parse(a.w.createdAt))
        .slice(0, WHISPER_INDEX_CAP)
      await this.kv.put(this.indexKey(w.productId), JSON.stringify(next), { expirationTtl: ttl })
    } catch (e) {
      if (!this.fallback) throw e
      await this.fallback.add(w, ttlSec)
    }
  }
  async list(productId: string, limit: number) {
    let kvOut: { whispers: Whisper[]; truncated: boolean }
    try {
      const rows = await this.readIndex(productId)
      kvOut =
        rows === null
          ? await this.listByScan(productId, limit)
          : { whispers: rows.slice(0, limit).map((r) => r.w), truncated: rows.length > limit || rows.length >= WHISPER_INDEX_CAP }
    } catch (e) {
      if (!this.fallback) throw e
      return this.fallback.list(productId, limit)
    }
    if (!this.fallback) return kvOut
    // whispers written while KV refused writes live in the fallback store of this isolate: show them too
    const mem = await this.fallback.list(productId, limit)
    if (!mem.whispers.length) return kvOut
    const seen = new Set(kvOut.whispers.map((w) => w.id))
    const merged = [...kvOut.whispers, ...mem.whispers.filter((w) => !seen.has(w.id))].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    return { whispers: merged.slice(0, limit), truncated: kvOut.truncated || mem.truncated || merged.length > limit }
  }
  private async listByScan(productId: string, limit: number) {
    const page = await this.kv.list({ prefix: `w:${seg(productId)}:`, limit: limit + 1 })
    const names = page.keys.slice(0, limit).map((k) => k.name)
    const rows = await Promise.all(names.map((n) => this.kv.get(n)))
    const whispers: Whisper[] = []
    for (const raw of rows) {
      if (!raw) continue
      try {
        const w = JSON.parse(raw) as Whisper
        // seg() is lossy: only return records that really belong to the requested product
        if (w.productId === productId) whispers.push(w)
      } catch {
        /* skip corrupt entry */
      }
    }
    return { whispers, truncated: page.keys.length > limit || !page.list_complete }
  }
}

/** constant-time string compare (token check) */
export function safeEqual(a: string, b: string): boolean {
  const ea = new TextEncoder().encode(a)
  const eb = new TextEncoder().encode(b)
  let diff = ea.length ^ eb.length
  for (let i = 0; i < Math.max(ea.length, eb.length); i++) diff |= (ea[i] ?? 0) ^ (eb[i] ?? 0)
  return diff === 0
}
