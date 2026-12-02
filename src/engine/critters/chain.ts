/**
 * A segmented crawler (the centipede). The head steers; every plate follows the one in front at exactly one
 * `spacing` (follow-the-leader on a rope), so the body slithers around turns. A leg pair per trunk plate plans
 * its own steps: a gait phase advances with distance travelled and each leg lifts when the wave reaches it
 * (`wave` cycles of lag per plate, the two sides half a cycle apart), so the legs ripple from tail to head.
 * Planted feet never slide; a leg left behind its reach steps early. Pure data, no DOM, no clock.
 */
import type { ChainSpec } from './species'
import { solveTwoBone, twoBone, type TwoBone } from './ik'
import { swingAlong, swingLift, type Drive } from './walker'

export interface ChainLeg {
  seg: number
  side: 1 | -1
  fx: number
  fy: number
  lift: number
  planted: boolean
  t: number
  dur: number
  sx: number
  sy: number
  /** gait phase seen last step (a wrap 1 → 0 starts the swing) */
  phase: number
  hx: number
  hy: number
  ik: TwoBone
  kx: number
  ky: number
  kz: number
  ex: number
  ey: number
}

export interface Chain {
  spec: ChainSpec
  scale: number
  u: number
  /** plate spacing, leg bones and hip height in px */
  gap: number
  upper: number
  lower: number
  hipZ: number
  /** plate centres and headings (towards the plate in front), head first */
  x: Float64Array
  y: Float64Array
  a: Float64Array
  heading: number
  turn: number
  /** px/s along the heading */
  speed: number
  /** gait phase in cycles */
  cycle: number
  legs: ChainLeg[]
  settleT: number
}

const wrap = (a: number) => {
  a = (a + Math.PI) % (2 * Math.PI)
  return (a < 0 ? a + 2 * Math.PI : a) - Math.PI
}
const frac = (v: number) => v - Math.floor(v)

export function createChain(spec: ChainSpec, scale: number, x: number, y: number, heading: number): Chain {
  const n = spec.segments
  const c: Chain = {
    spec,
    scale,
    u: 0,
    gap: 0,
    upper: 0,
    lower: 0,
    hipZ: 0,
    x: new Float64Array(n),
    y: new Float64Array(n),
    a: new Float64Array(n).fill(heading),
    heading,
    turn: 0,
    speed: 0,
    cycle: 0,
    legs: [],
    settleT: 0,
  }
  // walking legs on the trunk plates (the head carries the fangs, the last plate the long trailing legs)
  for (let i = 1; i < n - 1; i++) {
    for (const side of [1, -1] as const) {
      c.legs.push({ seg: i, side, fx: 0, fy: 0, lift: 0, planted: true, t: 0, dur: 0, sx: 0, sy: 0, phase: 0, hx: 0, hy: 0, ik: twoBone(), kx: 0, ky: 0, kz: 0, ex: 0, ey: 0 })
    }
  }
  setChainScale(c, scale)
  placeChain(c, x, y, heading)
  return c
}

export function setChainScale(c: Chain, scale: number) {
  const s = c.spec
  c.scale = scale
  c.u = s.unit * scale
  c.gap = s.spacing * c.u
  c.upper = s.leg.upper * c.u
  c.lower = s.leg.lower * c.u
  c.hipZ = s.gait.bodyHeight * c.u
}

/** Lay the body out straight behind (x, y) and plant every foot at home. */
export function placeChain(c: Chain, x: number, y: number, heading: number) {
  c.heading = heading
  c.turn = 0
  c.speed = 0
  for (let i = 0; i < c.x.length; i++) {
    c.x[i] = x - Math.cos(heading) * c.gap * i
    c.y[i] = y - Math.sin(heading) * c.gap * i
    c.a[i] = heading
  }
  for (const leg of c.legs) {
    home(c, leg, H)
    leg.fx = H.x
    leg.fy = H.y
    leg.planted = true
    leg.lift = 0
    leg.phase = legPhase(c, leg)
  }
  solve(c)
}

const H = { x: 0, y: 0 }

function home(c: Chain, leg: ChainLeg, out: { x: number; y: number }) {
  const a = c.a[leg.seg]
  const ca = Math.cos(a)
  const sa = Math.sin(a)
  const L = c.spec.leg
  out.x = c.x[leg.seg] + ca * L.ahead * c.u - sa * leg.side * L.out * c.u
  out.y = c.y[leg.seg] + sa * L.ahead * c.u + ca * leg.side * L.out * c.u
}

function hips(c: Chain) {
  const L = c.spec.leg
  for (const leg of c.legs) {
    const a = c.a[leg.seg]
    leg.hx = c.x[leg.seg] - Math.sin(a) * leg.side * L.hip * c.u
    leg.hy = c.y[leg.seg] + Math.cos(a) * leg.side * L.hip * c.u
  }
}

const legPhase = (c: Chain, leg: ChainLeg) => frac(c.cycle - leg.seg * c.spec.gait.wave + (leg.side > 0 ? 0 : 0.5))

/** Legs are solved in their vertical plane (knee up) and the knee bulges back a little in the top view. */
function solve(c: Chain) {
  hips(c)
  for (const leg of c.legs) {
    let dx = leg.fx - leg.hx
    let dy = leg.fy - leg.hy
    const d = Math.hypot(dx, dy)
    if (d > 1e-9) {
      dx /= d
      dy /= d
    } else {
      dx = -Math.sin(c.a[leg.seg]) * leg.side
      dy = Math.cos(c.a[leg.seg]) * leg.side
    }
    const ik = solveTwoBone(0, c.hipZ, d, leg.lift, c.upper, c.lower, 1, leg.ik)
    const lat = Math.max(0, ik.ky) * 0.9 * leg.side
    leg.kx = leg.hx + dx * ik.kx - dy * lat
    leg.ky = leg.hy + dy * ik.kx + dx * lat
    leg.kz = ik.ky
    leg.ex = leg.hx + dx * ik.ex
    leg.ey = leg.hy + dy * ik.ex
  }
}

function startSwing(leg: ChainLeg, dur: number) {
  leg.planted = false
  leg.t = 0
  leg.dur = dur
  leg.sx = leg.fx
  leg.sy = leg.fy
}

/** One fixed step. `d` uses hasGoal / gx / gy / speed / arrive (face is ignored: a centipede turns by walking). */
export function stepChain(c: Chain, dt: number, d: Drive, time: number) {
  const s = c.spec
  const u = c.u
  const m = s.motion
  // ── steering (with a slow meander, so it never moves like a train) ──
  let want = 0
  let diff = 0
  if (d.hasGoal) {
    const gx = d.gx - c.x[0]
    const gy = d.gy - c.y[0]
    const dist = Math.hypot(gx, gy)
    if (dist > 0.05 * u) {
      diff = wrap(Math.atan2(gy, gx) - c.heading)
      want = d.speed * Math.min(1, dist / Math.max(1e-6, d.arrive)) * (0.3 + 0.7 * Math.max(0, Math.cos(diff)))
    }
  }
  const speedK = Math.min(1, c.speed / (m.fastSpeed * u))
  const meander = 0.55 * Math.sin(time * 1.7 + Math.sin(time * 0.53) * 2) * Math.min(1, c.speed / (m.speed * u))
  const target = Math.max(-m.turnRate, Math.min(m.turnRate, diff * 3.5 + meander))
  c.turn += (target - c.turn) * Math.min(1, dt * 9)
  c.heading = wrap(c.heading + c.turn * dt)
  const dv = want - c.speed
  const maxDv = m.accel * u * dt
  c.speed += Math.max(-maxDv, Math.min(maxDv, dv))
  c.x[0] += Math.cos(c.heading) * c.speed * dt
  c.y[0] += Math.sin(c.heading) * c.speed * dt
  c.a[0] = c.heading
  // ── follow the leader: every plate exactly one gap behind the one in front ──
  for (let i = 1; i < c.x.length; i++) {
    let dx = c.x[i] - c.x[i - 1]
    let dy = c.y[i] - c.y[i - 1]
    const l = Math.hypot(dx, dy)
    if (l < 1e-9) {
      dx = -Math.cos(c.a[i - 1])
      dy = -Math.sin(c.a[i - 1])
    } else {
      dx /= l
      dy /= l
    }
    c.x[i] = c.x[i - 1] + dx * c.gap
    c.y[i] = c.y[i - 1] + dy * c.gap
    c.a[i] = Math.atan2(-dy, -dx)
  }
  hips(c)
  // ── legs ──
  c.cycle += (c.speed * dt) / (s.gait.stride * u)
  const reach = (c.upper + c.lower) * 0.93
  const stride = s.gait.stride * u
  const dur = Math.min(0.2, Math.max(0.045, (s.gait.duty * stride) / Math.max(c.speed, 0.3 * u)))
  const vx = Math.cos(c.heading) * c.speed
  const vy = Math.sin(c.heading) * c.speed
  const stopped = c.speed < 0.08 * u
  c.settleT += dt
  let lagger: ChainLeg | null = null
  let lagD = 0.3 * stride
  for (const leg of c.legs) {
    const ph = legPhase(c, leg)
    const wrapped = ph < leg.phase - 0.5
    leg.phase = ph
    if (leg.planted) {
      const far = Math.hypot(leg.fx - leg.hx, leg.fy - leg.hy, c.hipZ) > reach
      home(c, leg, H)
      const off = Math.hypot(leg.fx - H.x, leg.fy - H.y)
      if (far || (wrapped && off > 0.12 * stride)) startSwing(leg, far ? 0.05 : dur)
      else if (stopped && off > lagD) {
        lagD = off
        lagger = leg
      }
      continue
    }
    leg.t = Math.min(1, leg.t + dt / leg.dur)
    home(c, leg, H)
    const rem = leg.dur * (1 - leg.t)
    const lead = Math.min(c.speed * leg.dur * 0.5, 0.3 * stride)
    const sp = Math.max(1e-6, c.speed)
    const tx = H.x + vx * rem + (vx / sp) * lead
    const ty = H.y + vy * rem + (vy / sp) * lead
    const p = swingAlong(leg.t)
    leg.fx = leg.sx + (tx - leg.sx) * p
    leg.fy = leg.sy + (ty - leg.sy) * p
    leg.lift = swingLift(leg.t) * s.gait.stepHeight * u * (0.6 + 0.4 * speedK)
    if (leg.t >= 1) {
      leg.fx = tx
      leg.fy = ty
      leg.lift = 0
      leg.planted = true
    }
  }
  // standing still: stragglers tidy up one at a time
  if (lagger && c.settleT > 0.035) {
    c.settleT = 0
    startSwing(lagger, 0.09)
  }
  solve(c)
}
