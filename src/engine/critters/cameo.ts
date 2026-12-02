/**
 * Cameo critters: a cockroach, a centipede and a gecko that visit the page now and then while the spider stays
 * the star. One cameo at a time (the scheduler), each with its own locomotion and manners:
 * - roach: scurries in bursts (dash, freeze, antennae twitching), flees a fast cursor, slips under page elements;
 * - centipede: crawls along an element edge (or a band of the screen) from one side of the window to the other;
 * - gecko: walks in from a side, stops with a head tilt and a tongue flick, and leaves; a fast cursor makes it dart.
 * Routes keep off the keep-out boxes (`avoid`: the primary CTA, copy, the product). Fixed 240 Hz steps, seeded rng.
 * In the lab (`roam`) they never leave: routes are re-planned forever inside the stage.
 */
import { mulberry32, range, type Rng } from '@/engine/particles/rng'
import { CENTIPEDE, GECKO, ROACH } from './species'
import type { Rect } from './silk'
import { createWalker, drive, setWalkerScale, stepWalker, type Drive, type Walker } from './walker'
import { createChain, setChainScale, stepChain, type Chain } from './chain'
import { clearance, overlaps } from './view'

export type CameoKind = 'roach' | 'centipede' | 'gecko'
export const CAMEO_KINDS: readonly CameoKind[] = ['roach', 'centipede', 'gecko']

export const CAMEO_STEP = 1 / 240

/** What a cameo can see: the visible part of the page, the page elements, and the pointer (page coordinates). */
export interface Stage {
  ox: number
  oy: number
  width: number
  height: number
  /** anchor elements: hiding places and edges to crawl along */
  anchors: readonly Rect[]
  /** keep-out boxes: never crossed on purpose, never settled on */
  avoid: readonly Rect[]
  pointer: { x: number; y: number; has: boolean; poke: boolean }
}

export type CameoMode = 'enter' | 'roam' | 'pause' | 'flee' | 'hide' | 'leave' | 'gone'

export interface Cameo {
  kind: CameoKind
  rng: Rng
  time: number
  acc: number
  scale: number
  /** px per body unit */
  u: number
  mode: CameoMode
  modeT: number
  /** seconds alive */
  life: number
  /** lab: never leaves, re-plans forever */
  roam: boolean
  speed: number
  route: { x: number; y: number }[]
  /** where it leaves the window */
  exit: { x: number; y: number }
  /** the element it is under (drawn clipped to the outside of it), or null */
  clip: Rect | null
  /** the element it is going under */
  hideIn: Rect | null
  walker: Walker | null
  chain: Chain | null
  drive: Drive
  burst: { moving: boolean; t: number }
  /** pointer tracking (velocity is per cameo, so a scroll never reads as a flick) */
  pv: { px: number; py: number; vx: number; vy: number; has: boolean }
  /** gecko: tail rope, spine bend, head yaw, tongue */
  tailX: Float64Array
  tailY: Float64Array
  bend: number
  /** gecko: 0..1 how hard it is moving (drives the drawn tail sway) */
  sway: number
  headYaw: number
  headYawT: number
  tongue: number
  /** a startle has been handled */
  scared: boolean
}

const unitOf = (kind: CameoKind) => (kind === 'roach' ? ROACH.unit : kind === 'gecko' ? GECKO.unit : CENTIPEDE.unit)

// ───────────── planning ─────────────

const inView = (s: Stage, r: Rect) => overlaps(r, s.ox, s.oy, s.width, s.height)

/** Does the segment A→B cross a keep-out box (inflated by pad)? Slab test, no allocation. */
function crossesAvoid(s: Stage, ax: number, ay: number, bx: number, by: number, pad: number) {
  const dx = bx - ax
  const dy = by - ay
  for (const r of s.avoid) {
    let t0 = 0
    let t1 = 1
    const slab = (p: number, q: number) => {
      if (p === 0) return q >= 0
      const t = q / p
      if (p < 0) t0 = Math.max(t0, t)
      else t1 = Math.min(t1, t)
      return t0 <= t1
    }
    if (slab(-dx, ax - (r.x - pad)) && slab(dx, r.x + r.w + pad - ax) && slab(-dy, ay - (r.y - pad)) && slab(dy, r.y + r.h + pad - ay)) return true
  }
  return false
}

/** A clear spot of the view reachable from (fx, fy) without crossing a keep-out box (best of a few tries). */
function clearSpot(c: Cameo, s: Stage, fx: number, fy: number) {
  const u = c.u
  const mx = Math.min(1.4 * u, s.width / 3)
  const my = Math.min(1.4 * u, s.height / 3)
  let best = { x: s.ox + s.width / 2, y: s.oy + s.height / 2 }
  let bestScore = Number.NEGATIVE_INFINITY
  for (let k = 0; k < 14; k++) {
    const x = s.ox + range(c.rng, mx, s.width - mx)
    const y = s.oy + range(c.rng, my, s.height - my)
    const clear = Math.min(clearance(x, y, [s.avoid, s.anchors], [0.4 * u, 0.2 * u]), 3 * u)
    const dist = Math.hypot(x - fx, y - fy)
    // somewhere clear, a decent walk away, and not through the CTA
    const score = clear + Math.min(dist, 5 * u) * 0.4 - (crossesAvoid(s, fx, fy, x, y, 0.3 * u) ? 6 * u : 0)
    if (score > bestScore) {
      bestScore = score
      best = { x, y }
    }
  }
  return best
}

/** An element big enough to hide under, in view (roach). */
function hidingPlace(c: Cameo, s: Stage, nearX: number, nearY: number): Rect | null {
  let best: Rect | null = null
  let bestD = Number.POSITIVE_INFINITY
  for (const r of s.anchors) {
    if (Math.min(r.w, r.h) < 1.05 * c.u || !inView(s, r)) continue
    const d = Math.hypot(r.x + r.w / 2 - nearX, r.y + r.h / 2 - nearY) * (0.7 + 0.6 * c.rng())
    if (d < bestD) {
      bestD = d
      best = r
    }
  }
  return best
}

/** A point just outside the side of the view, at height y. */
const sidePoint = (s: Stage, left: boolean, y: number, u: number) => ({ x: left ? s.ox - 1.6 * u : s.ox + s.width + 1.6 * u, y })

/** Off-stage when its body (plus legs) has left the view. */
function offStage(c: Cameo, s: Stage, x: number, y: number) {
  const m = 1.3 * c.u
  return x < s.ox - m || x > s.ox + s.width + m || y < s.oy - m || y > s.oy + s.height + m
}

function headPos(c: Cameo) {
  if (c.chain) return { x: c.chain.x[0], y: c.chain.y[0] }
  const b = c.walker!.body
  return { x: b.x, y: b.y }
}

function clearY(c: Cameo, s: Stage) {
  let best = s.oy + s.height / 2
  let bestC = Number.NEGATIVE_INFINITY
  for (let k = 0; k < 8; k++) {
    const y = s.oy + range(c.rng, 0.2, 0.8) * s.height
    const cl = Math.min(clearance(s.ox + 1.2 * c.u, y, [s.avoid], [0]), clearance(s.ox + s.width - 1.2 * c.u, y, [s.avoid], [0]))
    if (cl > bestC) {
      bestC = cl
      best = y
    }
  }
  return best
}

/** The centipede's line: along the top or bottom edge of a wide element in view, else a quiet band of the screen. */
function edgeLine(c: Cameo, s: Stage) {
  const u = c.u
  const lines: number[] = []
  for (const r of [...s.anchors, ...s.avoid]) {
    if (r.w < 0.3 * s.width || !inView(s, r)) continue
    for (const y of [r.y - 0.4 * u, r.y + r.h + 0.4 * u]) if (y > s.oy + 1.2 * u && y < s.oy + s.height - 1.2 * u) lines.push(y)
  }
  return lines.length ? lines[Math.floor(c.rng() * lines.length)] : s.oy + range(c.rng, 0.3, 0.8) * s.height
}

function planRoute(c: Cameo, s: Stage) {
  const u = c.u
  const at = headPos(c)
  c.route = []
  if (c.kind === 'centipede') {
    if (c.roam) {
      // lab: patrol the stage inset, one side after another
      const i = s.ox + 1.2 * u
      const j = s.oy + 1.2 * u
      const W = s.width - 2.4 * u
      const Hh = s.height - 2.4 * u
      const corners = [
        { x: i, y: j },
        { x: i + W, y: j },
        { x: i + W, y: j + Hh },
        { x: i, y: j + Hh },
      ]
      const k = Math.floor(c.rng() * 4)
      for (let n = 0; n < 4; n++) c.route.push(corners[(k + n) % 4])
      return
    }
    // walk the line it entered on to the far side, with a little drift
    const y = at.y
    const dir = c.exit.x > at.x ? 1 : -1
    for (let x = at.x + dir * 3 * u; dir > 0 ? x < s.ox + s.width : x > s.ox; x += dir * 3 * u) c.route.push({ x, y: y + range(c.rng, -0.15, 0.15) * u })
    return
  }
  const stops = c.kind === 'gecko' ? 2 : 3
  let from = at
  for (let k = 0; k < stops; k++) {
    const p = clearSpot(c, s, from.x, from.y)
    c.route.push(p)
    from = p
  }
}

// ───────────── spawning ─────────────

export function createCameo(kind: CameoKind, s: Stage, o: { seed: number; scale: number; roam?: boolean }): Cameo {
  const rng = mulberry32(o.seed)
  const u = unitOf(kind) * o.scale
  const c: Cameo = {
    kind,
    rng,
    time: 0,
    acc: 0,
    scale: o.scale,
    u,
    mode: 'enter',
    modeT: 0,
    life: 0,
    roam: o.roam ?? false,
    speed: 1,
    route: [],
    exit: { x: 0, y: 0 },
    clip: null,
    hideIn: null,
    walker: null,
    chain: null,
    drive: drive(),
    burst: { moving: true, t: 0.5 },
    pv: { px: 0, py: 0, vx: 0, vy: 0, has: false },
    tailX: new Float64Array(12),
    tailY: new Float64Array(12),
    bend: 0,
    sway: 0,
    headYaw: 0,
    headYawT: 0,
    tongue: 0,
    scared: false,
  }
  const left = rng() < 0.5
  if (c.roam) {
    // lab: start somewhere on the stage
    const p = { x: s.ox + range(rng, 0.2, 0.8) * s.width, y: s.oy + range(rng, 0.2, 0.8) * s.height }
    spawnBody(c, p.x, p.y, range(rng, -Math.PI, Math.PI))
    c.mode = 'roam'
    planRoute(c, s)
    return c
  }
  if (kind === 'roach') {
    // out from under a page element when there is one big enough, else in from a side
    const r = hidingPlace(c, s, s.ox + s.width / 2, s.oy + s.height / 2)
    if (r) {
      const out = clearSpot(c, s, r.x + r.w / 2, r.y + r.h / 2)
      const sx = Math.max(r.x + 0.6 * u, Math.min(r.x + r.w - 0.6 * u, out.x))
      const sy = Math.max(r.y + 0.6 * u, Math.min(r.y + r.h - 0.6 * u, out.y))
      spawnBody(c, sx, sy, Math.atan2(out.y - sy, out.x - sx))
      c.clip = r
      c.route = [out, clearSpot(c, s, out.x, out.y)]
      c.route.push(clearSpot(c, s, c.route[1].x, c.route[1].y))
      c.exit = sidePoint(s, !left, out.y, u)
      return c
    }
  }
  const y = kind === 'centipede' ? edgeLine(c, s) : clearY(c, s)
  const start = sidePoint(s, left, y, u)
  c.exit = sidePoint(s, !left, kind === 'centipede' ? y : clearY(c, s), u)
  spawnBody(c, start.x, start.y, left ? 0 : Math.PI)
  planRoute(c, s)
  return c
}

function spawnBody(c: Cameo, x: number, y: number, heading: number) {
  if (c.kind === 'centipede') c.chain = createChain(CENTIPEDE, c.scale, x, y, heading)
  else {
    c.walker = createWalker(c.kind === 'roach' ? ROACH : GECKO, c.scale, x, y, heading)
    const b = c.walker.body
    for (let i = 0; i < c.tailX.length; i++) {
      c.tailX[i] = b.x - Math.cos(heading) * (0.42 + i * 0.1) * c.u
      c.tailY[i] = b.y - Math.sin(heading) * (0.42 + i * 0.1) * c.u
    }
  }
}

export function setCameoScale(c: Cameo, scale: number) {
  if (Math.abs(scale - c.scale) < 1e-3) return
  c.scale = scale
  c.u = unitOf(c.kind) * scale
  if (c.walker) setWalkerScale(c.walker, scale)
  if (c.chain) setChainScale(c.chain, scale)
}

// ───────────── simulation ─────────────

export function advanceCameo(c: Cameo, s: Stage, frameDt: number) {
  c.acc += Math.min(Math.max(0, frameDt), 0.1)
  let n = 0
  while (c.acc >= CAMEO_STEP && n < 30 && c.mode !== 'gone') {
    stepCameo(c, s)
    c.acc -= CAMEO_STEP
    n++
  }
  return n
}

const MAX_LIFE = 30

export function stepCameo(c: Cameo, s: Stage) {
  const dt = CAMEO_STEP
  c.time += dt
  c.life += dt
  c.modeT += dt
  const u = c.u
  const d = c.drive
  const motion = c.kind === 'centipede' ? null : (c.kind === 'roach' ? ROACH : GECKO).motion
  const cm = CENTIPEDE.motion
  const at = headPos(c)

  // pointer velocity
  const p = s.pointer
  const pv = c.pv
  if (p.has) {
    if (!pv.has) {
      pv.px = p.x
      pv.py = p.y
    }
    const k = 1 - Math.exp(-dt / 0.05)
    pv.vx += ((p.x - pv.px) / dt - pv.vx) * k
    pv.vy += ((p.y - pv.py) / dt - pv.vy) * k
    pv.px = p.x
    pv.py = p.y
  } else {
    pv.vx *= 0.9
    pv.vy *= 0.9
  }
  pv.has = p.has
  const pSpeed = Math.hypot(pv.vx, pv.vy)
  const pd = p.has ? Math.hypot(p.x - at.x, p.y - at.y) : Number.POSITIVE_INFINITY

  // ── startle: a fast cursor nearby, a poke, or (roach) the cursor simply coming close ──
  const flinchR = (motion?.flinchRadius ?? 4) * u
  const threat =
    p.has &&
    ((pSpeed > Math.max(900, (motion?.flinchSpeed ?? 14) * u) && pd < flinchR) || (p.poke && pd < flinchR * 0.8) || (c.kind === 'roach' && pd < 1.6 * u))
  if (threat && !c.scared && c.mode !== 'gone' && c.mode !== 'hide') {
    c.scared = true
    if (c.kind === 'roach') {
      const r = hidingPlace(c, s, at.x * 2 - p.x, at.y * 2 - p.y)
      if (r) {
        c.hideIn = r
        setMode(c, 'hide')
      } else {
        setMode(c, 'flee')
      }
    } else if (c.kind === 'gecko') setMode(c, 'flee')
    else c.speed = 1.9 // centipede: hurries on
  }
  if (!threat && c.scared && c.modeT > 1.5 && c.kind !== 'gecko') c.scared = false

  d.hasGoal = false
  d.face = Number.NaN
  d.speed = 0
  d.arrive = 0.8 * u
  let cruise = c.kind === 'centipede' ? cm.speed * u : motion!.wanderSpeed * u
  cruise *= c.speed

  switch (c.mode) {
    case 'enter':
    case 'roam': {
      // drop the clip once it is clear of the element it came out from under
      if (c.clip && clearance(at.x, at.y, [[c.clip]], [0]) > 1.1 * u) c.clip = null
      const next = c.route[0]
      if (!next) {
        if (c.roam) {
          if (c.kind === 'roach' && c.rng() < 0.5) {
            const r = hidingPlace(c, s, at.x, at.y)
            if (r) {
              c.hideIn = r
              setMode(c, 'hide')
              break
            }
          }
          planRoute(c, s)
          break
        }
        if (c.kind === 'roach') {
          const r = hidingPlace(c, s, at.x, at.y)
          if (r) {
            c.hideIn = r
            setMode(c, 'hide')
            break
          }
        }
        setMode(c, 'leave')
        break
      }
      d.hasGoal = true
      d.gx = next.x
      d.gy = next.y
      d.speed = cruise
      if (c.kind === 'roach') {
        // bursts: dash, freeze (antennae keep working), dash
        const bu = c.burst
        bu.t -= dt
        if (bu.t <= 0) {
          bu.moving = !bu.moving
          bu.t = bu.moving ? range(c.rng, 0.35, 0.9) : range(c.rng, 0.25, 1.1)
        }
        if (!bu.moving) d.hasGoal = false
        d.speed = cruise * 1.25
      }
      if (Math.hypot(next.x - at.x, next.y - at.y) < (c.kind === 'centipede' ? 0.9 : 0.45) * u) {
        c.route.shift()
        if (c.kind === 'gecko') setMode(c, 'pause')
      }
      break
    }
    case 'pause': {
      // gecko: stock still but for the head: tilts, looks, a tongue flick
      if (p.has && pd < 8 * u) d.face = Math.atan2(p.y - at.y, p.x - at.x)
      if (c.modeT > 2.4 + (c.route.length ? 0 : 0.6)) setMode(c, c.roam ? 'roam' : c.route.length ? 'enter' : 'leave')
      break
    }
    case 'flee': {
      // away from the pointer, out of the nearest side of the window (lab: to a far clear spot)
      if (c.modeT < dt * 1.5) {
        const left = p.has ? p.x > at.x : at.x < s.ox + s.width / 2
        c.exit = c.roam ? clearSpot(c, s, at.x, at.y) : sidePoint(s, left, Math.max(s.oy + u, Math.min(s.oy + s.height - u, at.y + range(c.rng, -2, 2) * u)), u)
      }
      d.hasGoal = true
      d.gx = c.exit.x
      d.gy = c.exit.y
      d.speed = (motion?.fleeSpeed ?? cm.fastSpeed) * u
      d.arrive = 0.3 * u
      if (c.roam && Math.hypot(c.exit.x - at.x, c.exit.y - at.y) < 0.6 * u) {
        c.scared = false
        planRoute(c, s)
        setMode(c, 'roam')
      }
      break
    }
    case 'hide': {
      const r = c.hideIn!
      c.clip = r
      // into the element: aim deep inside it, then it is gone (lab: waits, then comes back out)
      const cx = Math.max(r.x + 0.2 * r.w, Math.min(r.x + 0.8 * r.w, at.x + (r.x + r.w / 2 - at.x) * 2))
      const cy = r.y + r.h / 2
      d.hasGoal = true
      d.gx = cx
      d.gy = cy
      d.speed = (c.scared ? motion!.fleeSpeed : motion!.chaseSpeed) * u
      d.arrive = 0.3 * u
      const inside = at.x > r.x + 0.75 * u && at.x < r.x + r.w - 0.75 * u && at.y > r.y + 0.5 * u && at.y < r.y + r.h - 0.5 * u
      if (inside || Math.hypot(cx - at.x, cy - at.y) < 0.3 * u) {
        if (c.roam) {
          // lab: lurk, then come out again
          if (c.modeT > 1.6) {
            c.scared = false
            c.route = [clearSpot(c, s, at.x, at.y)]
            setMode(c, 'enter')
          } else d.hasGoal = false
        } else setMode(c, 'gone')
      }
      break
    }
    case 'leave': {
      d.hasGoal = true
      d.gx = c.exit.x
      d.gy = c.exit.y
      d.speed = cruise * (c.kind === 'roach' ? 1.3 : 1.1)
      d.arrive = 0.2 * u
      break
    }
    case 'gone':
      return
  }

  // ── body ──
  if (c.chain) stepChain(c.chain, dt, d, c.time)
  else stepWalker(c.walker!, dt, d, c.time)
  if (c.kind === 'gecko') stepGecko(c, dt)

  // ── done: out of the window on its way out, scrolled far away, or overstayed ──
  if (!c.roam) {
    const h = headPos(c)
    if ((c.mode === 'leave' || c.mode === 'flee') && offStage(c, s, h.x, h.y) && c.modeT > 0.3) setMode(c, 'gone')
    else if (h.y < s.oy - 3 * u || h.y > s.oy + s.height + 3 * u) setMode(c, 'gone')
    else if (c.life > MAX_LIFE && c.mode !== 'leave' && c.mode !== 'hide' && c.mode !== 'flee') setMode(c, 'leave')
  }
}

function setMode(c: Cameo, m: CameoMode) {
  c.mode = m
  c.modeT = 0
  if (m === 'pause') {
    c.headYawT = (c.rng() < 0.5 ? -1 : 1) * range(c.rng, 0.25, 0.5)
    c.tongue = 0
  }
}

/** Gecko extras: tail rope (trails the hips and sways), spine bend in time with the trot, head tilts, tongue. */
function stepGecko(c: Cameo, dt: number) {
  const wk = c.walker!
  const b = wk.body
  const u = c.u
  // spine: the trunk bends towards the side whose front leg is swinging (lateral undulation)
  let g = 0
  for (const leg of wk.legs) if (leg.swinging) g += leg.group === 0 ? 1 : -1
  const sp = Math.min(1, Math.hypot(b.vx, b.vy) / (GECKO.motion.chaseSpeed * u))
  const target = Math.sign(g) * (0.35 + 0.65 * sp)
  c.bend += (target - c.bend) * (1 - Math.exp(-dt / 0.09))
  // head: looks into turns while walking; in a pause it tilts one way, then the other
  if (c.mode === 'pause') {
    if (c.modeT > 0.9 && c.modeT - dt <= 0.9) c.headYawT = -c.headYawT * 0.8
    if (c.modeT > 1.7 && c.modeT - dt <= 1.7) c.headYawT = 0
    if (c.tongue <= 0 && c.rng() < dt * 0.9) c.tongue = 0.22
  } else c.headYawT = Math.max(-0.4, Math.min(0.4, b.turn * 0.09))
  c.tongue = Math.max(0, c.tongue - dt)
  c.headYaw += (c.headYawT - c.headYaw) * (1 - Math.exp(-dt / 0.12))
  // tail: a rope dragged from the hips (the sway is added when it is drawn, so it never winds up)
  const ca = Math.cos(b.heading + b.sway)
  const sa = Math.sin(b.heading + b.sway)
  const n = c.tailX.length
  const seg = 0.1 * u
  c.tailX[0] = b.x - ca * 0.42 * u
  c.tailY[0] = b.y - sa * 0.42 * u
  for (let i = 1; i < n; i++) {
    let dx = c.tailX[i] - c.tailX[i - 1]
    let dy = c.tailY[i] - c.tailY[i - 1]
    const l = Math.hypot(dx, dy)
    if (l < 1e-9) {
      dx = -ca
      dy = -sa
    } else {
      dx /= l
      dy /= l
    }
    // a little stiffness: each link leans back towards the line of the one before it
    if (i > 1) {
      let px = c.tailX[i - 1] - c.tailX[i - 2]
      let py = c.tailY[i - 1] - c.tailY[i - 2]
      const pl = Math.hypot(px, py) || 1
      px /= pl
      py /= pl
      dx = dx * 0.7 + px * 0.3
      dy = dy * 0.7 + py * 0.3
      const dl = Math.hypot(dx, dy) || 1
      dx /= dl
      dy /= dl
    } else {
      dx = dx * 0.6 - ca * 0.4
      dy = dy * 0.6 - sa * 0.4
      const dl = Math.hypot(dx, dy) || 1
      dx /= dl
      dy /= dl
    }
    c.tailX[i] = c.tailX[i - 1] + dx * seg
    c.tailY[i] = c.tailY[i - 1] + dy * seg
  }
  c.sway = sp
}

// ───────────── the scheduler: one cameo at a time ─────────────

export interface Scheduler {
  rng: Rng
  t: number
  next: number
  active: boolean
  last: CameoKind | null
  lastEnd: number
  spawned: number
}

/** Waits (seconds): first visit, then between visits. Midnight Mode is the reward for finding it: much more often. */
const WAIT = { first: 24, between: [45, 80] as const, midFirst: 6, midBetween: [11, 20] as const }

export function createScheduler(seed: number): Scheduler {
  return { rng: mulberry32(seed), t: 0, next: WAIT.first, active: false, last: null, lastEnd: 0, spawned: 0 }
}

/**
 * Advance the clock. Returns a species to bring on now, or null. Never while one is on stage (`active`), never
 * with reduced motion. `entered`: a lower story section just scrolled into view (a cameo may come sooner).
 */
export function tickScheduler(s: Scheduler, dt: number, o: { midnight: boolean; reduced: boolean; entered?: boolean }): CameoKind | null {
  s.t += Math.max(0, dt)
  if (o.reduced || s.active) return null
  if (o.midnight) s.next = Math.min(s.next, s.lastEnd + (s.spawned === 0 ? WAIT.midFirst : WAIT.midBetween[1]))
  if (o.entered && s.t - s.lastEnd > (o.midnight ? 6 : 18) && s.t > (o.midnight ? 3 : 12) && s.rng() < (o.midnight ? 0.9 : 0.5)) {
    s.next = Math.min(s.next, s.t + range(s.rng, 0.6, 1.8))
  }
  if (s.t < s.next) return null
  const pool = CAMEO_KINDS.filter((k) => k !== s.last)
  const kind = pool[Math.floor(s.rng() * pool.length)]
  s.active = true
  s.last = kind
  s.spawned++
  return kind
}

/** The cameo left (or was removed): start the wait for the next one. */
export function endCameo(s: Scheduler, midnight: boolean) {
  if (!s.active) return
  s.active = false
  s.lastEnd = s.t
  const [a, b] = midnight ? WAIT.midBetween : WAIT.between
  s.next = s.t + range(s.rng, a, b)
}
