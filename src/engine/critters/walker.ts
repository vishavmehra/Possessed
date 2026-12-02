/**
 * Generic N-legged walker: a body with velocity, heading, bob and lean, carried by legs that plan their
 * own steps. Gait = two alternating groups: a group may lift only while every leg of the other group is
 * planted, so the critter is always standing on a full tripod/tetrapod. Planted feet never slide; the
 * body moves over them and the IK (ik.ts) bends the legs to keep contact. Pure data, no DOM, no clock.
 */
import type { LegSpec, SpeciesConfig } from './species'
import { solveTwoBone, twoBone, type TwoBone } from './ik'

export interface Leg {
  spec: LegSpec
  /** body-frame geometry in px (species units × unit × scale) */
  hipX: number
  hipY: number
  homeX: number
  homeY: number
  upper: number
  lower: number
  bend: number
  group: 0 | 1
  /** world foot position: the planted point, or the moving point while swinging */
  fx: number
  fy: number
  /** foot height above the page in px (shadows) */
  lift: number
  planted: boolean
  swinging: boolean
  /** reared up in the threat display (neither planted nor swinging) */
  raised: boolean
  /** swing progress 0..1, duration (s), start point */
  t: number
  dur: number
  sx: number
  sy: number
  /** world hip */
  hx: number
  hy: number
  /** IK solution in the leg's vertical plane: s along the ground towards the foot, z = height above the page */
  ik: TwoBone
  /** projected knee (with its height) and end effector, world px */
  kx: number
  ky: number
  kz: number
  ex: number
  ey: number
}

export interface Body {
  x: number
  y: number
  vx: number
  vy: number
  /** smoothed acceleration (px/s²), drives lean */
  ax: number
  ay: number
  heading: number
  /** angular velocity (rad/s) */
  turn: number
  /** height above the page, 1 = standing */
  z: number
  zv: number
  /** abdomen yaw lag (rad) */
  sway: number
  swayV: number
  /** body offset from inertia (px) */
  leanX: number
  leanY: number
}

export interface Walker {
  species: SpeciesConfig
  scale: number
  /** px per body unit */
  u: number
  body: Body
  legs: Leg[]
  /** hanging off the page (rappel): legs tucked, nothing planted */
  airborne: boolean
  /** legs unfurling after a landing; gait alternation is suspended until all feet are down */
  landing: boolean
  /** target standing height (1 = normal, <1 = crouch) and stance width (1 = normal) */
  zBase: number
  stance: number
  /** threat display: current 0..1 and requested (display legs rear up, the rest keep walking) */
  raise: number
  raiseTarget: number
}

/** What the brain asks of the body this step. Reused object: no allocation per step. */
export interface Drive {
  hasGoal: boolean
  gx: number
  gy: number
  /** px/s */
  speed: number
  /** angle to face when not travelling (NaN = keep heading) */
  face: number
  /** px: begin slowing within this distance of the goal */
  arrive: number
}

export const drive = (): Drive => ({ hasGoal: false, gx: 0, gy: 0, speed: 0, face: Number.NaN, arrive: 1 })

export function createWalker(species: SpeciesConfig, scale: number, x: number, y: number, heading: number): Walker {
  const w: Walker = {
    species,
    scale,
    u: species.unit * scale,
    body: { x, y, vx: 0, vy: 0, ax: 0, ay: 0, heading, turn: 0, z: 1, zv: 0, sway: 0, swayV: 0, leanX: 0, leanY: 0 },
    legs: species.legs.map((spec) => ({
      spec,
      hipX: 0,
      hipY: 0,
      homeX: 0,
      homeY: 0,
      upper: 0,
      lower: 0,
      bend: spec.bend,
      group: spec.group,
      fx: 0,
      fy: 0,
      lift: 0,
      planted: true,
      swinging: false,
      raised: false,
      t: 0,
      dur: 0,
      sx: 0,
      sy: 0,
      hx: 0,
      hy: 0,
      ik: twoBone(),
      kx: 0,
      ky: 0,
      kz: 0,
      ex: 0,
      ey: 0,
    })),
    airborne: false,
    landing: false,
    zBase: 1,
    stance: 1,
    raise: 0,
    raiseTarget: 0,
  }
  setWalkerScale(w, scale)
  plantAtHome(w)
  return w
}

export function setWalkerScale(w: Walker, scale: number) {
  w.scale = scale
  w.u = w.species.unit * scale
  for (const leg of w.legs) {
    leg.hipX = leg.spec.hip[0] * w.u
    leg.hipY = leg.spec.hip[1] * w.u
    leg.homeX = leg.spec.home[0] * w.u
    leg.homeY = leg.spec.home[1] * w.u
    leg.upper = leg.spec.upper * w.u
    leg.lower = leg.spec.lower * w.u
  }
  solveLegs(w)
}

/** Teleport every foot to its home (used at spawn and for the reduced-motion still). */
export function plantAtHome(w: Walker) {
  updateHips(w)
  for (const leg of w.legs) {
    homeOf(w, leg, H)
    leg.fx = H.x
    leg.fy = H.y
    leg.planted = true
    leg.swinging = false
    leg.raised = false
    leg.lift = 0
  }
  w.raise = 0
  solveLegs(w)
}

const H = { x: 0, y: 0 }

/** Leg home in world space, pulled towards the hip by `stance` (crouch). */
function homeOf(w: Walker, leg: Leg, out: { x: number; y: number }) {
  const b = w.body
  const c = Math.cos(b.heading)
  const s = Math.sin(b.heading)
  const lx = leg.hipX + (leg.homeX - leg.hipX) * w.stance
  const ly = leg.hipY + (leg.homeY - leg.hipY) * w.stance
  out.x = b.x + lx * c - ly * s
  out.y = b.y + lx * s + ly * c
}

function updateHips(w: Walker) {
  const b = w.body
  const c = Math.cos(b.heading)
  const s = Math.sin(b.heading)
  const ox = b.x + b.leanX
  const oy = b.y + b.leanY
  for (const leg of w.legs) {
    leg.hx = ox + leg.hipX * c - leg.hipY * s
    leg.hy = oy + leg.hipX * s + leg.hipY * c
  }
}

/** How far a raised knee bulges sideways (towards `bend`) in the top-down view, per px of knee height. */
const KNEE_BULGE = 0.32

/**
 * Legs are solved in the vertical plane through hip and foot (knee up, as real legs carry their spare
 * length), then projected top-down with a slight sideways bulge so they read as arched limbs.
 */
function solveLegs(w: Walker) {
  const hipZ = w.species.gait.bodyHeight * w.u * w.body.z
  for (const leg of w.legs) {
    let dx = leg.fx - leg.hx
    let dy = leg.fy - leg.hy
    const d = Math.hypot(dx, dy)
    if (d > 1e-9) {
      dx /= d
      dy /= d
    } else {
      dx = Math.cos(w.body.heading)
      dy = Math.sin(w.body.heading)
    }
    const ik = solveTwoBone(0, hipZ, d, leg.lift, leg.upper, leg.lower, 1, leg.ik)
    const lat = Math.max(0, ik.ky) * (w.species.gait.kneeBulge ?? KNEE_BULGE) * leg.bend
    leg.kx = leg.hx + dx * ik.kx - dy * lat
    leg.ky = leg.hy + dy * ik.kx + dx * lat
    leg.kz = ik.ky
    leg.ex = leg.hx + dx * ik.ex
    leg.ey = leg.hy + dy * ik.ex
  }
}

const wrapAngle = (a: number) => {
  a = (a + Math.PI) % (2 * Math.PI)
  return (a < 0 ? a + 2 * Math.PI : a) - Math.PI
}

/** Horizontal swing progress with anticipation: a small push-back before the arc, eased landing. */
export function swingAlong(u: number) {
  const A = 0.14
  if (u <= A) return -0.07 * Math.sin((Math.PI * u) / A)
  const q = (u - A) / (1 - A)
  return q < 0.5 ? 4 * q * q * q : 1 - (-2 * q + 2) ** 3 / 2
}
/** Swing height 0..1: lifts quickly, sets down slowly. */
export const swingLift = (u: number) => Math.sin(Math.PI * Math.min(1, Math.max(0, u)) ** 0.7)

/** Start every leg swinging towards its home (after a rappel). Staggered so the legs unfurl in a ripple. */
export function landWalker(w: Walker) {
  w.airborne = false
  w.landing = true
  w.raise = 0
  w.legs.forEach((leg, i) => {
    leg.planted = false
    leg.swinging = true
    leg.raised = false
    leg.t = 0
    leg.dur = 0.16 + (i % 4) * 0.035
    leg.sx = leg.fx
    leg.sy = leg.fy
  })
}

/**
 * Advance the walker one fixed step. `time` is simulation time (s), used only for deterministic twitches.
 * Returns the number of feet that planted this step (the world uses it for silk vibration).
 */
export function stepWalker(w: Walker, dt: number, d: Drive, time: number): number {
  const b = w.body
  const sp = w.species
  const u = w.u
  let planted = 0

  if (!w.airborne) {
    // ── steering: turn towards where we want to go, run mostly along the heading ──
    let want = 0
    let dirx = Math.cos(b.heading)
    let diry = Math.sin(b.heading)
    let desired = Number.isFinite(d.face) ? d.face : b.heading
    if (d.hasGoal) {
      const gx = d.gx - b.x
      const gy = d.gy - b.y
      const dist = Math.hypot(gx, gy)
      if (dist > u * 0.04) {
        dirx = gx / dist
        diry = gy / dist
        want = d.speed * Math.min(1, dist / Math.max(1e-6, d.arrive))
        if (want > u * 0.3) desired = Math.atan2(diry, dirx)
      }
    }
    const diff = wrapAngle(desired - b.heading)
    const targetTurn = Math.max(-sp.motion.turnRate, Math.min(sp.motion.turnRate, diff * 9))
    b.turn += (targetTurn - b.turn) * Math.min(1, dt * 22)
    b.heading = wrapAngle(b.heading + b.turn * dt)
    // a spider pivots before it sprints: speed is scaled by how well the body is aligned
    const align = Math.max(0, Math.cos(wrapAngle(Math.atan2(diry, dirx) - b.heading)))
    want *= 0.2 + 0.8 * align
    const tvx = dirx * want
    const tvy = diry * want
    const maxDv = sp.motion.accel * u * dt
    let dvx = tvx - b.vx
    let dvy = tvy - b.vy
    const dv = Math.hypot(dvx, dvy)
    if (dv > maxDv) {
      dvx *= maxDv / dv
      dvy *= maxDv / dv
    }
    b.vx += dvx
    b.vy += dvy
    b.x += b.vx * dt
    b.y += b.vy * dt
    // inertia lean: the body lags behind accelerations
    const k = 1 - Math.exp(-dt / 0.09)
    b.ax += (dvx / dt - b.ax) * k
    b.ay += (dvy / dt - b.ay) * k
    const amax = sp.motion.accel * u
    let lx = (-b.ax / amax) * 0.09 * u
    let ly = (-b.ay / amax) * 0.09 * u
    const ll = Math.hypot(lx, ly)
    const lmax = 0.07 * u
    if (ll > lmax) {
      lx *= lmax / ll
      ly *= lmax / ll
    }
    b.leanX = lx
    b.leanY = ly
  } else {
    b.vx = 0
    b.vy = 0
    b.leanX *= 0.9
    b.leanY *= 0.9
  }

  // ── abdomen lag + body bob (springs) ──
  b.swayV += (-b.turn * 0.1 - b.sway) * 70 * dt - b.swayV * 8 * dt
  b.sway += b.swayV * dt
  let swingingNow = 0
  for (const leg of w.legs) if (leg.swinging) swingingNow++
  const zTarget = w.zBase - 0.1 * (swingingNow / w.legs.length)
  b.zv += ((zTarget - b.z) * 170 - b.zv * 17) * dt
  b.z += b.zv * dt

  updateHips(w)

  const speed = Math.hypot(b.vx, b.vy)
  // pivoting counts as moving: legs must step briskly or they would cross while the body turns over them
  const spinK = Math.min(1, Math.abs(b.turn) / sp.motion.turnRate)
  const speedK = Math.min(1, Math.max(speed / (sp.motion.chaseSpeed * u), spinK))
  const reachK = 0.97

  if (w.airborne) {
    // legs drawn in under the body, twitching
    const c = Math.cos(b.heading)
    const s = Math.sin(b.heading)
    w.legs.forEach((leg, i) => {
      const tw = Math.sin(time * (9 + i * 1.7) + i * 2.1) * 0.05 * u
      const lx = leg.hipX + (leg.homeX - leg.hipX) * 0.42 + tw
      const ly = leg.hipY + (leg.homeY - leg.hipY) * 0.42 - tw * 0.5
      leg.fx = b.x + lx * c - ly * s
      leg.fy = b.y + lx * s + ly * c
      leg.planted = false
      leg.swinging = false
      leg.raised = false
      leg.lift = sp.gait.bodyHeight * u * b.z * 0.8
    })
    solveLegs(w)
    return 0
  }

  // ── swings in flight ──
  const dur = sp.gait.swingTime[1] + (sp.gait.swingTime[0] - sp.gait.swingTime[1]) * speedK
  for (const leg of w.legs) {
    if (!leg.swinging) continue
    leg.t = Math.min(1, leg.t + dt / leg.dur)
    homeOf(w, leg, H)
    // aim where home will be at touchdown, plus a lead so the foot lands ahead and stays planted longer
    const rem = leg.dur * (1 - leg.t)
    let tx = H.x + b.vx * rem
    let ty = H.y + b.vy * rem
    if (speed > 1e-3) {
      const lead = Math.min(speed * leg.dur * 0.6, sp.gait.stepThreshold * u * 0.55)
      tx += (b.vx / speed) * lead
      ty += (b.vy / speed) * lead
    }
    const p = swingAlong(leg.t)
    leg.fx = leg.sx + (tx - leg.sx) * p
    leg.fy = leg.sy + (ty - leg.sy) * p
    leg.lift = swingLift(leg.t) * sp.gait.stepHeight * u * (0.6 + 0.4 * speedK)
    if (leg.t >= 1) {
      leg.fx = tx
      leg.fy = ty
      leg.lift = 0
      leg.swinging = false
      leg.planted = true
      planted++
      b.zv -= 0.09
      b.swayV += (leg.group === 0 ? 1 : -1) * 0.25 * speedK
    }
  }
  if (w.landing && w.legs.every((l) => l.planted)) w.landing = false

  // ── threat display: the display legs rear up and paw the air; the others keep her standing ──
  w.raise += (w.raiseTarget - w.raise) * Math.min(1, dt * (w.raiseTarget > w.raise ? 7 : 5))
  if (w.raiseTarget > 0.5 && !w.landing) {
    for (const leg of w.legs) {
      if (!leg.spec.display || !leg.planted) continue
      leg.planted = false
      leg.raised = true
      leg.sx = leg.fx
      leg.sy = leg.fy
    }
  }
  {
    const c = Math.cos(b.heading)
    const s = Math.sin(b.heading)
    const e = w.raise * w.raise * (3 - 2 * w.raise)
    for (const leg of w.legs) {
      if (!leg.raised) continue
      const paw = Math.sin(time * 6.5 + leg.hipY) * 0.05 * u
      const lx = leg.hipX + (leg.homeX - leg.hipX) * 0.8 + 0.14 * u + paw
      const ly = leg.hipY + (leg.homeY - leg.hipY) * 0.42
      leg.fx = leg.sx + (b.x + lx * c - ly * s - leg.sx) * e
      leg.fy = leg.sy + (b.y + lx * s + ly * c - leg.sy) * e
      leg.lift = e * sp.gait.kneeHeight * u * 1.7
    }
  }

  // ── step planning ──
  if (!w.landing) {
    const thr = sp.gait.stepThreshold * u * (speed < 0.25 * u ? 0.55 : 1) * (1 - 0.35 * spinK)
    const busy = [false, false]
    const need = [0, 0]
    for (const leg of w.legs) {
      if (leg.swinging) busy[leg.group] = true
      else if (!leg.raised) {
        homeOf(w, leg, H)
        const off = Math.hypot(leg.fx - H.x, leg.fy - H.y) / thr
        const reach = Math.hypot(leg.fx - leg.hx, leg.fy - leg.hy, sp.gait.bodyHeight * u * b.z) / ((leg.upper + leg.lower) * reachK)
        need[leg.group] = Math.max(need[leg.group], off, reach)
      }
    }
    // lowered display legs step back down, one gait group at a time
    if (w.raiseTarget < 0.5 && w.raise < 0.06) {
      for (const leg of w.legs) {
        if (!leg.raised || busy[1 - leg.group]) continue
        leg.raised = false
        leg.swinging = true
        leg.t = 0
        leg.dur = dur
        leg.sx = leg.fx
        leg.sy = leg.fy
        busy[leg.group] = true
      }
    }
    const first = need[0] >= need[1] ? 0 : 1
    for (const g of [first, 1 - first]) {
      if (busy[1 - g] || need[g] < 1) continue
      for (const leg of w.legs) {
        if (leg.group !== g || leg.swinging || leg.raised) continue
        homeOf(w, leg, H)
        if (Math.hypot(leg.fx - H.x, leg.fy - H.y) < thr * 0.3) continue
        leg.swinging = true
        leg.planted = false
        leg.t = 0
        leg.dur = dur
        leg.sx = leg.fx
        leg.sy = leg.fy
      }
      busy[g] = true
    }
  }

  solveLegs(w)
  return planted
}
