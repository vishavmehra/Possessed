/**
 * Procedural, per-format backdrops (world space, drawn under the camera transform).
 * Every shape position is a closed-form function of time + seed — no Math.random, no Date.now.
 * Palette is the brand token set only (palette.ts); depth comes from alpha, not new hues.
 */
import { C } from './palette'
import { clamp01, hash01, mixHex, rgba, valueNoise } from './math'
import { pathStar, sticker, type Ctx2D } from './draw'
import { REEL_H as H, REEL_W as W } from './types'
import type { FormatTheme } from './types'

const B = 220 // bleed beyond the frame so camera moves never expose an edge

export interface BackdropInput {
  tSec: number
  /** seconds since this scene began */
  localSec: number
  theme: FormatTheme
  seed: number
  /** which side (0 left / 1 right) is speaking; 0 for single-creature reels */
  speakerSide: number
  creatureCount: number
  cursed: boolean
}

const baseGradient = (ctx: Ctx2D, cursed: boolean) => {
  const g = ctx.createLinearGradient(0, -B, 0, H + B)
  g.addColorStop(0, C.void)
  g.addColorStop(0.6, mixHex(C.void, C.crypt, 0.75))
  g.addColorStop(1, cursed ? mixHex(C.crypt, C.blood, 0.18) : C.crypt)
  ctx.fillStyle = g
  ctx.fillRect(-B, -B, W + 2 * B, H + 2 * B)
}

const radial = (ctx: Ctx2D, x: number, y: number, r: number, color: string, a0: number, a1 = 0) => {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r)
  g.addColorStop(0, rgba(color, a0))
  g.addColorStop(1, rgba(color, a1))
  ctx.fillStyle = g
  ctx.fillRect(x - r, y - r, r * 2, r * 2)
}

const wedge = (ctx: Ctx2D, cx: number, cy: number, a0: number, a1: number, len: number) => {
  ctx.beginPath()
  ctx.moveTo(cx, cy)
  ctx.lineTo(cx + Math.cos(a0) * len, cy + Math.sin(a0) * len)
  ctx.lineTo(cx + Math.cos(a1) * len, cy + Math.sin(a1) * len)
  ctx.closePath()
}

const floorEllipse = (ctx: Ctx2D, y: number, rx: number, color: string) => {
  ctx.save()
  ctx.fillStyle = rgba(C.void, 0.55)
  ctx.beginPath()
  ctx.ellipse(W / 2, y, rx, rx * 0.15, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.lineWidth = 4
  ctx.strokeStyle = rgba(color, 0.55)
  ctx.stroke()
  ctx.restore()
}

/* ───────────────────────── arena (roast battle) ───────────────────────── */

const arena = (ctx: Ctx2D, i: BackdropInput) => {
  const { tSec, theme, speakerSide, creatureCount } = i
  const two = creatureCount > 1
  const lw = two ? (speakerSide === 0 ? 0.34 : 0.16) : 0.26
  const rw = two ? (speakerSide === 1 ? 0.34 : 0.16) : 0.26

  ctx.fillStyle = rgba(theme.secondary, lw)
  ctx.beginPath()
  ctx.moveTo(-B, -B)
  ctx.lineTo(610, -B)
  ctx.lineTo(470, H + B)
  ctx.lineTo(-B, H + B)
  ctx.closePath()
  ctx.fill()
  ctx.fillStyle = rgba(theme.primary, rw)
  ctx.beginPath()
  ctx.moveTo(610, -B)
  ctx.lineTo(W + B, -B)
  ctx.lineTo(W + B, H + B)
  ctx.lineTo(470, H + B)
  ctx.closePath()
  ctx.fill()

  // slow sunburst from the floor
  const rays = 22
  ctx.fillStyle = rgba(C.bone, 0.05)
  for (let k = 0; k < rays; k += 2) {
    const a = (k / rays) * Math.PI * 2 + tSec * 0.1
    wedge(ctx, W / 2, i.theme.floorY - 60, a, a + (Math.PI * 2) / rays, 2200)
    ctx.fill()
  }

  // halftone floor
  ctx.fillStyle = rgba(theme.primary, 0.2)
  ctx.beginPath()
  for (let y = 1330, row = 0; y < H + 60; y += 46, row++) {
    const r = 12 * (1 - (y - 1330) / 700) + 2
    for (let x = row % 2 ? 23 : 0; x < W + 46; x += 46) {
      ctx.moveTo(x + r, y)
      ctx.arc(x, y, r, 0, Math.PI * 2)
    }
  }
  ctx.fill()

  // spotlight cones onto the stage
  for (const [sx, tx, col] of [
    [120, 300, theme.secondary],
    [960, 780, theme.primary],
  ] as const) {
    const g = ctx.createLinearGradient(sx, -60, tx, theme.floorY)
    g.addColorStop(0, rgba(col, 0.32))
    g.addColorStop(1, rgba(col, 0.0))
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.moveTo(sx - 30, -60)
    ctx.lineTo(sx + 30, -60)
    ctx.lineTo(tx + 330, theme.floorY)
    ctx.lineTo(tx - 330, theme.floorY)
    ctx.closePath()
    ctx.fill()
  }
  floorEllipse(ctx, theme.floorY, 470, theme.primary)

  if (two) {
    // VS burst, beats with the tempo
    const beat = (tSec * theme.bpm) / 60
    const pulse = 1 + 0.07 * Math.exp(-(beat % 1) * 5)
    ctx.save()
    ctx.translate(W / 2, 700)
    ctx.rotate(-0.12 + Math.sin(tSec * 0.8) * 0.03)
    ctx.scale(pulse, pulse)
    sticker(ctx, () => pathStar(ctx, 0, 0, 150, 98, 12), { fill: C.candy, lineWidth: 7, shadow: 10 })
    ctx.fillStyle = C.void
    ctx.font = '900 92px "Unbounded Variable","Unbounded",system-ui,sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText('VS', 0, 6)
    ctx.restore()
  }
}

/* ───────────────────────── lab (fusion birth) ───────────────────────── */

const bolt = (ctx: Ctx2D, ax: number, ay: number, bx: number, by: number, slice: number, seed: number, amp: number) => {
  const n = 16
  const dx = bx - ax
  const dy = by - ay
  const len = Math.hypot(dx, dy) || 1
  const nx = -dy / len
  const ny = dx / len
  ctx.beginPath()
  ctx.moveTo(ax, ay)
  for (let k = 1; k < n; k++) {
    const f = k / n
    const j = (hash01(k, slice, seed) - 0.5) * amp * Math.sin(Math.PI * f)
    ctx.lineTo(ax + dx * f + nx * j, ay + dy * f + ny * j)
  }
  ctx.lineTo(bx, by)
}

const lab = (ctx: Ctx2D, i: BackdropInput) => {
  const { tSec, theme, seed } = i
  radial(ctx, W / 2, theme.floorY - 150, 900, theme.secondary, 0.16)

  // tile wall
  ctx.strokeStyle = rgba(C.bone, 0.05)
  ctx.lineWidth = 2
  ctx.beginPath()
  for (let x = 0; x <= W; x += 120) {
    ctx.moveTo(x, -B)
    ctx.lineTo(x, theme.floorY)
  }
  for (let y = 120; y <= theme.floorY; y += 120) {
    ctx.moveTo(-B, y)
    ctx.lineTo(W + B, y)
  }
  ctx.stroke()

  // glass tubes with bubbling ectoplasm
  for (const [tx, ph] of [
    [130, 0.0],
    [950, 0.37],
  ] as const) {
    const top = 520
    const bot = theme.floorY - 40
    const level = top + 90 + Math.sin(tSec * 1.4 + ph * 6) * 10
    ctx.save()
    ctx.beginPath()
    ctx.roundRect(tx - 70, top, 140, bot - top, 70)
    ctx.clip()
    ctx.fillStyle = rgba(theme.secondary, 0.28)
    ctx.fillRect(tx - 80, level, 160, bot - level)
    ctx.fillStyle = rgba(theme.secondary, 0.55)
    for (let b = 0; b < 9; b++) {
      const sp = 0.1 + hash01(b, seed, 3) * 0.16
      const y = bot - ((tSec * sp + hash01(b, seed, 4)) % 1) * (bot - level)
      const x = tx + (hash01(b, seed, 5) - 0.5) * 80 + Math.sin(tSec * 2 + b) * 6
      ctx.beginPath()
      ctx.arc(x, y, 5 + hash01(b, seed, 6) * 9, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.restore()
    ctx.beginPath()
    ctx.roundRect(tx - 70, top, 140, bot - top, 70)
    ctx.lineWidth = 6
    ctx.strokeStyle = rgba(C.bone, 0.7)
    ctx.stroke()
    ctx.fillStyle = rgba(C.bone, 0.18)
    ctx.fillRect(tx - 46, top + 40, 10, (bot - top) * 0.55)
  }

  // tesla electrodes + arcs (line work only; never a full-frame flash)
  const slice = Math.floor(tSec * 14)
  const strike = 0.45 + 0.55 * clamp01(Math.sin(tSec * 2.1) * 2)
  for (const [ex, ey] of [
    [230, 330],
    [850, 330],
  ] as const) {
    sticker(ctx, () => { ctx.beginPath(); ctx.arc(ex, ey, 26, 0, Math.PI * 2) }, { fill: C.crypt, shadow: 5, lineWidth: 5 })
  }
  for (const [w, col, a] of [
    [16, theme.primary, 0.22 * strike],
    [7, theme.primary, 0.75 * strike],
    [3, C.bone, 0.95 * strike],
  ] as const) {
    bolt(ctx, 230, 330, 850, 330, slice, seed, 120)
    ctx.lineWidth = w
    ctx.strokeStyle = rgba(col, a)
    ctx.lineJoin = 'round'
    ctx.stroke()
  }

  // operating table
  const y = theme.floorY
  const slab = ctx.createLinearGradient(0, y - 20, 0, y + 50)
  slab.addColorStop(0, rgba(C.bone, 0.95))
  slab.addColorStop(1, mixHex(C.bone, C.crypt, 0.55))
  sticker(ctx, () => { ctx.beginPath(); ctx.roundRect(70, y - 24, W - 140, 74, 18) }, { fill: C.crypt, shadow: 10, lineWidth: 6 })
  ctx.fillStyle = slab
  ctx.beginPath()
  ctx.roundRect(78, y - 18, W - 156, 30, 12)
  ctx.fill()
  ctx.fillStyle = C.crypt
  ctx.fillRect(170, y + 50, 40, 400)
  ctx.fillRect(W - 210, y + 50, 40, 400)
  // seam stitching along the slab front
  ctx.strokeStyle = rgba(theme.primary, 0.95)
  ctx.lineWidth = 5
  ctx.lineCap = 'round'
  ctx.beginPath()
  for (let x = 110; x < W - 100; x += 34) {
    ctx.moveTo(x, y + 18)
    ctx.lineTo(x + 20, y + 40)
    ctx.moveTo(x + 20, y + 18)
    ctx.lineTo(x, y + 40)
  }
  ctx.stroke()
}

/* ───────────────────────── booth (confession) ───────────────────────── */

const booth = (ctx: Ctx2D, i: BackdropInput) => {
  const { tSec, theme, seed } = i
  // curtains: vertical folds
  for (const side of [0, 1]) {
    const x0 = side === 0 ? -B : W - 180
    const g = ctx.createLinearGradient(side === 0 ? -B : W + B, 0, side === 0 ? 220 : W - 220, 0)
    g.addColorStop(0, rgba(theme.primary, 0.42))
    g.addColorStop(1, rgba(theme.primary, 0))
    ctx.fillStyle = g
    ctx.fillRect(x0 - (side === 0 ? 0 : 40), -B, 400, H + 2 * B)
    ctx.strokeStyle = rgba(C.void, 0.45)
    ctx.lineWidth = 10
    ctx.beginPath()
    for (let k = 0; k < 6; k++) {
      const x = side === 0 ? 20 + k * 46 : W - 20 - k * 46
      ctx.moveTo(x, -B)
      ctx.bezierCurveTo(x + 18, 500, x - 18, 1100, x, H + B)
    }
    ctx.stroke()
  }

  // bulb + cone (gentle deterministic flicker, amplitude 15%)
  const flick = 0.85 + 0.15 * valueNoise(tSec * 3.2, seed)
  const cone = ctx.createLinearGradient(0, 120, 0, theme.floorY)
  cone.addColorStop(0, rgba(C.bone, 0.3 * flick))
  cone.addColorStop(1, rgba(C.bone, 0.03 * flick))
  ctx.fillStyle = cone
  ctx.beginPath()
  ctx.moveTo(500, 140)
  ctx.lineTo(580, 140)
  ctx.lineTo(W / 2 + 430, theme.floorY)
  ctx.lineTo(W / 2 - 430, theme.floorY)
  ctx.closePath()
  ctx.fill()
  ctx.strokeStyle = rgba(C.bone, 0.5)
  ctx.lineWidth = 4
  ctx.beginPath()
  ctx.moveTo(W / 2, -B)
  ctx.lineTo(W / 2, 112)
  ctx.stroke()
  sticker(ctx, () => { ctx.beginPath(); ctx.arc(W / 2, 140, 34, 0, Math.PI * 2) }, { fill: mixHex(C.crypt, C.bone, 0.6 + 0.4 * flick), shadow: 6 })
  radial(ctx, W / 2, 140, 220, C.bone, 0.28 * flick)

  // lit floor disc
  const fl = ctx.createRadialGradient(W / 2, theme.floorY, 20, W / 2, theme.floorY, 520)
  fl.addColorStop(0, rgba(C.bone, 0.26 * flick))
  fl.addColorStop(1, rgba(C.bone, 0))
  ctx.fillStyle = fl
  ctx.save()
  ctx.translate(0, theme.floorY)
  ctx.scale(1, 0.18)
  ctx.translate(0, -theme.floorY)
  ctx.fillRect(0, theme.floorY - 540, W, 1080)
  ctx.restore()

  // dust motes in the beam
  ctx.fillStyle = rgba(C.bone, 0.55)
  for (let k = 0; k < 46; k++) {
    const sp = 0.012 + hash01(k, seed, 1) * 0.02
    const y = 160 + ((hash01(k, seed, 2) + tSec * sp) % 1) * (theme.floorY - 160)
    const x = W / 2 + (hash01(k, seed, 3) - 0.5) * (200 + (y / theme.floorY) * 700) + Math.sin(tSec * 0.7 + k) * 14
    ctx.beginPath()
    ctx.arc(x, y, 2 + hash01(k, seed, 4) * 3.5, 0, Math.PI * 2)
    ctx.fill()
  }
}

/* ───────────────────────── stage (launch teaser) ───────────────────────── */

const stage = (ctx: Ctx2D, i: BackdropInput) => {
  const { tSec, localSec, theme, seed } = i
  const glow = 0.18 + 0.2 * clamp01(localSec / 3)
  radial(ctx, W / 2, 800, 980, theme.primary, glow)

  // sweeping beams
  for (let k = 0; k < 3; k++) {
    const sway = Math.sin(tSec * (0.5 + k * 0.17) + k * 2.1) * 0.35
    const a = -Math.PI / 2 + sway + (k - 1) * 0.55
    const x0 = W / 2 + (k - 1) * 330
    const g = ctx.createLinearGradient(x0, H + 40, x0 + Math.cos(a) * 1900, H + 40 + Math.sin(a) * 1900)
    g.addColorStop(0, rgba(k === 1 ? theme.primary : theme.secondary, 0.32))
    g.addColorStop(1, rgba(theme.secondary, 0))
    ctx.fillStyle = g
    wedge(ctx, x0, H + 40, a - 0.09, a + 0.09, 2100)
    ctx.fill()
  }

  // perspective grid floor, scrolling toward the camera
  const horizon = theme.floorY - 40
  ctx.lineWidth = 3
  ctx.strokeStyle = rgba(theme.secondary, 0.5)
  ctx.beginPath()
  for (let k = 0; k < 12; k++) {
    const f = ((k + (tSec * 0.55) % 1) / 12) ** 2.2
    const y = horizon + f * (H + B - horizon)
    ctx.moveTo(-B, y)
    ctx.lineTo(W + B, y)
  }
  for (let k = -9; k <= 9; k++) {
    ctx.moveTo(W / 2 + k * 36, horizon)
    ctx.lineTo(W / 2 + k * 190, H + B)
  }
  ctx.stroke()

  // rising particles
  ctx.fillStyle = rgba(theme.primary, 0.85)
  for (let k = 0; k < 54; k++) {
    const sp = 0.05 + hash01(k, seed, 7) * 0.09
    const y = H + 40 - ((hash01(k, seed, 8) + tSec * sp) % 1) * (H + 120)
    const x = hash01(k, seed, 9) * W + Math.sin(tSec * 0.9 + k) * 24
    const r = 2 + hash01(k, seed, 10) * 4
    ctx.fillRect(x - r, y - r, r * 2, r * 2)
  }
  floorEllipse(ctx, theme.floorY, 430, theme.primary)
}

/* ───────────────────────── wall (customer Q&A) ───────────────────────── */

const wall = (ctx: Ctx2D, i: BackdropInput) => {
  const { tSec, theme, seed } = i
  radial(ctx, W / 2, 900, 900, theme.secondary, 0.1)

  // drifting question marks
  ctx.font = '900 150px "Unbounded Variable","Unbounded",system-ui,sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  for (let k = 0; k < 14; k++) {
    const x = hash01(k, seed, 1) * W
    const y = (((hash01(k, seed, 2) - tSec * 0.012 * (0.6 + hash01(k, seed, 3))) % 1) + 1) % 1
    ctx.save()
    ctx.translate(x, y * (H + 300) - 150)
    ctx.rotate((hash01(k, seed, 4) - 0.5) * 0.9 + Math.sin(tSec * 0.4 + k) * 0.06)
    ctx.fillStyle = rgba(k % 3 === 0 ? theme.primary : C.bone, 0.07)
    ctx.fillText('?', 0, 0)
    ctx.restore()
  }

  // ribbons
  for (const [y, col, rot] of [
    [250, theme.secondary, -0.07],
    [1620, theme.primary, 0.05],
  ] as const) {
    ctx.save()
    ctx.translate(W / 2, y)
    ctx.rotate(rot)
    ctx.fillStyle = rgba(col, 0.85)
    ctx.fillRect(-W, -34, W * 2, 68)
    ctx.fillStyle = C.void
    ctx.font = '700 28px "Space Mono",ui-monospace,monospace'
    const label = '  ASK ME ANYTHING  /  ASK ME ANYTHING  /  ASK ME ANYTHING  /  ASK ME ANYTHING'
    ctx.textAlign = 'left'
    ctx.fillText(label.repeat(2), -W / 2 - ((tSec * 60) % 640), 2)
    ctx.restore()
  }

  // podium
  sticker(ctx, () => { ctx.beginPath(); ctx.roundRect(160, i.theme.floorY - 10, W - 320, 360, 26) }, { fill: C.crypt, shadow: 10, lineWidth: 6 })
  ctx.fillStyle = rgba(theme.primary, 0.9)
  ctx.fillRect(190, i.theme.floorY + 24, W - 380, 10)
}

/* ───────────────────────── sticker bomb ───────────────────────── */

/** Y2K sticker shapes drifting in the margins (never over the creature stage). */
const stickerField = (ctx: Ctx2D, i: BackdropInput) => {
  const { tSec, seed, theme } = i
  const cols = [theme.primary, theme.secondary, C.ecto, C.candy, C.violet, C.blood]
  for (let k = 0; k < 11; k++) {
    const zone = hash01(k, seed, 21)
    let x: number
    let y: number
    if (zone < 0.4) {
      x = 28 + hash01(k, seed, 22) * 120
      y = 220 + hash01(k, seed, 23) * 1480
    } else if (zone < 0.8) {
      x = W - 28 - hash01(k, seed, 22) * 120
      y = 220 + hash01(k, seed, 23) * 1480
    } else {
      x = 80 + hash01(k, seed, 22) * (W - 160)
      y = hash01(k, seed, 23) < 0.5 ? 60 + hash01(k, seed, 24) * 110 : 1690 + hash01(k, seed, 24) * 150
    }
    y += Math.sin(tSec * (0.6 + hash01(k, seed, 25) * 0.6) + k) * 14
    const rot = hash01(k, seed, 26) * 6.28 + tSec * (hash01(k, seed, 27) - 0.5) * 0.5
    const size = 34 + hash01(k, seed, 28) * 40
    const fill = cols[Math.floor(hash01(k, seed, 29) * cols.length)] as string
    const kind = Math.floor(hash01(k, seed, 30) * 6)
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(rot)
    ctx.globalAlpha = 0.92
    const st = { fill, lineWidth: 4, shadow: 5 }
    switch (kind) {
      case 0:
        sticker(ctx, () => pathStar(ctx, 0, 0, size, size * 0.38, 4), st)
        break
      case 1:
        sticker(ctx, () => pathStar(ctx, 0, 0, size, size * 0.74, 10), st)
        break
      case 2:
        sticker(ctx, () => { ctx.beginPath(); ctx.arc(0, 0, size * 0.7, 0, Math.PI * 2) }, { ...st, fill: 'rgba(0,0,0,0)', shadow: 0, stroke: fill, lineWidth: 8 })
        break
      case 3:
        sticker(ctx, () => { ctx.beginPath(); ctx.roundRect(-size * 0.2, -size * 0.7, size * 0.4, size * 1.4, 6); ctx.roundRect(-size * 0.7, -size * 0.2, size * 1.4, size * 0.4, 6) }, st)
        break
      case 4:
        sticker(ctx, () => { ctx.beginPath(); ctx.moveTo(-size, 0); for (let z = 1; z <= 6; z++) ctx.lineTo(-size + (z * size) / 3, z % 2 ? -size * 0.35 : size * 0.35) }, { ...st, fill: 'rgba(0,0,0,0)', shadow: 0, stroke: fill, lineWidth: 9 })
        break
      default:
        sticker(ctx, () => {
          ctx.beginPath()
          ctx.moveTo(size * 0.2, -size)
          ctx.lineTo(-size * 0.55, size * 0.1)
          ctx.lineTo(-size * 0.05, size * 0.1)
          ctx.lineTo(-size * 0.25, size)
          ctx.lineTo(size * 0.6, -size * 0.2)
          ctx.lineTo(size * 0.05, -size * 0.2)
          ctx.closePath()
        }, st)
    }
    ctx.restore()
  }
}

export const drawBackdrop = (ctx: Ctx2D, input: BackdropInput) => {
  ctx.save()
  baseGradient(ctx, input.cursed)
  switch (input.theme.backdrop) {
    case 'arena':
      arena(ctx, input)
      break
    case 'lab':
      lab(ctx, input)
      break
    case 'booth':
      booth(ctx, input)
      break
    case 'stage':
      stage(ctx, input)
      break
    case 'wall':
      wall(ctx, input)
      break
  }
  stickerField(ctx, input)
  ctx.restore()
}
