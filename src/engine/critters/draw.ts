/**
 * Canvas 2D renderer for a critter world. Reads world state, never writes it. The body plates are
 * painted once into small sprites (per scale/dpr/theme) and stamped each frame; legs, silk and lighting
 * are batched into a handful of paths so a frame costs a few dozen draw calls regardless of silk count.
 * Lighting: a fixed key light from the top-left casts every shadow; the pointer is a lantern that slides
 * the gloss across her abdomen and makes nearby silk and dew catch the light.
 * Coordinates: the world may live in page space (viewport mode); the renderer draws with the viewport origin
 * subtracted and skips silk that is off screen. The caller clears the canvas once per frame (clearCanvas).
 */
import { mulberry32 } from '@/engine/particles/rng'
import type { PaletteName } from '@/styles/tokens'
import type { World } from './world'
import { catenary, silkAlpha, webGrowthPoint, WEB_RADIAL_PHASE, type Web } from './silk'

export type CritterPalette = Record<PaletteName, string>

/** shadow offset per px of height (key light top-left) */
export const SHX = 0.42
export const SHY = 0.7
const N = 12 // samples per hanging thread

const rgbaCache = new Map<string, string>()
export function rgba(hex: string, a: number): string {
  const q = Math.round(Math.max(0, Math.min(1, a)) * 100)
  const key = hex + q
  let v = rgbaCache.get(key)
  if (!v) {
    const n = Number.parseInt(hex.slice(1), 16)
    v = `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${q / 100})`
    if (rgbaCache.size > 2000) rgbaCache.clear()
    rgbaCache.set(key, v)
  }
  return v
}
export function mix(a: string, b: string, t: number) {
  const x = Number.parseInt(a.slice(1), 16)
  const y = Number.parseInt(b.slice(1), 16)
  const ch = (s: number) => Math.round(((x >> s) & 255) * (1 - t) + ((y >> s) & 255) * t)
  return `#${((ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).padStart(6, '0')}`
}

interface Sprites {
  key: string
  abdomen: HTMLCanvasElement
  head: HTMLCanvasElement
  shadow: HTMLCanvasElement
  /** sprite half-size in css px */
  aHalf: number
  hHalf: number
  sHalfX: number
  sHalfY: number
}

export interface Light {
  x: number
  y: number
  k: number
}

/** Wipe the whole canvas (device pixels). Call once per frame before drawing any critter. */
export function clearCanvas(ctx: CanvasRenderingContext2D) {
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height)
}

/** Silk thickness follows her size (thinner on a phone-sized spider, never hairline-invisible). */
export const silkWidth = (u: number) => Math.min(1.2, Math.max(0.7, Math.sqrt(u / 84)))

export interface Renderer {
  draw(ctx: CanvasRenderingContext2D, w: World, dpr: number, pal: CritterPalette): void
  dispose(): void
}

export function createRenderer(): Renderer {
  let sprites: Sprites | null = null
  let pts = new Float32Array(0)

  const getSprites = (w: World, dpr: number, pal: CritterPalette) => {
    const u = w.walker.u
    const key = `${u.toFixed(2)}|${dpr}|${pal.void}|${pal.ecto}|${pal.violet}`
    if (sprites?.key === key) return sprites
    sprites = paintSprites(w, u, dpr, pal, key)
    return sprites
  }

  return {
    draw(ctx, w, dpr, pal) {
      ctx.setTransform(dpr, 0, 0, dpr, -w.ox * dpr, -w.oy * dpr)
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      const need = (w.silk.threads.length + 2) * N * 2
      if (pts.length < need) pts = new Float32Array(need * 2)
      const light = lightGradient(ctx, w, pal)
      for (const web of w.silk.webs) {
        if (web.cx + web.r < w.ox || web.cx - web.r > w.ox + w.width || web.cy + web.r < w.oy || web.cy - web.r > w.oy + w.height) continue
        drawWeb(ctx, web, w, pal, light)
      }
      drawThreads(ctx, w, pal, light, pts)
      drawCritter(ctx, w, pal, getSprites(w, dpr, pal))
    },
    dispose() {
      if (sprites) for (const c of [sprites.abdomen, sprites.head, sprites.shadow]) c.width = c.height = 0
      sprites = null
      pts = new Float32Array(0)
    },
  }
}

export function lightGradient(ctx: CanvasRenderingContext2D, w: { light: Light; walker: { u: number } }, pal: CritterPalette) {
  const { x, y, k } = w.light
  const r = Math.max(140, 3.4 * w.walker.u)
  const g = ctx.createRadialGradient(x, y, 0, x, y, r)
  g.addColorStop(0, rgba(pal.bone, 0.95 * k))
  g.addColorStop(0.18, rgba(pal.bone, 0.55 * k))
  g.addColorStop(0.55, rgba(pal.bone, 0.14 * k))
  g.addColorStop(1, rgba(pal.bone, 0))
  return g
}

// ───────────── silk ─────────────

function drawThreads(ctx: CanvasRenderingContext2D, w: World, pal: CritterPalette, light: CanvasGradient, pts: Float32Array) {
  const s = w.silk
  const time = w.time
  const T = s.threads
  const alphas: number[] = []
  const vx0 = w.ox - 40
  const vx1 = w.ox + w.width + 40
  const vy0 = w.oy - 40
  const vy1 = w.oy + w.height + 40
  // sample every thread once (threads entirely off screen are skipped: alpha 0 keeps them out of every path)
  for (let i = 0; i < T.length; i++) {
    const t = T[i]
    if (Math.max(t.ax, t.bx) < vx0 || Math.min(t.ax, t.bx) > vx1 || Math.max(t.ay, t.by) + 0.05 * Math.abs(t.bx - t.ax) < vy0 || Math.min(t.ay, t.by) > vy1) {
      alphas.push(0)
      continue
    }
    const g = t.grow < 1 ? 1 - (1 - t.grow) ** 3 : 1
    const bx = t.ax + (t.bx - t.ax) * g
    const by = t.ay + (t.by - t.ay) * g
    const age = time - t.born
    // fresh silk is taut; it relaxes as it ages, and a line still shooting out is straight
    const slack = (t.slack + Math.min(0.05, age * 0.0015)) * g * g
    const o = i * N * 2
    catenary(t.ax, t.ay, bx, by, slack, N, pts, o)
    const dx = bx - t.ax
    const dy = by - t.ay
    const len = Math.hypot(dx, dy) || 1
    const sway = t.sway + Math.sin(time * 0.8 + t.born * 7.3) * Math.min(1.6, len / 160)
    if (Math.abs(sway) > 0.05) {
      const nx = (-dy / len) * sway
      const ny = (dx / len) * sway
      for (let j = 1; j < N - 1; j++) {
        const f = Math.sin((Math.PI * j) / (N - 1))
        pts[o + j * 2] += nx * f
        pts[o + j * 2 + 1] += ny * f
      }
    }
    alphas.push(silkAlpha(t.born, t.life, time) * presence(w, (t.ax + bx) / 2, (t.ay + by) / 2, age))
  }
  // live dragline (spinneret → last attachment) and the rappel line
  let live = 0
  const sp = w.spin
  if (w.rappel) {
    catenary(w.rappel.x0, w.rappel.topY, sp.x, sp.y, 0, N, pts, T.length * N * 2)
    live = 1
  } else if (s.anchor && Math.hypot(sp.x - s.anchor.x, sp.y - s.anchor.y) > 2) {
    catenary(s.anchor.x, s.anchor.y, sp.x, sp.y, 0.008, N, pts, T.length * N * 2)
    live = 1
  }

  const path = (filter: (i: number) => boolean) => {
    ctx.beginPath()
    for (let i = 0; i < T.length + live; i++) {
      if (!filter(i)) continue
      const o = i * N * 2
      ctx.moveTo(pts[o], pts[o + 1])
      for (let j = 1; j < N; j++) ctx.lineTo(pts[o + j * 2], pts[o + j * 2 + 1])
    }
  }
  const base = 0.62
  const sw = silkWidth(w.walker.u)
  for (let level = 1; level <= 5; level++) {
    path((i) => (i < T.length ? Math.ceil(alphas[i] * 5) === level : level === 5))
    ctx.lineWidth = (level >= 4 ? 0.95 : 0.75) * sw
    ctx.strokeStyle = rgba(pal.bone, (base * level) / 5)
    ctx.stroke()
  }
  // light catch: where the lantern is closest, the thread is perpendicular to it: that is where it shines
  path((i) => (i < T.length ? alphas[i] > 0.2 : true))
  ctx.strokeStyle = light
  ctx.lineWidth = 1.1 * sw
  ctx.stroke()
  // attachment discs
  ctx.beginPath()
  for (let i = 0; i < T.length; i++) {
    const t = T[i]
    if (alphas[i] < 0.25) continue
    const o = i * N * 2
    if (t.discA) disc(ctx, pts[o], pts[o + 1])
    if (t.discB && t.grow >= 1) disc(ctx, pts[o + (N - 1) * 2], pts[o + (N - 1) * 2 + 1])
  }
  ctx.fillStyle = rgba(pal.bone, 0.5)
  ctx.fill()
}

/**
 * Silk reads brightest where she is and where she has just been: 0.35 far away and old, 1 at her side or
 * fresh off the spinnerets.
 */
function presence(w: World, x: number, y: number, age: number) {
  const b = w.walker.body
  const near = Math.exp(-Math.hypot(x - b.x, y - b.y) / (3.2 * w.walker.u))
  const fresh = Math.exp(-age / 7)
  return 0.35 + 0.65 * Math.max(near, fresh)
}

function disc(ctx: CanvasRenderingContext2D, x: number, y: number) {
  ctx.moveTo(x + 1.3, y)
  ctx.arc(x, y, 1.3, 0, Math.PI * 2)
}

const gp = { x: 0, y: 0 }
let seg = new Float32Array(64) // per leg: hip, knee, ankle, foot (x,y)
let hts = new Float32Array(32) // per leg: heights of those points above the page

/** Tapered outline of leg i (joints at seg, half-widths hw), optionally projected by height (shadow). */
export function limb(ctx: CanvasRenderingContext2D, P: Float32Array, Hh: Float32Array | null, i: number, hw: number[], k: number, sx: number, sy: number) {
  const o = i * 8
  const px = (j: number) => P[o + j * 2] + (Hh ? sx * Hh[i * 4 + j] : 0)
  const py = (j: number) => P[o + j * 2 + 1] + (Hh ? sy * Hh[i * 4 + j] : 0)
  const lx: number[] = []
  const ly: number[] = []
  const rx: number[] = []
  const ry: number[] = []
  for (let j = 0; j < 4; j++) {
    const a = Math.max(0, j - 1)
    const b = Math.min(3, j + 1)
    let tx = px(b) - px(a)
    let ty = py(b) - py(a)
    const tl = Math.hypot(tx, ty) || 1
    tx /= tl
    ty /= tl
    // mitre: keep the limb's width through a bent joint
    let m = 1
    if (j > 0 && j < 3) {
      const sxl = px(j + 1) - px(j)
      const syl = py(j + 1) - py(j)
      const sl = Math.hypot(sxl, syl) || 1
      m = 1 / Math.max(0.6, (tx * sxl + ty * syl) / sl)
    }
    const w = hw[j] * k * m
    lx.push(px(j) - ty * w)
    ly.push(py(j) + tx * w)
    rx.push(px(j) + ty * w)
    ry.push(py(j) - tx * w)
  }
  ctx.moveTo(lx[0], ly[0])
  ctx.lineTo(lx[1], ly[1])
  ctx.quadraticCurveTo(lx[2], ly[2], (lx[2] + lx[3]) / 2, (ly[2] + ly[3]) / 2)
  ctx.lineTo(px(3), py(3))
  ctx.lineTo((rx[2] + rx[3]) / 2, (ry[2] + ry[3]) / 2)
  ctx.quadraticCurveTo(rx[2], ry[2], rx[1], ry[1])
  ctx.lineTo(rx[0], ry[0])
  ctx.closePath()
}

/** Centre lines of every leg, offset towards (dx,dy) by `k` × half-width: used for highlight and rim. */
export function spine(ctx: CanvasRenderingContext2D, P: Float32Array, n: number, hw: number[], dx: number, dy: number, k: number) {
  ctx.beginPath()
  for (let i = 0; i < n; i++) {
    const o = i * 8
    ctx.moveTo(P[o] + dx * hw[0] * k, P[o + 1] + dy * hw[0] * k)
    ctx.lineTo(P[o + 2] + dx * hw[1] * k, P[o + 3] + dy * hw[1] * k)
    ctx.quadraticCurveTo(P[o + 4] + dx * hw[2] * k, P[o + 5] + dy * hw[2] * k, P[o + 6] * 0.6 + P[o + 4] * 0.4 + dx * hw[3] * k, P[o + 7] * 0.6 + P[o + 5] * 0.4 + dy * hw[3] * k)
  }
}

function drawWeb(ctx: CanvasRenderingContext2D, web: Web, w: World, pal: CritterPalette, light: CanvasGradient) {
  const fade = silkAlpha(web.born, web.life, w.time) * presence(w, web.cx, web.cy, w.time - web.born)
  if (fade <= 0) return
  const n = web.radials.length / 2
  const R = web.radials
  const S = web.spiral
  const k = 1 + web.sway * 0.05
  const sag = web.sway * 3
  const cx = web.cx
  const cy = web.cy
  const X = (x: number) => cx + x * k
  const Y = (x: number, y: number) => cy + y * k + sag * (Math.abs(x) + Math.abs(y)) * 0.01
  const rp = Math.min(1, web.progress / WEB_RADIAL_PHASE)
  const laid = Math.floor(rp * n)
  const frac = rp * n - laid

  // radials + frame
  ctx.beginPath()
  for (let i = 0; i < Math.min(n, laid + 1); i++) {
    const f = i < laid ? 1 : frac
    if (f <= 0) continue
    ctx.moveTo(cx, cy)
    ctx.lineTo(X(R[i * 2] * f), Y(R[i * 2] * f, R[i * 2 + 1] * f))
  }
  for (let i = 1; i <= (rp >= 1 ? n : laid - 1); i++) {
    const a = i - 1
    const b = i % n
    ctx.moveTo(X(R[a * 2]), Y(R[a * 2], R[a * 2 + 1]))
    ctx.lineTo(X(R[b * 2]), Y(R[b * 2], R[b * 2 + 1]))
  }
  const sw = silkWidth(w.walker.u)
  ctx.lineWidth = 0.8 * sw
  ctx.strokeStyle = rgba(pal.bone, 0.5 * fade)
  ctx.stroke()
  ctx.strokeStyle = light
  ctx.globalAlpha = fade
  ctx.lineWidth = sw
  ctx.stroke()
  ctx.globalAlpha = 1

  // capture spiral, laid outside → in
  const m = S.length / 2
  const shown = web.progress <= WEB_RADIAL_PHASE ? 0 : Math.floor(((web.progress - WEB_RADIAL_PHASE) / (1 - WEB_RADIAL_PHASE)) * m)
  if (shown > 1) {
    ctx.beginPath()
    let pen = false
    for (let j = 0; j < shown; j++) {
      const x = S[j * 2]
      const y = S[j * 2 + 1]
      if (Number.isNaN(x)) {
        pen = false
        continue
      }
      if (pen) ctx.lineTo(X(x), Y(x, y))
      else ctx.moveTo(X(x), Y(x, y))
      pen = true
    }
    ctx.lineWidth = 0.65 * sw
    ctx.strokeStyle = rgba(pal.bone, 0.4 * fade)
    ctx.stroke()
    ctx.strokeStyle = light
    ctx.globalAlpha = fade
    ctx.lineWidth = 0.9 * sw
    ctx.stroke()
    // dew: beads on the sticky spiral, visible only where the lantern reaches
    ctx.beginPath()
    for (let j = 1; j < shown; j += 2) {
      const x = S[j * 2]
      if (Number.isNaN(x)) continue
      const px = X(x)
      const py = Y(x, S[j * 2 + 1])
      ctx.moveTo(px + 1.1, py)
      ctx.arc(px, py, 1.1, 0, Math.PI * 2)
    }
    ctx.fillStyle = light
    ctx.fill()
    ctx.globalAlpha = 1
  }

  // the bright point where silk is being laid right now
  if (web.building) {
    webGrowthPoint(web, gp)
    const px = X(gp.x)
    const py = Y(gp.x, gp.y)
    ctx.beginPath()
    ctx.arc(px, py, 1.6, 0, Math.PI * 2)
    ctx.fillStyle = rgba(pal.bone, 0.9)
    ctx.fill()
  }
}

// ───────────── the critter ─────────────

function drawCritter(ctx: CanvasRenderingContext2D, w: World, pal: CritterPalette, sp: Sprites) {
  const wk = w.walker
  const b = wk.body
  const u = wk.u
  const g = w.species.gait
  const z = b.z
  const ox = b.x + b.leanX
  const oy = b.y + b.leanY
  const zs = 1 + (z - 1) * 0.06
  const bodyH = g.bodyHeight * u * z

  // ── back light: a faint violet bloom on the wall behind her separates the dark body from the void ──
  {
    const r = 1.9 * u
    const bl = ctx.createRadialGradient(ox, oy, 0, ox, oy, r)
    bl.addColorStop(0, rgba(pal.violet, 0.12))
    bl.addColorStop(0.45, rgba(pal.violet, 0.05))
    bl.addColorStop(1, rgba(pal.violet, 0))
    ctx.fillStyle = bl
    ctx.fillRect(ox - r, oy - r, r * 2, r * 2)
  }

  // ── body shadow (soft sprite, further and fainter the higher she is) ──
  const sh = 1 + Math.max(0, z - 1) * 0.35
  ctx.save()
  ctx.globalAlpha = Math.min(0.85, 0.75 / Math.max(1, z * z * 0.8))
  ctx.translate(ox + SHX * bodyH, oy + SHY * bodyH)
  ctx.rotate(b.heading)
  ctx.scale(sh, sh)
  ctx.drawImage(sp.shadow, -sp.sHalfX, -sp.sHalfY, sp.sHalfX * 2, sp.sHalfY * 2)
  ctx.restore()

  // ── legs: tapered, slightly arched limbs; one filled path for all legs, then light and rim ──
  const L = wk.legs
  const n = L.length
  if (seg.length < n * 8) {
    seg = new Float32Array(n * 8)
    hts = new Float32Array(n * 4)
  }
  for (let i = 0; i < n; i++) {
    const leg = L[i]
    const { kx, ky, ex, ey } = leg
    const lx = ex - kx
    const ly = ey - ky
    // the lower leg arches a little further out, so hip-knee-foot reads as one curved limb
    const kink = 0.07 * leg.bend
    const o = i * 8
    seg[o] = leg.hx
    seg[o + 1] = leg.hy
    seg[o + 2] = kx
    seg[o + 3] = ky
    seg[o + 4] = kx + lx * 0.5 - ly * kink
    seg[o + 5] = ky + ly * 0.5 + lx * kink
    seg[o + 6] = ex
    seg[o + 7] = ey
    hts[i * 4] = bodyH * 0.85
    hts[i * 4 + 1] = leg.kz
    hts[i * 4 + 2] = leg.kz * 0.45 + leg.lift * 0.55
    hts[i * 4 + 3] = leg.lift
  }
  const HW = [0.046 * u, 0.037 * u, 0.024 * u, 0.009 * u]
  // shadow: the same limbs projected by their height (knees high, planted feet touch their shadow)
  ctx.beginPath()
  for (let i = 0; i < n; i++) limb(ctx, seg, hts, i, HW, 1.1, SHX, SHY)
  ctx.fillStyle = rgba(pal.ink, Math.min(0.5, 0.5 / Math.max(1, z * 0.9)))
  ctx.fill()
  const legBase = mix(pal.ink, pal.tomb, 0.85)
  ctx.beginPath()
  for (let i = 0; i < n; i++) limb(ctx, seg, null, i, HW, 1, 0, 0)
  ctx.fillStyle = legBase
  ctx.fill()
  // soft specular band towards the key light (wide + faint, then narrow), faint violet rim on the far edge
  spine(ctx, seg, n, HW, -0.55, -0.75, 0.3)
  ctx.lineWidth = Math.max(0.8, 0.036 * u)
  ctx.strokeStyle = rgba(pal.ash, 0.07)
  ctx.stroke()
  spine(ctx, seg, n, HW, -0.55, -0.75, 0.38)
  ctx.lineWidth = Math.max(0.5, 0.012 * u)
  ctx.strokeStyle = rgba(pal.ash, 0.2)
  ctx.stroke()
  spine(ctx, seg, n, HW, 0.55, 0.75, 0.62)
  ctx.lineWidth = Math.max(0.6, 0.012 * u)
  ctx.strokeStyle = rgba(pal.violet, 0.42)
  ctx.stroke()
  // knees catch the light
  ctx.beginPath()
  for (let i = 0; i < n; i++) {
    const kx = seg[i * 8 + 2] - 0.012 * u
    const ky = seg[i * 8 + 3] - 0.016 * u
    ctx.moveTo(kx + 0.016 * u, ky)
    ctx.arc(kx, ky, 0.016 * u, 0, Math.PI * 2)
  }
  ctx.fillStyle = rgba(pal.ash, 0.3)
  ctx.fill()
  ctx.beginPath()
  const spl = 0.045 * u
  for (let i = 0; i < L.length; i++) {
    const o = i * 8
    for (let s = 1; s < 3; s++) {
      const x0 = seg[o + s * 2]
      const y0 = seg[o + s * 2 + 1]
      const dx = seg[o + s * 2 + 2] - x0
      const dy = seg[o + s * 2 + 3] - y0
      const l = Math.hypot(dx, dy) || 1
      for (let q = 1; q <= 3; q++) {
        const t = q / 4
        const side = q % 2 ? 1 : -1
        const px = x0 + dx * t
        const py = y0 + dy * t
        // bristles rake towards the foot
        ctx.moveTo(px, py)
        ctx.lineTo(px + ((dx * 0.8 - dy * 0.6 * side) / l) * spl, py + ((dy * 0.8 + dx * 0.6 * side) / l) * spl)
      }
    }
  }
  ctx.lineWidth = Math.max(0.5, 0.01 * u)
  ctx.strokeStyle = rgba(pal.rune, 0.9)
  ctx.stroke()

  // ── pedipalps: feel the ground while she rests, swing with the gait when she runs ──
  const sp2 = Math.hypot(b.vx, b.vy) / (w.species.motion.chaseSpeed * u)
  const H = w.species.head
  const c = Math.cos(b.heading)
  const s = Math.sin(b.heading)
  ctx.beginPath()
  const palp: number[] = []
  for (const side of [-1, 1]) {
    const bx = (H.x + H.rx * 0.8) * u
    const by = H.ry * 0.42 * u * side
    const x0 = ox + bx * c - by * s
    const y0 = oy + bx * s + by * c
    const agitated = wk.raise > 0.2
    const wig =
      sp2 > 0.08 || agitated
        ? (agitated ? 0.35 : 0.28) * Math.sin(w.time * (agitated ? 11 : 15) + (side > 0 ? Math.PI : 0))
        : 0.2 * Math.sin(w.time * 4.3 + side * 1.9) ** 3
    const a1 = b.heading + side * (0.5 + wig)
    const x1 = x0 + Math.cos(a1) * 0.12 * u
    const y1 = y0 + Math.sin(a1) * 0.12 * u
    const a2 = a1 - side * 0.55
    const x2 = x1 + Math.cos(a2) * 0.1 * u
    const y2 = y1 + Math.sin(a2) * 0.1 * u
    palp.push(x0, y0, x1, y1, x2, y2)
    ctx.moveTo(x0, y0)
    ctx.lineTo(x1, y1)
    ctx.lineTo(x2, y2)
  }
  ctx.lineWidth = 0.034 * u
  ctx.strokeStyle = legBase
  ctx.stroke()
  ctx.beginPath()
  for (let i = 0; i < 2; i++) {
    const x = palp[i * 6 + 4]
    const y = palp[i * 6 + 5]
    ctx.moveTo(x + 0.022 * u, y)
    ctx.arc(x, y, 0.022 * u, 0, Math.PI * 2)
  }
  ctx.fillStyle = legBase
  ctx.fill()

  // ── abdomen ──
  const A = w.species.abdomen
  const aRot = b.heading + b.sway
  const breathe = 1 + 0.018 * Math.sin(w.time * 2.1)
  const acx = ox + Math.cos(aRot) * A.x * u
  const acy = oy + Math.sin(aRot) * A.x * u
  stamp(ctx, sp.abdomen, sp.aHalf, acx, acy, aRot, zs * breathe)
  gloss(ctx, w.light, u, pal, acx, acy, A.rx * u * zs * breathe, A.ry * u * zs * breathe, aRot, 1)

  // ── cephalothorax ──
  const hcx = ox + c * H.x * u
  const hcy = oy + s * H.x * u
  stamp(ctx, sp.head, sp.hHalf, hcx, hcy, b.heading, zs)
  gloss(ctx, w.light, u, pal, hcx, hcy, H.rx * u * zs, H.ry * u * zs, b.heading, 0.6)
}

export function stamp(ctx: CanvasRenderingContext2D, img: HTMLCanvasElement, half: number, x: number, y: number, rot: number, k: number) {
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(rot)
  ctx.scale(k, k)
  ctx.drawImage(img, -half, -half, half * 2, half * 2)
  ctx.restore()
}

/** Gloss that follows the lantern + a violet rim on the far side from the key light. */
export function gloss(ctx: CanvasRenderingContext2D, L: Light, u: number, pal: CritterPalette, cx: number, cy: number, rx: number, ry: number, rot: number, strength: number) {
  let dx = L.x - cx
  let dy = L.y - cy
  const d = Math.hypot(dx, dy) || 1
  const near = L.k * Math.max(0, 1 - d / (7 * u))
  dx = (dx / d) * near + -0.55 * (1 - near)
  dy = (dy / d) * near + -0.75 * (1 - near)
  const hx = cx + dx * rx * 0.42
  const hy = cy + dy * ry * 0.42
  ctx.beginPath()
  ctx.ellipse(cx, cy, rx * 0.97, ry * 0.97, rot, 0, Math.PI * 2)
  const g = ctx.createRadialGradient(hx, hy, 0, hx, hy, Math.max(rx, ry) * 0.85)
  g.addColorStop(0, rgba(pal.bone, (0.16 + 0.16 * near) * strength))
  g.addColorStop(0.2, rgba(pal.ash, (0.1 + 0.1 * near) * strength))
  g.addColorStop(1, rgba(pal.ash, 0))
  ctx.fillStyle = g
  ctx.fill()
  // specular: a small hard window reflection riding on the broad sheen
  const sx = cx + dx * rx * 0.5
  const sy = cy + dy * ry * 0.5
  const sr = Math.max(rx, ry) * 0.16
  const sg = ctx.createRadialGradient(sx, sy, 0, sx, sy, sr * 1.5)
  sg.addColorStop(0, rgba(pal.bone, (0.55 + 0.3 * near) * strength))
  sg.addColorStop(0.3, rgba(pal.bone, (0.22 + 0.15 * near) * strength))
  sg.addColorStop(1, rgba(pal.bone, 0))
  ctx.beginPath()
  ctx.ellipse(sx, sy, sr * 1.5, sr, rot + 0.6, 0, Math.PI * 2)
  ctx.fillStyle = sg
  ctx.fill()
  // rim: a soft violet crescent on the side away from the key light
  const R = Math.max(rx, ry)
  const rg = ctx.createRadialGradient(cx - 0.55 * R * 0.3, cy - 0.75 * R * 0.3, 0, cx - 0.55 * R * 0.3, cy - 0.75 * R * 0.3, R * 1.3)
  rg.addColorStop(0, rgba(pal.violet, 0))
  rg.addColorStop(0.6, rgba(pal.violet, 0))
  rg.addColorStop(0.86, rgba(pal.violet, 0.3 * strength + 0.08))
  rg.addColorStop(1, rgba(pal.violet, 0.75 * strength + 0.15))
  ctx.beginPath()
  ctx.ellipse(cx, cy, rx, ry, rot, 0, Math.PI * 2)
  ctx.fillStyle = rg
  ctx.fill()
}

// ───────────── sprites (painted once per scale / dpr / theme) ─────────────

export function canvasOf(sizeCss: number, dpr: number) {
  const c = document.createElement('canvas')
  c.width = c.height = Math.max(2, Math.ceil(sizeCss * dpr))
  const x = c.getContext('2d')!
  x.scale(c.width / sizeCss, c.height / sizeCss)
  x.translate(sizeCss / 2, sizeCss / 2)
  x.lineCap = 'round'
  x.lineJoin = 'round'
  return { c, x }
}

function paintSprites(w: World, u: number, dpr: number, pal: CritterPalette, key: string): Sprites {
  const A = w.species.abdomen
  const H = w.species.head
  const rng = mulberry32(11)
  const shell = (x: CanvasRenderingContext2D, rx: number, ry: number, light: [number, number]) => {
    const g = x.createRadialGradient(rx * light[0], ry * light[1], 0, 0, 0, Math.max(rx, ry) * 1.05)
    g.addColorStop(0, mix(pal.tomb, pal.rune, 0.25))
    g.addColorStop(0.45, mix(pal.ink, pal.tomb, 0.55))
    g.addColorStop(1, pal.ink)
    return g
  }
  const fringe = (x: CanvasRenderingContext2D, rx: number, ry: number, count: number, rearBias: number) => {
    x.beginPath()
    for (let i = 0; i < count; i++) {
      const t = rng() * Math.PI * 2
      const px = Math.cos(t) * rx
      const py = Math.sin(t) * ry
      let nx = Math.cos(t) / rx
      let ny = Math.sin(t) / ry
      const nl = Math.hypot(nx, ny)
      nx = nx / nl - rearBias
      ny /= nl
      const l2 = Math.hypot(nx, ny)
      const len = u * (0.012 + rng() * 0.03)
      x.moveTo(px * 0.95, py * 0.95)
      x.lineTo(px + (nx / l2) * len, py + (ny / l2) * len)
    }
    x.lineWidth = Math.max(0.45, u * 0.0075)
    x.strokeStyle = rgba(pal.ink, 0.9)
    x.stroke()
  }
  const velvet = (x: CanvasRenderingContext2D, rx: number, ry: number, count: number) => {
    x.beginPath()
    for (let i = 0; i < count; i++) {
      const px = (rng() * 2 - 1) * rx
      const py = (rng() * 2 - 1) * ry
      if ((px / rx) ** 2 + (py / ry) ** 2 > 0.85) continue
      const len = u * (0.01 + rng() * 0.014)
      x.moveTo(px, py)
      x.lineTo(px - len, py + (rng() - 0.5) * len * 0.6)
    }
    x.lineWidth = Math.max(0.4, u * 0.005)
    x.strokeStyle = rgba(pal.rune, 0.32)
    x.stroke()
  }

  // abdomen
  const aHalf = (Math.max(A.rx, A.ry) + 0.08) * u
  const ab = canvasOf(aHalf * 2, dpr)
  {
    const x = ab.x
    const rx = A.rx * u
    const ry = A.ry * u
    fringe(x, rx, ry, 150, 0.35)
    x.beginPath()
    x.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2)
    x.fillStyle = shell(x, rx, ry, [0.35, -0.25])
    x.fill()
    // folium: a lighter leaf down the back, edged with faint violet chevrons
    x.beginPath()
    x.moveTo(rx * 0.86, 0)
    x.bezierCurveTo(rx * 0.35, ry * 0.62, -rx * 0.45, ry * 0.4, -rx * 0.92, 0)
    x.bezierCurveTo(-rx * 0.45, -ry * 0.4, rx * 0.35, -ry * 0.62, rx * 0.86, 0)
    x.fillStyle = rgba(pal.rune, 0.32)
    x.fill()
    x.beginPath()
    for (let k = 0; k < 6; k++) {
      const cx = rx * (0.5 - k * 0.25)
      const hw = ry * (0.46 - k * 0.065)
      const back = rx * 0.13
      x.moveTo(cx - back, -hw)
      x.quadraticCurveTo(cx - back * 0.2, -hw * 0.25, cx, 0)
      x.quadraticCurveTo(cx - back * 0.2, hw * 0.25, cx - back, hw)
    }
    x.lineWidth = Math.max(0.5, u * 0.011)
    x.strokeStyle = rgba(pal.violet, 0.26)
    x.stroke()
    // cardiac mark + muscle sigilla
    x.beginPath()
    x.ellipse(rx * 0.42, 0, rx * 0.26, ry * 0.06, 0, 0, Math.PI * 2)
    x.fillStyle = rgba(pal.ink, 0.55)
    x.fill()
    x.beginPath()
    for (const [sx, sy] of [
      [0.12, 0.3],
      [-0.22, 0.26],
    ]) {
      for (const side of [-1, 1]) {
        x.moveTo(rx * sx + u * 0.012, ry * sy * side)
        x.arc(rx * sx, ry * sy * side, u * 0.012, 0, Math.PI * 2)
      }
    }
    x.fillStyle = rgba(pal.ink, 0.75)
    x.fill()
    velvet(x, rx, ry, 260)
    // spinnerets
    x.beginPath()
    x.ellipse(-rx * 0.99, 0, u * 0.035, u * 0.022, 0, 0, Math.PI * 2)
    x.fillStyle = pal.ink
    x.fill()
  }

  // cephalothorax (+ eyes, chelicerae)
  const hHalf = (Math.max(H.rx, H.ry) + 0.14) * u
  const hd = canvasOf(hHalf * 2, dpr)
  {
    const x = hd.x
    const rx = H.rx * u
    const ry = H.ry * u
    // chelicerae first (under the carapace edge)
    for (const side of [-1, 1]) {
      x.beginPath()
      x.ellipse(rx * 0.98, ry * 0.18 * side, u * 0.055, u * 0.034, 0.18 * side, 0, Math.PI * 2)
      const g = x.createRadialGradient(rx * 0.98, ry * 0.18 * side - u * 0.01, 0, rx * 0.98, ry * 0.18 * side, u * 0.055)
      g.addColorStop(0, mix(pal.tomb, pal.rune, 0.4))
      g.addColorStop(1, pal.ink)
      x.fillStyle = g
      x.fill()
      // fang
      x.beginPath()
      x.moveTo(rx * 1.02 + u * 0.04, ry * 0.18 * side + u * 0.012 * side)
      x.quadraticCurveTo(rx * 1.02 + u * 0.065, ry * 0.05 * side, rx * 1.02 + u * 0.045, -ry * 0.02 * side)
      x.lineWidth = Math.max(0.5, u * 0.01)
      x.strokeStyle = rgba(pal.rune, 0.9)
      x.stroke()
    }
    fringe(x, rx, ry, 70, 0.1)
    x.beginPath()
    x.moveTo(rx, 0)
    x.bezierCurveTo(rx, ry * 0.72, rx * 0.4, ry * 1.02, -rx * 0.2, ry)
    x.bezierCurveTo(-rx * 0.78, ry * 0.98, -rx, ry * 0.52, -rx, 0)
    x.bezierCurveTo(-rx, -ry * 0.52, -rx * 0.78, -ry * 0.98, -rx * 0.2, -ry)
    x.bezierCurveTo(rx * 0.4, -ry * 1.02, rx, -ry * 0.72, rx, 0)
    x.fillStyle = shell(x, rx, ry, [0.2, -0.3])
    x.fill()
    // raised head region
    x.beginPath()
    x.ellipse(rx * 0.42, 0, rx * 0.5, ry * 0.56, 0, 0, Math.PI * 2)
    x.fillStyle = rgba(pal.rune, 0.2)
    x.fill()
    // radial striae from the fovea towards each leg
    x.beginPath()
    const fx = -rx * 0.18
    for (const deg of [38, 72, 108, 145]) {
      for (const side of [-1, 1]) {
        const a = (deg * Math.PI) / 180
        x.moveTo(fx + Math.cos(a) * rx * 0.18, Math.sin(a) * ry * 0.18 * side)
        x.lineTo(fx + Math.cos(a) * rx * 0.78, Math.sin(a) * ry * 0.8 * side)
      }
    }
    x.lineWidth = Math.max(0.5, u * 0.008)
    x.strokeStyle = rgba(pal.ink, 0.85)
    x.stroke()
    x.beginPath()
    x.moveTo(fx - rx * 0.1, 0)
    x.lineTo(fx + rx * 0.06, 0)
    x.lineWidth = Math.max(0.8, u * 0.016)
    x.strokeStyle = pal.ink
    x.stroke()
    velvet(x, rx, ry, 90)
    // eyes: two large anterior medians with ecto glints, six dark beads
    const bead = (ex: number, ey: number, r: number, glint: 'ecto' | 'bone') => {
      x.beginPath()
      x.arc(ex, ey, r, 0, Math.PI * 2)
      x.fillStyle = pal.ink
      x.fill()
      x.lineWidth = Math.max(0.4, r * 0.25)
      x.strokeStyle = rgba(pal.rune, 0.7)
      x.stroke()
      if (glint === 'ecto') {
        const g = x.createRadialGradient(ex, ey, 0, ex, ey, r * 2.4)
        g.addColorStop(0, rgba(pal.ecto, 0.5))
        g.addColorStop(1, rgba(pal.ecto, 0))
        x.beginPath()
        x.arc(ex, ey, r * 2.4, 0, Math.PI * 2)
        x.fillStyle = g
        x.fill()
      }
      x.beginPath()
      x.arc(ex - r * 0.22, ey - r * 0.24, r * (glint === 'ecto' ? 0.55 : 0.3), 0, Math.PI * 2)
      x.fillStyle = glint === 'ecto' ? pal.ecto : rgba(pal.bone, 0.75)
      x.fill()
    }
    for (const side of [-1, 1]) {
      bead(rx * 0.52, ry * 0.46 * side, u * 0.014, 'bone') // posterior lateral
      bead(rx * 0.6, ry * 0.17 * side, u * 0.014, 'bone') // posterior median
      bead(rx * 0.7, ry * 0.4 * side, u * 0.016, 'bone') // anterior lateral
      bead(rx * 0.8, ry * 0.14 * side, u * 0.024, 'ecto') // anterior median
    }
  }

  // soft contact shadow
  const sHalfX = (A.rx * 2 + H.rx * 2) * u * 0.62
  const sHalfY = A.ry * u * 1.35
  const shSize = sHalfX * 2
  const shd = canvasOf(shSize, dpr)
  {
    const x = shd.x
    x.save()
    x.scale(1, sHalfY / sHalfX)
    const cxo = ((A.x + H.x) / 2) * u
    const g = x.createRadialGradient(cxo, 0, 0, cxo, 0, sHalfX * 0.95)
    g.addColorStop(0, rgba(pal.ink, 0.7))
    g.addColorStop(0.45, rgba(pal.ink, 0.38))
    g.addColorStop(1, rgba(pal.ink, 0))
    x.fillStyle = g
    x.fillRect(-sHalfX, -sHalfX, shSize, shSize)
    x.restore()
  }

  return { key, abdomen: ab.c, head: hd.c, shadow: shd.c, aHalf, hHalf, sHalfX, sHalfY: sHalfX }
}
