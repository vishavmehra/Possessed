/**
 * A critter world: one walker + its behaviour + its silk, simulated at a fixed 240 Hz step with a seeded
 * rng. Same seed + same input calls → identical state (inputs are applied between steps, never read from
 * a clock). Behaviour: rappel in → follow the pointer at a polite distance / wander in bursts → rest, cast
 * bridge lines, spin an orb web → flinch from a fast cursor or a poke, freeze, turn to face the threat.
 *
 * Viewport mode (the spider that roams the whole window): everything is in PAGE coordinates and (ox, oy, width,
 * height) is the part of the page on screen. When the visitor scrolls she scuttles after the view, or, left far
 * behind, rappels down into it from where she was (or climbs in from the bottom edge), then pins silk to the
 * newly visible anchors. She never settles on keep-out boxes (anchors and `avoid`), and spins only in quiet spots.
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
  cullSilk,
  pin,
  reanchorSilk,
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
import { clearance, pushOut } from './view'

export type Mode = 'rappel' | 'follow' | 'wander' | 'rest' | 'spin' | 'flinch' | 'freeze' | 'scuttle'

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
  /** page-coordinate mode: (ox, oy) is the viewport origin on the page, width × height the viewport */
  viewport?: boolean
  ox?: number
  oy?: number
}

export interface World {
  species: SpeciesConfig
  rng: Rng
  time: number
  acc: number
  width: number
  height: number
  /** viewport origin in page coordinates (0,0 on a local stage) */
  ox: number
  oy: number
  viewport: boolean
  speed: number
  followPointer: boolean
  density: number
  walker: Walker
  silk: Silk
  drive: Drive
  anchors: Rect[]
  /** keep-out boxes: she may cross them but never rests, spins or waits on them */
  avoid: Rect[]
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
  /** a drop on a thread: x0 and topY (the thread's top) are page coordinates; y0Rel / landRel are relative to the
   *  viewport top, so a drop started mid-scroll rides along with the view. `aim`: choose a clear landing first. */
  rappel: { x0: number; topY: number; y0Rel: number; landRel: number; t: number; aim: 'any' | 'here' | null } | null
  /** heading for a quiet spot to spin in */
  seekWeb: boolean
  cullT: number
  /** last settle() request and answer; keepN counts keep-out updates so the memo never outlives them */
  settleMemo: { x: number; y: number; ox: number; oy: number; n: number; rx: number; ry: number }
  keepN: number
  light: { x: number; y: number; k: number }
  /** spinneret position last step (dragline trailing) */
  spin: { x: number; y: number }
}

export function createWorld(o: WorldOptions): World {
  const rng = mulberry32(o.seed ?? 1)
  const scale = o.scale ?? 1
  const width = Math.max(1, o.width)
  const height = Math.max(1, o.height)
  const ox = o.ox ?? 0
  const oy = o.oy ?? 0
  const x = ox + width * range(rng, 0.55, 0.75)
  const walker = createWalker(o.species, scale, x, oy + height * 0.45, Math.PI / 2)
  const w: World = {
    species: o.species,
    rng,
    time: 0,
    acc: 0,
    width,
    height,
    ox,
    oy,
    viewport: o.viewport ?? false,
    speed: o.speed ?? 1,
    followPointer: o.followPointer ?? true,
    density: o.silkDensity ?? 1,
    walker,
    silk: createSilk(o.maxThreads ?? 140, o.species.silk ? (o.maxWebs ?? 3) : 0),
    drive: drive(),
    anchors: [],
    avoid: [],
    mode: 'rest',
    modeT: 0,
    pointer: { x: 0, y: 0, has: false, lastMove: -1e9, px: 0, py: 0, vx: 0, vy: 0, poke: false },
    goal: { x, y: oy + height * 0.45 },
    burst: { moving: true, t: 0 },
    restT: 0,
    bridged: true,
    wary: 0,
    flinchCool: 0,
    freezeFor: 0,
    lastSpin: -1e9,
    web: null,
    rappel: null,
    seekWeb: false,
    cullT: 0,
    settleMemo: { x: Number.NaN, y: 0, ox: 0, oy: 0, n: -1, rx: 0, ry: 0 },
    keepN: 0,
    light: { x: ox + width * 0.5, y: oy + height * 0.4, k: 0.5 },
    spin: { x, y: oy + height * 0.45 },
  }
  if (o.intro ?? true) startRappel(w, x, oy - 2, range(rng, 0.36, 0.5), 'any')
  spinneret(w, w.spin)
  return w
}

/** Hang her on a thread from (x, topY) above the viewport and let her drop to `landF` of the viewport height. */
function startRappel(w: World, x: number, topY: number, landF: number, aim: 'any' | 'here' | null) {
  const wk = w.walker
  const u = wk.u
  w.rappel = { x0: x, topY, y0Rel: -1.3 * u, landRel: w.height * landF, t: 0, aim }
  setMode(w, 'rappel')
  if (w.web) {
    w.web.building = false
    w.web = null
  }
  wk.airborne = true
  wk.landing = false
  wk.raiseTarget = 0
  const b = wk.body
  b.x = x
  b.y = w.oy + w.rappel.y0Rel
  b.vx = b.vy = b.turn = 0
  b.heading = Math.PI / 2
  b.z = 2.6
  wk.zBase = 2.6
  plantAtHome(wk)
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
  reanchorSilk(w.silk, w.anchors, rects)
  w.anchors = rects
  w.keepN++
  resetInside(w.silk, rects, w.spin.x, w.spin.y)
}

/** Keep-out boxes (page coordinates in viewport mode): crossed in passing, never settled on. */
export function setAvoid(w: World, rects: Rect[]) {
  w.avoid = rects
  w.keepN++
}

export function setBounds(w: World, width: number, height: number) {
  w.width = Math.max(1, width)
  w.height = Math.max(1, height)
}

/**
 * Viewport mode: the visible part of the page moved (scroll) or changed size. The pointer is tied to the screen,
 * so it moves on the page with the scroll (without that counting as a flick), and scrolling counts as attention.
 */
export function setView(w: World, ox: number, oy: number, width: number, height: number) {
  const dx = ox - w.ox
  const dy = oy - w.oy
  w.ox = ox
  w.oy = oy
  setBounds(w, width, height)
  if (dx === 0 && dy === 0) return
  const p = w.pointer
  if (p.has) {
    p.x += dx
    p.y += dy
    p.px += dx
    p.py += dy
    p.lastMove = w.time
  }
  w.light.x += dx
  w.light.y += dy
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
  out.x = Math.min(w.ox + w.width - m, Math.max(w.ox + m, x))
  out.y = Math.min(w.oy + w.height - m, Math.max(w.oy + m, y))
  return out
}

const keepOut = (w: World) => [w.avoid, w.anchors] as const
const keepPads = (w: World) => [0.85 * w.walker.u, 0.3 * w.walker.u] as const
const stageRect = (w: World) => ({ x: w.ox, y: w.oy, w: w.width, h: w.height })

/** A place to stop: on the stage and off every keep-out box (anchors are edged, never sat on). */
function settle(w: World, x: number, y: number, out: { x: number; y: number }) {
  // the same request (within a fraction of her size, same view) gets the same answer: no search per step
  const M = w.settleMemo
  const u = w.walker.u
  if (Math.abs(M.x - x) < 0.2 * u && Math.abs(M.y - y) < 0.2 * u && M.ox === w.ox && M.oy === w.oy && M.n === w.keepN) {
    out.x = M.rx
    out.y = M.ry
    return out
  }
  clampGoal(w, x, y, out)
  pushOut(out, keepOut(w), keepPads(w), stageRect(w))
  clampGoal(w, out.x, out.y, out)
  // packed solid (a phone column of copy): take the clearest spot of the view near the request instead
  if (clearance(out.x, out.y, keepOut(w), [0.8 * u, 0.25 * u]) < 0) quietSpot(w, 1.2 * u, out, { x, y, k: 0.12 })
  Object.assign(M, { x, y, ox: w.ox, oy: w.oy, n: w.keepN, rx: out.x, ry: out.y })
  return out
}

const isVisible = (w: World, r: Rect) => r.x < w.ox + w.width && r.x + r.w > w.ox && r.y < w.oy + w.height && r.y + r.h > w.oy

/**
 * The clearest spot of the viewport for a web of radius R (deterministic grid, so the reduced-motion still is
 * stable): far from text, CTAs and her other webs, preferring spots near `near` when given (k = px of clearance
 * traded per px of distance). `band` limits the rows (fractions of the height). Returns the clearance in px.
 */
function quietSpot(w: World, R: number, out: { x: number; y: number }, near?: { x: number; y: number; k: number }, band: readonly [number, number] = [0, 1]) {
  const mx = Math.min(R * 0.55, w.width * 0.3)
  const my = Math.min(R * 0.55, w.height * 0.3)
  let best = Number.NEGATIVE_INFINITY
  const lists = [w.avoid, w.anchors]
  const pads = [0, 0]
  const at = (x: number, y: number) => {
    let c = clearance(x, y, lists, pads)
    for (const web of w.silk.webs) c = Math.min(c, (Math.hypot(web.cx - x, web.cy - y) - web.r) * 0.8)
    return c
  }
  for (let i = 0; i < 9; i++) {
    for (let j = 0; j < 7; j++) {
      const x = w.ox + mx + ((w.width - 2 * mx) * i) / 8
      const fy = band[0] + ((band[1] - band[0]) * j) / 6
      const y = w.oy + my + (w.height - 2 * my) * fy
      const score = Math.min(at(x, y), R * 2.5) - (near ? near.k * Math.hypot(x - near.x, y - near.y) : 0)
      if (score > best) {
        best = score
        out.x = x
        out.y = y
      }
    }
  }
  return at(out.x, out.y)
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
  const seen = w.viewport ? w.anchors.filter((r) => isVisible(w, r)) : w.anchors
  for (let k = 0; k < 8; k++) {
    let x: number
    let y: number
    if (seen.length && w.rng() < 0.55) {
      // drift along the page elements so silk ends up slung between them
      const r = seen[Math.floor(w.rng() * seen.length)]
      const side = Math.floor(w.rng() * 4)
      const t = w.rng()
      const out = 0.55 * u
      x = side === 0 ? r.x + r.w * t : side === 1 ? r.x + r.w + out : side === 2 ? r.x + r.w * t : r.x - out
      y = side === 0 ? r.y - out : side === 1 ? r.y + r.h * t : side === 2 ? r.y + r.h + out : r.y + r.h * t
    } else {
      x = w.ox + range(w.rng, 0, w.width)
      y = w.oy + range(w.rng, 0, w.height)
    }
    settle(w, x, y, w.goal)
    if (Math.hypot(w.goal.x - b.x, w.goal.y - b.y) > 3 * u) return
  }
}

/** Is she standing on a keep-out box (text, a CTA, the product)? */
const onKeepOut = (w: World) => clearance(w.walker.body.x, w.walker.body.y, keepOut(w), [0.55 * w.walker.u, 0.22 * w.walker.u]) < 0

/** Viewport mode: how far outside the visible band she is (negative = above, positive = below, 0 = on screen). */
function outOfView(w: World) {
  const b = w.walker.body
  const m = 0.2 * w.walker.u
  if (b.y < w.oy - m) return b.y - (w.oy - m)
  if (b.y > w.oy + w.height + m) return b.y - (w.oy + w.height + m)
  return 0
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
  const seen = w.viewport ? w.anchors.filter((r) => isVisible(w, r)) : w.anchors
  for (let i = 0; i < n; i++) {
    const p = w.spin
    let target: { x: number; y: number; id: number } | null = nearestEdge(seen, p.x, p.y, 4.2 * u, w.rng)
    if (!target && !w.viewport) {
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
        target = e.y === p.y ? { x: e.x, y: p.y + j, id: -1 } : { x: p.x + j, y: e.y, id: -1 }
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
      rb: target.id,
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

  // ── viewport mode: the visitor scrolled; she follows them down (or up) the page ──
  if (w.viewport) {
    if (++w.cullT >= 24) {
      w.cullT = 0
      cullSilk(w.silk, stageRect(w), w.time)
    }
    const off = w.mode === 'rappel' ? 0 : outOfView(w)
    if (off !== 0) {
      const far = Math.abs(off) > 0.6 * w.height
      if (far) {
        // tie the dragline off where she is (silk keeps the trail she took down the page)
        if (sp.silk) pin(w.silk, w.spin.x, w.spin.y, w.rng, w.time, scaledPin(w), false)
        dropWeb(w)
        const x = clampGoal(w, b.x, w.oy + w.height / 2, tmp).x
        if (off < 0) {
          // left far above: she drops straight down into the view on a thread from where she was
          startRappel(w, x, Math.max(b.y, w.oy - 1.5 * w.height), 0.4, 'here')
        } else {
          // left far below: she climbs in over the bottom edge, her dragline starting at the edge
          b.x = x
          b.y = w.oy + w.height + 0.6 * u
          b.heading = -Math.PI / 2
          b.vx = b.vy = b.turn = 0
          plantAtHome(wk)
          w.silk.anchor = null
          w.silk.anchorRef = -1
          spinneret(w, w.spin)
          setMode(w, 'scuttle')
        }
      } else if (w.mode !== 'scuttle' && w.mode !== 'flinch') {
        dropWeb(w)
        setMode(w, 'scuttle')
      }
    }
  }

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
    dropWeb(w)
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
      if (r.aim === 'here') {
        // straight down from where she was: only the landing height is chosen, the clearest along that line
        let best = Number.NEGATIVE_INFINITY
        for (let j = 0; j <= 6; j++) {
          const y = w.oy + w.height * (0.25 + 0.05 * j)
          const c = clearance(r.x0, y, keepOut(w), keepPads(w))
          if (c > best + 1) {
            best = c
            r.landRel = y - w.oy
          }
        }
      } else if (r.aim === 'any') {
        quietSpot(w, webRadius(w, 2 * u), tmp, undefined, [0.25, 0.6])
        r.x0 = tmp.x
        r.landRel = tmp.y - w.oy
      }
      r.aim = null
      r.t += dt
      const om = 6.2
      const ze = 0.42
      const wd = om * Math.sqrt(1 - ze * ze)
      const e = Math.exp(-ze * om * r.t)
      const landY = w.oy + r.landRel
      const y0 = w.oy + r.y0Rel
      b.y = landY + (y0 - landY) * e * (Math.cos(wd * r.t) + ((ze * om) / wd) * Math.sin(wd * r.t))
      b.x = r.x0 + 0.2 * u * Math.sin(3.1 * r.t) * Math.exp(-r.t / 1.3)
      b.heading = Math.PI / 2 + 0.14 * Math.sin(2.4 * r.t + 0.5) * Math.exp(-r.t / 1.5)
      b.turn = 0
      if (r.t >= 1.85) {
        landWalker(wk)
        wk.zBase = 1
        spinneret(w, w.spin)
        if (sp.silk) {
          addThread(w.silk, { ax: r.x0, ay: r.topY, bx: w.spin.x, by: w.spin.y, slack: 0, born: w.time - 0.3, life: THREAD_LIFE[1] + 12, grow: 1, discA: false, discB: true })
          w.silk.anchor = { x: w.spin.x, y: w.spin.y }
          w.silk.anchorRef = -1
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
    case 'scuttle': {
      // after the view: towards the pointer when there is one, otherwise into the newly visible part of the page
      if (following) {
        const l = Math.max(1e-6, pd)
        settle(w, p.x + ((b.x - p.x) / l) * m.standoff * u, p.y + ((b.y - p.y) / l) * m.standoff * u, w.goal)
      } else settle(w, b.x, w.oy + w.height * (b.y < w.oy + w.height / 2 ? 0.3 : 0.7), w.goal)
      d.hasGoal = true
      d.gx = w.goal.x
      d.gy = w.goal.y
      d.speed = m.chaseSpeed * 1.35 * u * Math.max(0.7, speedMul)
      d.arrive = 0.9 * u
      if (outOfView(w) === 0 && Math.hypot(w.goal.x - b.x, w.goal.y - b.y) < 1.4 * u) setMode(w, following ? 'follow' : 'rest')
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
      settle(w, p.x + dx * standoff, p.y + dy * standoff, w.goal)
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
        w.seekWeb = false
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
        settle(w, p.x + ((b.x - p.x) / l) * standoff, p.y + ((b.y - p.y) / l) * standoff, tmp)
        if (Math.hypot(tmp.x - b.x, tmp.y - b.y) > 1.1 * u) {
          setMode(w, 'follow')
          break
        }
      }
      // never parked on text, a CTA or the product: after a moment she steps off to the nearest clear edge
      if (w.restT > 0.6 && onKeepOut(w)) {
        settle(w, b.x, b.y, w.goal)
        if (Math.hypot(w.goal.x - b.x, w.goal.y - b.y) > 0.3 * u) {
          setMode(w, 'wander')
          w.burst.moving = true
          w.burst.t = 2.5
          break
        }
      }
      const s = sp.silk
      if (s && w.restT > (w.seekWeb ? 0.4 : s.restBeforeSpin) && pSpeed < 2 * u && canSpinHere(w)) {
        const R = webRadius(w, s.webRadius[1] * u)
        if (clearance(b.x, b.y, keepOut(w), [0, 0]) < 0.45 * R) {
          // too close to text: left alone, she looks for a quiet spot of the viewport to spin in
          w.seekWeb = false
          if (!following && quietSpot(w, R, w.goal, { x: b.x, y: b.y, k: 0.2 }) >= 0.45 * R) {
            w.seekWeb = true
            setMode(w, 'wander')
            w.burst.moving = true
            w.burst.t = 4
          } else w.lastSpin = w.time - 3 // look again in a couple of seconds
          break
        }
        w.seekWeb = false
        if (sp.silk) pin(w.silk, w.spin.x, w.spin.y, w.rng, w.time, scaledPin(w), false)
        const near = w.viewport ? w.anchors.filter((r) => isVisible(w, r)) : w.anchors
        // a web never reaches far over the text around it: it shrinks to the clearance it has
        const fit = Math.max(0.9 * u, clearance(b.x, b.y, keepOut(w), [0, 0]) * 1.25)
        const web = makeWeb(b.x, b.y, Math.min(fit, webRadius(w, range(w.rng, s.webRadius[0], s.webRadius[1]) * u)), w.rng, near, w.viewport ? PAGE : stageRect(w), w.time)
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
        settle(w, p.x + ((b.x - p.x) / l) * m.standoff * u, p.y + ((b.y - p.y) / l) * m.standoff * u, tmp)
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
    if (b.x < w.ox + mm || b.x > w.ox + w.width - mm) {
      b.x = Math.min(w.ox + w.width - mm, Math.max(w.ox + mm, b.x))
      b.vx = 0
    }
    // on a page she may be left above or below the view by a scroll (the scuttle / rappel above brings her back)
    if (!w.viewport && (b.y < mm || b.y > w.height - mm)) {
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
  const lx = lit ? p.x : w.ox + w.width * (0.5 + 0.4 * Math.sin(w.time * 0.11))
  const ly = lit ? p.y : w.oy + w.height * (0.42 + 0.32 * Math.sin(w.time * 0.17 + 1))
  const kl = 1 - Math.exp(-dt / (lit ? 0.06 : 0.6))
  w.light.x += (lx - w.light.x) * kl
  w.light.y += (ly - w.light.y) * kl
  w.light.k += ((lit ? 1 : 0.45) - w.light.k) * (1 - Math.exp(-dt / 0.4))
}

/** A hero-sized spider would spin webs bigger than the stage: keep them to about a third of it. */
const webRadius = (w: World, r: number) => Math.min(r, 0.34 * Math.min(w.width, w.height))

/** Radials in viewport mode snap to element edges only, never to the (moving) viewport border. */
const PAGE: Rect = { x: -1e7, y: -1e7, w: 2e7, h: 2e7 }

function dropWeb(w: World) {
  if (!w.web) return
  w.web.building = false
  w.web = null
}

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
  const bounds = w.viewport ? PAGE : stageRect(w)
  w.mode = 'rest'
  w.rappel = null
  w.web = null
  wk.airborne = false
  wk.landing = false
  wk.zBase = 1
  b.z = 1
  b.zv = 0
  w.silk.threads.length = 0
  w.silk.webs.length = 0
  // her web goes in the clearest spot of the stage: never over the headline, the copy, a CTA or the product
  const R1max = webRadius(w, 2.1 * u)
  const R1 = Math.min(R1max, Math.max(0.8 * u, quietSpot(w, R1max, tmp, undefined, [0.08, 0.92]) * 1.15))
  b.x = tmp.x
  b.y = tmp.y
  b.heading = Math.PI / 2 + 0.35
  b.vx = b.vy = b.turn = b.sway = b.leanX = b.leanY = 0
  plantAtHome(wk)
  spinneret(w, w.spin)
  w.time = 10
  if (w.species.silk && w.silk.maxWebs > 0) {
    const finish = (web: Web) => {
      web.progress = 1
      web.building = false
      web.life = Number.POSITIVE_INFINITY
      if (w.silk.webs.length < w.silk.maxWebs) w.silk.webs.push(web)
    }
    const near = w.viewport ? w.anchors.filter((r) => isVisible(w, r)) : w.anchors
    finish(makeWeb(b.x, b.y, R1, w.rng, near, bounds, 0))
    // a second, smaller web in the next clearest spot (quietSpot keeps it off the first)
    const R2max = webRadius(w, 1.4 * u)
    const c = { x: 0, y: 0 }
    const R2 = Math.min(R2max, Math.max(0.7 * u, quietSpot(w, R2max, c) * 1.15))
    finish(makeWeb(c.x, c.y, R2, w.rng, near, bounds, 0))
    const keep = (t: Parameters<typeof addThread>[1]) => addThread(w.silk, { ...t, life: Number.POSITIVE_INFINITY })
    keep({ ax: b.x, ay: w.oy - 2, bx: b.x, by: b.y - R1, slack: 0, born: 0, life: 0, grow: 1, discA: false, discB: false })
    const up = c.y < w.oy + w.height / 2 ? 1 : -1 // hang it from the nearer of the top and bottom edges
    keep({ ax: c.x, ay: up > 0 ? w.oy - 2 : w.oy + w.height + 2, bx: c.x, by: c.y - up * R2 * 0.86, slack: 0, born: 0, life: 0, grow: 1, discA: false, discB: false })
    for (const from of [{ x: b.x - 1.8 * u, y: b.y + 0.9 * u }, { x: c.x + 1.2 * u, y: c.y + 0.6 * u }]) {
      const e = nearestEdge(near, from.x, from.y, 8 * u, w.rng)
      if (e) keep({ ax: from.x, ay: from.y, bx: e.x, by: e.y, slack: 0.06, born: 0, life: 0, grow: 1, discA: false, discB: true, rb: e.id })
    }
  }
  w.light.x = b.x - 2.2 * u
  w.light.y = b.y - 1.6 * u
  w.light.k = 0.8
}
