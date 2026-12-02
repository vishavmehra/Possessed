/**
 * Canvas 2D renderers for the cameo critters. Same art direction as the spider (draw.ts): void and ink bodies,
 * a fixed key light from the top-left casting every shadow, a violet rim on the far side, the pointer as a
 * lantern sliding the gloss, ecto glints in the eyes. Rigid body plates are painted once into sprites per
 * scale / dpr / theme and stamped; legs and the gecko's bending body are a handful of batched paths per frame.
 * A cameo that is under a page element is drawn clipped to the outside of that element.
 */
import { mulberry32 } from '@/engine/particles/rng'
import type { Cameo } from './cameo'
import { CENTIPEDE, GECKO, ROACH } from './species'
import { canvasOf, gloss, limb, mix, rgba, SHX, SHY, spine, stamp, type CritterPalette, type Light } from './draw'

interface Sprite {
  img: HTMLCanvasElement
  half: number
}

export interface CameoRenderer {
  draw(ctx: CanvasRenderingContext2D, c: Cameo, ox: number, oy: number, dpr: number, pal: CritterPalette, light: Light): void
  dispose(): void
}

export function createCameoRenderer(): CameoRenderer {
  const sprites = new Map<string, Sprite>()
  const sprite = (key: string, paint: () => Sprite) => {
    let s = sprites.get(key)
    if (!s) {
      if (sprites.size > 16) {
        for (const v of sprites.values()) v.img.width = v.img.height = 0
        sprites.clear()
      }
      s = paint()
      sprites.set(key, s)
    }
    return s
  }
  return {
    draw(ctx, c, ox, oy, dpr, pal, light) {
      if (c.mode === 'gone') return
      ctx.setTransform(dpr, 0, 0, dpr, -ox * dpr, -oy * dpr)
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      const r = c.clip
      if (r) {
        // under a page element: only the part outside its box shows
        ctx.save()
        ctx.beginPath()
        ctx.rect(ox - 4000, oy - 4000, 12000, 12000)
        ctx.rect(r.x, r.y, r.w, r.h)
        ctx.clip('evenodd')
      }
      const key = `${c.kind}|${c.u.toFixed(2)}|${dpr}|${pal.void}|${pal.violet}|${pal.ecto}`
      if (c.kind === 'roach') drawRoach(ctx, c, pal, light, sprite(`${key}|body`, () => paintRoach(c.u, dpr, pal)), sprite(`${key}|shadow`, () => paintShadow(c.u, dpr, pal, 0.62, 0.3)))
      else if (c.kind === 'centipede') drawCentipede(ctx, c, pal, light, sprite(`${key}|plate`, () => paintPlate(c.u, dpr, pal)), sprite(`${key}|head`, () => paintCentiHead(c.u, dpr, pal)))
      else drawGecko(ctx, c, pal, light)
      if (r) ctx.restore()
    },
    dispose() {
      for (const v of sprites.values()) v.img.width = v.img.height = 0
      sprites.clear()
    },
  }
}

// ───────────── shared leg drawing (walker legs: hip, knee, ankle, foot) ─────────────

let seg = new Float32Array(64)
let hts = new Float32Array(32)

function walkerLegs(ctx: CanvasRenderingContext2D, c: Cameo, pal: CritterPalette, HW: number[], spines: number) {
  const wk = c.walker!
  const u = c.u
  const L = wk.legs
  const n = L.length
  const bodyH = wk.species.gait.bodyHeight * u * wk.body.z
  if (seg.length < n * 8) {
    seg = new Float32Array(n * 8)
    hts = new Float32Array(n * 4)
  }
  for (let i = 0; i < n; i++) {
    const leg = L[i]
    const lx = leg.ex - leg.kx
    const ly = leg.ey - leg.ky
    const kink = 0.06 * leg.bend
    const o = i * 8
    seg[o] = leg.hx
    seg[o + 1] = leg.hy
    seg[o + 2] = leg.kx
    seg[o + 3] = leg.ky
    seg[o + 4] = leg.kx + lx * 0.5 - ly * kink
    seg[o + 5] = leg.ky + ly * 0.5 + lx * kink
    seg[o + 6] = leg.ex
    seg[o + 7] = leg.ey
    hts[i * 4] = bodyH * 0.8
    hts[i * 4 + 1] = leg.kz
    hts[i * 4 + 2] = leg.kz * 0.45 + leg.lift * 0.55
    hts[i * 4 + 3] = leg.lift
  }
  ctx.beginPath()
  for (let i = 0; i < n; i++) limb(ctx, seg, hts, i, HW, 1.1, SHX, SHY)
  ctx.fillStyle = rgba(pal.ink, 0.42)
  ctx.fill()
  const legBase = mix(pal.ink, pal.tomb, 0.8)
  ctx.beginPath()
  for (let i = 0; i < n; i++) limb(ctx, seg, null, i, HW, 1, 0, 0)
  ctx.fillStyle = legBase
  ctx.fill()
  spine(ctx, seg, n, HW, -0.55, -0.75, 0.35)
  ctx.lineWidth = Math.max(0.5, 0.012 * u)
  ctx.strokeStyle = rgba(pal.ash, 0.2)
  ctx.stroke()
  spine(ctx, seg, n, HW, 0.55, 0.75, 0.62)
  ctx.lineWidth = Math.max(0.6, 0.012 * u)
  ctx.strokeStyle = rgba(pal.violet, 0.45)
  ctx.stroke()
  if (spines > 0) {
    // tibial spines, raking towards the foot
    ctx.beginPath()
    const spl = 0.05 * u
    for (let i = 0; i < n; i++) {
      const o = i * 8
      const x0 = seg[o + 2]
      const y0 = seg[o + 3]
      const dx = seg[o + 6] - x0
      const dy = seg[o + 7] - y0
      const l = Math.hypot(dx, dy) || 1
      for (let q = 1; q <= spines; q++) {
        const t = q / (spines + 1)
        const side = q % 2 ? 1 : -1
        const px = x0 + dx * t
        const py = y0 + dy * t
        ctx.moveTo(px, py)
        ctx.lineTo(px + ((dx * 0.75 - dy * 0.65 * side) / l) * spl, py + ((dy * 0.75 + dx * 0.65 * side) / l) * spl)
      }
    }
    ctx.lineWidth = Math.max(0.5, 0.009 * u)
    ctx.strokeStyle = rgba(pal.rune, 0.95)
    ctx.stroke()
  }
  return legBase
}

/** A faint violet bloom on the wall behind a dark body, so it separates from the void (as the spider's does). */
function backlight(ctx: CanvasRenderingContext2D, pal: CritterPalette, x: number, y: number, r: number, a = 0.11) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r)
  g.addColorStop(0, rgba(pal.violet, a))
  g.addColorStop(0.45, rgba(pal.violet, a * 0.4))
  g.addColorStop(1, rgba(pal.violet, 0))
  ctx.fillStyle = g
  ctx.fillRect(x - r, y - r, r * 2, r * 2)
}

function paintShadow(u: number, dpr: number, pal: CritterPalette, rx: number, ry: number): Sprite {
  const half = rx * u * 1.2
  const { c, x } = canvasOf(half * 2, dpr)
  x.save()
  x.scale(1, ry / rx)
  const g = x.createRadialGradient(0, 0, 0, 0, 0, half * 0.95)
  g.addColorStop(0, rgba(pal.ink, 0.72))
  g.addColorStop(0.5, rgba(pal.ink, 0.36))
  g.addColorStop(1, rgba(pal.ink, 0))
  x.fillStyle = g
  x.fillRect(-half, -half, half * 2, half * 2)
  x.restore()
  return { img: c, half }
}

function shell(x: CanvasRenderingContext2D, pal: CritterPalette, cx: number, cy: number, r: number, lit: number) {
  const g = x.createRadialGradient(cx, cy, 0, cx, cy, r)
  g.addColorStop(0, mix(pal.tomb, pal.rune, lit))
  g.addColorStop(0.5, mix(pal.ink, pal.tomb, 0.55))
  g.addColorStop(1, pal.ink)
  return g
}

// ───────────── roach ─────────────

function paintRoach(u: number, dpr: number, pal: CritterPalette): Sprite {
  const half = 0.74 * u
  const { c, x } = canvasOf(half * 2, dpr)
  const A = ROACH.abdomen
  const rx = A.rx * u
  const ry = A.ry * u
  const ax = A.x * u
  // cerci
  x.beginPath()
  for (const s of [-1, 1]) {
    x.moveTo(ax - rx * 0.92, s * 0.04 * u)
    x.quadraticCurveTo(ax - rx * 1.08, s * 0.08 * u, ax - rx * 1.22, s * 0.12 * u)
  }
  x.lineWidth = 0.022 * u
  x.strokeStyle = pal.ink
  x.stroke()
  // wing covers: a flat glossy oval, squared at the shoulders
  x.beginPath()
  x.moveTo(ax + rx * 0.86, -ry * 0.78)
  x.bezierCurveTo(ax + rx * 0.2, -ry * 1.08, ax - rx * 0.85, -ry * 0.95, ax - rx, 0)
  x.bezierCurveTo(ax - rx * 0.85, ry * 0.95, ax + rx * 0.2, ry * 1.08, ax + rx * 0.86, ry * 0.78)
  x.closePath()
  x.fillStyle = shell(x, pal, ax + rx * 0.15, -ry * 0.35, rx * 1.15, 0.42)
  x.fill()
  // the seam where the covers overlap, drifting off the midline towards the tail
  x.beginPath()
  x.moveTo(ax + rx * 0.85, 0)
  x.quadraticCurveTo(ax - rx * 0.2, 0.01 * u, ax - rx * 0.97, -0.035 * u)
  x.lineWidth = Math.max(0.6, 0.014 * u)
  x.strokeStyle = rgba(pal.ink, 0.95)
  x.stroke()
  x.beginPath()
  x.moveTo(ax + rx * 0.8, -0.012 * u)
  x.quadraticCurveTo(ax - rx * 0.2, -0.004 * u, ax - rx * 0.9, -0.05 * u)
  x.lineWidth = Math.max(0.4, 0.006 * u)
  x.strokeStyle = rgba(pal.rune, 0.6)
  x.stroke()
  // veins
  x.beginPath()
  for (const s of [-1, 1]) {
    for (const k of [0.38, 0.66]) {
      x.moveTo(ax + rx * 0.7, s * ry * k * 0.8)
      x.quadraticCurveTo(ax - rx * 0.2, s * ry * k * 1.05, ax - rx * 0.82, s * ry * k * 0.45)
    }
  }
  x.lineWidth = Math.max(0.4, 0.006 * u)
  x.strokeStyle = rgba(pal.rune, 0.32)
  x.stroke()
  // pronotum: a pale-rimmed shield with a two-lobed dark mark (it reads like a tiny face)
  const px = 0.28 * u
  const prx = 0.135 * u
  const pry = 0.205 * u
  x.beginPath()
  x.ellipse(px, 0, prx, pry, 0, 0, Math.PI * 2)
  x.fillStyle = shell(x, pal, px + prx * 0.2, -pry * 0.3, pry, 0.55)
  x.fill()
  x.beginPath()
  x.ellipse(px + prx * 0.08, 0, prx * 0.84, pry * 0.88, 0, -Math.PI * 0.42, Math.PI * 0.42)
  x.lineWidth = Math.max(0.6, 0.014 * u)
  x.strokeStyle = rgba(pal.bone, 0.1)
  x.stroke()
  x.beginPath()
  for (const s of [-1, 1]) {
    x.moveTo(px + prx * 0.5, s * 0.06 * u)
    x.ellipse(px - prx * 0.05, s * 0.065 * u, prx * 0.48, pry * 0.26, s * 0.25, 0, Math.PI * 2)
  }
  x.fillStyle = rgba(pal.ink, 0.85)
  x.fill()
  // head tucked under the shield, with eyes catching ecto light
  const hx = ROACH.head.x * u - 0.04 * u
  x.beginPath()
  x.ellipse(hx, 0, ROACH.head.rx * u, ROACH.head.ry * u, 0, 0, Math.PI * 2)
  x.fillStyle = mix(pal.ink, pal.tomb, 0.6)
  x.fill()
  for (const s of [-1, 1]) {
    x.beginPath()
    x.ellipse(hx + 0.01 * u, s * 0.06 * u, 0.026 * u, 0.018 * u, s * 0.4, 0, Math.PI * 2)
    x.fillStyle = pal.ink
    x.fill()
    x.beginPath()
    x.arc(hx + 0.02 * u, s * 0.058 * u, 0.009 * u, 0, Math.PI * 2)
    x.fillStyle = rgba(pal.ecto, 0.85)
    x.fill()
  }
  return { img: c, half }
}

function drawRoach(ctx: CanvasRenderingContext2D, c: Cameo, pal: CritterPalette, light: Light, body: Sprite, shadow: Sprite) {
  const wk = c.walker!
  const b = wk.body
  const u = c.u
  const bodyH = ROACH.gait.bodyHeight * u * b.z
  const ox = b.x + b.leanX
  const oy = b.y + b.leanY
  backlight(ctx, pal, ox, oy, 1.5 * u)
  ctx.save()
  ctx.globalAlpha = 0.8
  ctx.translate(ox + SHX * bodyH * 2, oy + SHY * bodyH * 2)
  ctx.rotate(b.heading)
  ctx.drawImage(shadow.img, -0.05 * u - shadow.half, -shadow.half, shadow.half * 2, shadow.half * 2)
  ctx.restore()
  const legBase = walkerLegs(ctx, c, pal, [0.04 * u, 0.033 * u, 0.021 * u, 0.008 * u], 3)
  // antennae: long, never still; a frozen roach sweeps them faster
  const moving = Math.hypot(b.vx, b.vy) > 0.5 * u
  const ca = Math.cos(b.heading)
  const sa = Math.sin(b.heading)
  ctx.beginPath()
  for (const s of [-1, 1]) {
    const bx = ox + ca * 0.5 * u - sa * s * 0.03 * u
    const by = oy + sa * 0.5 * u + ca * s * 0.03 * u
    const sweep = moving ? 0.1 * Math.sin(c.time * 9 + s) : 0.32 * Math.sin(c.time * (3.1 + s * 0.4) + s * 1.3) ** 3
    const a = b.heading + s * (0.32 + sweep) - b.turn * 0.04
    const len = 1.15 * u
    const mx = bx + Math.cos(a - s * 0.18) * len * 0.5
    const my = by + Math.sin(a - s * 0.18) * len * 0.5
    ctx.moveTo(bx, by)
    ctx.quadraticCurveTo(mx, my, bx + Math.cos(a + s * 0.22) * len, by + Math.sin(a + s * 0.22) * len)
  }
  ctx.lineWidth = Math.max(0.6, 0.014 * u)
  ctx.strokeStyle = legBase
  ctx.stroke()
  ctx.lineWidth = Math.max(0.4, 0.005 * u)
  ctx.strokeStyle = rgba(pal.violet, 0.4)
  ctx.stroke()
  const zs = 1 + (b.z - 1) * 0.05
  stamp(ctx, body.img, body.half, ox, oy, b.heading + b.sway * 0.4, zs)
  const A = ROACH.abdomen
  const acx = ox + ca * A.x * u
  const acy = oy + sa * A.x * u
  gloss(ctx, light, u, pal, acx, acy, A.rx * u * 0.95, A.ry * u * 0.95, b.heading, 1.05)
}

// ───────────── centipede ─────────────

function paintPlate(u: number, dpr: number, pal: CritterPalette): Sprite {
  const L = CENTIPEDE.spacing * u * 0.66
  const W = CENTIPEDE.width * u
  const half = Math.max(L, W) * 1.25
  const { c, x } = canvasOf(half * 2, dpr)
  // a squarish armoured plate with a darker rear margin and a faint median keel
  x.beginPath()
  x.moveTo(L, -W * 0.82)
  x.quadraticCurveTo(L * 1.18, 0, L, W * 0.82)
  x.quadraticCurveTo(0, W * 1.08, -L, W * 0.86)
  x.quadraticCurveTo(-L * 1.12, 0, -L, -W * 0.86)
  x.quadraticCurveTo(0, -W * 1.08, L, -W * 0.82)
  x.closePath()
  x.fillStyle = shell(x, pal, L * 0.3, 0, W * 1.2, 0.4)
  x.fill()
  x.lineWidth = Math.max(0.6, 0.012 * u)
  x.strokeStyle = rgba(pal.ink, 0.95)
  x.stroke()
  x.beginPath()
  x.moveTo(-L * 0.82, -W * 0.7)
  x.quadraticCurveTo(-L * 1.0, 0, -L * 0.82, W * 0.7)
  x.lineWidth = Math.max(0.6, 0.016 * u)
  x.strokeStyle = rgba(pal.ink, 0.9)
  x.stroke()
  x.beginPath()
  x.moveTo(L * 0.8, 0)
  x.lineTo(-L * 0.7, 0)
  x.lineWidth = Math.max(0.4, 0.006 * u)
  x.strokeStyle = rgba(pal.rune, 0.5)
  x.stroke()
  // paired paramedian ridges catch the key light
  x.beginPath()
  for (const s of [-1, 1]) {
    x.moveTo(L * 0.7, s * W * 0.42)
    x.lineTo(-L * 0.6, s * W * 0.48)
  }
  x.lineWidth = Math.max(0.4, 0.008 * u)
  x.strokeStyle = rgba(pal.ash, 0.14)
  x.stroke()
  return { img: c, half }
}

function paintCentiHead(u: number, dpr: number, pal: CritterPalette): Sprite {
  const W = CENTIPEDE.width * u * 1.12
  const half = W * 2.4
  const { c, x } = canvasOf(half * 2, dpr)
  // forcipules: the venom claws, curved in from under the head
  x.beginPath()
  for (const s of [-1, 1]) {
    x.moveTo(W * 0.4, s * W * 0.55)
    x.quadraticCurveTo(W * 1.55, s * W * 0.95, W * 1.55, s * W * 0.12)
  }
  x.lineWidth = 0.05 * u
  x.strokeStyle = mix(pal.ink, pal.tomb, 0.6)
  x.stroke()
  x.beginPath()
  for (const s of [-1, 1]) {
    x.moveTo(W * 1.42, s * W * 0.5)
    x.quadraticCurveTo(W * 1.6, s * W * 0.3, W * 1.5, s * W * 0.06)
  }
  x.lineWidth = Math.max(0.5, 0.014 * u)
  x.strokeStyle = rgba(pal.blood, 0.55)
  x.stroke()
  // head capsule
  x.beginPath()
  x.ellipse(W * 0.35, 0, W * 0.95, W * 0.92, 0, 0, Math.PI * 2)
  x.fillStyle = shell(x, pal, W * 0.6, -W * 0.25, W * 1.2, 0.5)
  x.fill()
  x.lineWidth = Math.max(0.6, 0.012 * u)
  x.strokeStyle = rgba(pal.ink, 0.95)
  x.stroke()
  // ocelli: tight clusters at the sides, one catching ecto light
  for (const s of [-1, 1]) {
    for (let k = 0; k < 4; k++) {
      x.beginPath()
      x.arc(W * (0.75 - 0.1 * (k % 2)), s * W * (0.52 + 0.1 * Math.floor(k / 2)), 0.012 * u, 0, Math.PI * 2)
      x.fillStyle = k === 0 ? rgba(pal.ecto, 0.9) : pal.ink
      x.fill()
    }
  }
  return { img: c, half }
}

let cseg = new Float32Array(0)
let chts = new Float32Array(0)

function drawCentipede(ctx: CanvasRenderingContext2D, c: Cameo, pal: CritterPalette, light: Light, plate: Sprite, head: Sprite) {
  const ch = c.chain!
  const u = c.u
  const n = ch.x.length
  const bodyH = ch.hipZ
  for (const f of [0.2, 0.55, 0.85]) {
    const i = Math.floor(f * (n - 1))
    backlight(ctx, pal, ch.x[i], ch.y[i], 1.1 * u, 0.09)
  }
  // shadow: the body line, then the legs
  ctx.beginPath()
  ctx.moveTo(ch.x[0] + SHX * bodyH * 2, ch.y[0] + SHY * bodyH * 2)
  for (let i = 1; i < n; i++) ctx.lineTo(ch.x[i] + SHX * bodyH * 2, ch.y[i] + SHY * bodyH * 2)
  ctx.lineWidth = CENTIPEDE.width * u * 2.3
  ctx.strokeStyle = rgba(pal.ink, 0.42)
  ctx.stroke()
  const L = ch.legs
  const m = L.length
  if (cseg.length < m * 8) {
    cseg = new Float32Array(m * 8)
    chts = new Float32Array(m * 4)
  }
  for (let i = 0; i < m; i++) {
    const leg = L[i]
    const o = i * 8
    const lx = leg.ex - leg.kx
    const ly = leg.ey - leg.ky
    cseg[o] = leg.hx
    cseg[o + 1] = leg.hy
    cseg[o + 2] = leg.kx
    cseg[o + 3] = leg.ky
    cseg[o + 4] = leg.kx + lx * 0.5 + ly * 0.08 * leg.side
    cseg[o + 5] = leg.ky + ly * 0.5 - lx * 0.08 * leg.side
    cseg[o + 6] = leg.ex
    cseg[o + 7] = leg.ey
    chts[i * 4] = bodyH
    chts[i * 4 + 1] = leg.kz
    chts[i * 4 + 2] = leg.kz * 0.4 + leg.lift * 0.6
    chts[i * 4 + 3] = leg.lift
  }
  const HW = [0.026 * u, 0.02 * u, 0.013 * u, 0.006 * u]
  ctx.beginPath()
  for (let i = 0; i < m; i++) limb(ctx, cseg, chts, i, HW, 1.1, SHX, SHY)
  ctx.fillStyle = rgba(pal.ink, 0.38)
  ctx.fill()
  const legBase = mix(pal.ink, pal.rune, 0.45)
  ctx.beginPath()
  for (let i = 0; i < m; i++) limb(ctx, cseg, null, i, HW, 1, 0, 0)
  ctx.fillStyle = legBase
  ctx.fill()
  spine(ctx, cseg, m, HW, -0.55, -0.75, 0.35)
  ctx.lineWidth = Math.max(0.5, 0.008 * u)
  ctx.strokeStyle = rgba(pal.ash, 0.22)
  ctx.stroke()
  spine(ctx, cseg, m, HW, 0.55, 0.75, 0.6)
  ctx.lineWidth = Math.max(0.5, 0.007 * u)
  ctx.strokeStyle = rgba(pal.violet, 0.32)
  ctx.stroke()
  // the long trailing legs and the antennae
  const t = c.time
  ctx.beginPath()
  {
    const lx = ch.x[n - 1]
    const ly = ch.y[n - 1]
    const a = ch.a[n - 1] + Math.PI
    for (const s of [-1, 1]) {
      const aa = a + s * (0.42 + 0.06 * Math.sin(t * 2.3 + s))
      ctx.moveTo(lx, ly)
      ctx.quadraticCurveTo(lx + Math.cos(aa) * 0.3 * u, ly + Math.sin(aa) * 0.3 * u, lx + Math.cos(aa - s * 0.25) * 0.62 * u, ly + Math.sin(aa - s * 0.25) * 0.62 * u)
    }
    const hx = ch.x[0] + Math.cos(ch.heading) * CENTIPEDE.width * u * 1.1
    const hy = ch.y[0] + Math.sin(ch.heading) * CENTIPEDE.width * u * 1.1
    for (const s of [-1, 1]) {
      const aa = ch.heading + s * (0.38 + 0.16 * Math.sin(t * 6.5 + s * 1.7))
      ctx.moveTo(hx, hy)
      ctx.quadraticCurveTo(hx + Math.cos(aa) * 0.3 * u, hy + Math.sin(aa) * 0.3 * u, hx + Math.cos(aa + s * 0.3) * 0.62 * u, hy + Math.sin(aa + s * 0.3) * 0.62 * u)
    }
  }
  ctx.lineWidth = Math.max(0.6, 0.016 * u)
  ctx.strokeStyle = legBase
  ctx.stroke()
  // plates from the tail forward, so each overlaps the one behind it; the tail plates taper
  for (let i = n - 1; i >= 1; i--) {
    const k = i > n - 5 ? 1 - (i - (n - 5)) * 0.07 : 1
    stamp(ctx, plate.img, plate.half, ch.x[i], ch.y[i], ch.a[i], k)
  }
  // violet rim down the side away from the key light, a cool sheen along the near side
  for (const [dx, dy, col, a] of [
    [0.55, 0.75, pal.violet, 0.5],
    [-0.55, -0.75, pal.ash, 0.24],
  ] as const) {
    ctx.beginPath()
    for (let i = 1; i < n; i++) {
      const nx = -Math.sin(ch.a[i])
      const ny = Math.cos(ch.a[i])
      const side = nx * dx + ny * dy > 0 ? 1 : -1
      const px = ch.x[i] + nx * side * CENTIPEDE.width * u * 0.86
      const py = ch.y[i] + ny * side * CENTIPEDE.width * u * 0.86
      if (i === 1) ctx.moveTo(px, py)
      else ctx.lineTo(px, py)
    }
    ctx.lineWidth = Math.max(0.6, 0.012 * u)
    ctx.strokeStyle = rgba(col, a)
    ctx.stroke()
  }
  stamp(ctx, head.img, head.half, ch.x[0], ch.y[0], ch.heading, 1)
  gloss(ctx, light, u, pal, ch.x[0] + Math.cos(ch.heading) * 0.04 * u, ch.y[0] + Math.sin(ch.heading) * 0.04 * u, 0.11 * u, 0.1 * u, ch.heading, 0.5)
}

// ───────────── gecko ─────────────

const GN = 8 // spine points before the tail
const gx = new Float64Array(GN + 12)
const gy = new Float64Array(GN + 12)
const gw = new Float64Array(GN + 12)
const lx = new Float64Array(GN + 12)
const ly = new Float64Array(GN + 12)
const rx = new Float64Array(GN + 12)
const ry = new Float64Array(GN + 12)
const tub = (() => {
  const r = mulberry32(5)
  return Array.from({ length: 34 }, () => [r(), r() * 2 - 1, 0.5 + r() * 0.8] as const)
})()

function drawGecko(ctx: CanvasRenderingContext2D, c: Cameo, pal: CritterPalette, light: Light) {
  const wk = c.walker!
  const b = wk.body
  const u = c.u
  const h = b.heading + b.sway * 0.6
  const ca = Math.cos(h)
  const sa = Math.sin(h)
  const ox = b.x + b.leanX
  const oy = b.y + b.leanY
  const bend = c.bend
  // spine: snout → head → neck → shoulders → mid trunk → hips → tail base (body frame, with the S-curve), then the tail rope
  const S: [number, number, number][] = [
    [0.88, 0, 0.045],
    [0.76, 0, 0.13],
    [0.6, 0, 0.145],
    [0.47, -0.035 * bend, 0.085],
    [0.32, -0.02 * bend, 0.115],
    [0, 0.075 * bend, 0.15],
    [-0.3, 0.01 * bend, 0.12],
    [-0.42, 0, 0.095],
  ]
  // head yaw pivots the first three points about the neck
  const hy = c.headYaw
  const cy = Math.cos(hy)
  const sy = Math.sin(hy)
  for (let i = 0; i < GN; i++) {
    let [px, py] = S[i]
    if (i < 3) {
      const dx = px - 0.47
      const dy = py - S[3][1]
      px = 0.47 + dx * cy - dy * sy
      py = S[3][1] + dx * sy + dy * cy
    }
    gx[i] = ox + (px * ca - py * sa) * u
    gy[i] = oy + (px * sa + py * ca) * u
    gw[i] = S[i][2] * u
  }
  const T = c.tailX.length
  const pausing = c.mode === 'pause'
  const amp = (pausing ? 0.05 : 0.05 + 0.07 * c.sway) * u
  const om = pausing ? 2.4 : 6.5
  for (let j = 1; j < T; j++) {
    // the sway travels down the tail and grows towards the tip
    let dx = c.tailX[j] - c.tailX[j - 1]
    let dy = c.tailY[j] - c.tailY[j - 1]
    const l = Math.hypot(dx, dy) || 1
    dx /= l
    dy /= l
    const s = Math.sin(c.time * om - j * 0.5) * amp * (j / T)
    gx[GN + j - 1] = c.tailX[j] - dy * s
    gy[GN + j - 1] = c.tailY[j] + dx * s
    gw[GN + j - 1] = (0.085 * (1 - j / T) + 0.008) * u
  }
  const P = GN + T - 1
  for (let i = 0; i < P; i++) {
    const a = Math.max(0, i - 1)
    const z = Math.min(P - 1, i + 1)
    let tx = gx[a] - gx[z]
    let ty = gy[a] - gy[z]
    const tl = Math.hypot(tx, ty) || 1
    tx /= tl
    ty /= tl
    lx[i] = gx[i] - ty * gw[i]
    ly[i] = gy[i] + tx * gw[i]
    rx[i] = gx[i] + ty * gw[i]
    ry[i] = gy[i] - tx * gw[i]
  }
  const outline = (dx: number, dy: number) => {
    ctx.beginPath()
    ctx.moveTo(gx[0] + dx, gy[0] + dy)
    for (let i = 1; i < P; i++) ctx.quadraticCurveTo(lx[i - 1] + dx, ly[i - 1] + dy, (lx[i - 1] + lx[i]) / 2 + dx, (ly[i - 1] + ly[i]) / 2 + dy)
    ctx.lineTo(gx[P - 1] + dx, gy[P - 1] + dy)
    for (let i = P - 1; i >= 1; i--) ctx.quadraticCurveTo(rx[i] + dx, ry[i] + dy, (rx[i] + rx[i - 1]) / 2 + dx, (ry[i] + ry[i - 1]) / 2 + dy)
    ctx.closePath()
  }
  const bodyH = GECKO.gait.bodyHeight * u * b.z
  backlight(ctx, pal, gx[5], gy[5], 1.3 * u)
  outline(SHX * bodyH * 2.2, SHY * bodyH * 2.2)
  ctx.fillStyle = rgba(pal.ink, 0.42)
  ctx.fill()
  // legs under the body, with splayed toes and adhesive pads
  const legBase = walkerLegs(ctx, c, pal, [0.074 * u, 0.06 * u, 0.044 * u, 0.03 * u], 0)
  ctx.beginPath()
  const pads: number[] = []
  for (const leg of wk.legs) {
    let dx = leg.ex - leg.kx
    let dy = leg.ey - leg.ky
    const l = Math.hypot(dx, dy) || 1
    dx /= l
    dy /= l
    for (let k = 0; k < 5; k++) {
      const a = Math.atan2(dy, dx) + (k - 2) * 0.48
      const len = (k === 0 || k === 4 ? 0.07 : 0.095) * u
      const tx = leg.ex + Math.cos(a) * len
      const ty = leg.ey + Math.sin(a) * len
      ctx.moveTo(leg.ex, leg.ey)
      ctx.lineTo(tx, ty)
      pads.push(tx, ty)
    }
  }
  ctx.lineWidth = Math.max(0.7, 0.02 * u)
  ctx.strokeStyle = legBase
  ctx.stroke()
  ctx.beginPath()
  for (let i = 0; i < pads.length; i += 2) {
    ctx.moveTo(pads[i] + 0.017 * u, pads[i + 1])
    ctx.arc(pads[i], pads[i + 1], 0.017 * u, 0, Math.PI * 2)
  }
  ctx.fillStyle = mix(pal.ink, pal.rune, 0.45)
  ctx.fill()
  // body: a violet rim on the side away from the key light (the silhouette nudged down-right, under the body)
  outline(0.012 * u, 0.017 * u)
  ctx.fillStyle = rgba(pal.violet, 0.42)
  ctx.fill()
  outline(0, 0)
  ctx.fillStyle = mix(pal.ink, pal.tomb, 0.8)
  ctx.fill()
  ctx.lineWidth = Math.max(0.6, 0.01 * u)
  ctx.strokeStyle = rgba(pal.ink, 0.9)
  ctx.stroke()
  // a paler dorsal stripe down the spine
  ctx.beginPath()
  ctx.moveTo(gx[1], gy[1])
  for (let i = 2; i < P - 3; i++) ctx.lineTo(gx[i], gy[i])
  ctx.lineWidth = 0.05 * u
  ctx.strokeStyle = rgba(pal.rune, 0.35)
  ctx.stroke()
  // dark bands across the back and tail
  ctx.beginPath()
  for (let i = 4; i < P - 1; i += i < GN ? 1 : 2) {
    const k = 0.78
    ctx.moveTo(gx[i] + (lx[i] - gx[i]) * k, gy[i] + (ly[i] - gy[i]) * k)
    ctx.quadraticCurveTo(gx[i] + (gx[i] - gx[i - 1]) * 0.35, gy[i] + (gy[i] - gy[i - 1]) * 0.35, gx[i] + (rx[i] - gx[i]) * k, gy[i] + (ry[i] - gy[i]) * k)
  }
  ctx.lineWidth = 0.05 * u
  ctx.strokeStyle = rgba(pal.ink, 0.6)
  ctx.stroke()
  // tubercles: raised scales along the back
  ctx.beginPath()
  for (const [s, side, r] of tub) {
    const i = Math.min(P - 2, 3 + Math.floor(s * (P - 6)))
    const px = gx[i] + (lx[i] - gx[i]) * side * 0.6
    const py = gy[i] + (ly[i] - gy[i]) * side * 0.6
    const rr = 0.011 * u * r
    ctx.moveTo(px + rr, py)
    ctx.arc(px, py, rr, 0, Math.PI * 2)
  }
  ctx.fillStyle = rgba(pal.rune, 0.75)
  ctx.fill()
  gloss(ctx, light, u, pal, gx[5], gy[5], 0.36 * u, 0.13 * u, h, 0.38)
  const ha = h + c.headYaw
  gloss(ctx, light, u, pal, gx[1], gy[1], 0.13 * u, 0.1 * u, ha, 0.45)
  // tongue flick
  if (c.tongue > 0) {
    const f = Math.sin((c.tongue / 0.22) * Math.PI)
    const tx = gx[0] + Math.cos(ha) * 0.14 * u * f
    const ty = gy[0] + Math.sin(ha) * 0.14 * u * f
    ctx.beginPath()
    ctx.moveTo(gx[0], gy[0])
    ctx.lineTo(tx, ty)
    for (const s of [-1, 1]) {
      ctx.moveTo(tx, ty)
      ctx.lineTo(tx + Math.cos(ha + s * 0.5) * 0.035 * u * f, ty + Math.sin(ha + s * 0.5) * 0.035 * u * f)
    }
    ctx.lineWidth = Math.max(0.6, 0.012 * u)
    ctx.strokeStyle = rgba(pal.blood, 0.85)
    ctx.stroke()
  }
  // eyes: big, lidless, an ecto iris with a vertical slit
  const hc = Math.cos(ha)
  const hs = Math.sin(ha)
  for (const s of [-1, 1]) {
    const ex = gx[2] + hc * 0.05 * u - hs * s * 0.105 * u
    const ey = gy[2] + hs * 0.05 * u + hc * s * 0.105 * u
    const r = 0.034 * u
    const g = ctx.createRadialGradient(ex, ey, 0, ex, ey, r * 2.4)
    g.addColorStop(0, rgba(pal.ecto, 0.28))
    g.addColorStop(1, rgba(pal.ecto, 0))
    ctx.fillStyle = g
    ctx.fillRect(ex - r * 2.4, ey - r * 2.4, r * 4.8, r * 4.8)
    ctx.beginPath()
    ctx.arc(ex, ey, r, 0, Math.PI * 2)
    ctx.fillStyle = mix(pal.ink, pal.ecto, 0.42)
    ctx.fill()
    ctx.lineWidth = Math.max(0.5, 0.01 * u)
    ctx.strokeStyle = pal.ink
    ctx.stroke()
    ctx.beginPath()
    ctx.ellipse(ex, ey, r * 0.85, r * 0.16, ha, 0, Math.PI * 2)
    ctx.fillStyle = pal.ink
    ctx.fill()
    ctx.beginPath()
    ctx.arc(ex - r * 0.3, ey - r * 0.35, r * 0.22, 0, Math.PI * 2)
    ctx.fillStyle = rgba(pal.bone, 0.8)
    ctx.fill()
  }
}
