/**
 * Judge's Path: an opt-in guided run through the five rites (docs/_handoff/FEATURE-PROPOSALS.md N4 / J8).
 *
 * The step model is a pure reducer (`reduceJourney`); the zustand store wraps it, persists it to
 * sessionStorage (cleared when the tab closes, like the Possession Meter) and listens to the possession
 * store's per-bump `event` emit. A rite ticks ONLY when its matching real possession event fires while
 * the journey is active: no timers, no route visits, no manual "mark done".
 *
 * Invariants (property-tested in journey.test.ts):
 *  - a done rite never unticks (only an explicit `start` begins a fresh run)
 *  - completion depends on the SET of events seen, never their order
 *  - events that map to no rite are ignored
 *  - `nextHref` is always one of the app's real routes (or null when nothing is left)
 * Skipping is honest: a skipped rite is recorded as skipped, never as done, and a later real event
 * can still tick it.
 */
import { create } from 'zustand'
import type { PossessionEvent } from '@/engine/possession/meter'
import { possessionEvents, type PossessionEventPayload } from './possession'

export const RITES = ['summon', 'possess', 'stitch', 'unleash', 'haunt'] as const
export type RiteId = (typeof RITES)[number]

/** The one real possession event that completes each rite. */
export const RITE_EVENT: Readonly<Record<RiteId, PossessionEvent>> = {
  summon: 'summon', // a Summon ritual finished
  possess: 'personality', // a personality was picked or changed
  stitch: 'fusion', // a Stitch fusion completed
  unleash: 'reelExport', // a reel was exported
  haunt: 'haunt', // a Haunt session started
}

export type JourneyStatus = 'off' | 'active'
export type RiteState = 'done' | 'skipped' | 'next' | 'later'

export interface JourneyState {
  readonly status: JourneyStatus
  /** Rites ticked by real events, always in canonical RITES order. */
  readonly done: readonly RiteId[]
  /** Rites the user skipped and has not completed since, canonical order. Disjoint from `done`. */
  readonly skipped: readonly RiteId[]
  /** The creature carried to the next rite link; null until one is known. */
  readonly creatureId: string | null
}

export type JourneyAction =
  | { type: 'start'; creatureId?: string | null }
  | { type: 'event'; kind: string; creatureId?: string }
  | { type: 'skip' }
  | { type: 'end' }
  | { type: 'setCreature'; creatureId: string | null }

export const initialJourney = (): JourneyState => ({ status: 'off', done: [], skipped: [], creatureId: null })

const MAX_ID_LENGTH = 200
/** Accept a creature id only if it is a plausible, bounded string; anything else is "unknown". */
export function cleanCreatureId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const id = raw.trim()
  return id.length > 0 && id.length <= MAX_ID_LENGTH ? id : null
}

const isRite = (v: unknown): v is RiteId => typeof v === 'string' && (RITES as readonly string[]).includes(v)
const canonical = (ids: Iterable<RiteId>): RiteId[] => {
  const set = new Set(ids)
  return RITES.filter((r) => set.has(r))
}

/** The rite a real possession event completes, or null for events that are not a rite (poke, chat, ...). */
export function riteForEvent(kind: string): RiteId | null {
  for (const r of RITES) if (RITE_EVENT[r] === kind) return r
  return null
}

/** First rite that is neither done nor skipped, in canonical order; null when the path is finished. */
export function nextRite(s: JourneyState): RiteId | null {
  return RITES.find((r) => !s.done.includes(r) && !s.skipped.includes(r)) ?? null
}

/** Every rite done by a real event (skips do not count). This is the only state that earns the "Possessed" stamp. */
export const isComplete = (s: JourneyState): boolean => RITES.every((r) => s.done.includes(r))

/** Nothing left to do: every rite is done or skipped. */
export const isFinished = (s: JourneyState): boolean => nextRite(s) === null

/** Display state of one rite for the ticket (text, never colour only). */
export function riteState(s: JourneyState, rite: RiteId): RiteState {
  if (s.done.includes(rite)) return 'done'
  if (s.skipped.includes(rite)) return 'skipped'
  return nextRite(s) === rite ? 'next' : 'later'
}

export function reduceJourney(s: JourneyState, a: JourneyAction): JourneyState {
  switch (a.type) {
    case 'start':
      // An explicit new run. Keeps a known creature unless the caller names one.
      return { status: 'active', done: [], skipped: [], creatureId: cleanCreatureId(a.creatureId) ?? s.creatureId }
    case 'end':
      return s.status === 'off' ? s : { ...s, status: 'off' }
    case 'setCreature': {
      const creatureId = cleanCreatureId(a.creatureId)
      return s.status !== 'active' || creatureId === null || creatureId === s.creatureId ? s : { ...s, creatureId }
    }
    case 'skip': {
      const rite = s.status === 'active' ? nextRite(s) : null
      return rite ? { ...s, skipped: canonical([...s.skipped, rite]) } : s
    }
    case 'event': {
      if (s.status !== 'active') return s
      const rite = riteForEvent(a.kind)
      if (!rite) return s
      // A rite event names the creature the user is now working with (a summon produces a new one).
      const creatureId = cleanCreatureId(a.creatureId) ?? s.creatureId
      if (s.done.includes(rite) && creatureId === s.creatureId) return s
      return {
        ...s,
        done: canonical([...s.done, rite]),
        skipped: s.skipped.filter((r) => r !== rite),
        creatureId,
      }
    }
  }
}

const enc = encodeURIComponent
/** Route for a rite, carrying the creature where that screen accepts one. Rites that need a creature fall back to the Crypt. */
export function riteHref(rite: RiteId, creatureId: string | null): string {
  const id = cleanCreatureId(creatureId)
  switch (rite) {
    case 'summon':
      return '/summon'
    case 'possess':
      return id ? `/possess/${enc(id)}` : '/crypt'
    case 'stitch':
      return id ? `/stitch?a=${enc(id)}` : '/stitch'
    case 'unleash':
      return id ? `/unleash?creature=${enc(id)}` : '/unleash'
    case 'haunt':
      return id ? `/haunt/${enc(id)}` : '/crypt'
  }
}

/** Link for the "Next rite" action, or null when the journey is off or finished. */
export function nextHref(s: JourneyState): string | null {
  if (s.status !== 'active') return null
  const rite = nextRite(s)
  return rite ? riteHref(rite, s.creatureId) : null
}

/** Defensive hydrate (sessionStorage / JSON). Anything malformed becomes a fresh, inactive journey. */
export function parseJourneyState(raw: unknown): JourneyState {
  if (typeof raw !== 'object' || raw === null) return initialJourney()
  const r = raw as Record<string, unknown>
  const list = (v: unknown): RiteId[] => (Array.isArray(v) ? canonical(v.filter(isRite)) : [])
  const done = list(r.done)
  return {
    status: r.status === 'active' ? 'active' : 'off',
    done,
    skipped: list(r.skipped).filter((x) => !done.includes(x)),
    creatureId: cleanCreatureId(r.creatureId),
  }
}

// --- store ----------------------------------------------------------------------------------------
const STORAGE_KEY = 'possessed.journey'

function readStored(): JourneyState {
  try {
    const raw = globalThis.sessionStorage?.getItem(STORAGE_KEY)
    return raw ? parseJourneyState(JSON.parse(raw)) : initialJourney()
  } catch {
    return initialJourney()
  }
}

function writeStored(s: JourneyState) {
  try {
    globalThis.sessionStorage?.setItem(STORAGE_KEY, JSON.stringify(s))
  } catch {
    /* storage unavailable: the journey still works for this page load */
  }
}

interface JourneyStore extends JourneyState {
  /** Begin a fresh run (clears ticks). Pass the creature the user starts with, if any. */
  start: (creatureId?: string | null) => void
  /** Skip the current next rite (recorded as skipped, not done). */
  skip: () => void
  /** Turn the guided run off. Ticks are kept until the next `start`. */
  end: () => void
  /** Carry a different creature to the next rite link (for example when the active specimen changes). */
  setCreature: (creatureId: string | null) => void
}

const pick = (s: JourneyStore): JourneyState => ({ status: s.status, done: s.done, skipped: s.skipped, creatureId: s.creatureId })

/** Run one action through the pure reducer; only a real change is stored and persisted. */
function dispatch(a: JourneyAction): void {
  const prev = pick(useJourney.getState())
  const next = reduceJourney(prev, a)
  if (JSON.stringify(next) === JSON.stringify(prev)) return
  useJourney.setState(next)
  writeStored(next)
}

export const useJourney = create<JourneyStore>()(() => ({
  ...readStored(),
  start: (creatureId) => dispatch({ type: 'start', creatureId }),
  skip: () => dispatch({ type: 'skip' }),
  end: () => dispatch({ type: 'end' }),
  setCreature: (creatureId) => dispatch({ type: 'setCreature', creatureId }),
}))

/** Feed a real possession event into the journey. Exported for the store wiring and tests. */
export const applyPossessionEvent = (payload: PossessionEventPayload): void => {
  // a showcase bump (the Entrance demo spirit) is not the user's rite: the meter counts it, the path does not
  if (payload.demo) return
  dispatch({ type: 'event', kind: payload.kind, creatureId: payload.creatureId })
}

// One subscription per module instance (the store is a module singleton too).
possessionEvents.on('event', applyPossessionEvent)
