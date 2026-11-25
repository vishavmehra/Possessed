import { useCallback, useEffect, useReducer, useRef } from 'react'
import { exorciseReducer, IDLE, RESURRECTION_MS, secondsLeft, type ExorciseState } from '@/engine/possession/exorcise'

interface Options {
  /** Called exactly once when the window closes without undo: NOW it is safe to delete permanently. */
  onCommit?: () => void
  /** Called when the user undoes inside the window: restore the creature. */
  onResurrect?: () => void
  windowMs?: number
}

/**
 * Drives the pure exorcise machine with a 100 ms interval (timer only exists while exorcising).
 * `state.phase`: idle | exorcising (show `secondsLeft` + Undo) | resurrected | committed.
 */
export function useExorcise({ onCommit, onResurrect, windowMs = RESURRECTION_MS }: Options = {}) {
  const [state, dispatch] = useReducer(exorciseReducer, IDLE as ExorciseState)
  const cb = useRef({ onCommit, onResurrect })
  useEffect(() => {
    cb.current = { onCommit, onResurrect }
  }, [onCommit, onResurrect])

  // Fire side effects on phase entry (terminal phases are entered at most once per start).
  const phase = state.phase
  useEffect(() => {
    if (phase === 'committed') cb.current.onCommit?.()
    else if (phase === 'resurrected') cb.current.onResurrect?.()
  }, [phase])

  useEffect(() => {
    if (phase !== 'exorcising') return
    const id = window.setInterval(() => dispatch({ type: 'tick', now: Date.now() }), 100)
    return () => window.clearInterval(id)
  }, [phase])

  const start = useCallback(() => dispatch({ type: 'start', now: Date.now(), windowMs }), [windowMs])
  const undo = useCallback(() => dispatch({ type: 'undo', now: Date.now() }), [])
  const reset = useCallback(() => dispatch({ type: 'reset' }), [])

  return { state, secondsLeft: secondsLeft(state), canUndo: phase === 'exorcising', start, undo, reset }
}
