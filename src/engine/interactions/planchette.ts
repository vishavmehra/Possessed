/**
 * Planchette motion - a pure spring + queue simulation (no DOM, no timers). CLAUDE.md §4.9.
 *
 * The component calls `tick(dtMs)` from requestAnimationFrame and renders the returned state. Because the
 * driver only ever follows the text (it never blocks it), typing is never delayed: if the user types faster
 * than the planchette can glide, old pending hops are dropped and the planchette flies through the
 * remaining letters instead of lagging behind.
 */
import { REST, type BoardPoint, type BoardTarget } from './ouija'

export interface PlanchetteConfig {
  /** Spring stiffness (1/s^2) in normalised board units. */
  stiffness: number
  /** Damping ratio: < 1 overshoots a little, which is what makes it feel hand-guided. */
  damping: number
  /** How long the lens rests on a letter before the next hop, ms. */
  dwellMs: number
  /** Pending hops kept beyond the current one; older ones are dropped. */
  maxBacklog: number
  /** Distance (board units) at which a hop counts as arrived. */
  arriveDist: number
  arriveSpeed: number
  maxTiltDeg: number
}

export const DEFAULT_PLANCHETTE_CONFIG: Readonly<PlanchetteConfig> = Object.freeze({
  stiffness: 240,
  damping: 0.74,
  dwellMs: 110,
  maxBacklog: 2,
  arriveDist: 0.012,
  arriveSpeed: 0.18,
  maxTiltDeg: 12,
})

export interface PlanchetteState {
  x: number
  y: number
  vx: number
  vy: number
  /** Degrees, from horizontal velocity: the planchette leans into its movement. */
  tilt: number
  /** Key the lens is resting on, null while gliding. */
  activeKey: string | null
  /** At rest on its final target with nothing queued. */
  settled: boolean
  /** Hops still waiting (excluding the one in flight). */
  backlog: number
}

export interface Planchette {
  enqueue(targets: readonly BoardTarget[]): void
  /** Advance the simulation by dtMs (capped at 50 ms). Returns a fresh snapshot. */
  tick(dtMs: number): PlanchetteState
  /** Reduced motion: teleport. Clears the queue. */
  jumpTo(target: BoardTarget): PlanchetteState
  snapshot(): PlanchetteState
}

const SUBSTEP = 1 / 120
const FLY_DIST = 0.06 // while backlogged, "arrived" is much looser so the planchette sweeps through letters

export function createPlanchette(start: BoardPoint = REST, partial: Partial<PlanchetteConfig> = {}): Planchette {
  const cfg: PlanchetteConfig = { ...DEFAULT_PLANCHETTE_CONFIG, ...partial }
  let x = start.x
  let y = start.y
  let vx = 0
  let vy = 0
  let current: BoardTarget | null = null
  let last: BoardTarget | null = null
  let activeKey: string | null = null
  let dwell = 0
  const queue: BoardTarget[] = []

  const next = () => {
    const n = queue.shift() ?? null
    if (n && last && n.key === last.key) vy -= 0.35 // same letter twice: a little tap so "ll" is visible
    current = n
    dwell = 0
    if (n) activeKey = null // gliding; when the queue just ran dry the lens keeps pointing at its last letter
  }

  function snapshot(): PlanchetteState {
    const anchor = current ?? last
    const near = anchor ? Math.hypot(x - anchor.x, y - anchor.y) < cfg.arriveDist : true
    const slow = Math.hypot(vx, vy) < 0.02
    return {
      x,
      y,
      vx,
      vy,
      tilt: Math.max(-cfg.maxTiltDeg, Math.min(cfg.maxTiltDeg, vx * 8)),
      activeKey,
      settled: current === null && queue.length === 0 && near && slow,
      backlog: queue.length,
    }
  }

  return {
    enqueue(targets) {
      if (targets.length === 0) return
      queue.push(...targets)
      if (current === null) next()
      // typing outran the glide: drop the OLDEST pending hops, always keep the latest letter
      if (queue.length > cfg.maxBacklog) queue.splice(0, queue.length - cfg.maxBacklog)
    },

    tick(dtMs) {
      const dt = Math.max(0, Math.min(Number.isFinite(dtMs) ? dtMs : 0, 50)) / 1000
      let remaining = dt
      while (remaining > 1e-9) {
        const h = Math.min(SUBSTEP, remaining)
        remaining -= h
        const anchor = current ?? last
        if (anchor) {
          const fly = queue.length > 0
          const k = cfg.stiffness * (fly ? 1.8 : 1)
          const c = 2 * Math.sqrt(k) * cfg.damping
          // semi-implicit Euler: stable for these stiffnesses at 120 Hz
          vx += (-k * (x - anchor.x) - c * vx) * h
          vy += (-k * (y - anchor.y) - c * vy) * h
          x += vx * h
          y += vy * h
          if (current) {
            const dist = Math.hypot(x - current.x, y - current.y)
            const speed = Math.hypot(vx, vy)
            const arrived = fly ? dist < FLY_DIST : dist < cfg.arriveDist && speed < cfg.arriveSpeed
            if (arrived) {
              if (!fly) activeKey = current.key
              dwell += h * 1000
              if (fly || dwell >= cfg.dwellMs) {
                last = current
                next()
              }
            }
          }
        }
      }
      return snapshot()
    },

    jumpTo(target) {
      x = target.x
      y = target.y
      vx = 0
      vy = 0
      queue.length = 0
      current = null
      last = target
      activeKey = target.key
      dwell = 0
      return snapshot()
    },

    snapshot,
  }
}
