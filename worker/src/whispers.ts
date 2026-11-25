/**
 * Whispers: anonymous shopper question log (docs/16 §5.5, §18.7). A record holds the scrubbed question, a language
 * tag and a timestamp. Never an IP, user agent, token or any identifier. POST /whispers does NOT store a
 * caller-written answer (security review finding 5): the Worker cannot vouch that the creature said it.
 * Storage: KV when bound (one key per whisper, newest first, TTL = retention), otherwise per-isolate memory.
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

export class KvWhispers implements WhisperStore {
  readonly kind = 'kv' as const
  constructor(private readonly kv: KVNamespace) {}
  async add(w: Whisper, ttlSec: number): Promise<void> {
    // reverse timestamp so KV's lexicographic list order is newest first
    const rev = String(9_999_999_999_999 - Date.parse(w.createdAt)).padStart(13, '0')
    await this.kv.put(`w:${seg(w.productId)}:${rev}:${w.id}`, JSON.stringify(w), { expirationTtl: Math.max(60, Math.trunc(ttlSec)) })
  }
  async list(productId: string, limit: number) {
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
