/**
 * Reels That Learn (F53) for the Unleash deck: the Worker's share counters (GET /reels/stats: impressions = public
 * page opens, plays = video starts, non-demo reels only) become one Beta posterior per format and hook pairing
 * (shared/reelsLearn), and a seeded Thompson draw over the pairings this deck can actually make picks the next one.
 *
 * Plays stand in for the shared module's "clicks". Neither is a sale; the UI never calls them one.
 * Pure: the caller passes the seed (Unleash uses the UTC day, so the pick is stable for a day and still explores).
 */
import { DEFAULT_MIN_IMPRESSIONS, COMBINATIONS, emptyState, posterior, recordOutcome, sampleBeta, totals, type ReelsLearnState } from '@shared/reelsLearn'
import { mulberry32 } from '@shared/offline/rng'
import type { HookStyle, ReelFormat, ReelStats } from '@shared/schemas'

export type LearnView =
  | { kind: 'insufficient'; total: number; best: number; min: number }
  | { kind: 'pick'; format: ReelFormat; hookStyle: HookStyle; impressions: number; plays: number; rate: number; proven: boolean; min: number }

/** counters -> learning state (one 'server' replica); plays above impressions are clamped (a play can land without a counted view) */
export function stateFromStats(stats: ReelStats): ReelsLearnState {
  let s = emptyState()
  for (const c of stats.combos) {
    if (c.impressions <= 0) continue
    s = recordOutcome(s, { format: c.format, hookStyle: c.hookStyle, impressions: c.impressions, clicks: Math.min(c.plays, c.impressions), replicaId: 'server' })
  }
  return s
}

export function learnFromStats(stats: ReelStats, canMake: (f: ReelFormat) => boolean, seed: number, min = DEFAULT_MIN_IMPRESSIONS): LearnView | null {
  const state = stateFromStats(stats)
  const candidates = COMBINATIONS.filter((c) => canMake(c.format))
  if (!candidates.length) return null
  const total = stats.combos.reduce((n, c) => n + c.impressions, 0)
  const best = Math.max(...candidates.map((c) => totals(state, c).impressions))
  if (best < min) return { kind: 'insufficient', total, best, min }
  const random = mulberry32(seed)
  let pick = candidates[0]!
  let top = -1
  for (const c of candidates) {
    const { alpha, beta } = posterior(state, c)
    const draw = sampleBeta(alpha, beta, random)
    if (draw > top) {
      top = draw
      pick = c
    }
  }
  const t = totals(state, pick)
  const { alpha, beta } = posterior(state, pick)
  return { kind: 'pick', ...pick, impressions: t.impressions, plays: t.clicks, rate: alpha / (alpha + beta), proven: t.impressions >= min, min }
}

/** UTC day number: the seed that keeps one recommendation for a day */
export const daySeed = (now = Date.now()) => Math.floor(now / 86_400_000)
