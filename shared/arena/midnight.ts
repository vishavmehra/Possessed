/**
 * Midnight Strike, client-side arithmetic (pure: no clock, no timers, no DOM). The room stamps a strike with a SERVER
 * time `at`; each screen turns that into "flip in X ms, hold for Y ms" on its own clock using an offset it measured
 * with ping/pong (`pong.serverNow`). Relative imports only: the Worker can import this too.
 *
 *   offset = serverNow - localNow            (add it to a local time to get server time)
 */
import { MIDNIGHT_MAX_AHEAD_MS, type MidnightMsg } from './protocol'

/** A ping that took longer than this says nothing useful about the clock. */
export const CLOCK_SAMPLE_MAX_RTT_MS = 5000

export interface ClockSample {
  /** server time minus local time, in ms */
  readonly offset: number
  /** round trip of the ping that produced it, in ms */
  readonly rtt: number
}

/**
 * One ping/pong exchange: the phone sent at `sentAt` and received the pong at `receivedAt` (both local), and the room
 * stamped `serverNow` in between. Assuming the pong was stamped halfway through the round trip (the NTP midpoint), the
 * offset is `serverNow - (sentAt + receivedAt) / 2`; the error is at most half the round trip. null for a sample that
 * cannot be trusted (clock went backwards, non-finite numbers, a very slow trip).
 */
export function clockSample(sentAt: number, receivedAt: number, serverNow: number): ClockSample | null {
  if (![sentAt, receivedAt, serverNow].every(Number.isFinite)) return null
  const rtt = receivedAt - sentAt
  if (rtt < 0 || rtt > CLOCK_SAMPLE_MAX_RTT_MS) return null
  return { offset: serverNow - (sentAt + receivedAt) / 2, rtt }
}

/** Keep the sample with the smaller round trip: it has the smaller worst-case error. A tie takes the newer one. */
export function betterSample(current: ClockSample | null, next: ClockSample): ClockSample {
  return current === null || next.rtt <= current.rtt ? next : current
}

export interface StrikePlan {
  /** wait this long (local ms) before turning Cursed; 0 = already due */
  readonly delayMs: number
  /** stay Cursed this long (local ms) from the moment it starts */
  readonly holdMs: number
}

/**
 * When to flip. `offset` is the measured clock offset (use 0 when the host and the screen share a clock, as in local mode).
 * Returns null when the strike is stale (its window is already over) or absurdly far ahead (a broken clock estimate), so a
 * phone that wakes up late never flashes for something that has passed.
 */
export function planStrike(msg: Pick<MidnightMsg, 'at' | 'durationMs'>, localNow: number, offset: number): StrikePlan | null {
  if (![msg.at, msg.durationMs, localNow, offset].every(Number.isFinite)) return null
  const serverNow = localNow + offset
  const untilStart = msg.at - serverNow
  if (untilStart > MIDNIGHT_MAX_AHEAD_MS) return null
  const untilEnd = msg.at + msg.durationMs - serverNow
  if (untilEnd <= 0) return null
  return { delayMs: Math.max(0, untilStart), holdMs: untilEnd - Math.max(0, untilStart) }
}

/**
 * How much of the cooldown is left (server-clock ms) after a strike stamped `at`. The room started its cooldown when it
 * made the strike, `MIDNIGHT_LEAD_MS` before `at`, so the host button waits the same time the room will.
 */
export function strikeCooldownLeftMs(at: number | null, serverNow: number, cooldownMs: number, leadMs: number): number {
  if (at === null) return 0
  return Math.max(0, at - leadMs + cooldownMs - serverNow)
}
