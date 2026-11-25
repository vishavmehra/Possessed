/**
 * Paces a loader's steps so each one stays on screen for at least `minMs`, driven only by real progress events.
 * It never invents work: it shows the steps it was given, in order, and only delays the next one (and the final
 * `settled()`) until the current step has been visible long enough to read. Pure and clock-injected for tests.
 */
export interface StepPacer {
  /** A real progress event reached `step`. Steps at or below the last queued/shown step are ignored. */
  push(step: number): void
  /** Resolves once every pushed step has been shown and the last one has been visible for `minMs`. */
  settled(): Promise<void>
  /** Stops all timers and resolves pending `settled()` calls (the caller checks its own abort signal). */
  cancel(): void
}

export interface PacerClock<H> {
  minMs: number
  now: () => number
  setTimer: (fn: () => void, ms: number) => H
  clearTimer: (handle: H) => void
}

export function createStepPacer<H>(show: (step: number) => void, clock: PacerClock<H>): StepPacer {
  const { minMs, now, setTimer, clearTimer } = clock
  let shown = -Infinity
  let shownAt = -Infinity
  let queue: number[] = []
  let waiters: Array<() => void> = []
  let timer: { h: H } | null = null
  let cancelled = false

  const release = () => {
    const w = waiters
    waiters = []
    w.forEach((f) => f())
  }

  const pump = () => {
    if (cancelled || timer) return
    let wait = shownAt + minMs - now()
    const next = queue[0]
    if (wait <= 0 && next !== undefined) {
      queue = queue.slice(1)
      shown = next
      shownAt = now()
      show(next)
      wait = minMs
    }
    if (queue.length === 0 && wait <= 0) {
      release()
      return
    }
    if (queue.length > 0 || waiters.length > 0) {
      timer = {
        h: setTimer(() => {
          timer = null
          pump()
        }, Math.max(0, wait)),
      }
    }
  }

  return {
    push(step) {
      if (cancelled) return
      const top = queue.at(-1) ?? shown
      if (step <= top) return
      queue = [...queue, step]
      pump()
    },
    settled() {
      if (cancelled) return Promise.resolve()
      return new Promise<void>((resolve) => {
        waiters.push(resolve)
        pump()
      })
    },
    cancel() {
      cancelled = true
      if (timer) clearTimer(timer.h)
      timer = null
      queue = []
      release()
    },
  }
}
