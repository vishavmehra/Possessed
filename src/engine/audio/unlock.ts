/**
 * Gesture-driven unlock. Browsers only allow an AudioContext to start inside a user-activation event.
 * `armUnlock` listens (capture phase, passive) for every event that counts as activation and calls
 * `engine.unlock()` synchronously inside the handler, which is what keeps the activation valid for
 * `AudioContext.resume()`. It disarms itself after the first success.
 */
export const UNLOCK_EVENTS = ['pointerdown', 'pointerup', 'keydown', 'touchend', 'click'] as const

export function armUnlock(target: EventTarget, engine: { unlock(): Promise<boolean> }): () => void {
  let done = false
  const disarm = () => {
    for (const e of UNLOCK_EVENTS) target.removeEventListener(e, handler, true)
  }
  function handler() {
    if (done) return
    void engine.unlock().then((ok) => {
      if (ok && !done) {
        done = true
        disarm()
      }
    })
  }
  for (const e of UNLOCK_EVENTS) target.addEventListener(e, handler, { capture: true, passive: true })
  return () => {
    done = true
    disarm()
  }
}
