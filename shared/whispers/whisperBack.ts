/**
 * Whisper Back — remember the last question a shopper asked a product (local, anonymous).
 *
 * F51: stores productId, scrubbed question text, and timestamp only. Never identity.
 * Entries are capped (oldest evicted) and expire after maxAgeDays. The storage adapter
 * interface allows in-memory (tests) or localStorage (browser) backends.
 */
import { scrubForStorage } from './scrub'

/** One remembered question (no identity). */
export interface RememberedQuestion {
  productId: string
  /** Scrubbed question text (PII removed). */
  question: string
  /** ISO timestamp when the question was stored. */
  askedAt: string
}

/** Storage adapter interface (decoupled from localStorage for tests and SSR). */
export interface WhisperBackAdapter {
  /** Load all entries (may be empty). */
  load(): RememberedQuestion[]
  /** Save all entries (replace). */
  save(entries: RememberedQuestion[]): void
  /** Clear all entries. */
  clear(): void
}

/** Default max entries per device (oldest evicted when exceeded). */
export const DEFAULT_MAX_ENTRIES = 20

/** Default max age in days before a question is considered expired. */
export const DEFAULT_MAX_AGE_DAYS = 30

/**
 * Remember a question for a product. Scrubs PII, updates timestamp if the product
 * already has an entry, and evicts the oldest entry if the cap is exceeded.
 *
 * @param adapter - Storage backend
 * @param productId - Product identifier
 * @param question - Raw question text (will be scrubbed)
 * @param now - Current timestamp (ISO string or Date)
 * @param maxEntries - Maximum entries to keep (default 20)
 */
export function rememberQuestion(
  adapter: WhisperBackAdapter,
  productId: string,
  question: string,
  now: string | Date,
  maxEntries: number = DEFAULT_MAX_ENTRIES,
): void {
  const timestamp = typeof now === 'string' ? now : now.toISOString()
  const scrubbed = scrubForStorage(question)
  const entry: RememberedQuestion = {
    productId,
    question: scrubbed.text,
    askedAt: timestamp,
  }

  let entries = adapter.load()

  // Remove existing entry for this product (if any)
  entries = entries.filter((e) => e.productId !== productId)

  // Add new entry at the end (most recent)
  entries.push(entry)

  // Evict oldest if over cap
  while (entries.length > maxEntries) {
    entries.shift()
  }

  adapter.save(entries)
}

/**
 * Recall the last question for a product, if it exists and hasn't expired.
 *
 * @param adapter - Storage backend
 * @param productId - Product identifier
 * @param now - Current timestamp (ISO string or Date)
 * @param maxAgeDays - Maximum age in days (default 30)
 * @returns The remembered question entry, or null if not found or expired
 */
export function recallQuestion(
  adapter: WhisperBackAdapter,
  productId: string,
  now: string | Date,
  maxAgeDays: number = DEFAULT_MAX_AGE_DAYS,
): RememberedQuestion | null {
  const entries = adapter.load()
  const entry = entries.find((e) => e.productId === productId)
  if (!entry) return null

  const nowMs = typeof now === 'string' ? new Date(now).getTime() : now.getTime()
  const askedMs = new Date(entry.askedAt).getTime()
  const ageDays = (nowMs - askedMs) / (1000 * 60 * 60 * 24)

  if (ageDays > maxAgeDays) {
    return null // Expired
  }

  return entry
}

/**
 * Forget all remembered questions.
 *
 * @param adapter - Storage backend
 */
export function forgetAll(adapter: WhisperBackAdapter): void {
  adapter.clear()
}

/* ───────────────────────── In-memory adapter (for tests) ───────────────────────── */

/** In-memory storage adapter for tests. */
export class InMemoryAdapter implements WhisperBackAdapter {
  private entries: RememberedQuestion[] = []

  load(): RememberedQuestion[] {
    return [...this.entries] // Return a copy
  }

  save(entries: RememberedQuestion[]): void {
    this.entries = [...entries] // Store a copy
  }

  clear(): void {
    this.entries = []
  }

  /** Helper for tests: get internal state directly. */
  _getEntries(): readonly RememberedQuestion[] {
    return this.entries
  }
}

/* ───────────────────────── localStorage adapter (browser) ───────────────────────── */

const STORAGE_KEY = 'possessed_whisper_back'

/**
 * localStorage-backed adapter for browsers. Fails safely if localStorage is
 * unavailable (private browsing, quota exceeded, SSR).
 */
export class LocalStorageAdapter implements WhisperBackAdapter {
  private available: boolean | null = null

  private checkAvailable(): boolean {
    if (this.available !== null) return this.available
    try {
      if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
        this.available = false
        return false
      }
      // Test read/write
      const testKey = '__whisper_back_test__'
      localStorage.setItem(testKey, '1')
      localStorage.removeItem(testKey)
      this.available = true
      return true
    } catch {
      this.available = false
      return false
    }
  }

  load(): RememberedQuestion[] {
    if (!this.checkAvailable()) return []
    try {
      const raw = localStorage.getItem(STORAGE_KEY)
      if (!raw) return []
      const parsed = JSON.parse(raw)
      if (!Array.isArray(parsed)) return []
      // Basic validation
      const valid = parsed.filter(
        (e): e is RememberedQuestion =>
          typeof e === 'object' &&
          e !== null &&
          typeof e.productId === 'string' &&
          typeof e.question === 'string' &&
          typeof e.askedAt === 'string',
      )
      return valid
    } catch {
      return []
    }
  }

  save(entries: RememberedQuestion[]): void {
    if (!this.checkAvailable()) return
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(entries))
    } catch {
      // Quota exceeded or other error — fail silently
    }
  }

  clear(): void {
    if (!this.checkAvailable()) return
    try {
      localStorage.removeItem(STORAGE_KEY)
    } catch {
      // Fail silently
    }
  }
}
