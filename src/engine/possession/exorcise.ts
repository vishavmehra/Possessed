/**
 * Exorcise resurrection window — pure, time-injected state machine. CLAUDE.md §4.4/§4.8, docs/06 §9.4/§10.4.
 *
 *   idle --start--> exorcising (5 s window) --tick/undo--> committed | resurrected
 *
 * - "exorcising" means the creature has vaporised but is NOT deleted yet; `committed` is the only phase in
 *   which the caller may permanently remove data (fires once: it is terminal).
 * - The window is [startedAt, endsAt): an undo at exactly endsAt is too late.
 * - `remainingMs` never increases and stays within [0, windowMs], even with a skewed clock.
 * - Time is always passed in (`now`, ms) — no timers here. See components/possession/useExorcise.ts for a driver.
 */

export const RESURRECTION_MS = 5000

export type ExorciseState =
  | { readonly phase: 'idle' }
  | { readonly phase: 'exorcising'; readonly startedAt: number; readonly endsAt: number; readonly remainingMs: number }
  | { readonly phase: 'resurrected'; readonly at: number }
  | { readonly phase: 'committed'; readonly at: number }

export type ExorciseEvent =
  | { readonly type: 'start'; readonly now: number; readonly windowMs?: number }
  | { readonly type: 'tick'; readonly now: number }
  | { readonly type: 'undo'; readonly now: number }
  /** Back to idle (e.g. next creature). Aborting mid-window keeps the creature — it never deletes. */
  | { readonly type: 'reset' }

export const IDLE: ExorciseState = { phase: 'idle' }

export function exorciseReducer(state: ExorciseState, event: ExorciseEvent): ExorciseState {
  if (event.type === 'reset') return state.phase === 'idle' ? state : IDLE
  if (!Number.isFinite(event.now)) return state

  switch (state.phase) {
    case 'idle': {
      if (event.type !== 'start') return state
      const w = event.windowMs
      const windowMs = w !== undefined && Number.isFinite(w) && w > 0 ? w : RESURRECTION_MS
      return { phase: 'exorcising', startedAt: event.now, endsAt: event.now + windowMs, remainingMs: windowMs }
    }
    case 'exorcising': {
      if (event.type === 'start') return state
      if (event.now >= state.endsAt) return { phase: 'committed', at: state.endsAt }
      if (event.type === 'undo') return { phase: 'resurrected', at: Math.max(event.now, state.startedAt) }
      // tick: remaining only ever shrinks (guards against a clock that jumps backwards)
      const remainingMs = Math.min(state.remainingMs, Math.max(0, state.endsAt - event.now))
      return remainingMs === state.remainingMs ? state : { ...state, remainingMs }
    }
    default:
      return state // resurrected / committed are terminal until reset
  }
}

/** Whole seconds left for the countdown label (5,4,3,2,1). 0 outside the window. */
export const secondsLeft = (state: ExorciseState): number =>
  state.phase === 'exorcising' ? Math.ceil(state.remainingMs / 1000) : 0

/** Can the user still undo right now? */
export const canUndo = (state: ExorciseState, now: number): boolean =>
  state.phase === 'exorcising' && now < state.endsAt
