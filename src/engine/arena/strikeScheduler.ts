/**
 * StrikeScheduler: turns a `midnight` message into two callbacks, "start Cursed" and "stop", on this screen's clock.
 * All time comes through `StrikeTimers`, so tests drive it with a fake clock and no real timers.
 *
 *   const s = createStrikeScheduler(realTimers, { onStart, onEnd })
 *   s.receive(msg, offset)   // offset = serverNow - localNow (ping/pong, see shared/arena/midnight.ts)
 *
 * Rules: a repeat or older counter (`n`) is ignored; a strike whose window is already over (a phone that woke late) is
 * dropped without a flash; one that is due now starts at once, in the same call, so a haptic buzz and a colour flip share
 * a frame; a strike that arrives while another is showing replaces it and the old one ends first.
 */
import { planStrike } from '@shared/arena/midnight'
import type { MidnightMsg } from '@shared/arena/protocol'

export interface StrikeTimers {
  now(): number
  setTimeout(fn: () => void, ms: number): unknown
  clearTimeout(handle: unknown): void
}

export interface StrikeCallbacks {
  /** the screen should turn Cursed now (flip the colours and buzz here) */
  onStart(msg: MidnightMsg): void
  /** the screen should go back */
  onEnd(msg: MidnightMsg): void
}

export interface StrikeScheduler {
  /** true when the strike was accepted (scheduled or started); false when it was a repeat or stale */
  receive(msg: MidnightMsg, offset: number): boolean
  /** drop everything pending. Calls `onEnd` first when a strike is showing, so the screen is never left Cursed. */
  cancel(): void
  /** the strike currently showing, or null */
  readonly active: MidnightMsg | null
}

export const realTimers: StrikeTimers = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
}

export function createStrikeScheduler(timers: StrikeTimers, cb: StrikeCallbacks): StrikeScheduler {
  let lastN = -1
  let startTimer: unknown = null
  let endTimer: unknown = null
  let active: MidnightMsg | null = null

  const clear = () => {
    if (startTimer !== null) timers.clearTimeout(startTimer)
    if (endTimer !== null) timers.clearTimeout(endTimer)
    startTimer = null
    endTimer = null
  }

  const stop = () => {
    clear()
    const was = active
    active = null
    if (was) cb.onEnd(was)
  }

  const begin = (msg: MidnightMsg, holdMs: number) => {
    startTimer = null
    active = msg
    cb.onStart(msg)
    endTimer = timers.setTimeout(() => {
      endTimer = null
      stop()
    }, holdMs)
  }

  return {
    receive(msg, offset) {
      if (msg.n <= lastN) return false
      const plan = planStrike(msg, timers.now(), offset)
      if (!plan) return false
      lastN = msg.n
      stop() // a strike already showing or waiting gives way to this one
      if (plan.delayMs <= 0) begin(msg, plan.holdMs)
      else startTimer = timers.setTimeout(() => begin(msg, plan.holdMs), plan.delayMs)
      return true
    },
    cancel: stop,
    get active() {
      return active
    },
  }
}
