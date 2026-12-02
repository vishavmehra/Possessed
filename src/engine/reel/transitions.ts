/**
 * Scene transitions. Photosensitivity rules (docs/10): no full-frame flashing above 3 Hz, flash peak alpha <= 0.6
 * with a smooth in/out ramp, glitch re-rolls at <= 15 Hz and only displaces slices (no luminance strobe).
 * `p` is progress through the transition window, 0..1, 0.5 = the moment the scene swaps.
 */
import { C } from './palette'
import { bell, clamp01, easeInOutCubic, hash01, mixHex, rgba } from './math'
import { canvasOf, type Ctx2D } from './draw'
import { REEL_H as H, REEL_W as W } from './types'
import type { FormatTheme, TransitionKind } from './types'

export interface TransitionFx {
  kind: TransitionKind
  p: number
  tMs: number
  seed: number
  theme: FormatTheme
}

const smoke = ({ p, seed }: TransitionFx, ctx: Ctx2D) => {
  const b = bell(p)
  const grow = 0.45 + 1.05 * easeInOutCubic(p)
  // base haze guarantees full coverage at the swap instant
  ctx.fillStyle = rgba(mixHex(C.void, C.violet, 0.45), 0.7 * b * b)
  ctx.fillRect(0, 0, W, H)
  for (let k = 0; k < 16; k++) {
    const cx = hash01(k, seed, 41) * W
    const cy = hash01(k, seed, 42) * H
    const r = (230 + hash01(k, seed, 43) * 330) * grow
    const drift = (p - 0.5) * 160 * (hash01(k, seed, 44) - 0.5)
    const g = ctx.createRadialGradient(cx + drift, cy - p * 90, 0, cx + drift, cy - p * 90, r)
    const col = k % 3 === 0 ? mixHex(C.void, C.violet, 0.8) : C.violet
    g.addColorStop(0, rgba(col, 0.92 * b))
    g.addColorStop(0.6, rgba(col, 0.45 * b))
    g.addColorStop(1, rgba(col, 0))
    ctx.fillStyle = g
    ctx.fillRect(cx + drift - r, cy - p * 90 - r, r * 2, r * 2)
  }
}

const flash = ({ p, theme }: TransitionFx, ctx: Ctx2D) => {
  const a = 0.6 * bell(p) ** 1.4
  ctx.fillStyle = rgba(C.bone, a)
  ctx.fillRect(0, 0, W, H)
  const g = ctx.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, 1100)
  g.addColorStop(0, rgba(theme.primary, 0.35 * bell(p)))
  g.addColorStop(1, rgba(theme.primary, 0))
  ctx.fillStyle = g
  ctx.fillRect(0, 0, W, H)
}

const glitch = ({ p, tMs, seed }: TransitionFx, ctx: Ctx2D) => {
  const intensity = bell(p)
  const cv = canvasOf(ctx)
  const slice = Math.floor(tMs / 66) // <= 15 Hz re-roll
  if (cv) {
    const s = cv.width / W
    ctx.save()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    for (let k = 0; k < 9; k++) {
      const y0 = Math.floor(hash01(k, slice, seed) * H * s)
      const h = Math.floor((24 + hash01(k, slice, seed + 1) * 150) * s)
      const dx = Math.round((hash01(k, slice, seed + 2) - 0.5) * 150 * intensity * s)
      const sy = Math.min(y0, cv.height - 1)
      const sh = Math.min(h, cv.height - sy)
      if (sh > 0) ctx.drawImage(cv as CanvasImageSource, 0, sy, cv.width, sh, dx, sy, cv.width, sh)
    }
    ctx.restore()
  }
  // RGB-split bars (screen-blend so they tint, never blank the frame)
  ctx.save()
  ctx.globalCompositeOperation = 'screen'
  for (let k = 0; k < 7; k++) {
    const y = hash01(k, slice, seed + 5) * H
    const h = 10 + hash01(k, slice, seed + 6) * 60
    ctx.fillStyle = rgba(k % 2 ? C.blood : C.ecto, 0.2 * intensity)
    ctx.fillRect(0, y, W, h)
    ctx.fillStyle = rgba(C.violet, 0.16 * intensity)
    ctx.fillRect((hash01(k, slice, seed + 7) - 0.5) * 60, y + 6, W, h * 0.6)
  }
  ctx.restore()
  // scanlines
  ctx.fillStyle = rgba(C.void, 0.16 * intensity)
  for (let y = 0; y < H; y += 8) ctx.fillRect(0, y, W, 3)
}

/* ───────────────────────── stitch (true two-scene reveal) ───────────────────────── */

const SEAM_STEP = 24
const seamX = (y: number, p: number, tMs: number): number =>
  -140 + easeInOutCubic(p) * (W + 280) + Math.sin(y * 0.011 + tMs * 0.004) * 30 + Math.sin(y * 0.027) * 12

/** Clip path covering the INCOMING scene: everything left of the sweeping seam. */
export const stitchClip = (ctx: Ctx2D, p: number, tMs: number) => {
  ctx.beginPath()
  ctx.moveTo(-400, -400)
  for (let y = -SEAM_STEP; y <= H + SEAM_STEP; y += SEAM_STEP) ctx.lineTo(seamX(y, p, tMs), y)
  ctx.lineTo(-400, H + 400)
  ctx.closePath()
  ctx.clip()
}

/**
 * The lab's seam is live: an ectoplasm glow along the thread and sparks leaping off it. Line work only (no luminance
 * strobe), sparks re-roll at <= 15 Hz, everything a closed-form function of (p, tMs, seed) so export == preview.
 */
const drawSeamSparks = (ctx: Ctx2D, p: number, tMs: number, theme: FormatTheme, k: number) => {
  const slice = Math.floor(tMs / 66)
  ctx.save()
  ctx.lineCap = 'round'
  // glow: three passes of the seam path, widest first
  for (const [w, a] of [[54, 0.1], [26, 0.2]] as const) {
    ctx.strokeStyle = rgba(theme.secondary, a * k)
    ctx.lineWidth = w
    ctx.beginPath()
    for (let y = -SEAM_STEP; y <= H + SEAM_STEP; y += SEAM_STEP) {
      const x = seamX(y, p, tMs)
      if (y < 0) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    }
    ctx.stroke()
  }
  // sparks: short bright strokes thrown off the seam
  for (let n = 0; n < 26; n++) {
    const y = hash01(n, slice, 91) * H
    const x = seamX(y, p, tMs)
    const a = hash01(n, slice, 92) * Math.PI * 2
    const len = 28 + hash01(n, slice, 93) * 70
    const x0 = x + Math.cos(a) * 14
    const y0 = y + Math.sin(a) * 14
    ctx.strokeStyle = rgba(n % 3 === 0 ? theme.secondary : C.bone, 0.9 * k)
    ctx.lineWidth = n % 4 === 0 ? 6 : 3.5
    ctx.beginPath()
    ctx.moveTo(x0, y0)
    ctx.lineTo(x0 + Math.cos(a) * len, y0 + Math.sin(a) * len)
    ctx.stroke()
  }
  ctx.restore()
}

/** Thread + cross-stitches along the seam. */
export const drawStitchSeam = (ctx: Ctx2D, p: number, tMs: number, theme: FormatTheme) => {
  const k = bell(clamp01(p * 1.0)) // thread only exists while the seam is on screen
  if (k <= 0.01) return
  if (theme.backdrop === 'lab') drawSeamSparks(ctx, p, tMs, theme, k)
  ctx.save()
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  // shadow
  ctx.strokeStyle = rgba(C.void, 0.8)
  ctx.lineWidth = 16
  ctx.beginPath()
  for (let y = -SEAM_STEP; y <= H + SEAM_STEP; y += SEAM_STEP) {
    const x = seamX(y, p, tMs) + 5
    if (y < 0) ctx.moveTo(x, y)
    else ctx.lineTo(x, y + 5)
  }
  ctx.stroke()
  // thread
  ctx.strokeStyle = C.bone
  ctx.lineWidth = 7
  ctx.beginPath()
  for (let y = -SEAM_STEP; y <= H + SEAM_STEP; y += SEAM_STEP) {
    const x = seamX(y, p, tMs)
    if (y < 0) ctx.moveTo(x, y)
    else ctx.lineTo(x, y)
  }
  ctx.stroke()
  // stitches: cross ticks every 2nd step in the ritual accent
  ctx.strokeStyle = theme.primary
  ctx.lineWidth = 8
  ctx.beginPath()
  for (let y = 0; y <= H; y += SEAM_STEP * 2) {
    const x = seamX(y, p, tMs)
    ctx.moveTo(x - 24, y - 12)
    ctx.lineTo(x + 24, y + 12)
    ctx.moveTo(x - 24, y + 12)
    ctx.lineTo(x + 24, y - 12)
  }
  ctx.stroke()
  ctx.restore()
}

/** Full-frame overlay for kinds that are painted over the scene (not stitch). */
export const drawTransitionOverlay = (ctx: Ctx2D, fx: TransitionFx) => {
  ctx.save()
  switch (fx.kind) {
    case 'smoke':
      smoke(fx, ctx)
      break
    case 'flash':
      flash(fx, ctx)
      break
    case 'glitch':
      glitch(fx, ctx)
      break
    default:
      break
  }
  ctx.restore()
}
