/**
 * Possession Meter — pure reducer. CLAUDE.md §4.6, docs/06 §10.2.
 *
 * Invariants (property-tested in meter.test.ts):
 *  - value is an integer in [0, 100] and NEVER decreases within a session
 *  - each threshold (50 / 80 / 100) is reported as newly fired exactly once per session
 *  - state is plain JSON (serialisable); `fired` always equals the thresholds <= value
 * A new session is an explicit `initialMeter()` — there is deliberately no "subtract" path.
 * No DOM, no React: usable from workers and tests.
 */

export const METER_MAX = 100
export const THRESHOLDS = [50, 80, 100] as const
export type Threshold = (typeof THRESHOLDS)[number]

/**
 * Interactions that deepen the possession. The docs leave "what counts" open (docs/_digest/FEATURES.md),
 * so these weights are an explicit product decision: a short demo (summon, personality, a few chats, a
 * fusion, a reel) crosses 50; reaching 100 takes real exploration.
 */
export const EVENT_WEIGHTS = {
  summon: 10, // completed a Summon ritual
  poke: 1, // clicked/tapped a creature
  chat: 3, // sent a message to a creature
  voiceReply: 2, // a creature spoke aloud
  personality: 4, // picked / customised a personality
  fusion: 12, // completed a Stitch fusion
  reelExport: 12, // exported a reel
  haunt: 8, // started an AR Haunt session
  seance: 6, // joined a Séance Room
  arena: 8, // took part in a Haunted Arena round
  scream: 5, // Summon by Scream
  exorcise: 5, // exorcised a creature (it notices)
} as const
export type PossessionEvent = keyof typeof EVENT_WEIGHTS
export const POSSESSION_EVENTS = Object.keys(EVENT_WEIGHTS) as PossessionEvent[]

export interface MeterState {
  /** Integer 0..100. */
  readonly value: number
  /** Thresholds already fired this session, ascending. */
  readonly fired: readonly Threshold[]
}

export interface MeterStep {
  readonly state: MeterState
  /** Thresholds crossed by THIS step (empty almost always), ascending. */
  readonly fired: readonly Threshold[]
}

export const initialMeter = (): MeterState => ({ value: 0, fired: [] })

const firedFor = (value: number): Threshold[] => THRESHOLDS.filter((t) => value >= t)

/** Add `amount` (floored). Non-finite or <= 0 amounts are ignored, so the value can never go down. */
export function advanceMeter(state: MeterState, amount: number): MeterStep {
  const inc = Number.isFinite(amount) ? Math.floor(amount) : 0
  if (inc <= 0 || state.value >= METER_MAX) return { state, fired: [] }
  const value = Math.min(METER_MAX, state.value + inc)
  const fired = THRESHOLDS.filter((t) => value >= t && !state.fired.includes(t))
  return { state: { value, fired: [...state.fired, ...fired] }, fired }
}

export function reduceMeter(state: MeterState, event: PossessionEvent): MeterStep {
  return advanceMeter(state, EVENT_WEIGHTS[event] ?? 0)
}

/** Defensive hydrate (sessionStorage / JSON). Anything malformed -> a fresh session; `fired` is re-derived. */
export function parseMeterState(raw: unknown): MeterState {
  const value = (raw as { value?: unknown } | null)?.value
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return initialMeter()
  const v = Math.min(METER_MAX, Math.floor(value))
  return { value: v, fired: firedFor(v) }
}
