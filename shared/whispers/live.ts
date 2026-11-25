/**
 * Whispers - Live wall logic (docs/_handoff/FEATURE-PROPOSALS.md N8 / J6). Pure, DOM-free, timer-injected.
 *
 *   sanitizeLiveRows(router.whispers)         // Zod-validate, re-scrub, drop demo/blank rows, strip answers
 *   mergeWhispers(localRows, liveRows)        // { live, demo }: de-duplicated by id, demo kept strictly apart
 *   startLiveSession(t0, knownLiveIds)        // which ids "arrived during this Live session"
 *   applyLivePoll(session, liveRows, now)     // -> { session, arrivals } (the events to animate)
 *   nextPollDelay({ enabled, visible, failures })  // 5 s visible, null when hidden/off, backoff to 30 s on errors
 *   createLiveWhispers({ fetch, timers, now }) // the poller that ties it together and emits 'poll' / 'status' events
 *
 * Honesty: rows here are real router rows only. A router row flagged isDemo is rejected (the router never serves demo
 * data), and a demo row is never counted, merged or announced as live. A failed poll reports source 'offline' and
 * never "0 new questions". Workers KV is eventually consistent (up to about 60 s), so an arrival is "first seen in this
 * session", not "asked within the last 5 s".
 */
import { Whisper } from '../schemas'
import { scrubForStorage } from './scrub'
import type { WhisperLike } from './types'

/* ───────────────────────────── sanitising router rows ───────────────────────────── */

export interface SanitizedLiveRows {
  /** valid, scrubbed, non-demo rows with isDemo === false and no answer, de-duplicated by id */
  rows: Whisper[]
  rejected: { invalid: number; demo: number; blank: number }
}

/**
 * Router rows are untrusted input: validate with the shared Zod schema, scrub PII again, drop blank results, and reject
 * anything flagged demo. `answer` is stripped because the router never stores a caller-written answer (security review
 * finding 5), so a row carrying one cannot be trusted to be what the creature said.
 */
export function sanitizeLiveRows(incoming: readonly unknown[]): SanitizedLiveRows {
  const rejected = { invalid: 0, demo: 0, blank: 0 }
  const rows: Whisper[] = []
  for (const raw of incoming) {
    const parsed = Whisper.safeParse(raw)
    if (!parsed.success) {
      rejected.invalid++
      continue
    }
    const w = parsed.data
    if (w.isDemo) {
      rejected.demo++
      continue
    }
    const question = scrubForStorage(w.question).text
    if (question.trim().length === 0) {
      rejected.blank++
      continue
    }
    const { answer: _answer, ...rest } = w
    rows.push({ ...rest, question, isDemo: false })
  }
  return { rows: mergeWhispers(rows).live, rejected }
}

/* ───────────────────────────── merging ───────────────────────────── */

export interface MergedWhispers<T extends WhisperLike> {
  /** rows with isDemo !== true, unique ids, newest first (id asc on ties) */
  live: T[]
  /** rows with isDemo === true, unique ids, newest first (id asc on ties) */
  demo: T[]
}

/** Same rule the dashboard uses (useWhispersData): only an explicit `true` is demo. */
export const isDemoRow = (w: Pick<WhisperLike, 'isDemo'>): boolean => w.isDemo === true

/** Key-sorted JSON, so the tiebreak does not depend on property insertion order. */
function canonical(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v) ?? 'undefined'
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`
  const o = v as Record<string, unknown>
  return `{${Object.keys(o)
    .filter((k) => o[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`)
    .join(',')}}`
}

/** richer row first (a stored answer, then a topic), then a total order on the content: a deterministic winner */
function preferred<T extends WhisperLike>(a: T, b: T): T {
  const score = (w: WhisperLike) => (w.answer ? 2 : 0) + (w.topicId ? 1 : 0)
  const d = score(a) - score(b)
  if (d !== 0) return d > 0 ? a : b
  return canonical(a) <= canonical(b) ? a : b
}

const timeOf = (w: WhisperLike): number => {
  const t = Date.parse(w.createdAt)
  return Number.isFinite(t) ? t : Number.NEGATIVE_INFINITY
}
const newestFirst = (a: WhisperLike, b: WhisperLike): number => {
  const d = timeOf(b) - timeOf(a)
  if (d !== 0 && !Number.isNaN(d)) return d
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}

/**
 * Merge any number of row lists (local Dexie rows, router polls). De-duplicates by id inside each partition, picks the
 * same winner for a duplicated id whatever the order, and never lets a demo row and a live row meet: they are keyed
 * separately, so a live row can never overwrite or relabel a demo row and vice versa.
 * Idempotent (merge(merge(x).live, merge(x).demo) = merge(x)), commutative and order-independent.
 */
export function mergeWhispers<T extends WhisperLike>(...lists: ReadonlyArray<readonly T[]>): MergedWhispers<T> {
  const live = new Map<string, T>()
  const demo = new Map<string, T>()
  for (const list of lists) {
    for (const w of list) {
      const into = isDemoRow(w) ? demo : live
      const prev = into.get(w.id)
      into.set(w.id, prev ? preferred(prev, w) : w)
    }
  }
  return { live: [...live.values()].sort(newestFirst), demo: [...demo.values()].sort(newestFirst) }
}

/** ids present in both partitions. Dexie keys whispers by id alone, so the screen must not bulkPut these live rows. */
export function demoIdCollisions(merged: MergedWhispers<WhisperLike>): string[] {
  const demoIds = new Set(merged.demo.map((w) => w.id))
  return merged.live.filter((w) => demoIds.has(w.id)).map((w) => w.id).sort()
}

/* ───────────────────────────── session + arrivals ───────────────────────────── */

export interface LiveSession {
  startedAtMs: number
  /** live ids already known (local rows at start, plus everything any poll returned) */
  seen: ReadonlySet<string>
  /** id -> time it first arrived during this session (ms) */
  arrived: ReadonlyMap<string, number>
  /** successful polls applied so far */
  polls: number
}

export interface LiveArrival {
  id: string
  productId: string
  question: string
  language: string
  createdAt: string
  arrivedAtMs: number
  /** 1-based index of the poll that brought it */
  poll: number
}

/** `knownLiveIds`: live rows already in this browser when Live was switched on. They never count as arrivals. */
export function startLiveSession(startedAtMs: number, knownLiveIds: Iterable<string> = []): LiveSession {
  return { startedAtMs, seen: new Set(knownLiveIds), arrived: new Map(), polls: 0 }
}

/**
 * Apply one successful poll. Unseen ids become arrivals, except on the FIRST poll, where only rows created at or after
 * the session start count: the first poll is the baseline, so the wall does not animate the router's backlog as "new".
 * Demo rows are ignored outright. Arrivals come out oldest first (the order to animate them in).
 */
export function applyLivePoll(
  session: LiveSession,
  incoming: readonly WhisperLike[],
  nowMs: number,
): { session: LiveSession; arrivals: LiveArrival[] } {
  const poll = session.polls + 1
  const seen = new Set(session.seen)
  const arrived = new Map(session.arrived)
  const fresh: WhisperLike[] = []
  for (const w of mergeWhispers(incoming).live) {
    if (seen.has(w.id)) continue
    seen.add(w.id)
    if (poll === 1 && !(timeOf(w) >= session.startedAtMs)) continue
    arrived.set(w.id, nowMs)
    fresh.push(w)
  }
  fresh.sort((a, b) => newestFirst(b, a))
  const arrivals = fresh.map((w) => ({
    id: w.id,
    productId: w.productId,
    question: w.question,
    language: w.language ?? 'und',
    createdAt: w.createdAt,
    arrivedAtMs: nowMs,
    poll,
  }))
  return { session: { startedAtMs: session.startedAtMs, seen, arrived, polls: poll }, arrivals }
}

export const arrivedThisSession = (session: LiveSession, id: string): boolean => session.arrived.has(id)

/** Counts for the separate LIVE / DEMO figures. Each is the number of unique ids in its partition. */
export function liveCounts(merged: MergedWhispers<WhisperLike>, session?: LiveSession): { live: number; demo: number; arrived: number } {
  const arrived = session ? merged.live.filter((w) => session.arrived.has(w.id)).length : 0
  return { live: merged.live.length, demo: merged.demo.length, arrived }
}

/* ───────────────────────────── schedule ───────────────────────────── */

export const LIVE_POLL_MS = 5_000
export const LIVE_MAX_BACKOFF_MS = 30_000

export interface LiveScheduleConfig {
  baseMs: number
  maxMs: number
}

/**
 * Delay before the next poll, or null when polling must not happen (Live off or tab hidden).
 * 0 failures = base (5 s); then doubling, capped: 10 s, 20 s, 30 s from the third consecutive failure on.
 */
export function nextPollDelay(
  s: { enabled: boolean; visible: boolean; failures: number },
  cfg: LiveScheduleConfig = { baseMs: LIVE_POLL_MS, maxMs: LIVE_MAX_BACKOFF_MS },
): number | null {
  if (!s.enabled || !s.visible) return null
  const f = Math.max(0, Math.floor(Number.isFinite(s.failures) ? s.failures : 0))
  if (f === 0) return cfg.baseMs
  return Math.min(cfg.maxMs, cfg.baseMs * 2 ** Math.min(f, 30))
}

/* ───────────────────────────── poller ───────────────────────────── */

/** What one fetch reports. `fatal` (e.g. 401/403 wrong token) stops polling until Live is switched on again. */
export type LiveFetchResult =
  | { ok: true; rows: readonly unknown[]; truncated?: boolean }
  | { ok: false; reason: string; fatal?: boolean }

export interface LiveTimers {
  setTimeout(fn: () => void, ms: number): unknown
  clearTimeout(handle: unknown): void
}

export type LivePhase = 'off' | 'hidden' | 'polling' | 'waiting' | 'blocked' | 'stopped'

export interface LiveStatus {
  phase: LivePhase
  enabled: boolean
  visible: boolean
  /** consecutive failed polls */
  failures: number
  /** 'live' only while the latest poll succeeded; 'offline' after a failure; 'none' before any poll */
  source: 'live' | 'offline' | 'none'
  lastOkAtMs: number | null
  lastError: string | null
  /** delay of the currently scheduled poll, null when none is scheduled */
  nextPollInMs: number | null
}

export type LiveEvent =
  | {
      type: 'poll'
      /** sanitised live rows from this poll (store them, minus demoIdCollisions) */
      rows: Whisper[]
      /** newly arrived questions, oldest first; announce "N new shopper questions" once per event when > 0 */
      arrivals: LiveArrival[]
      truncated: boolean
      rejected: SanitizedLiveRows['rejected']
    }
  | { type: 'status'; status: LiveStatus }

export interface LiveWhispersOptions {
  fetch: () => Promise<LiveFetchResult>
  timers: LiveTimers
  now: () => number
  /** live ids already stored locally; never announced as arrivals */
  knownLiveIds?: Iterable<string>
  /** initial document visibility (default true) */
  visible?: boolean
  schedule?: Partial<LiveScheduleConfig>
}

export interface LiveWhispers {
  setEnabled(on: boolean): void
  setVisible(visible: boolean): void
  /** final: clears timers, ignores in-flight results, drops listeners */
  stop(): void
  subscribe(fn: (e: LiveEvent) => void): () => void
  getStatus(): LiveStatus
  getSession(): LiveSession | null
}

/**
 * The Live poller. Starts disabled. One poll in flight at most; polls immediately when switched on or when the tab
 * becomes visible again (unless backing off), then every 5 s while visible. Hidden or off = no timer at all.
 */
export function createLiveWhispers(o: LiveWhispersOptions): LiveWhispers {
  const cfg: LiveScheduleConfig = { baseMs: o.schedule?.baseMs ?? LIVE_POLL_MS, maxMs: o.schedule?.maxMs ?? LIVE_MAX_BACKOFF_MS }
  const known = [...(o.knownLiveIds ?? [])]
  const listeners = new Set<(e: LiveEvent) => void>()
  let enabled = false
  let visible = o.visible ?? true
  let stopped = false
  let blocked = false
  let inFlight = false
  let failures = 0
  let source: LiveStatus['source'] = 'none'
  let lastOkAtMs: number | null = null
  let lastError: string | null = null
  let timer: unknown = null
  let nextPollInMs: number | null = null
  let session: LiveSession | null = null
  /** bumps on every switch-on, so a poll from an earlier Live session cannot feed the current one */
  let epoch = 0

  const emit = (e: LiveEvent) => {
    for (const fn of [...listeners]) fn(e)
  }
  const phase = (): LivePhase =>
    stopped ? 'stopped' : !enabled ? 'off' : blocked ? 'blocked' : inFlight ? 'polling' : !visible ? 'hidden' : 'waiting'
  const status = (): LiveStatus => ({ phase: phase(), enabled, visible, failures, source, lastOkAtMs, lastError, nextPollInMs })
  const emitStatus = () => emit({ type: 'status', status: status() })

  const clear = () => {
    if (timer !== null) o.timers.clearTimeout(timer)
    timer = null
    nextPollInMs = null
  }
  const schedule = (immediate: boolean) => {
    clear()
    if (stopped || blocked || inFlight) return
    const delay = nextPollDelay({ enabled, visible, failures }, cfg)
    if (delay === null) return
    const ms = immediate && failures === 0 ? 0 : delay
    nextPollInMs = ms
    timer = o.timers.setTimeout(() => {
      timer = null
      nextPollInMs = null
      void run()
    }, ms)
  }

  const run = async () => {
    if (stopped || blocked || inFlight || !enabled || !visible) return
    inFlight = true
    const mine = epoch
    emitStatus()
    let res: LiveFetchResult
    try {
      res = await o.fetch()
    } catch (err) {
      res = { ok: false, reason: err instanceof Error && err.message ? err.message : 'fetch_failed' }
    }
    inFlight = false
    if (stopped) return
    if (mine !== epoch || !enabled) {
      schedule(true)
      emitStatus()
      return
    }
    if (res.ok) {
      failures = 0
      source = 'live'
      lastError = null
      const t = o.now()
      lastOkAtMs = t
      const clean = sanitizeLiveRows(res.rows)
      const applied = applyLivePoll(session ?? startLiveSession(t, known), clean.rows, t)
      session = applied.session
      emit({ type: 'poll', rows: clean.rows, arrivals: applied.arrivals, truncated: res.truncated === true, rejected: clean.rejected })
    } else {
      failures++
      source = 'offline'
      lastError = res.reason
      if (res.fatal) blocked = true
    }
    schedule(false)
    emitStatus()
  }

  return {
    setEnabled(on) {
      if (stopped || on === enabled) return
      enabled = on
      if (on) {
        epoch++
        blocked = false
        failures = 0
        source = 'none'
        lastError = null
        session = startLiveSession(o.now(), known)
        schedule(true)
      } else {
        clear()
      }
      emitStatus()
    },
    setVisible(v) {
      if (stopped || v === visible) return
      visible = v
      if (v) schedule(true)
      else clear()
      emitStatus()
    },
    stop() {
      if (stopped) return
      clear()
      stopped = true
      emitStatus()
      listeners.clear()
    },
    subscribe(fn) {
      listeners.add(fn)
      return () => {
        listeners.delete(fn)
      }
    },
    getStatus: status,
    getSession: () => session,
  }
}
