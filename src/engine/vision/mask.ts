/**
 * Mask maths (docs/06 §4.4 steps 4-9): threshold, connected components, hole fill, morphology, feather, bbox,
 * cutout extraction. Pure and DOM-free. Masks are binary Uint8Array with values 0 / 255.
 */
import type { BinaryMask, Box, PixelImage, Pt } from './types'
import { clamp, cloneMask, createMask } from './types'

/* ───────────────────────── Basics ───────────────────────── */

export function maskArea(m: BinaryMask): number {
  let n = 0
  const d = m.data
  for (let i = 0; i < d.length; i++) if (d[i]) n++
  return n
}

export function maskBBox(m: BinaryMask): Box | null {
  const { data, width: w, height: h } = m
  let x0 = w
  let y0 = h
  let x1 = -1
  let y1 = -1
  for (let y = 0; y < h; y++) {
    const row = y * w
    for (let x = 0; x < w; x++) {
      if (data[row + x]) {
        if (x < x0) x0 = x
        if (x > x1) x1 = x
        if (y < y0) y0 = y
        if (y > y1) y1 = y
      }
    }
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }
}

/**
 * What a 'remove' tap should subtract. The interactive model returns "the object under the tap", so a remove tap on
 * the product itself would return the whole product and erase the selection. When that mask covers most of the
 * current selection we scoop out only the local colour patch instead (`patch`, computed lazily); otherwise the model
 * mask (a neighbouring object, the table, a shadow) is exactly what the user wants gone.
 */
export function removalMask(selection: BinaryMask, modelMask: BinaryMask, patch: () => BinaryMask, coverage = 0.7): BinaryMask {
  const area = maskArea(selection)
  if (area === 0) return modelMask
  let inter = 0
  for (let i = 0; i < selection.data.length; i++) if (selection.data[i] && modelMask.data[i]) inter++
  return inter / area >= coverage ? patch() : modelMask
}

export function isInside(m: BinaryMask, x: number, y: number): boolean {
  const xi = Math.floor(x)
  const yi = Math.floor(y)
  return xi >= 0 && yi >= 0 && xi < m.width && yi < m.height && m.data[yi * m.width + xi] !== 0
}

export function thresholdFloat(src: ArrayLike<number>, width: number, height: number, thr = 0.5): BinaryMask {
  const out = createMask(width, height)
  for (let i = 0; i < out.data.length; i++) if (src[i] >= thr) out.data[i] = 255
  return out
}

/** Bilinear-resample a float field (e.g. model confidence) to (w,h) and threshold. Smooth edges, no staircase. */
export function resampleFloatToMask(src: ArrayLike<number>, sw: number, sh: number, w: number, h: number, thr = 0.5): BinaryMask {
  if (sw === w && sh === h) return thresholdFloat(src, w, h, thr)
  const out = createMask(w, h)
  const fx = sw / w
  const fy = sh / h
  for (let y = 0; y < h; y++) {
    const sy = clamp((y + 0.5) * fy - 0.5, 0, sh - 1)
    const y0 = Math.floor(sy)
    const y1 = Math.min(sh - 1, y0 + 1)
    const ty = sy - y0
    for (let x = 0; x < w; x++) {
      const sx = clamp((x + 0.5) * fx - 0.5, 0, sw - 1)
      const x0 = Math.floor(sx)
      const x1 = Math.min(sw - 1, x0 + 1)
      const tx = sx - x0
      const top = src[y0 * sw + x0] * (1 - tx) + src[y0 * sw + x1] * tx
      const bot = src[y1 * sw + x0] * (1 - tx) + src[y1 * sw + x1] * tx
      if (top * (1 - ty) + bot * ty >= thr) out.data[y * w + x] = 255
    }
  }
  return out
}

export function resampleMask(m: BinaryMask, w: number, h: number): BinaryMask {
  if (m.width === w && m.height === h) return cloneMask(m)
  return resampleFloatToMask(m.data, m.width, m.height, w, h, 127.5)
}

export function unionMasks(a: BinaryMask, b: BinaryMask): BinaryMask {
  const out = cloneMask(a)
  for (let i = 0; i < out.data.length; i++) if (b.data[i]) out.data[i] = 255
  return out
}

export function subtractMask(a: BinaryMask, b: BinaryMask): BinaryMask {
  const out = cloneMask(a)
  for (let i = 0; i < out.data.length; i++) if (b.data[i]) out.data[i] = 0
  return out
}

/** Zero everything outside `box` (pixel coordinates). */
export function restrictToBox(m: BinaryMask, box: Box): BinaryMask {
  const out = createMask(m.width, m.height)
  const x0 = clamp(Math.floor(box.x), 0, m.width)
  const y0 = clamp(Math.floor(box.y), 0, m.height)
  const x1 = clamp(Math.ceil(box.x + box.w), 0, m.width)
  const y1 = clamp(Math.ceil(box.y + box.h), 0, m.height)
  for (let y = y0; y < y1; y++) {
    const row = y * m.width
    for (let x = x0; x < x1; x++) out.data[row + x] = m.data[row + x]
  }
  return out
}

/* ───────────────────────── Connected components ───────────────────────── */

export interface Components {
  /** 0 = not in any component, 1..count otherwise */
  labels: Int32Array
  count: number
  /** areas[i] is the pixel count of label i+1 */
  areas: number[]
}

const N4: ReadonlyArray<readonly [number, number]> = [[1, 0], [-1, 0], [0, 1], [0, -1]]
const N8: ReadonlyArray<readonly [number, number]> = [...N4, [1, 1], [1, -1], [-1, 1], [-1, -1]]

/** Labels components of pixels where `data[i] !== 0` (or `=== 0` when `target` is 0). */
export function labelComponents(m: BinaryMask, connectivity: 4 | 8 = 8, target: 0 | 255 = 255): Components {
  const { data, width: w, height: h } = m
  const labels = new Int32Array(w * h)
  const stack = new Int32Array(w * h)
  const nb = connectivity === 8 ? N8 : N4
  const areas: number[] = []
  const isTarget = target === 255 ? (v: number) => v !== 0 : (v: number) => v === 0
  let count = 0
  for (let start = 0; start < data.length; start++) {
    if (labels[start] || !isTarget(data[start])) continue
    count++
    let sp = 0
    stack[sp++] = start
    labels[start] = count
    let area = 0
    while (sp > 0) {
      const p = stack[--sp]
      area++
      const px = p % w
      const py = (p - px) / w
      for (let k = 0; k < nb.length; k++) {
        const nx = px + nb[k][0]
        const ny = py + nb[k][1]
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
        const q = ny * w + nx
        if (!labels[q] && isTarget(data[q])) {
          labels[q] = count
          stack[sp++] = q
        }
      }
    }
    areas.push(area)
  }
  return { labels, count, areas }
}

function maskFromLabels(c: Components, keep: (label: number) => boolean, w: number, h: number): BinaryMask {
  const out = createMask(w, h)
  for (let i = 0; i < c.labels.length; i++) {
    const l = c.labels[i]
    if (l && keep(l)) out.data[i] = 255
  }
  return out
}

/** Keeps only the largest foreground component. Empty in -> empty out. */
export function largestComponent(m: BinaryMask, connectivity: 4 | 8 = 8): BinaryMask {
  const c = labelComponents(m, connectivity)
  if (c.count === 0) return createMask(m.width, m.height)
  let best = 1
  for (let i = 1; i < c.count; i++) if (c.areas[i] > c.areas[best - 1]) best = i + 1
  return maskFromLabels(c, (l) => l === best, m.width, m.height)
}

/**
 * Keeps the largest component plus any component >= minRel x largest area (so a detached handle or cap survives,
 * docs/06 §4.4 "preserve meaningful geometry"), plus any component containing a `mustInclude` point.
 */
export function keepSignificantComponents(
  m: BinaryMask,
  opts: { minRel?: number; mustInclude?: Pt[]; connectivity?: 4 | 8 } = {},
): BinaryMask {
  const c = labelComponents(m, opts.connectivity ?? 8)
  if (c.count === 0) return createMask(m.width, m.height)
  const maxArea = Math.max(...c.areas)
  const minArea = maxArea * (opts.minRel ?? 0.15)
  const forced = new Set<number>()
  for (const p of opts.mustInclude ?? []) {
    const x = Math.floor(p.x)
    const y = Math.floor(p.y)
    if (x >= 0 && y >= 0 && x < m.width && y < m.height) {
      const l = c.labels[y * m.width + x]
      if (l) forced.add(l)
    }
  }
  return maskFromLabels(c, (l) => c.areas[l - 1] >= minArea || forced.has(l), m.width, m.height)
}

/**
 * Fills enclosed background pockets (holes) whose area is <= maxHoleFraction of the foreground area.
 * Bigger holes (a mug handle, a ring) are real geometry and are kept.
 */
export function fillHoles(m: BinaryMask, maxHoleFraction = 0.02): BinaryMask {
  const { width: w, height: h } = m
  const bg = labelComponents(m, 4, 0)
  if (bg.count === 0) return cloneMask(m)
  // background components that touch the image border are the outside
  const outside = new Set<number>()
  for (let x = 0; x < w; x++) {
    outside.add(bg.labels[x])
    outside.add(bg.labels[(h - 1) * w + x])
  }
  for (let y = 0; y < h; y++) {
    outside.add(bg.labels[y * w])
    outside.add(bg.labels[y * w + w - 1])
  }
  const fgArea = maskArea(m)
  const limit = fgArea * maxHoleFraction
  const out = cloneMask(m)
  for (let i = 0; i < bg.labels.length; i++) {
    const l = bg.labels[i]
    if (l && !outside.has(l) && bg.areas[l - 1] <= limit) out.data[i] = 255
  }
  return out
}

/* ───────────────────────── Morphology (square structuring element, separable) ───────────────────────── */

function windowPass(src: Uint8Array, w: number, h: number, r: number, mode: 'dilate' | 'erode', horizontal: boolean): Uint8Array {
  const out = new Uint8Array(w * h)
  const lines = horizontal ? h : w
  const len = horizontal ? w : h
  const stride = horizontal ? 1 : w
  const lineStride = horizontal ? w : 1
  for (let l = 0; l < lines; l++) {
    const base = l * lineStride
    // running count of foreground inside the clipped window
    let count = 0
    let lo = 0
    let hi = Math.min(len - 1, r)
    for (let i = 0; i <= hi; i++) if (src[base + i * stride]) count++
    for (let i = 0; i < len; i++) {
      const newLo = Math.max(0, i - r)
      const newHi = Math.min(len - 1, i + r)
      while (hi < newHi) {
        hi++
        if (src[base + hi * stride]) count++
      }
      while (lo < newLo) {
        if (src[base + lo * stride]) count--
        lo++
      }
      const size = newHi - newLo + 1
      out[base + i * stride] = mode === 'dilate' ? (count > 0 ? 255 : 0) : count === size ? 255 : 0
    }
  }
  return out
}

function morph(m: BinaryMask, r: number, mode: 'dilate' | 'erode'): BinaryMask {
  if (r <= 0) return cloneMask(m)
  const a = windowPass(m.data, m.width, m.height, r, mode, true)
  const b = windowPass(a, m.width, m.height, r, mode, false)
  return { data: b, width: m.width, height: m.height }
}

/** Out-of-image counts as background for dilation and as foreground for erosion, so border-touching objects keep their border. */
export const dilate = (m: BinaryMask, r: number) => morph(m, r, 'dilate')
export const erode = (m: BinaryMask, r: number) => morph(m, r, 'erode')
export const openMask = (m: BinaryMask, r: number) => dilate(erode(m, r), r)
export const closeMask = (m: BinaryMask, r: number) => erode(dilate(m, r), r)

/* ───────────────────────── Feather ───────────────────────── */

/** Separable box blur with edge replication. Float in, float out. */
export function boxBlur(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const tmp = new Float32Array(w * h)
  const out = new Float32Array(w * h)
  const win = 2 * r + 1
  for (let y = 0; y < h; y++) {
    const row = y * w
    let sum = 0
    for (let i = -r; i <= r; i++) sum += src[row + clamp(i, 0, w - 1)]
    for (let x = 0; x < w; x++) {
      tmp[row + x] = sum / win
      sum += src[row + clamp(x + r + 1, 0, w - 1)] - src[row + clamp(x - r, 0, w - 1)]
    }
  }
  for (let x = 0; x < w; x++) {
    let sum = 0
    for (let i = -r; i <= r; i++) sum += tmp[clamp(i, 0, h - 1) * w + x]
    for (let y = 0; y < h; y++) {
      out[y * w + x] = sum / win
      sum += tmp[clamp(y + r + 1, 0, h - 1) * w + x] - tmp[clamp(y - r, 0, h - 1) * w + x]
    }
  }
  return out
}

/** Soft alpha (0..255) from a binary mask: two box-blur passes of the given radius (~gaussian, ~1-2 px edge ramp). */
export function featherAlpha(m: BinaryMask, radius = 1): Uint8Array {
  const alpha = new Uint8Array(m.data.length)
  if (radius <= 0) {
    for (let i = 0; i < alpha.length; i++) alpha[i] = m.data[i] ? 255 : 0
    return alpha
  }
  let f: Float32Array = new Float32Array(m.data.length)
  for (let i = 0; i < f.length; i++) f[i] = m.data[i] ? 1 : 0
  f = boxBlur(f, m.width, m.height, radius)
  f = boxBlur(f, m.width, m.height, radius)
  for (let i = 0; i < f.length; i++) alpha[i] = Math.round(clamp(f[i], 0, 1) * 255)
  return alpha
}

/* ───────────────────────── Orchestrated cleanup ───────────────────────── */

export interface CleanupOptions {
  /** components >= this fraction of the largest survive (default 0.15) */
  minComponentRel?: number
  /** holes up to this fraction of the object area are filled (default 0.02) */
  holeFraction?: number
  openRadius?: number
  closeRadius?: number
  /** tapped pixels whose component must survive */
  keepPoints?: Pt[]
}

/** docs/06 §4.4 steps 4-6: drop specks, bridge cracks, remove stray regions, fill small holes. */
export function cleanupMask(raw: BinaryMask, opts: CleanupOptions = {}): BinaryMask {
  let m = raw
  const open = opts.openRadius ?? 1
  const close = opts.closeRadius ?? 2
  if (open > 0) m = openMask(m, open)
  if (close > 0) m = closeMask(m, close)
  m = keepSignificantComponents(m, { minRel: opts.minComponentRel ?? 0.15, mustInclude: opts.keepPoints })
  m = fillHoles(m, opts.holeFraction ?? 0.02)
  return m
}

export type MaskProblem = 'empty' | 'too-small' | 'covers-image'

export interface MaskValidation {
  ok: boolean
  problem?: MaskProblem
  /** foreground fraction of the image */
  areaFraction: number
  /** user-facing explanation + next action */
  message?: string
}

/** Never build a creature from an unusable mask (docs/06 §4.4 failure handling). */
export function validateMask(m: BinaryMask, opts: { minFraction?: number; maxFraction?: number } = {}): MaskValidation {
  const area = maskArea(m)
  const fraction = area / (m.width * m.height)
  if (area === 0) {
    return { ok: false, problem: 'empty', areaFraction: 0, message: 'Nothing was selected. Tap directly on the product and try again.' }
  }
  if (fraction < (opts.minFraction ?? 0.004)) {
    return { ok: false, problem: 'too-small', areaFraction: fraction, message: 'The selection is tiny. Tap the middle of the product, or move closer.' }
  }
  if (fraction > (opts.maxFraction ?? 0.97)) {
    return { ok: false, problem: 'covers-image', areaFraction: fraction, message: 'The selection covers the whole photo. Tap the product itself, or use a plainer background.' }
  }
  return { ok: true, areaFraction: fraction }
}

/* ───────────────────────── Cutout ───────────────────────── */

export interface Cutout {
  /** RGBA, alpha = feathered mask. Size = padded bbox. */
  image: PixelImage
  /** binary mask aligned 1:1 with `image` (same width/height) */
  mask: BinaryMask
  /** the padded crop box in source-image pixels; may extend past the source (padding is transparent) */
  box: Box
  /** padding actually applied, in pixels */
  padding: number
}

export interface CutoutOptions {
  /** padding as a fraction of the longer bbox side (default 0.04) */
  padFraction?: number
  minPadding?: number
  /** feather radius in px (default 1) */
  featherRadius?: number
  /** pixels eroded before feathering so background colour does not bleed into the rim (default 1) */
  edgeShrink?: number
}

/** docs/06 §4.4 steps 7-9: RGBA crop with padding, soft edge, and an aligned binary mask. */
export function extractCutout(src: PixelImage, mask: BinaryMask, opts: CutoutOptions = {}): Cutout {
  const bb = maskBBox(mask)
  if (!bb) throw new Error('extractCutout: empty mask')
  const padding = Math.max(opts.minPadding ?? 4, Math.round(Math.max(bb.w, bb.h) * (opts.padFraction ?? 0.04)))
  const box: Box = { x: bb.x - padding, y: bb.y - padding, w: bb.w + padding * 2, h: bb.h + padding * 2 }
  const cw = box.w
  const ch = box.h

  // crop the (optionally shrunk) mask into cutout space first, then feather: cheap and edge-safe.
  const shrink = opts.edgeShrink ?? 1
  const base = shrink > 0 ? erode(mask, shrink) : mask
  const local = createMask(cw, ch)
  const localAlphaSrc = createMask(cw, ch)
  for (let y = 0; y < ch; y++) {
    const sy = y + box.y
    if (sy < 0 || sy >= mask.height) continue
    for (let x = 0; x < cw; x++) {
      const sx = x + box.x
      if (sx < 0 || sx >= mask.width) continue
      const si = sy * mask.width + sx
      if (mask.data[si]) local.data[y * cw + x] = 255
      if (base.data[si]) localAlphaSrc.data[y * cw + x] = 255
    }
  }
  const alpha = featherAlpha(localAlphaSrc, opts.featherRadius ?? 1)

  const out = new Uint8ClampedArray(cw * ch * 4)
  for (let y = 0; y < ch; y++) {
    const sy = y + box.y
    if (sy < 0 || sy >= src.height) continue
    for (let x = 0; x < cw; x++) {
      const a = alpha[y * cw + x]
      if (!a) continue
      const sx = x + box.x
      if (sx < 0 || sx >= src.width) continue
      const si = (sy * src.width + sx) * 4
      const o = (y * cw + x) * 4
      out[o] = src.data[si]
      out[o + 1] = src.data[si + 1]
      out[o + 2] = src.data[si + 2]
      out[o + 3] = a
    }
  }
  return { image: { data: out, width: cw, height: ch }, mask: local, box, padding }
}

/** Composites an RGBA cutout over a flat colour (used for the identify crop so no background is ever sent). */
export function flattenOnColor(img: PixelImage, rgb: [number, number, number]): PixelImage {
  const out = new Uint8ClampedArray(img.data.length)
  for (let i = 0; i < img.data.length; i += 4) {
    const a = img.data[i + 3] / 255
    out[i] = img.data[i] * a + rgb[0] * (1 - a)
    out[i + 1] = img.data[i + 1] * a + rgb[1] * (1 - a)
    out[i + 2] = img.data[i + 2] * a + rgb[2] * (1 - a)
    out[i + 3] = 255
  }
  return { data: out, width: img.width, height: img.height }
}

/** RGBA overlay of a mask for the lab / refine UI. */
export function maskOverlay(m: BinaryMask, rgba: [number, number, number, number]): PixelImage {
  const out = new Uint8ClampedArray(m.data.length * 4)
  for (let i = 0; i < m.data.length; i++) {
    if (m.data[i]) {
      const o = i * 4
      out[o] = rgba[0]
      out[o + 1] = rgba[1]
      out[o + 2] = rgba[2]
      out[o + 3] = rgba[3]
    }
  }
  return { data: out, width: m.width, height: m.height }
}

/** Mask as an opaque greyscale RGBA image (white = product) for PNG export. */
export function maskToGrayRGBA(m: BinaryMask): PixelImage {
  const out = new Uint8ClampedArray(m.data.length * 4)
  for (let i = 0; i < m.data.length; i++) {
    const o = i * 4
    const v = m.data[i] ? 255 : 0
    out[o] = v
    out[o + 1] = v
    out[o + 2] = v
    out[o + 3] = 255
  }
  return { data: out, width: m.width, height: m.height }
}
