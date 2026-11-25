/**
 * Run a callback once: on browser idle, on a timeout where requestIdleCallback is missing, or on the first
 * interaction, whichever comes first. The environment is injected so this stays testable in node.
 */

export const IDLE_TIMEOUT_MS = 4000
export const FALLBACK_DELAY_MS = 2000
export const INTERACTION_EVENTS = ['pointerdown', 'keydown', 'touchstart', 'scroll'] as const

export interface ScheduleEnv {
  requestIdleCallback?: (cb: () => void, opts: { timeout: number }) => number
  cancelIdleCallback?: (handle: number) => void
  setTimeout: (cb: () => void, ms: number) => number
  clearTimeout: (handle: number) => void
  addEventListener: (type: string, cb: () => void, opts: AddEventListenerOptions) => void
  removeEventListener: (type: string, cb: () => void, opts: EventListenerOptions) => void
}

const LISTENER_OPTS: AddEventListenerOptions = { capture: true, passive: true }

/** Returns cancel(). After run() fires (or cancel), no listener, idle callback or timer is left behind. */
export function scheduleOnce(env: ScheduleEnv, run: () => void): () => void {
  let done = false
  let idleHandle: number | undefined
  let timeoutHandle: number | undefined

  const cleanup = () => {
    done = true
    if (idleHandle !== undefined) env.cancelIdleCallback?.(idleHandle)
    if (timeoutHandle !== undefined) env.clearTimeout(timeoutHandle)
    for (const type of INTERACTION_EVENTS) env.removeEventListener(type, fire, { capture: true })
  }

  function fire() {
    if (done) return
    cleanup()
    run()
  }

  for (const type of INTERACTION_EVENTS) env.addEventListener(type, fire, LISTENER_OPTS)
  if (env.requestIdleCallback) idleHandle = env.requestIdleCallback(fire, { timeout: IDLE_TIMEOUT_MS })
  else timeoutHandle = env.setTimeout(fire, FALLBACK_DELAY_MS)

  return () => {
    if (!done) cleanup()
  }
}
