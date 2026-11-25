/**
 * A critter world: one walker + its behaviour + its silk, simulated at a fixed 240 Hz step with a seeded
 * rng. Same seed + same input calls → identical state (inputs are applied between steps, never read from
 * a clock). Behaviour: rappel in → follow the pointer at a polite distance / wander in bursts → rest, cast
 * bridge lines, spin an orb web → flinch from a fast cursor or a poke, freeze, turn to face the threat.
 */
import { mulberry32, range, type Rng } from '@/engine/particles/rng'
import type { SpeciesConfig } from './species'
import { createWalker, drive, landWalker, plantAtHome, setWalkerScale, stepWalker, type Drive, type Walker } from './walker'
import {
  addThread,
  addWeb,
  createSilk,
  makeWeb,
  nearestEdge,
  pin,
  resetInside,
  setMaxThreads,
  stepSilk,
  THREAD_LIFE,
  trailDragline,
  WEB_RADIAL_PHASE,
  type Rect,
  type Silk,
  type Web,
} from './silk'

export type Mode = 'rappel' | 'follow' | 'wander' | 'rest' | 'spin' | 'flinch' | 'freeze'

export const STEP = 1 / 240

export interface WorldOptions {
  species: SpeciesConfig
  width: number
  height: number
  seed?: number
  scale?: number
  /** locomotion speed multiplier */
  speed?: number
  followPointer?: boolean
  maxThreads?: number
  maxWebs?: number
  /** 0..2: how often she pins draglines and casts bridge lines */
  silkDensity?: number
  /** drop in on a thread from the top edge */
  intro?: boolean
}

export interface World {
  species: SpeciesConfig
  rng: Rng
  time: number
  acc: number
  width: number
  height: number
  speed: number
  followPointer: boolean
  density: number
  walker: Walker
  silk: Silk
  drive: Drive
  anchors: Rect[]
  mode: Mode
  modeT: number
  pointer: { x: number; y: number; has: boolean; lastMove: number; px: number; py: number; vx: number; vy: number; poke: boolean }
  goal: { x: number; y: number }
  burst: { moving: boolean; t: number }
  restT: number
  bridged: boolean
  wary: number
  flinchCool: number
  freezeFor: number
  lastSpin: number
  web: Web | null
  rappel: { x0: number; y0: number; landY: number; t: number } | null
  light: { x: number; y: number; k: number }
  /** spinneret position last step (dragline trailing) */
  spin: { x: number; y: number }
}

export function createWorld(o: WorldOptions): World {
  const rng = mulberry32(o.seed ?? 1)
  const scale = o.scale ?? 1
  const width = Math.max(1, o.width)
  const height = Math.max(1, o.height)
  const x = width * range(rng, 0.55, 0.75)
  const walker = createWalker(o.species, scale, x, height * 0.45, Math.PI / 2)
  const w: World = {
    species: o.species,
    rng,
    time: 0,
    acc: 0,
    width,
    height,
    speed: o.speed ?? 1,
    followPointer: o.followPointer ?? true,
    density: o.silkDensity ?? 1,
    walker,
    silk: createSilk(o.maxThreads ?? 140, o.species.silk ? (o.maxWebs ?? 3) : 0),
    drive: drive(),
    anchors: [],
    mode: 'rest',
    modeT: 0,
    pointer: { x: 0, y: 0, has: false, lastMove: -1e9, px: 0, py: 0, vx: 0, vy: 0, poke: false },
    goal: { x, y: height * 0.45 },
    burst: { moving: true, t: 0 },
    restT: 0,
    bridged: true,
    wary: 0,
    flinchCool: 0,
    freezeFor: 0,
    lastSpin: -1e9,
    web: null,
    rappel: null,
    light: { x: width * 0.5, y: height * 0.4, k: 0.5 },
    spin: { x, y: height * 0.45 },
  }
  if (o.intro ?? true) {
    const u = walker.u
    w.rappel = { x0: x, y0: -1.3 * u, landY: height * range(rng, 0.36, 0.5), t: 0 }
    w.mode = 'rappel'
    walker.airborne = true
    walker.body.y = w.rappel.y0
    walker.body.z = 2.6
    walker.zBase = 2.6
    plantAtHome(walker)
  }
  spinneret(w, w.spin)
  return w
}

// ───────────── inputs (call between frames) ─────────────

export function setPointer(w: World, x: number, y: number) {
  const p = w.pointer
  if (!p.has) {
    p.px = x
    p.py = y
    p.vx = 0
    p.vy = 0
  }
  p.x = x
  p.y = y
  p.has = true
  p.lastMove = w.time
}

/** A tap/click at (x,y): pokes her if it lands close. */
export function pokePointer(w: World, x: number, y: number) {
  setPointer(w, x, y)
  w.pointer.poke = true
}

export function clearPointer(w: World) {
  w.pointer.has = false
}

export function setAnchors(w: World, rects: Rect[]) {
  w.anchors = rects
  resetInside(w.silk, rects, w.spin.x, w.spin.y)
}

export function setBounds(w: World, width: number, height: number) {
  w.width = Math.max(1, width)
  w.height = Math.max(1, height)
}

export function setScale(w: World, scale: number) {
  setWalkerScale(w.walker, scale)
}

export { setMaxThreads }

// ───────────── simulation ─────────────

/** Accumulate real frame time and run whole fixed steps. Returns the number of steps taken. */
export function advanceWorld(w: World, frameDt: number): number {
  w.acc += Math.min(Math.max(0, frameDt), 0.1)
  let n = 0
  while (w.acc >= STEP && n < 30) {
    stepWorld(w)
    w.acc -= STEP
    n++
  }
  return n
}

const tmp = { x: 0, y: 0 }

function spinneret(w: World, out: { x: number; y: number }) {
  const b = w.walker.body
  const s = w.species.silk
  const off = (s ? s.spinneret : -0.6) * w.walker.u
  const a = b.heading + b.sway
  out.x = b.x + b.leanX + Math.cos(a) * off
  out.y = b.y + b.leanY + Math.sin(a) * off
}

function clampGoal(w: World, x: number, y: number, out: { x: number; y: number }) {
  const m = Math.min(w.walker.u * 0.9, w.width / 2, w.height / 2)
  out.x = Math.min(w.width - m, Math.max(m, x))
  out.y = Math.min(w.height - m, Math.max(m, y))
  return out
}

function setMode(w: World, m: Mode) {
  w.mode = m
  w.modeT = 0
  if (m === 'rest') {
    w.restT = 0
    w.bridged = false
  }
}

function pickWander(w: World) {
  const u = w.walker.u
  const b = w.walker.body
  for (let k = 0; k < 8; k++) {
    let x: number
    let y: number
    if (w.anchors.length && w.rng() < 0.55) {
      // drift along the page elements so silk ends up slung between them
      const r = w.anchors[Math.floor(w.rng() * w.anchors.length)]
      const side = Math.floor(w.rng() * 4)
      const t = w.rng()
      const out = 0.55 * u
      x = side === 0 ? r.x + r.w * t : side === 1 ? r.x + r.w + out : side === 2 ? r.x + r.w * t : r.x - out
      y = side === 0 ? r.y - out : side === 1 ? r.y + r.h * t : side === 2 ? r.y + r.h + out : r.y + r.h * t
    } else {
      x = range(w.rng, 0, w.width)
      y = range(w.rng, 0, w.height)
    }
    clampGoal(w, x, y, w.goal)
    if (Math.hypot(w.goal.x - b.x, w.goal.y - b.y) > 3 * u) return
  }
}

function canSpinHere(w: World) {
  const s = w.species.silk
  if (!s || w.silk.maxWebs <= 0 || w.density <= 0) return false
  if (w.time - w.lastSpin < 5) return false
  const b = w.walker.body
  const r = s.webRadius[1] * w.walker.u * 1.2
  return !w.silk.webs.some((web) => Math.hypot(web.cx - b.x, web.cy - b.y) < r)
}

function castBridges(w: World) {
  const s = w.species.silk
  if (!s) return
  const u = w.walker.u
  const n = (w.rng() < 0.6 * w.density ? 1 : 0) + (w.rng() < 0.25 * w.density ? 1 : 0)
  for (let i = 0; i < n; i++) {
    const p = w.spin
    let target = nearestEdge(w.anchors, p.x, p.y, 4.2 * u, w.rng)
    if (!target) {
      // otherwise the container edge, if one is close
      const edges = [
        { x: p.x, y: 0, d: p.y },
        { x: p.x, y: w.height, d: w.height - p.y },
        { x: 0, y: p.y, d: p.x },
        { x: w.width, y: p.y, d: w.width - p.x },
      ].filter((e) => e.d < 3.4 * u)
      if (edges.length) {
        const e = edges[Math.floor(w.rng() * edges.length)]
        const j = range(w.rng, -1.2, 1.2) * u
        target = e.y === p.y ? { x: e.x, y: p.y + j } : { x: p.x + j, y: e.y }
      }
    }
    if (!target) continue
    addThread(w.silk, {
      ax: p.x,
      ay: p.y,
      bx: target.x,
      by: target.y,
      slack: range(w.rng, 0.03, 0.09),
      born: w.time,
      life: range(w.rng, THREAD_LIFE[0], THREAD_LIFE[1]),
      grow: 0,
      discA: false,
      discB: true,
    })
  }
}

export function stepWorld(w: World) {
  const dt = STEP
  w.time += dt
  w.modeT += dt
  const wk = w.walker
  const b = wk.body
  const sp = w.species
  const u = wk.u
  const m = sp.motion
  const d = w.drive
  const p = w.pointer
  const speedMul = w.speed

  // pointer velocity (EMA of per-step differences)
  if (p.has) {
    const k = 1 - Math.exp(-dt / 0.05)
    p.vx += ((p.x - p.px) / dt - p.vx) * k
    p.vy += ((p.y - p.py) / dt - p.vy) * k
    p.px = p.x
    p.py = p.y
  } else {
    p.vx *= 0.9
    p.vy *= 0.9
  }
  const pSpeed = Math.hypot(p.vx, p.vy)
  const active = p.has && w.time - p.lastMove < 7
  const following = w.followPointer && active
  w.flinchCool -= dt
  w.wary = Math.max(0, w.wary - dt)

  d.hasGoal = false
  d.face = Number.NaN
  d.arrive = 1.2 * u
  d.speed = 0

  // ── startle ──
  const pd = p.has ? Math.hypot(p.x - b.x, p.y - b.y) : Number.POSITIVE_INFINITY
  const poked = p.poke && pd < m.flinchRadius * u * 0.9
  p.poke = false
  if (
    w.mode !== 'rappel' &&
    w.mode !== 'flinch' &&
    w.flinchCool <= 0 &&
    (poked || (p.has && pSpeed > Math.max(1500, m.flinchSpeed * u) && pd < m.flinchRadius * u))
  ) {
    let ax = b.x - p.x
    let ay = b.y - p.y
    const l = Math.hypot(ax, ay) || 1
    const turn = range(w.rng, -0.5, 0.5)
    const c = Math.cos(turn)
    const s = Math.sin(turn)
    ax /= l
    ay /= l
    clampGoal(w, b.x + (ax * c - ay * s) * 2.4 * u, b.y + (ax * s + ay * c) * 2.4 * u, w.goal)
    if (w.web) {
      w.web.building = false
      w.web = null
    }
    if (sp.silk) pin(w.silk, w.spin.x, w.spin.y, w.rng, w.time, scaledPin(w), false) // safety line
    wk.zBase = 0.72
    wk.stance = 0.9
    w.flinchCool = 1.4
    setMode(w, 'flinch')
  }

  // a cursor hovering right over her (slowly) is a threat: she rears up, even mid-web
  const close = active && pd < m.standoff * u * 0.7 && pSpeed < 6 * u // well inside the standoff she stops at

  // ── behaviour ──
  switch (w.mode) {
    case 'rappel': {
      const r = w.rappel!
      r.t += dt
      const om = 6.2
      const ze = 0.42
      const wd = om * Math.sqrt(1 - ze * ze)
      const e = Math.exp(-ze * om * r.t)
      b.y = r.landY + (r.y0 - r.landY) * e * (Math.cos(wd * r.t) + ((ze * om) / wd) * Math.sin(wd * r.t))
      b.x = r.x0 + 0.2 * u * Math.sin(3.1 * r.t) * Math.exp(-r.t / 1.3)
      b.heading = Math.PI / 2 + 0.14 * Math.sin(2.4 * r.t + 0.5) * Math.exp(-r.t / 1.5)
      b.turn = 0
      if (r.t >= 1.85) {
        landWalker(wk)
        wk.zBase = 1
        spinneret(w, w.spin)
        if (sp.silk) {
          addThread(w.silk, { ax: r.x0, ay: -2, bx: w.spin.x, by: w.spin.y, slack: 0, born: w.time - 0.3, life: THREAD_LIFE[1] + 12, grow: 1, discA: false, discB: true })
          w.silk.anchor = { x: w.spin.x, y: w.spin.y }
          w.silk.travel = 0
          w.silk.nextPin = range(w.rng, sp.silk.pinEvery[0], sp.silk.pinEvery[1]) * u
          resetInside(w.silk, w.anchors, w.spin.x, w.spin.y)
        }
        w.rappel = null
        setMode(w, 'rest')
        w.bridged = true
      }
      break
    }
    case 'flinch': {
      d.hasGoal = true
      d.gx = w.goal.x
      d.gy = w.goal.y
      d.speed = m.fleeSpeed * u * Math.max(0.6, speedMul)
      d.arrive = 0.5 * u
      if (w.modeT > 0.3 || Math.hypot(w.goal.x - b.x, w.goal.y - b.y) < 0.2 * u) {
        w.freezeFor = range(w.rng, 0.45, 0.95)
        wk.zBase = 0.6
        wk.stance = 0.8
        setMode(w, 'freeze')
      }
      break
    }
    case 'freeze': {
      // hold still, low, and turn to face whatever scared her
      if (p.has) d.face = Math.atan2(p.y - b.y, p.x - b.x)
      if (w.modeT > w.freezeFor) {
        wk.zBase = 1
        wk.stance = 1
        w.wary = 2
        if (following) setMode(w, 'follow')
        else {
          pickWander(w)
          setMode(w, 'wander')
        }
      }
      break
    }
    case 'follow': {
      if (!following) {
        pickWander(w)
        setMode(w, 'wander')
        break
      }
      const standoff = (m.standoff + (w.wary > 0 ? 1.2 : 0)) * u
      let dx = b.x - p.x
      let dy = b.y - p.y
      const l = Math.hypot(dx, dy) || 1
      dx /= l
      dy /= l
      clampGoal(w, p.x + dx * standoff, p.y + dy * standoff, w.goal)
      const dist = Math.hypot(w.goal.x - b.x, w.goal.y - b.y)
      d.hasGoal = true
      d.gx = w.goal.x
      d.gy = w.goal.y
      // dart when she is far, creep the last stretch
      d.speed = m.chaseSpeed * u * speedMul * (dist > 2.2 * u ? 1 : 0.55) * (w.wary > 0 ? 0.55 : 1)
      d.arrive = 0.8 * u
      if (dist < 0.3 * u && pSpeed < 2 * u && Math.hypot(b.vx, b.vy) < 0.6 * u) setMode(w, 'rest')
      break
    }
    case 'wander': {
      if (following) {
        setMode(w, 'follow')
        break
      }
      // spiders travel in bursts: dash, freeze, dash
      const bu = w.burst
      bu.t -= dt
      if (bu.t <= 0) {
        bu.moving = !bu.moving
        bu.t = bu.moving ? range(w.rng, 0.5, 1.6) : range(w.rng, 0.2, 0.9)
      }
      d.hasGoal = bu.moving
      d.gx = w.goal.x
      d.gy = w.goal.y
      d.speed = m.wanderSpeed * u * speedMul
      d.arrive = 0.9 * u
      if (Math.hypot(w.goal.x - b.x, w.goal.y - b.y) < 0.35 * u) setMode(w, 'rest')
      break
    }
    case 'rest': {
      w.restT += dt
      if (active) d.face = Math.atan2(p.y - b.y, p.x - b.x)
      if (!w.bridged && w.restT > 0.35) {
        w.bridged = true
        castBridges(w)
      }
      if (following) {
        const standoff = (m.standoff + (w.wary > 0 ? 1.2 : 0)) * u
        const l = Math.max(1e-6, pd)
        clampGoal(w, p.x + ((b.x - p.x) / l) * standoff, p.y + ((b.y - p.y) / l) * standoff, tmp)
        if (Math.hypot(tmp.x - b.x, tmp.y - b.y) > 1.1 * u) {
          setMode(w, 'follow')
          break
        }
      }
      const s = sp.silk
      if (s && w.restT > s.restBeforeSpin && pSpeed < 2 * u && canSpinHere(w)) {
        if (sp.silk) pin(w.silk, w.spin.x, w.spin.y, w.rng, w.time, scaledPin(w), false)
        const web = makeWeb(b.x, b.y, webRadius(w, range(w.rng, s.webRadius[0], s.webRadius[1]) * u), w.rng, w.anchors, { x: 0, y: 0, w: w.width, h: w.height }, w.time)
        addWeb(w.silk, web)
        w.web = web
        setMode(w, 'spin')
        break
      }
      if (!following && w.restT > 3) {
        pickWander(w)
        setMode(w, 'wander')
      }
      break
    }
    case 'spin': {
      const s = sp.silk!
      const web = w.web
      if (!web) {
        setMode(w, 'rest')
        break
      }
      web.progress = Math.min(1, web.progress + dt / s.spinTime)
      // radials shoot out from where she sits; then she slowly circles the hub while the spiral is laid
      if (web.progress >= WEB_RADIAL_PHASE) d.face = b.heading + 0.14
      // called away: the pointer moved off and is not coming back on its own
      let leave = false
      if (following) {
        const l = Math.max(1e-6, pd)
        clampGoal(w, p.x + ((b.x - p.x) / l) * m.standoff * u, p.y + ((b.y - p.y) / l) * m.standoff * u, tmp)
        const far = Math.hypot(tmp.x - b.x, tmp.y - b.y)
        leave = (far > 1.5 * u && w.time - p.lastMove < 0.6) || far > 3.5 * u
      }
      if (web.progress >= 1 || leave || close) {
        web.building = false
        w.web = null
        w.lastSpin = w.time
        setMode(w, leave ? 'follow' : 'rest')
        w.bridged = true
      }
      break
    }
  }

  // ── threat display: rear up at a hovering cursor, and in the freeze after a scare ──
  wk.raiseTarget = w.mode === 'freeze' || ((w.mode === 'rest' || w.mode === 'follow') && close) ? 1 : 0

  // ── body ──
  const prevX = w.spin.x
  const prevY = w.spin.y
  stepWalker(wk, dt, d, w.time)
  if (w.mode !== 'rappel') {
    // keep the body on the stage
    const mm = Math.min(0.35 * u, w.width / 2, w.height / 2)
    if (b.x < mm || b.x > w.width - mm) {
      b.x = Math.min(w.width - mm, Math.max(mm, b.x))
      b.vx = 0
    }
    if (b.y < mm || b.y > w.height - mm) {
      b.y = Math.min(w.height - mm, Math.max(mm, b.y))
      b.vy = 0
    }
  }
  spinneret(w, w.spin)

  // ── silk ──
  if (sp.silk && w.mode !== 'rappel') {
    trailDragline(w.silk, prevX, prevY, w.spin.x, w.spin.y, w.anchors, w.rng, w.time, scaledPin(w), 0.3 * u)
  }
  stepSilk(w.silk, dt, w.time, p.has ? p.x : Number.NaN, p.vx, p.y, p.vy, 1.4 * u)

  // ── light: the pointer is a lantern; without one a dim light drifts across the stage ──
  const lit = p.has && w.time - p.lastMove < 4
  const lx = lit ? p.x : w.width * (0.5 + 0.4 * Math.sin(w.time * 0.11))
  const ly = lit ? p.y : w.height * (0.42 + 0.32 * Math.sin(w.time * 0.17 + 1))
  const kl = 1 - Math.exp(-dt / (lit ? 0.06 : 0.6))
  w.light.x += (lx - w.light.x) * kl
  w.light.y += (ly - w.light.y) * kl
  w.light.k += ((lit ? 1 : 0.45) - w.light.k) * (1 - Math.exp(-dt / 0.4))
}

/** A hero-sized spider would spin webs bigger than the stage: keep them to about a third of it. */
const webRadius = (w: World, r: number) => Math.min(r, 0.34 * Math.min(w.width, w.height))

function scaledPin(w: World): [number, number] {
  const s = w.species.silk!
  const k = w.walker.u / Math.max(0.15, w.density)
  return [s.pinEvery[0] * k, s.pinEvery[1] * k]
}

/**
 * Reduced motion: one deterministic still. She sits head-down at the hub of a finished orb web, hung from
 * the top edge, with a second web and a few lines slung to the page elements. No simulation runs after this.
 */
export function poseStill(w: World) {
  const wk = w.walker
  const b = wk.body
  const u = wk.u
  const bounds = { x: 0, y: 0, w: w.width, h: w.height }
  w.mode = 'rest'
  w.rappel = null
  wk.airborne = false
  wk.landing = false
  wk.zBase = 1
  b.z = 1
  b.zv = 0
  b.x = clampGoal(w, w.width * 0.66, w.height * 0.42, tmp).x
  b.y = tmp.y
  b.heading = Math.PI / 2 + 0.35
  b.vx = b.vy = b.turn = b.sway = b.leanX = b.leanY = 0
  plantAtHome(wk)
  spinneret(w, w.spin)
  w.silk.threads.length = 0
  w.silk.webs.length = 0
  w.time = 10
  if (w.species.silk && w.silk.maxWebs > 0) {
    const a = makeWeb(b.x, b.y, webRadius(w, 2.1 * u), w.rng, w.anchors, bounds, 0)
    // the second web goes in the corner that keeps clearest of the page content (and of her web)
    const clear = (x: number, y: number) =>
      Math.min(
        Math.hypot(x - b.x, y - b.y) * 0.6,
        ...w.anchors.map((r) => Math.hypot(Math.max(r.x - x, 0, x - r.x - r.w), Math.max(r.y - y, 0, y - r.y - r.h))),
      )
    const corners = [
      [0.18, 0.24],
      [0.84, 0.22],
      [0.2, 0.78],
      [0.84, 0.8],
    ].map(([fx, fy]) => clampGoal(w, w.width * fx, w.height * fy, { x: 0, y: 0 }))
    const c = corners.reduce((best, p) => (clear(p.x, p.y) > clear(best.x, best.y) ? p : best))
    const b2 = makeWeb(c.x, c.y, webRadius(w, 1.4 * u), w.rng, w.anchors, bounds, 0)
    for (const web of [a, b2]) {
      web.progress = 1
      web.building = false
      web.life = Number.POSITIVE_INFINITY
      w.silk.webs.push(web)
    }
    w.silk.webs.length = Math.min(w.silk.webs.length, w.silk.maxWebs)
    const keep = (t: Parameters<typeof addThread>[1]) => addThread(w.silk, { ...t, life: Number.POSITIVE_INFINITY })
    keep({ ax: b.x, ay: -2, bx: b.x, by: b.y - 2.1 * u, slack: 0, born: 0, life: 0, grow: 1, discA: false, discB: false })
    const up = c.y < w.height / 2 ? 1 : -1 // hang it from the nearer of the top and bottom edges
    keep({ ax: c.x, ay: up > 0 ? -2 : w.height + 2, bx: c.x, by: c.y - up * webRadius(w, 1.2 * u), slack: 0, born: 0, life: 0, grow: 1, discA: false, discB: false })
    for (const from of [{ x: b.x - 1.8 * u, y: b.y + 0.9 * u }, { x: c.x + 1.2 * u, y: c.y + 0.6 * u }]) {
      const e = nearestEdge(w.anchors, from.x, from.y, 8 * u, w.rng)
      if (e) keep({ ax: from.x, ay: from.y, bx: e.x, by: e.y, slack: 0.06, born: 0, life: 0, grow: 1, discA: false, discB: true })
    }
  }
  w.light.x = b.x - 2.2 * u
  w.light.y = b.y - 1.6 * u
  w.light.k = 0.8
}
