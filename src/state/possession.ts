/**
 * Possession Meter store + event bus. Logic lives in engine/possession/meter.ts (pure).
 * Session-scoped: persisted to sessionStorage (cleared when the tab closes) so a reload cannot
 * re-fire thresholds or lower the value. Storage access is fully defensive (private mode, SSR, tests).
 */
import { create } from 'zustand'
import {
  initialMeter,
  parseMeterState,
  reduceMeter,
  type MeterState,
  type PossessionEvent,
  type Threshold,
} from '@/engine/possession/meter'

const STORAGE_KEY = 'possessed.possession'

function readStored(): MeterState {
  try {
    const raw = globalThis.sessionStorage?.getItem(STORAGE_KEY)
    return raw ? parseMeterState(JSON.parse(raw)) : initialMeter()
  } catch {
    return initialMeter()
  }
}

function writeStored(s: MeterState) {
  try {
    globalThis.sessionStorage?.setItem(STORAGE_KEY, JSON.stringify(s))
  } catch {
    /* storage unavailable — the meter still works for this page load */
  }
}

// --- tiny typed emitter ---------------------------------------------------------------------------
export interface PossessionEventMap {
  /** Fired by the store exactly once per threshold per session. */
  threshold: Threshold
  /** Emitted by <PossessionEffects/> at 50: the active creature should interrupt the user. */
  interrupt: { line: string }
  /** Emitted by <PossessionEffects/> at 80: the active creature should try to escape the screen. */
  escape: { line: string }
  /**
   * Fired by the store on EVERY bump, including bumps that no longer move a full meter, so listeners
   * (the Judge's Path in state/journey.ts) see each real interaction. `creatureId` is only present when
   * the caller passed it; listeners must not guess one.
   */
  event: PossessionEventPayload
}
export interface PossessionEventPayload {
  kind: PossessionEvent
  creatureId?: string
  /** a showcase interaction (the Entrance demo spirit): it moves the meter but is never the user's own rite */
  demo?: true
}
/** Optional context a caller may attach to a bump. */
export interface BumpMeta {
  /** The creature the interaction acted on (for example the creature a summon just produced). */
  creatureId?: string
  /** true for showcase interactions on demo specimens that are not the user's own work (Entrance story beats) */
  demo?: boolean
}
type Listener<K extends keyof PossessionEventMap> = (payload: PossessionEventMap[K]) => void
type Handlers = { [K in keyof PossessionEventMap]: Set<Listener<K>> }

// Every key is pre-created, so the generic methods only READ `handlers[event]`. Reading a mapped type
// with a generic key resolves to `Set<Listener<K>>`; writing to it (the old lazy `??=`) is what TS2322 rejected.
const handlers: Handlers = { threshold: new Set(), interrupt: new Set(), escape: new Set(), event: new Set() }
export const possessionEvents = {
  /** Subscribe; returns the unsubscribe function. */
  on<K extends keyof PossessionEventMap>(event: K, fn: Listener<K>): () => void {
    const set: Set<Listener<K>> = handlers[event]
    set.add(fn)
    return () => void set.delete(fn)
  },
  emit<K extends keyof PossessionEventMap>(event: K, payload: PossessionEventMap[K]): void {
    const set: Set<Listener<K>> = handlers[event]
    for (const fn of [...set]) {
      try {
        fn(payload)
      } catch (err) {
        console.error('[possession] listener failed', err) // one bad listener must not block the rest
      }
    }
  },
}

// --- store ----------------------------------------------------------------------------------------
interface PossessionState extends MeterState {
  /** Register an interaction. Returns nothing; thresholds are announced via `possessionEvents`. */
  bump: (event: PossessionEvent, meta?: BumpMeta) => void
  /** Explicit new session: back to 0, thresholds can fire again. Never called implicitly. */
  reset: () => void
}

export const usePossession = create<PossessionState>()((set, get) => ({
  ...readStored(),
  bump: (event, meta) => {
    const { value, fired } = get()
    const step = reduceMeter({ value, fired }, event)
    if (step.state.value !== value) {
      set(step.state)
      writeStored(step.state)
      for (const t of step.fired) possessionEvents.emit('threshold', t)
    } // else: already at 100 (meter unchanged, nothing fired), but the interaction still happened
    const payload: PossessionEventPayload = { kind: event }
    if (typeof meta?.creatureId === 'string' && meta.creatureId.length > 0) payload.creatureId = meta.creatureId
    if (meta?.demo === true) payload.demo = true
    possessionEvents.emit('event', payload)
  },
  reset: () => {
    const fresh = initialMeter()
    set(fresh)
    writeStored(fresh)
  },
}))

/** Non-hook convenience for event handlers and non-React code: `bumpPossession('chat')`. */
export const bumpPossession = (event: PossessionEvent, meta?: BumpMeta): void => usePossession.getState().bump(event, meta)
