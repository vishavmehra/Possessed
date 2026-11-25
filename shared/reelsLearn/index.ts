/**
 * Reels That Learn (F53): which reel format and hook style earn the most clicks.
 *
 * Every (format, hook style) combination keeps a Beta(alpha, beta) posterior over its click-through rate:
 *   alpha = priorAlpha + clicks, beta = priorBeta + (impressions - clicks).
 * The next combination is picked by Thompson sampling with an injected random source, so the same state and the
 * same seed always give the same pick.
 *
 * A click is a tap on the reel link. It is never a sale, a purchase or revenue, and no text here says otherwise.
 *
 * State is plain JSON. Counts are kept per replica (device or tab) as grow-only counters, so `mergeStates` is
 * commutative, associative and idempotent: merging the same state twice does not double-count.
 *
 * Shared code: relative imports only, no DOM APIs, no clock, no Math.random.
 */
import { z } from 'zod'
import { HOOK_STYLES, REEL_FORMATS, type HookStyle, type ReelFormat } from '../schemas'

/* ───────────────────────── Types ───────────────────────── */

export interface Combination {
  format: ReelFormat
  hookStyle: HookStyle
}

/** `format:hookStyle`, for example `roast_battle:question`. */
export type CombinationKey = `${ReelFormat}:${HookStyle}`

export interface Counts {
  impressions: number
  clicks: number
}

export interface ReelsLearnState {
  version: 1
  /** combination key -> replica id -> grow-only counts recorded by that replica. */
  arms: Partial<Record<CombinationKey, Record<string, Counts>>>
}

export interface ReelsLearnOptions {
  /** Impressions a combination needs before its rate is reported. Default 100. */
  minImpressions?: number
  /** Beta prior, both > 0. Default Beta(1, 1) (uniform). */
  priorAlpha?: number
  priorBeta?: number
}

export interface CombinationStats extends Combination {
  key: CombinationKey
  impressions: number
  clicks: number
  alpha: number
  beta: number
  /** Posterior mean alpha / (alpha + beta). */
  expectedClickRate: number
  status: 'insufficient-data' | 'ok'
  /** Human-readable line. Says "insufficient data" until minImpressions is reached. */
  summary: string
}

export interface Recommendation extends Combination {
  key: CombinationKey
  /** 'insufficient-data' while no combination has reached minImpressions: the pick is exploration. */
  status: 'insufficient-data' | 'ok'
  /** The Thompson sample that won (a click-through rate draw in [0, 1]). */
  sampledClickRate: number
  reason: string
}

/** Random source returning numbers in [0, 1). Inject a seeded one (for example mulberry32 from shared/offline/rng). */
export type RandomSource = () => number

/* ───────────────────────── Constants ───────────────────────── */

export const DEFAULT_MIN_IMPRESSIONS = 100
export const DEFAULT_REPLICA = 'local'
export const METRIC_NOTE = 'A click counts a tap on the reel link and nothing more.'

/** Every combination in a fixed order (formats outer, hooks inner). Sampling and ties follow this order. */
export const COMBINATIONS: readonly Combination[] = REEL_FORMATS.flatMap((format) =>
  HOOK_STYLES.map((hookStyle) => ({ format, hookStyle })),
)

export function combinationKey(c: Combination): CombinationKey {
  return `${c.format}:${c.hookStyle}`
}

const KNOWN_KEYS: ReadonlySet<string> = new Set(COMBINATIONS.map(combinationKey))

export function isKnownCombination(c: { format: string; hookStyle: string }): c is Combination {
  return KNOWN_KEYS.has(`${c.format}:${c.hookStyle}`)
}

/* ───────────────────────── Schema (JSON boundary) ───────────────────────── */

const CountInt = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)

export const CountsSchema = z
  .object({ impressions: CountInt, clicks: CountInt })
  .refine((c) => c.clicks <= c.impressions, { message: 'clicks cannot exceed impressions' })

const ReplicaId = z.string().min(1).max(80)

export const ReelsLearnStateSchema = z.object({
  version: z.literal(1),
  arms: z
    .record(z.string(), z.record(ReplicaId, CountsSchema))
    .refine((arms) => Object.keys(arms).every((k) => KNOWN_KEYS.has(k)), { message: 'unknown format/hook combination' }),
})

/** Validates untrusted JSON (for example from IndexedDB or another device) and returns a canonical state. */
export function parseState(input: unknown): ReelsLearnState {
  const parsed = ReelsLearnStateSchema.parse(input)
  return canonical(parsed.arms as ReelsLearnState['arms'])
}

/* ───────────────────────── State ───────────────────────── */

export function emptyState(): ReelsLearnState {
  return { version: 1, arms: {} }
}

/** Rebuilds arms with sorted combination keys and sorted replica ids, so equal states serialise identically. */
function canonical(arms: ReelsLearnState['arms']): ReelsLearnState {
  const out: ReelsLearnState['arms'] = {}
  for (const key of Object.keys(arms).sort() as CombinationKey[]) {
    const replicas = arms[key]
    if (!replicas) continue
    const ids = Object.keys(replicas).sort()
    if (ids.length === 0) continue
    const sorted: Record<string, Counts> = {}
    for (const id of ids) {
      const c = replicas[id] as Counts
      sorted[id] = { impressions: c.impressions, clicks: c.clicks }
    }
    out[key] = sorted
  }
  return { version: 1, arms: out }
}

export interface OutcomeBatch extends Combination {
  impressions: number
  clicks: number
  /** Device or tab that observed the batch. Default 'local'. */
  replicaId?: string
}

/**
 * Adds a batch of impressions and clicks. Returns a new state; the input is not mutated.
 * Throws on an unknown combination, negative or non-integer counts, or more clicks than impressions in the batch.
 */
export function recordOutcome(state: ReelsLearnState, batch: OutcomeBatch): ReelsLearnState {
  // read the names first: the type guard narrows `batch` to `never` in its own failure branch
  const { format, hookStyle } = batch
  if (!isKnownCombination({ format, hookStyle })) throw new Error(`reelsLearn: unknown combination ${format}:${hookStyle}`)
  const add = CountsSchema.parse({ impressions: batch.impressions, clicks: batch.clicks })
  const replicaId = ReplicaId.parse(batch.replicaId ?? DEFAULT_REPLICA)
  const key = combinationKey(batch)
  const prev = state.arms[key]?.[replicaId] ?? { impressions: 0, clicks: 0 }
  const next: Counts = { impressions: prev.impressions + add.impressions, clicks: prev.clicks + add.clicks }
  if (!Number.isSafeInteger(next.impressions)) throw new Error('reelsLearn: impression count overflow')
  return canonical({ ...state.arms, [key]: { ...state.arms[key], [replicaId]: next } })
}

/**
 * Deterministic merge: per combination and replica, the larger clicks and the larger non-click impressions win
 * (grow-only counters).
 * Commutative, associative and idempotent; the result never has smaller counts than either input.
 */
export function mergeStates(a: ReelsLearnState, b: ReelsLearnState): ReelsLearnState {
  const keys = new Set([...Object.keys(a.arms), ...Object.keys(b.arms)] as CombinationKey[])
  const arms: ReelsLearnState['arms'] = {}
  for (const key of keys) {
    const ra = a.arms[key] ?? {}
    const rb = b.arms[key] ?? {}
    const merged: Record<string, Counts> = {}
    for (const id of new Set([...Object.keys(ra), ...Object.keys(rb)])) {
      const ca = ra[id] ?? { impressions: 0, clicks: 0 }
      const cb = rb[id] ?? { impressions: 0, clicks: 0 }
      // Clicks and non-click impressions are merged as separate grow-only counters, so neither alpha nor beta can
      // drop even if two states disagree about one replica id (a replica id should have a single writer).
      const clicks = Math.max(ca.clicks, cb.clicks)
      const misses = Math.max(ca.impressions - ca.clicks, cb.impressions - cb.clicks)
      merged[id] = { impressions: clicks + misses, clicks }
    }
    arms[key] = merged
  }
  return canonical(arms)
}

/* ───────────────────────── Posterior ───────────────────────── */

interface Resolved {
  minImpressions: number
  priorAlpha: number
  priorBeta: number
}

function resolve(opts: ReelsLearnOptions = {}): Resolved {
  const minImpressions = opts.minImpressions ?? DEFAULT_MIN_IMPRESSIONS
  const priorAlpha = opts.priorAlpha ?? 1
  const priorBeta = opts.priorBeta ?? 1
  if (!Number.isInteger(minImpressions) || minImpressions < 0) throw new Error('reelsLearn: minImpressions must be a non-negative integer')
  if (!(priorAlpha > 0) || !(priorBeta > 0) || !Number.isFinite(priorAlpha) || !Number.isFinite(priorBeta)) {
    throw new Error('reelsLearn: priors must be finite and > 0')
  }
  return { minImpressions, priorAlpha, priorBeta }
}

export function totals(state: ReelsLearnState, c: Combination): Counts {
  let impressions = 0
  let clicks = 0
  for (const counts of Object.values(state.arms[combinationKey(c)] ?? {})) {
    impressions += counts.impressions
    clicks += counts.clicks
  }
  return { impressions, clicks }
}

export function posterior(state: ReelsLearnState, c: Combination, opts?: ReelsLearnOptions): { alpha: number; beta: number } {
  const { priorAlpha, priorBeta } = resolve(opts)
  const t = totals(state, c)
  return { alpha: priorAlpha + t.clicks, beta: priorBeta + (t.impressions - t.clicks) }
}

function describe(c: Combination): string {
  return `${c.format} with a ${c.hookStyle} hook`
}

function pct(rate: number): string {
  return `${(rate * 100).toFixed(1)}%`
}

/** Stats for every combination, in COMBINATIONS order. */
export function summarize(state: ReelsLearnState, opts?: ReelsLearnOptions): CombinationStats[] {
  const r = resolve(opts)
  return COMBINATIONS.map((c) => {
    const t = totals(state, c)
    const { alpha, beta } = posterior(state, c, r)
    const expectedClickRate = alpha / (alpha + beta)
    const ok = t.impressions >= r.minImpressions
    const summary = ok
      ? `${describe(c)}: ${t.clicks} clicks from ${t.impressions} impressions, expected click-through rate ${pct(expectedClickRate)}.`
      : `${describe(c)}: insufficient data (${t.impressions} of ${r.minImpressions} impressions).`
    return { ...c, key: combinationKey(c), ...t, alpha, beta, expectedClickRate, status: ok ? 'ok' : 'insufficient-data', summary }
  })
}

/* ───────────────────────── Thompson sampling ───────────────────────── */

/** Draw strictly inside (0, 1); out-of-range or NaN output from the source is mapped to 0.5. */
function unit(random: RandomSource): number {
  const r = random()
  return r > 0 && r < 1 ? r : 0.5
}

function sampleNormal(random: RandomSource): number {
  return Math.sqrt(-2 * Math.log(unit(random))) * Math.cos(2 * Math.PI * unit(random))
}

/** Marsaglia-Tsang gamma sampler, bounded so a degenerate random source cannot loop forever. */
function sampleGamma(shape: number, random: RandomSource): number {
  if (shape < 1) return sampleGamma(shape + 1, random) * Math.pow(unit(random), 1 / shape)
  const d = shape - 1 / 3
  const c = 1 / Math.sqrt(9 * d)
  for (let attempt = 0; attempt < 64; attempt++) {
    const x = sampleNormal(random)
    let v = 1 + c * x
    if (v <= 0) continue
    v = v * v * v
    const u = unit(random)
    if (u < 1 - 0.0331 * x ** 4 || Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v
  }
  return shape // the mean, if the source never produced an accepted draw
}

export function sampleBeta(alpha: number, beta: number, random: RandomSource): number {
  const x = sampleGamma(alpha, random)
  const y = sampleGamma(beta, random)
  const s = x + y
  if (!(s > 0) || !Number.isFinite(s)) return alpha / (alpha + beta)
  return Math.min(1, Math.max(0, x / s))
}

/**
 * Picks the next combination to try: one Beta draw per combination in COMBINATIONS order, highest draw wins,
 * ties go to the earlier combination. Always returns a known combination.
 */
export function recommendNext(state: ReelsLearnState, random: RandomSource, opts?: ReelsLearnOptions): Recommendation {
  const r = resolve(opts)
  let best: Combination = COMBINATIONS[0] as Combination
  let bestDraw = -1
  let anyReady = false
  for (const c of COMBINATIONS) {
    const { alpha, beta } = posterior(state, c, r)
    if (totals(state, c).impressions >= r.minImpressions) anyReady = true
    const draw = sampleBeta(alpha, beta, random)
    if (draw > bestDraw) {
      bestDraw = draw
      best = c
    }
  }
  const t = totals(state, best)
  const reason = anyReady
    ? `Try ${describe(best)} next: it won the Thompson draw (${t.clicks} clicks from ${t.impressions} impressions so far).`
    : `Insufficient data: no combination has ${r.minImpressions} impressions yet. Exploring ${describe(best)}.`
  return { ...best, key: combinationKey(best), status: anyReady ? 'ok' : 'insufficient-data', sampledClickRate: bestDraw, reason }
}
