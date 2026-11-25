/**
 * Fused-creature compositing (canvas). Takes two transparent product cutouts + a FusionCutPlan and returns the fused
 * cutout PNG, its mask, a face anchor that sits INSIDE one part, the visible seam and the stitch marks.
 *
 * All geometry (regions, transforms, seam, stitches, face anchor maths) lives in the pure modules next to this file;
 * this file only rasterises. Invalid plans never reach the canvas: they are replaced by the deterministic default
 * and rendered in the stylised COLLAGE style (torn-paper seam + tape) so the user always gets a usable creature.
 */
import type { FaceAnchor, FusionCutPlan, NormPoint } from '@shared/schemas'
import { planToRegions, resolveCutPlan, type FusionLayout, type PlanSource, type Size } from './cutPlan'
import { averageOpaqueColor, computeFaceAnchor, dominantColors } from './analysis'
import { chaikin, cumulative, pointAtLength, resample, type Pt } from './geometry'
import { traceOutline } from './outline'
import { stitchMarks, threadPath, type StitchMark } from './seams'
import { clamp01 } from './util'

export type FusionSource = HTMLImageElement | ImageBitmap | HTMLCanvasElement | OffscreenCanvas
export type FusionCanvas = HTMLCanvasElement | OffscreenCanvas
type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D

export class FusionError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'FusionError'
  }
}

export interface ComposeOptions {
  /** skip the AI plan and render the collage fallback (lab toggle / "retry as collage") */
  forceCollage?: boolean
  /**
   * draw the finished stitches into the cutout (default true). Stitch screens that animate the sewing pass false.
   * 'separate' = `canvas` stays clean (animate over it) while `cutoutBlob` carries the baked stitches (what gets persisted).
   */
  bakeStitches?: boolean | 'separate'
  /** names feed the deterministic default plan so the same pair always falls back the same way */
  names?: { a?: string; b?: string }
}

export interface ComposeResult {
  /** the final cropped cutout (alpha) — draw it directly or upload as a texture. Without baked stitches when bakeStitches is 'separate' or false. */
  canvas: FusionCanvas
  /** PNG of the cutout; with bakeStitches true / 'separate' (stitched style) it carries the finished stitches */
  cutoutBlob: Blob
  maskBlob: Blob
  size: Size
  /** inside the mask, on one part (never across the seam) */
  faceAnchor: FaceAnchor
  /** the seam where the two parts actually meet, normalised to the cutout (<= 64 points) */
  seamPath: NormPoint[]
  /** silhouette of the fused creature (closed, simple, clockwise on screen), normalised to the cutout; traced on a <= 192 px copy */
  polygon: NormPoint[]
  /** stitch marks along that seam, in cutout pixels — feed to seams.threadPath / paintStitches */
  stitches: StitchMark[]
  /** the two regions normalised to the cutout (clamped), for overlays */
  regions: { a: NormPoint[]; b: NormPoint[] }
  colors: string[]
  /** the plan that was actually rendered (the default when the AI plan was rejected) */
  plan: FusionCutPlan
  style: 'stitched' | 'collage'
  fallback: { used: boolean; reasons: string[] }
}

/* ───────────── canvas plumbing ───────────── */

function makeCanvas(w: number, h: number): FusionCanvas {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h)
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return c
}
function ctx2d(c: FusionCanvas): Ctx {
  const ctx = c.getContext('2d', { willReadFrequently: true }) as Ctx | null
  if (!ctx) throw new FusionError('2D canvas is not available')
  return ctx
}
async function toPng(c: FusionCanvas): Promise<Blob> {
  if ('convertToBlob' in c) return c.convertToBlob({ type: 'image/png' })
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new FusionError('PNG encode failed'))), 'image/png'))
}
export function sourceSize(s: FusionSource): Size {
  if (typeof HTMLImageElement !== 'undefined' && s instanceof HTMLImageElement) return { w: s.naturalWidth, h: s.naturalHeight }
  return { w: s.width, h: s.height }
}
/** Downscaled RGBA copy (long side <= `max`). */
function thumb(src: FusionCanvas | FusionSource, w: number, h: number, max: number) {
  const k = Math.min(1, max / Math.max(w, h))
  const tw = Math.max(2, Math.round(w * k))
  const th = Math.max(2, Math.round(h * k))
  const c = makeCanvas(tw, th)
  const x = ctx2d(c)
  x.drawImage(src as CanvasImageSource, 0, 0, tw, th)
  return { w: tw, h: th, data: x.getImageData(0, 0, tw, th).data }
}
const alphaOf = (rgba: ArrayLike<number>) => {
  const a = new Uint8Array(rgba.length / 4)
  for (let i = 0; i < a.length; i++) a[i] = rgba[i * 4 + 3]
  return a
}
const tracePoly = (ctx: Ctx, poly: Pt[]) => {
  ctx.beginPath()
  poly.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)))
  ctx.closePath()
}
const strokeLine = (ctx: Ctx, pts: Pt[], width: number, style: string) => {
  ctx.beginPath()
  pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)))
  ctx.lineWidth = width
  ctx.strokeStyle = style
  ctx.stroke()
}
const rgba = (c: { r: number; g: number; b: number }, a: number) => `rgba(${c.r | 0},${c.g | 0},${c.b | 0},${a})`

/* ───────────── stitches ───────────── */

export interface StitchStyle {
  thread: string
  shadow: string
  /** thread width in px */
  width: number
  /** optional glowing needle colour (animated previews) */
  glow?: string
}
export const defaultStitchStyle = (size: Size): StitchStyle => ({
  thread: '#F4EFE6',
  shadow: 'rgba(11,10,16,0.55)',
  width: Math.max(1.5, 0.0045 * Math.max(size.w, size.h)),
})

/** Draw the zig-zag thread up to `progress` (0..1). Set `ctx.globalCompositeOperation = 'source-atop'` first to keep it inside the creature. */
export function paintStitches(ctx: Ctx, marks: StitchMark[], progress: number, style: Partial<StitchStyle> & { size?: Size } = {}) {
  const { points, head } = threadPath(marks, progress)
  if (points.length < 2) return
  const size = style.size ?? { w: Math.max(...marks.map((m) => m.x)) * 2, h: Math.max(...marks.map((m) => m.y)) * 2 }
  const st = { ...defaultStitchStyle(size), ...style }
  ctx.save()
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  strokeLine(ctx, points, st.width * 2.4, st.shadow)
  strokeLine(ctx, points, st.width, st.thread)
  if (st.glow && head) {
    ctx.beginPath()
    ctx.arc(head.x, head.y, st.width * 2.2, 0, Math.PI * 2)
    ctx.fillStyle = st.glow
    ctx.fill()
  }
  ctx.restore()
}

/* ───────────── seam helpers ───────────── */

/** Longest contiguous run of seam samples that lie on opaque pixels (falls back to the whole seam). */
function visibleSeam(seam: Pt[], alpha: Uint8Array, w: number, h: number): Pt[] {
  const fine = resample(seam, 240)
  const on = fine.map((p) => {
    const x = Math.round(p.x)
    const y = Math.round(p.y)
    return x >= 0 && y >= 0 && x < w && y < h && alpha[y * w + x] >= 24
  })
  let best: [number, number] = [0, -1]
  for (let i = 0; i < on.length; ) {
    if (!on[i]) {
      i++
      continue
    }
    let j = i
    while (j + 1 < on.length && on[j + 1]) j++
    if (j - i > best[1] - best[0]) best = [i, j]
    i = j + 1
  }
  return best[1] - best[0] >= 3 ? fine.slice(best[0], best[1] + 1) : seam
}

function shadeSeam(ctx: Ctx, layout: FusionLayout, seam: Pt[], colA: ReturnType<typeof averageOpaqueColor>, colB: ReturnType<typeof averageOpaqueColor>, collage: boolean) {
  const lw = Math.max(1.5, 0.012 * Math.min(layout.size.w, layout.size.h))
  ctx.save()
  ctx.globalCompositeOperation = 'source-atop'
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  // colour bleed: each part picks up a hint of the other part's colour along the seam
  for (const [region, other] of [[layout.regionA, colB], [layout.regionB, colA]] as const) {
    if (!other) continue
    ctx.save()
    tracePoly(ctx, region)
    ctx.clip()
    strokeLine(ctx, seam, lw * 3, rgba(other, 0.22))
    ctx.restore()
  }
  // contact shadow (stacked strokes instead of ctx.filter, which Safari lacks)
  for (const [k, a] of [[3.4, 0.05], [2.4, 0.08], [1.5, 0.13], [0.8, 0.26]] as const) strokeLine(ctx, seam, lw * k, `rgba(11,10,16,${a})`)
  if (collage) {
    strokeLine(ctx, seam, lw * 1.25, 'rgba(244,239,230,0.92)') // torn-paper edge
    strokeLine(ctx, seam, lw * 0.35, 'rgba(11,10,16,0.35)')
  } else {
    ctx.translate(0, -lw * 0.9)
    strokeLine(ctx, seam, lw * 0.35, 'rgba(244,239,230,0.14)')
  }
  ctx.restore()
}

/** Masking-tape stickers across the seam (collage style). Deterministic placement. */
function paintTape(ctx: Ctx, seam: Pt[], size: Size) {
  const unit = Math.min(size.w, size.h)
  const cum = cumulative(seam)
  ctx.save()
  ctx.globalCompositeOperation = 'source-atop'
  ;([[0.22, 0.2], [0.52, -0.16], [0.8, 0.12]] as const).forEach(([t, jitter]) => {
    const { p, tangent } = pointAtLength(seam, t * cum[cum.length - 1], cum)
    ctx.save()
    ctx.translate(p.x, p.y)
    ctx.rotate(Math.atan2(tangent.y, tangent.x) + Math.PI / 2 + jitter)
    const tw = unit * 0.15
    const th = unit * 0.05
    ctx.fillStyle = 'rgba(244,239,230,0.8)'
    ctx.fillRect(-tw / 2, -th / 2, tw, th)
    ctx.strokeStyle = 'rgba(11,10,16,0.4)'
    ctx.lineWidth = Math.max(1, unit * 0.003)
    ctx.strokeRect(-tw / 2, -th / 2, tw, th)
    ctx.fillStyle = 'rgba(182,255,59,0.55)' // ectoplasm stripe: ties the tape to the palette
    ctx.fillRect(-tw / 2, -th * 0.12, tw, th * 0.24)
    ctx.restore()
  })
  ctx.restore()
}

/* ───────────── main ───────────── */

/**
 * Fuse two cutouts. `plan` may be anything (AI output): it is validated and replaced by the deterministic default —
 * rendered as a collage — when invalid. Throws FusionError only when no usable creature can be made at all
 * (missing / empty sources); the source images are never modified.
 */
export async function composeFusion(imgA: FusionSource, imgB: FusionSource, plan: unknown, opts: ComposeOptions = {}): Promise<ComposeResult> {
  const sizeA = sourceSize(imgA)
  const sizeB = sourceSize(imgB)
  if (!(sizeA.w > 0 && sizeA.h > 0)) throw new FusionError('Source A has no pixels (missing or not decoded yet)')
  if (!(sizeB.w > 0 && sizeB.h > 0)) throw new FusionError('Source B has no pixels (missing or not decoded yet)')

  const srcInfo = (name: string | undefined, size: Size): PlanSource => ({ name, size })
  const resolved = resolveCutPlan(plan, srcInfo(opts.names?.a, sizeA), srcInfo(opts.names?.b, sizeB), {
    forceFallback: opts.forceCollage,
    torn: true,
  })
  const collage = resolved.fallback
  let layout: FusionLayout
  try {
    layout = planToRegions(resolved.plan, sizeA, sizeB, collage ? { smooth: 0, samples: 96 } : {})
  } catch (e) {
    throw new FusionError(e instanceof Error ? e.message : 'fusion geometry failed')
  }

  const { w: W, h: H } = layout.size
  const canvas = makeCanvas(W, H)
  const ctx = ctx2d(canvas)
  ctx.imageSmoothingQuality = 'high'

  // 1. parts: underlay (extends under the seam) then overlay (exact region)
  const sources = { A: imgA, B: imgB }
  for (const layer of layout.layers) {
    ctx.save()
    tracePoly(ctx, layer.clip)
    ctx.clip()
    const t = layer.transform
    ctx.setTransform(t.a, t.b, t.c, t.d, t.e, t.f)
    ctx.drawImage(sources[layer.src], 0, 0)
    ctx.restore()
  }

  // 2. where is the creature? (alpha does not change from here on: everything below is source-atop)
  const base = ctx.getImageData(0, 0, W, H).data
  const alpha = alphaOf(base)
  let minX = W
  let minY = H
  let maxX = -1
  let maxY = -1
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++)
      if (alpha[y * W + x] >= 8) {
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
      }
  if (maxX < 0) throw new FusionError('The fused result is empty: both sources are fully transparent in the kept regions')

  // 3. seam shading, tape / stitches
  const seamPx = visibleSeam(layout.seam, alpha, W, H)
  const colA = averageOpaqueColor(thumb(imgA, sizeA.w, sizeA.h, 24).data)
  const colB = averageOpaqueColor(thumb(imgB, sizeB.w, sizeB.h, 24).data)
  shadeSeam(ctx, layout, seamPx, colA, colB, collage)
  // a torn seam is far too jagged to aim stitches / tape at: use a smoothed, coarse guide of it
  const guide = collage ? chaikin(resample(seamPx, 9), 2) : seamPx
  const marksFull = stitchMarks(
    guide.map((p) => ({ x: p.x / W, y: p.y / H })),
    layout.size,
  )
  if (collage) paintTape(ctx, guide, layout.size)
  else if (opts.bakeStitches !== false && opts.bakeStitches !== 'separate') {
    ctx.save()
    ctx.globalCompositeOperation = 'source-atop'
    paintStitches(ctx, marksFull, 1, { size: layout.size })
    ctx.restore()
  }

  // 4. crop to the creature
  const bw = maxX - minX + 1
  const bh = maxY - minY + 1
  const out = makeCanvas(bw, bh)
  const octx = ctx2d(out)
  octx.drawImage(canvas as CanvasImageSource, minX, minY, bw, bh, 0, 0, bw, bh)
  const norm = (p: Pt): NormPoint => ({ x: clamp01((p.x - minX) / bw), y: clamp01((p.y - minY) / bh) })
  const normRaw = (p: Pt): Pt => ({ x: (p.x - minX) / bw, y: (p.y - minY) / bh })
  const stitches = marksFull.map((m) => ({ ...m, x: m.x - minX, y: m.y - minY, nx: (m.x - minX) / bw, ny: (m.y - minY) / bh }))

  // 4b. 'separate': keep `out` clean for animation, bake the finished stitches into a copy that becomes the persisted PNG
  let persisted: FusionCanvas = out
  if (opts.bakeStitches === 'separate' && !collage) {
    persisted = makeCanvas(bw, bh)
    const pctx = ctx2d(persisted)
    pctx.drawImage(out as CanvasImageSource, 0, 0)
    pctx.globalCompositeOperation = 'source-atop'
    paintStitches(pctx, stitches, 1, { size: layout.size })
  }

  // 5. face anchor (on one part, inside the mask) + palette from a small copy
  const small = thumb(out, bw, bh, 96)
  const parts = (layout.aIsBefore ? [layout.regionA, layout.regionB] : [layout.regionB, layout.regionA]).map((poly) => poly.map(normRaw))
  const { part: _part, ...faceAnchor } = computeFaceAnchor({ alpha: alphaOf(small.data), w: small.w, h: small.h, parts })
  const colors = dominantColors(small.data, 4)
  const big = thumb(out, bw, bh, 192)
  const polygon: NormPoint[] = traceOutline(alphaOf(big.data), big.w, big.h).map((p) => ({ x: clamp01(p.x), y: clamp01(p.y) })) // already normalised to the (aspect-preserving) thumbnail = the cutout

  // 6. mask = silhouette in white
  const maskCanvas = makeCanvas(bw, bh)
  const mctx = ctx2d(maskCanvas)
  mctx.drawImage(out as CanvasImageSource, 0, 0)
  mctx.globalCompositeOperation = 'source-in'
  mctx.fillStyle = '#fff'
  mctx.fillRect(0, 0, bw, bh)

  const [cutoutBlob, maskBlob] = await Promise.all([toPng(persisted), toPng(maskCanvas)])
  return {
    canvas: out,
    cutoutBlob,
    maskBlob,
    size: { w: bw, h: bh },
    faceAnchor,
    seamPath: resample(seamPx, 48).map(norm),
    polygon,
    stitches,
    regions: { a: layout.regionA.map(norm), b: layout.regionB.map(norm) },
    colors,
    plan: resolved.plan,
    style: collage ? 'collage' : 'stitched',
    fallback: { used: collage, reasons: resolved.errors },
  }
}
