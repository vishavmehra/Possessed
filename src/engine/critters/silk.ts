/**
 * Silk: draglines pinned to the page as the spider travels, bridge lines cast to nearby elements, and
 * quick orb webs. Pure data + deterministic updates (randomness comes from the world's seeded rng).
 * Memory is bounded: at most `maxThreads` threads and `maxWebs` webs exist; old silk fades, then goes.
 */
import { range, type Rng } from '@/engine/particles/rng'

export interface Rect {
  x: number
  y: number
  w: number
  h: number
  /** stable identity of the page element it measures (threads pinned to it follow it, and go with it) */
  id?: number
}

export interface Thread {
  ax: number
  ay: number
  bx: number
  by: number
  /** extra rope relative to the horizontal span (0.04 = 4 %): sets the catenary sag */
  slack: number
  born: number
  life: number
  /** perpendicular sway (px) and its velocity: a damped spring kicked by the pointer and footfalls */
  sway: number
  swayV: number
  /** 0..1 while a bridge line shoots out from `a` to `b` */
  grow: number
  /** pinned with an attachment disc at a / b */
  discA: boolean
  discB: boolean
  /** id of the anchor element each end is pinned to (-1 = the bare wall / page) */
  ra: number
  rb: number
}

export type ThreadInit = Omit<Thread, 'sway' | 'swayV' | 'ra' | 'rb'> & { ra?: number; rb?: number }

export interface Web {
  cx: number
  cy: number
  /** nominal radius (culling) */
  r: number
  /** radial end points relative to the centre (x,y pairs) */
  radials: Float32Array
  /** capture spiral points relative to the centre, laid outside → in */
  spiral: Float32Array
  born: number
  life: number
  /** 0..1 build progress; spinning stops early if the spider is called away */
  progress: number
  building: boolean
  /** breathing/plucked displacement (fraction of radius) */
  sway: number
  swayV: number
}

export interface Silk {
  threads: Thread[]
  webs: Web[]
  maxThreads: number
  maxWebs: number
  /** where the trailing dragline is currently attached (null = not yet) */
  anchor: { x: number; y: number } | null
  /** anchor element id the live dragline starts on (-1 = wall) */
  anchorRef: number
  travel: number
  nextPin: number
  /** per anchor rect: was the spinneret inside it last step */
  inside: boolean[]
}

export const THREAD_LIFE: readonly [number, number] = [26, 40]
export const WEB_LIFE = 48
const FADE_OUT = 3.5

export function createSilk(maxThreads: number, maxWebs: number): Silk {
  return { threads: [], webs: [], maxThreads: Math.max(1, Math.floor(maxThreads)), maxWebs: Math.max(0, Math.floor(maxWebs)), anchor: null, anchorRef: -1, travel: 0, nextPin: 0, inside: [] }
}

/** Visible strength 0..1 of a thread/web at `time` (fade in, fade out at end of life). */
export function silkAlpha(born: number, life: number, time: number) {
  const age = time - born
  if (age < 0) return 0
  return Math.max(0, Math.min(1, age / 0.25, (life - age) / FADE_OUT))
}

export function addThread(silk: Silk, t: ThreadInit): Thread {
  const th: Thread = { ra: -1, rb: -1, ...t, sway: 0, swayV: 0 }
  while (silk.threads.length >= silk.maxThreads) silk.threads.shift()
  silk.threads.push(th)
  // start retiring the oldest well before the hard cap so eviction never pops visibly
  const soft = Math.floor(silk.maxThreads * 0.85)
  for (let i = 0; i < silk.threads.length - soft; i++) {
    const o = silk.threads[i]
    o.life = Math.min(o.life, t.born - o.born + FADE_OUT)
  }
  return th
}

export function setMaxThreads(silk: Silk, max: number) {
  silk.maxThreads = Math.max(1, Math.floor(max))
  if (silk.threads.length > silk.maxThreads) silk.threads.splice(0, silk.threads.length - silk.maxThreads)
}

/**
 * Sample a hanging thread A→B into `out` (n points, x/y interleaved), screen space (+y = down).
 * A true catenary: the rope is `1 + slack` times the horizontal span, so a level thread sags most and a
 * vertical one hangs straight. Endpoints are exact. Falls back to a straight line when nearly vertical.
 */
export function catenary(ax: number, ay: number, bx: number, by: number, slack: number, n: number, out: Float32Array | Float64Array | number[], offset = 0) {
  const last = offset + (n - 1) * 2
  const h = Math.abs(bx - ax)
  if (!(slack > 1e-5) || h < 0.5) {
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1)
      out[offset + i * 2] = ax + (bx - ax) * t
      out[offset + i * 2 + 1] = ay + (by - ay) * t
    }
  } else {
    const r = 1 + slack
    // solve sinh(ξ)/ξ = r (Newton from the series guess sinh ξ/ξ ≈ 1 + ξ²/6)
    let xi = Math.sqrt(6 * slack)
    for (let k = 0; k < 6; k++) {
      const f = Math.sinh(xi) - r * xi
      const fp = Math.cosh(xi) - r
      if (fp <= 1e-12) break
      xi -= f / fp
    }
    const a = h / (2 * xi)
    // left/right ordering in y-up space
    const left = ax <= bx
    const x1 = left ? ax : bx
    const y1 = left ? ay : by
    const x2 = left ? bx : ax
    const y2 = left ? by : ay
    const v = -(y2 - y1)
    const S = Math.sqrt(v * v + h * h * r * r)
    const x0 = (x1 + x2) / 2 - a * Math.atanh(v / S)
    const c1 = Math.cosh((x1 - x0) / a)
    for (let i = 0; i < n; i++) {
      const x = ax + (bx - ax) * (i / (n - 1))
      out[offset + i * 2] = x
      out[offset + i * 2 + 1] = y1 - a * (Math.cosh((x - x0) / a) - c1)
    }
  }
  out[offset] = ax
  out[offset + 1] = ay
  out[last] = bx
  out[last + 1] = by
}

// ───────────── dragline ─────────────

const inRect = (r: Rect, x: number, y: number) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h

/** First point where segment P→Q crosses the border of r (or null). */
export function crossRect(px: number, py: number, qx: number, qy: number, r: Rect): { x: number; y: number } | null {
  let best = Number.POSITIVE_INFINITY
  const dx = qx - px
  const dy = qy - py
  const tryT = (t: number) => {
    if (t >= 0 && t <= 1 && t < best) {
      const x = px + dx * t
      const y = py + dy * t
      if (x >= r.x - 1e-6 && x <= r.x + r.w + 1e-6 && y >= r.y - 1e-6 && y <= r.y + r.h + 1e-6) best = t
    }
  }
  if (dx !== 0) {
    tryT((r.x - px) / dx)
    tryT((r.x + r.w - px) / dx)
  }
  if (dy !== 0) {
    tryT((r.y - py) / dy)
    tryT((r.y + r.h - py) / dy)
  }
  return best <= 1 ? { x: px + dx * best, y: py + dy * best } : null
}

export function resetInside(silk: Silk, rects: readonly Rect[], x: number, y: number) {
  silk.inside = rects.map((r) => inRect(r, x, y))
}

/**
 * Trail silk from the spinneret (moving P→Q this step). Attaches the dragline every `pinEvery` px of travel
 * and wherever it crosses the border of an anchor rect, so threads hang between the page elements she crosses.
 */
export function trailDragline(silk: Silk, px: number, py: number, qx: number, qy: number, rects: readonly Rect[], rng: Rng, time: number, pinEvery: readonly [number, number], minGap: number) {
  if (!silk.anchor) {
    silk.anchor = { x: qx, y: qy }
    silk.travel = 0
    silk.nextPin = range(rng, pinEvery[0], pinEvery[1])
    resetInside(silk, rects, qx, qy)
    return
  }
  if (silk.inside.length !== rects.length) resetInside(silk, rects, px, py)
  for (let i = 0; i < rects.length; i++) {
    const now = inRect(rects[i], qx, qy)
    if (now !== silk.inside[i]) {
      silk.inside[i] = now
      const hit = crossRect(px, py, qx, qy, rects[i])
      if (hit && Math.hypot(hit.x - silk.anchor.x, hit.y - silk.anchor.y) > minGap) pin(silk, hit.x, hit.y, rng, time, pinEvery, true, rects[i].id ?? -1)
    }
  }
  silk.travel += Math.hypot(qx - px, qy - py)
  if (silk.travel >= silk.nextPin && Math.hypot(qx - silk.anchor.x, qy - silk.anchor.y) > minGap) pin(silk, qx, qy, rng, time, pinEvery, false)
}

/** Attach the dragline here: the hanging segment becomes a thread and a new one starts. */
export function pin(silk: Silk, x: number, y: number, rng: Rng, time: number, pinEvery: readonly [number, number], disc: boolean, ref = -1) {
  const a = silk.anchor
  if (a) {
    addThread(silk, { ax: a.x, ay: a.y, bx: x, by: y, slack: range(rng, 0.012, 0.05), born: time, life: range(rng, THREAD_LIFE[0], THREAD_LIFE[1]), grow: 1, discA: true, discB: disc, ra: silk.anchorRef, rb: ref })
  }
  silk.anchor = { x, y }
  silk.anchorRef = ref
  silk.travel = 0
  silk.nextPin = range(rng, pinEvery[0], pinEvery[1])
}

/** Closest point on the border of any rect within `maxDist` of (x,y), excluding rects containing it. */
export function nearestEdge(rects: readonly Rect[], x: number, y: number, maxDist: number, rng: Rng): { x: number; y: number; id: number } | null {
  let best: { x: number; y: number; id: number } | null = null
  let bestD = maxDist
  for (const r of rects) {
    if (inRect(r, x, y)) continue
    // closest point on the rect, then nudged along the edge so lines fan out instead of all hitting corners
    let cx = Math.max(r.x, Math.min(x, r.x + r.w))
    let cy = Math.max(r.y, Math.min(y, r.y + r.h))
    const d = Math.hypot(cx - x, cy - y)
    if (d < bestD && d > 4) {
      const j = range(rng, -0.25, 0.25)
      if (cy === r.y || cy === r.y + r.h) cx = Math.max(r.x, Math.min(r.x + r.w, cx + j * r.w))
      else cy = Math.max(r.y, Math.min(r.y + r.h, cy + j * r.h))
      bestD = d
      best = { x: cx, y: cy, id: r.id ?? -1 }
    }
  }
  return best
}

// ───────────── orb webs ─────────────

/** Distance along the ray (ox,oy)+t(dx,dy) to the first rect/bounds border it meets, or Infinity. */
function rayHit(ox: number, oy: number, dx: number, dy: number, rects: readonly Rect[], bounds: Rect): number {
  let best = Number.POSITIVE_INFINITY
  const test = (r: Rect) => {
    const cand = [dx !== 0 ? (r.x - ox) / dx : -1, dx !== 0 ? (r.x + r.w - ox) / dx : -1, dy !== 0 ? (r.y - oy) / dy : -1, dy !== 0 ? (r.y + r.h - oy) / dy : -1]
    for (const t of cand) {
      if (!(t > 1e-3) || t >= best) continue
      const x = ox + dx * t
      const y = oy + dy * t
      if (x >= r.x - 0.5 && x <= r.x + r.w + 0.5 && y >= r.y - 0.5 && y <= r.y + r.h + 0.5) best = t
    }
  }
  test(bounds)
  for (const r of rects) if (!inRect(r, ox, oy)) test(r)
  return best
}

/**
 * Lay out an orb web around (cx,cy): irregular radials (snapped to nearby element edges when one is in
 * reach, so the web is slung between real page elements) and a polygonal capture spiral.
 */
export function makeWeb(cx: number, cy: number, radius: number, rng: Rng, rects: readonly Rect[], bounds: Rect, time: number): Web {
  const n = Math.floor(range(rng, 11, 16))
  const rot = range(rng, 0, Math.PI * 2)
  const radials = new Float32Array(n * 2)
  const len: number[] = []
  for (let i = 0; i < n; i++) {
    const ang = rot + (i / n) * Math.PI * 2 + range(rng, -0.12, 0.12)
    const dx = Math.cos(ang)
    const dy = Math.sin(ang)
    let l = radius * range(rng, 0.78, 1.08)
    const hit = rayHit(cx, cy, dx, dy, rects, bounds)
    if (hit < radius * 1.45) l = Math.max(radius * 0.25, hit)
    len.push(l)
    radials[i * 2] = dx * l
    radials[i * 2 + 1] = dy * l
  }
  // spiral: radius grows a pitch per turn; segments only where both radials are long enough
  const rIn = radius * 0.2
  const pitch = radius * range(rng, 0.075, 0.095)
  const pts: number[] = []
  for (let k = 0; ; k++) {
    const i = k % n
    const r = rIn + (k / n) * pitch
    if (r > radius * 1.1) break
    if (r < len[i] * 0.9) {
      pts.push(radials[i * 2] * (r / len[i]), radials[i * 2 + 1] * (r / len[i]))
    } else if (pts.length && !Number.isNaN(pts[pts.length - 1])) {
      pts.push(Number.NaN, Number.NaN) // gap: break the polyline
    }
  }
  // spiders lay the capture spiral from the outside in: reverse so progress reveals it that way
  const spiral = new Float32Array(pts.length)
  for (let p = 0; p < pts.length; p += 2) {
    spiral[p] = pts[pts.length - 2 - p]
    spiral[p + 1] = pts[pts.length - 1 - p]
  }
  return { cx, cy, r: radius * 1.1, radials, spiral, born: time, life: WEB_LIFE, progress: 0, building: true, sway: 0, swayV: 0 }
}

export function addWeb(silk: Silk, web: Web) {
  if (silk.maxWebs <= 0) return
  while (silk.webs.length >= silk.maxWebs) silk.webs.shift()
  silk.webs.push(web)
}

/** Fraction of the web build given to radials and frame; the rest lays the spiral. */
export const WEB_RADIAL_PHASE = 0.32

/** Current spinning point of a web under construction (relative to its centre), for the spider to face. */
export function webGrowthPoint(web: Web, out: { x: number; y: number }) {
  const n = web.radials.length / 2
  if (web.progress < WEB_RADIAL_PHASE) {
    const i = Math.min(n - 1, Math.floor((web.progress / WEB_RADIAL_PHASE) * n))
    out.x = web.radials[i * 2]
    out.y = web.radials[i * 2 + 1]
    return
  }
  const m = web.spiral.length / 2
  let j = Math.min(m - 1, Math.floor(((web.progress - WEB_RADIAL_PHASE) / (1 - WEB_RADIAL_PHASE)) * m))
  while (j > 0 && Number.isNaN(web.spiral[j * 2])) j--
  out.x = web.spiral[j * 2] || 0
  out.y = web.spiral[j * 2 + 1] || 0
}

// ───────────── per-step update ─────────────

/**
 * Age, retire and vibrate silk. `kx,ky,kvx,kvy` is a disturbance (the pointer); fast motion near a thread
 * plucks it. Threads hang still otherwise; a gentle ambient drift is added at draw time.
 */
export function stepSilk(silk: Silk, dt: number, time: number, kx: number, kvx: number, ky: number, kvy: number, reach: number) {
  const ks = Math.hypot(kvx, kvy)
  const pluck = ks > 260 && Number.isFinite(kx)
  for (let i = silk.threads.length - 1; i >= 0; i--) {
    const t = silk.threads[i]
    if (time - t.born > t.life) {
      silk.threads.splice(i, 1)
      continue
    }
    if (t.grow < 1) t.grow = Math.min(1, t.grow + dt / 0.22)
    if (pluck) {
      const mx = (t.ax + t.bx) / 2
      const my = (t.ay + t.by) / 2
      const d = Math.hypot(kx - mx, ky - my)
      if (d < reach) {
        const len = Math.hypot(t.bx - t.ax, t.by - t.ay) || 1
        const nx = -(t.by - t.ay) / len
        const ny = (t.bx - t.ax) / len
        const push = (kvx * nx + kvy * ny) * 0.012 * (1 - d / reach)
        t.swayV += Math.max(-25, Math.min(25, push))
      }
    }
    t.swayV += (-t.sway * 38 - t.swayV * 2.6) * dt
    t.sway += t.swayV * dt
    // silk is under tension: a pluck bends it a little, it never loops
    const lim = Math.min(18, 0.05 * Math.hypot(t.bx - t.ax, t.by - t.ay))
    if (t.sway > lim || t.sway < -lim) {
      t.sway = Math.max(-lim, Math.min(lim, t.sway))
      t.swayV *= -0.3
    }
  }
  for (let i = silk.webs.length - 1; i >= 0; i--) {
    const w = silk.webs[i]
    if (time - w.born > w.life) {
      silk.webs.splice(i, 1)
      continue
    }
    if (pluck && Math.hypot(kx - w.cx, ky - w.cy) < reach * 2.2) w.swayV += Math.min(0.08, ks / 30000)
    w.swayV += (-w.sway * 45 - w.swayV * 3.2) * dt
    w.sway = Math.max(-0.12, Math.min(0.12, w.sway + w.swayV * dt))
  }
}

// ───────────── page anchors that move, vanish or scroll away ─────────────

/**
 * The anchor elements were re-measured (`prev` → `next`, matched by id). Every thread end pinned to an element
 * follows it (same relative spot on its box, so a resized element keeps its silk on its border); a thread pinned
 * to an element that is gone goes with it. The live dragline start is released to the wall instead.
 */
export function reanchorSilk(silk: Silk, prev: readonly Rect[], next: readonly Rect[]) {
  const before = new Map<number, Rect>()
  for (const r of prev) if (r.id !== undefined) before.set(r.id, r)
  const after = new Map<number, Rect>()
  for (const r of next) if (r.id !== undefined) after.set(r.id, r)
  const move = (ref: number, x: number, y: number, out: { x: number; y: number }) => {
    const a = before.get(ref)
    const b = after.get(ref)!
    out.x = a && a.w > 0 ? b.x + ((x - a.x) / a.w) * b.w : x
    out.y = a && a.h > 0 ? b.y + ((y - a.y) / a.h) * b.h : y
  }
  const p = { x: 0, y: 0 }
  for (let i = silk.threads.length - 1; i >= 0; i--) {
    const t = silk.threads[i]
    if ((t.ra >= 0 && !after.has(t.ra)) || (t.rb >= 0 && !after.has(t.rb))) {
      silk.threads.splice(i, 1)
      continue
    }
    if (t.ra >= 0) {
      move(t.ra, t.ax, t.ay, p)
      t.ax = p.x
      t.ay = p.y
    }
    if (t.rb >= 0) {
      move(t.rb, t.bx, t.by, p)
      t.bx = p.x
      t.by = p.y
    }
  }
  if (silk.anchor && silk.anchorRef >= 0) {
    if (after.has(silk.anchorRef)) move(silk.anchorRef, silk.anchor.x, silk.anchor.y, silk.anchor)
    else silk.anchorRef = -1
  }
}

/** How far (px) a box lies outside `view` (0 when they overlap). */
export function outside(view: Rect, x0: number, y0: number, x1: number, y1: number) {
  const dx = Math.max(view.x - x1, x0 - (view.x + view.w), 0)
  const dy = Math.max(view.y - y1, y0 - (view.y + view.h), 0)
  return Math.max(dx, dy)
}

/**
 * Silk that has scrolled far out of the viewport is recycled: beyond half a screen it starts fading (so it is
 * gone by the time anyone scrolls back), beyond a screen and a half it is removed outright.
 */
export function cullSilk(silk: Silk, view: Rect, time: number) {
  const fadeAt = view.h * 0.5
  const dropAt = view.h * 1.5
  for (let i = silk.threads.length - 1; i >= 0; i--) {
    const t = silk.threads[i]
    const d = outside(view, Math.min(t.ax, t.bx), Math.min(t.ay, t.by), Math.max(t.ax, t.bx), Math.max(t.ay, t.by) + 0.05 * Math.abs(t.bx - t.ax))
    if (d > dropAt) silk.threads.splice(i, 1)
    else if (d > fadeAt) t.life = Math.min(t.life, time - t.born + FADE_OUT)
  }
  for (let i = silk.webs.length - 1; i >= 0; i--) {
    const w = silk.webs[i]
    const d = outside(view, w.cx - w.r, w.cy - w.r, w.cx + w.r, w.cy + w.r)
    if (d > dropAt) silk.webs.splice(i, 1)
    else if (d > fadeAt && Number.isFinite(w.life)) w.life = Math.min(w.life, time - w.born + FADE_OUT)
  }
}
