/**
 * Small canvas drawing helpers shared by the backdrops, captions and overlays.
 * Sticker language (CLAUDE.md §5.5): ~bone outline, hard offset shadow, no soft glows.
 */
import { C } from './palette'

export type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D

/** star / burst polygon path (does not stroke or fill) */
export const pathStar = (ctx: Ctx2D, cx: number, cy: number, rOuter: number, rInner: number, points: number, rot = 0) => {
  ctx.beginPath()
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? rOuter : rInner
    const a = rot + (i * Math.PI) / points - Math.PI / 2
    const x = cx + Math.cos(a) * r
    const y = cy + Math.sin(a) * r
    if (i === 0) ctx.moveTo(x, y)
    else ctx.lineTo(x, y)
  }
  ctx.closePath()
}

export interface StickerStyle {
  fill: string
  stroke?: string
  lineWidth?: number
  /** hard offset shadow distance (px); 0 disables */
  shadow?: number
  shadowColor?: string
  alpha?: number
}

/** Fill + outline + hard offset shadow for whatever path `path()` builds. */
export const sticker = (ctx: Ctx2D, path: () => void, s: StickerStyle) => {
  const sh = s.shadow ?? 6
  ctx.save()
  ctx.globalAlpha *= s.alpha ?? 1
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  if (sh > 0) {
    ctx.save()
    ctx.translate(sh, sh)
    path()
    ctx.fillStyle = s.shadowColor ?? C.void
    ctx.fill()
    ctx.restore()
  }
  path()
  ctx.fillStyle = s.fill
  ctx.fill()
  ctx.lineWidth = s.lineWidth ?? 5
  ctx.strokeStyle = s.stroke ?? C.bone
  ctx.stroke()
  ctx.restore()
}

export const rectPath = (ctx: Ctx2D, x: number, y: number, w: number, h: number, r: number) => () => {
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, r)
}

/** Greedy word wrap using the CURRENT ctx.font. */
export const wrapLines = (ctx: Ctx2D, text: string, maxW: number): string[] => {
  const words = text.split(/\s+/).filter(Boolean)
  const lines: string[] = []
  let cur = ''
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w
    if (cur && ctx.measureText(next).width > maxW) {
      lines.push(cur)
      cur = w
    } else cur = next
  }
  if (cur) lines.push(cur)
  return lines
}

/**
 * Largest font size <= maxSize (>= minSize) at which `text` wrapped to `maxW` fits within `maxLines`.
 * `font(size)` builds the CSS font string. Returns the chosen size and its wrapped lines.
 */
export const fitWrapped = (
  ctx: Ctx2D,
  text: string,
  font: (size: number) => string,
  maxW: number,
  maxLines: number,
  maxSize: number,
  minSize: number,
): { size: number; lines: string[] } => {
  let size = maxSize
  for (;;) {
    ctx.font = font(size)
    const lines = wrapLines(ctx, text, maxW)
    const widest = lines.reduce((m, l) => Math.max(m, ctx.measureText(l).width), 0)
    if ((lines.length <= maxLines && widest <= maxW) || size <= minSize) {
      return { size, lines: lines.slice(0, maxLines) }
    }
    size = Math.max(minSize, Math.floor(size * 0.92))
  }
}

/** Stroked-then-filled text with a hard offset shadow (sticker lettering). */
export const stickerText = (
  ctx: Ctx2D,
  text: string,
  x: number,
  y: number,
  o: { fill: string; outline?: string; outlineWidth: number; shadow?: string; shadowOffset?: number },
) => {
  ctx.lineJoin = 'round'
  ctx.miterLimit = 2
  if (o.shadow) {
    const d = o.shadowOffset ?? 8
    ctx.strokeStyle = o.shadow
    ctx.lineWidth = o.outlineWidth
    ctx.strokeText(text, x + d, y + d)
    ctx.fillStyle = o.shadow
    ctx.fillText(text, x + d, y + d)
  }
  ctx.strokeStyle = o.outline ?? C.void
  ctx.lineWidth = o.outlineWidth
  ctx.strokeText(text, x, y)
  ctx.fillStyle = o.fill
  ctx.fillText(text, x, y)
}

/** Canvas the context draws into (HTMLCanvasElement | OffscreenCanvas), if exposed. */
export const canvasOf = (ctx: Ctx2D): (HTMLCanvasElement | OffscreenCanvas) | null =>
  (ctx as unknown as { canvas?: HTMLCanvasElement | OffscreenCanvas }).canvas ?? null

/* ───────────────────────── film grain ───────────────────────── */

const GRAIN = 256
let grainTile: HTMLCanvasElement | OffscreenCanvas | null | undefined

/** One seeded 256² noise tile, created lazily; null where no canvas exists (e.g. Node tests). */
export const getGrainTile = (): HTMLCanvasElement | OffscreenCanvas | null => {
  if (grainTile !== undefined) return grainTile
  try {
    const cv: HTMLCanvasElement | OffscreenCanvas =
      typeof OffscreenCanvas !== 'undefined'
        ? new OffscreenCanvas(GRAIN, GRAIN)
        : typeof document !== 'undefined'
          ? Object.assign(document.createElement('canvas'), { width: GRAIN, height: GRAIN })
          : (null as never)
    if (!cv) return (grainTile = null)
    const g = cv.getContext('2d') as Ctx2D | null
    if (!g) return (grainTile = null)
    const img = g.createImageData(GRAIN, GRAIN)
    let s = 0x9e3779b1
    for (let i = 0; i < img.data.length; i += 4) {
      s = (Math.imul(s, 1664525) + 1013904223) | 0
      const v = (s >>> 24) & 255
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v
      img.data[i + 3] = 255
    }
    g.putImageData(img, 0, 0)
    grainTile = cv
  } catch {
    grainTile = null
  }
  return grainTile
}
