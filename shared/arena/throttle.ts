/**
 * Pure scheduling helpers for the Arena engine: the 5 Hz tally throttle and a per-peer token bucket.
 * No clock, no timers — callers pass `now` and own the actual setTimeout (so it is property-testable).
 */
import { ARENA_TALLY_INTERVAL_MS } from './protocol'

/* ───────────────────────── tally throttle (leading + trailing edge) ───────────────────────── */

export interface TallyThrottle {
  /** time of the last tally actually sent (-Infinity = never) */
  readonly lastSentAt: number
  /** something changed since the last send and has not been flushed yet */
  readonly pending: boolean
}

export const initialThrottle = (): TallyThrottle => ({ lastSentAt: Number.NEGATIVE_INFINITY, pending: false })

export type ThrottleEvent = 'dirty' | 'flush' | 'force'

export interface ThrottlePlan {
  readonly next: TallyThrottle
  /** send a tally right now */
  readonly sendNow: boolean
  /** when pending: wall-clock time at which the caller must fire a `flush` (null = nothing to schedule) */
  readonly flushAt: number | null
}

/**
 * - `dirty`: state changed. Send immediately if the last send was >= interval ago, else mark pending and ask for a flush.
 * - `flush`: the caller's timer fired. Send iff something is pending (and the interval has elapsed).
 * - `force`: round start/end etc. Always send, never throttled; clears pending.
 * Invariants (see room.test.ts): consecutive sends are >= interval apart unless forced; every `dirty` is covered by a
 * send at or after it once the flush timers have run.
 */
export function planTally(t: TallyThrottle, event: ThrottleEvent, now: number, interval = ARENA_TALLY_INTERVAL_MS): ThrottlePlan {
  if (event === 'force') return { next: { lastSentAt: now, pending: false }, sendNow: true, flushAt: null }
  const due = now - t.lastSentAt >= interval
  if (event === 'dirty') {
    if (due) return { next: { lastSentAt: now, pending: false }, sendNow: true, flushAt: null }
    return { next: { lastSentAt: t.lastSentAt, pending: true }, sendNow: false, flushAt: t.lastSentAt + interval }
  }
  // flush
  if (!t.pending) return { next: t, sendNow: false, flushAt: null }
  if (due) return { next: { lastSentAt: now, pending: false }, sendNow: true, flushAt: null }
  return { next: t, sendNow: false, flushAt: t.lastSentAt + interval }
}

/* ───────────────────────── per-peer token bucket ───────────────────────── */

export interface Bucket {
  readonly tokens: number
  readonly at: number
  /** last time the peer was told it is being rate limited (error replies are themselves rate limited) */
  readonly warnedAt: number
}

export const BUCKET_CAPACITY = 20
export const BUCKET_REFILL_PER_SEC = 10

export const newBucket = (now: number): Bucket => ({ tokens: BUCKET_CAPACITY, at: now, warnedAt: Number.NEGATIVE_INFINITY })

export function takeToken(b: Bucket, now: number): { readonly allowed: boolean; readonly warn: boolean; readonly bucket: Bucket } {
  const elapsed = Math.max(0, now - b.at) / 1000
  const tokens = Math.min(BUCKET_CAPACITY, b.tokens + elapsed * BUCKET_REFILL_PER_SEC)
  if (tokens >= 1) return { allowed: true, warn: false, bucket: { tokens: tokens - 1, at: now, warnedAt: b.warnedAt } }
  const warn = now - b.warnedAt >= 1000
  return { allowed: false, warn, bucket: { tokens, at: now, warnedAt: warn ? now : b.warnedAt } }
}
