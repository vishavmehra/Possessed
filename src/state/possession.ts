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
}
type Listener<K extends keyof PossessionEventMap> = (payload: PossessionEventMap[K]) => void
type Handlers = { [K in keyof PossessionEventMap]: Set<Listener<K>> }

// Every key is pre-created, so the generic methods only READ `handlers[event]`. Reading a mapped type
// with a generic key resolves to `Set<Listener<K>>`; writing to it (the old lazy `??=`) is what TS2322 rejected.
const handlers: Handlers = { threshold: new Set(), interrupt: new Set(), escape: new Set() }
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
  bump: (event: PossessionEvent) => void
  /** Explicit new session: back to 0, thresholds can fire again. Never called implicitly. */
  reset: () => void
}

export const usePossession = create<PossessionState>()((set, get) => ({
  ...readStored(),
  bump: (event) => {
    const { value, fired } = get()
    const step = reduceMeter({ value, fired }, event)
    if (step.state.value === value) return // already at 100 (nothing changed, nothing fired)
    set(step.state)
    writeStored(step.state)
    for (const t of step.fired) possessionEvents.emit('threshold', t)
  },
  reset: () => {
    const fresh = initialMeter()
    set(fresh)
    writeStored(fresh)
  },
}))

/** Non-hook convenience for event handlers and non-React code: `bumpPossession('chat')`. */
export const bumpPossession = (event: PossessionEvent): void => usePossession.getState().bump(event)
