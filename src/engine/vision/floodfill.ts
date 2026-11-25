/**
 * Colour-based fallback segmenter used when MediaPipe cannot load or run (docs/05 §7.5, docs/06 §4.4 failure
 * handling). Pure pixel maths in CIE Lab; no model, no DOM.
 *
 *  - 'seed'       tap-seeded region growing: accept a pixel when it is close to the tapped colour AND close to the
 *                 neighbour it was reached from (the step guard stops leaks across soft edges).
 *  - 'background' estimate the background from the image rim, flood it from the border, take the complement and
 *                 keep the component under the tap. Handles multi-coloured products on plain backgrounds.
 *  - 'auto'       background first; seed mode when the rim does not look like a plain background.
 *
 * Quality is honestly lower than the neural segmenter: it cannot separate a product from a similarly coloured
 * background or from clutter. The UI offers add/remove taps and retry for exactly that reason.
 */
import type { BinaryMask, Box, PixelImage, Prompt, Pt } from './types'
import { clamp, createMask } from './types'
import { downscaleImage, rgbToLab } from './color'
import { kmeansLab } from './colors'
import { boxBlur, keepSignificantComponents, labelComponents, openMask, resampleMask, subtractMask } from './mask'

export interface ColorSegmentOptions {
  mode?: 'seed' | 'background' | 'auto'
  /** long side of the analysis copy (default 640) */
  analysisMax?: number
  /** seed mode: max weighted dE from the tapped colour (default 26: shading changes chroma as well as lightness) */
  tolerance?: number
  /** seed mode: max weighted dE between neighbouring pixels along the grown path (default 6) */
  stepTolerance?: number
  /** background mode: max weighted dE from a rim colour to count as background (default 12) */
  backgroundTolerance?: number
  /** pixel-space box (in the input image) the product must lie inside */
  box?: Box
}

export interface ColorSegmentResult {
  mask: BinaryMask
  mode: 'seed' | 'background'
  /** heuristic only: share of the rim that looked like plain background (background mode) or a fixed low prior (seed mode) */
  confidence: number
}

interface Planes {
  L: Float32Array
  a: Float32Array
  b: Float32Array
  width: number
  height: number
}

/** Lightness counts half as much as chroma: shading on a curved product is mostly an L change. */
const L_WEIGHT = 0.5
const wde = (dl: number, da: number, db: number) => Math.sqrt(dl * dl * L_WEIGHT * L_WEIGHT + da * da + db * db)

function toPlanes(img: PixelImage): Planes {
  const n = img.width * img.height
  let L = new Float32Array(n)
  let a = new Float32Array(n)
  let b = new Float32Array(n)
  const tmp = [0, 0, 0]
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    rgbToLab(img.data[p], img.data[p + 1], img.data[p + 2], tmp)
    L[i] = tmp[0]
    a[i] = tmp[1]
    b[i] = tmp[2]
  }
  // light denoise so sensor noise does not break the step guard
  L = boxBlur(L, img.width, img.height, 1)
  a = boxBlur(a, img.width, img.height, 1)
  b = boxBlur(b, img.width, img.height, 1)
  return { L, a, b, width: img.width, height: img.height }
}

function meanLabAround(pl: Planes, x: number, y: number, r: number): [number, number, number] {
  let L = 0
  let a = 0
  let b = 0
  let c = 0
  for (let yy = Math.max(0, y - r); yy <= Math.min(pl.height - 1, y + r); yy++) {
    for (let xx = Math.max(0, x - r); xx <= Math.min(pl.width - 1, x + r); xx++) {
      const i = yy * pl.width + xx
      L += pl.L[i]
      a += pl.a[i]
      b += pl.b[i]
      c++
    }
  }
  return [L / c, a / c, b / c]
}

function growFromSeed(pl: Planes, sx: number, sy: number, tol: number, stepTol: number, allowed: Uint8Array | null): Uint8Array {
  const { width: w, height: h } = pl
  const out = new Uint8Array(w * h)
  const ref = meanLabAround(pl, sx, sy, 2)
  const stack = new Int32Array(w * h)
  let sp = 0
  const s0 = sy * w + sx
  out[s0] = 1
  stack[sp++] = s0
  while (sp > 0) {
    const p = stack[--sp]
    const px = p % w
    const py = (p - px) / w
    const NB = [px + 1, py, px - 1, py, px, py + 1, px, py - 1]
    for (let k = 0; k < 8; k += 2) {
      const nx = NB[k]
      const ny = NB[k + 1]
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
      const q = ny * w + nx
      if (out[q] || (allowed && !allowed[q])) continue
      if (
        wde(pl.L[q] - ref[0], pl.a[q] - ref[1], pl.b[q] - ref[2]) <= tol &&
        wde(pl.L[q] - pl.L[p], pl.a[q] - pl.a[p], pl.b[q] - pl.b[p]) <= stepTol
      ) {
        out[q] = 1
        stack[sp++] = q
      }
    }
  }
  return out
}

function boxToAllowed(box: Box | undefined, w: number, h: number, scale: number): Uint8Array | null {
  if (!box) return null
  const allowed = new Uint8Array(w * h)
  const x0 = clamp(Math.floor(box.x * scale), 0, w)
  const y0 = clamp(Math.floor(box.y * scale), 0, h)
  const x1 = clamp(Math.ceil((box.x + box.w) * scale), 0, w)
  const y1 = clamp(Math.ceil((box.y + box.h) * scale), 0, h)
  for (let y = y0; y < y1; y++) allowed.fill(1, y * w + x0, y * w + x1)
  return allowed
}

function seedMask(pl: Planes, seeds: Pt[], tol: number, stepTol: number, allowed: Uint8Array | null): BinaryMask {
  const out = createMask(pl.width, pl.height)
  for (const s of seeds) {
    const x = clamp(Math.round(s.x), 0, pl.width - 1)
    const y = clamp(Math.round(s.y), 0, pl.height - 1)
    const g = growFromSeed(pl, x, y, tol, stepTol, allowed)
    for (let i = 0; i < g.length; i++) if (g[i]) out.data[i] = 255
  }
  return out
}

interface BackgroundResult {
  fg: BinaryMask
  rimCoverage: number
}

function backgroundForeground(pl: Planes, bgTol: number, allowed: Uint8Array | null): BackgroundResult | null {
  const { width: w, height: h } = pl
  if (w < 8 || h < 8) return null
  // rim samples: 2 px frame
  const rim: number[] = []
  const rimIdx: number[] = []
  const push = (x: number, y: number) => {
    const i = y * w + x
    rim.push(pl.L[i], pl.a[i], pl.b[i])
    rimIdx.push(i)
  }
  for (let x = 0; x < w; x++) for (const y of [0, 1, h - 2, h - 1]) push(x, y)
  for (let y = 2; y < h - 2; y++) for (const x of [0, 1, w - 2, w - 1]) push(x, y)
  const km = kmeansLab(Float32Array.from(rim), 4, 8, 14)
  if (km.k === 0) return null
  const rimN = rim.length / 3
  const centers: Array<[number, number, number]> = []
  for (let c = 0; c < km.k; c++) {
    if (km.counts[c] / rimN >= 0.06) centers.push([km.centers[c * 3], km.centers[c * 3 + 1], km.centers[c * 3 + 2]])
  }
  if (centers.length === 0) return null

  const bgLike = new Uint8Array(w * h)
  for (let i = 0; i < bgLike.length; i++) {
    for (const c of centers) {
      if (wde(pl.L[i] - c[0], pl.a[i] - c[1], pl.b[i] - c[2]) <= bgTol) {
        bgLike[i] = 1
        break
      }
    }
  }
  let rimBg = 0
  for (const i of rimIdx) if (bgLike[i]) rimBg++
  const rimCoverage = rimBg / rimIdx.length

  // flood the background inwards from every bg-like rim pixel
  const outside = new Uint8Array(w * h)
  const stack = new Int32Array(w * h)
  let sp = 0
  for (const i of rimIdx) {
    if (bgLike[i] && !outside[i]) {
      outside[i] = 1
      stack[sp++] = i
    }
  }
  while (sp > 0) {
    const p = stack[--sp]
    const px = p % w
    const py = (p - px) / w
    if (px > 0 && bgLike[p - 1] && !outside[p - 1]) (outside[p - 1] = 1), (stack[sp++] = p - 1)
    if (px < w - 1 && bgLike[p + 1] && !outside[p + 1]) (outside[p + 1] = 1), (stack[sp++] = p + 1)
    if (py > 0 && bgLike[p - w] && !outside[p - w]) (outside[p - w] = 1), (stack[sp++] = p - w)
    if (py < h - 1 && bgLike[p + w] && !outside[p + w]) (outside[p + w] = 1), (stack[sp++] = p + w)
  }
  const fg = createMask(w, h)
  for (let i = 0; i < fg.data.length; i++) if (!outside[i] && (!allowed || allowed[i])) fg.data[i] = 255
  return { fg, rimCoverage }
}

/** The component of `m` under any seed (nearest foreground pixel within `reach` px if a seed sits on background). */
function componentsUnder(m: BinaryMask, seeds: Pt[], reach: number): BinaryMask | null {
  const c = labelComponents(m, 8)
  if (c.count === 0) return null
  const wanted = new Set<number>()
  for (const s of seeds) {
    const sx = clamp(Math.round(s.x), 0, m.width - 1)
    const sy = clamp(Math.round(s.y), 0, m.height - 1)
    let found = c.labels[sy * m.width + sx]
    for (let r = 1; !found && r <= reach; r++) {
      for (let dy = -r; dy <= r && !found; dy++) {
        for (let dx = -r; dx <= r && !found; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue
          const x = sx + dx
          const y = sy + dy
          if (x >= 0 && y >= 0 && x < m.width && y < m.height) found = c.labels[y * m.width + x]
        }
      }
    }
    if (found) wanted.add(found)
  }
  if (wanted.size === 0) return null
  const out = createMask(m.width, m.height)
  for (let i = 0; i < c.labels.length; i++) if (wanted.has(c.labels[i])) out.data[i] = 255
  return out
}

/**
 * Segment by colour. `prompts` are normalised (0..1) to the input image; 'add' prompts select, 'remove' prompts
 * subtract. Returns a mask at the input image's size.
 */
export function segmentByColor(img: PixelImage, prompts: Prompt[], opts: ColorSegmentOptions = {}): ColorSegmentResult {
  const adds = prompts.filter((p) => p.kind === 'add')
  const removes = prompts.filter((p) => p.kind === 'remove')
  if (adds.length === 0) throw new Error('segmentByColor: at least one add prompt is required')

  const small = downscaleImage(img, opts.analysisMax ?? 640)
  const scale = small.width / img.width
  const pl = toPlanes(small)
  const toSmall = (p: Prompt): Pt => ({ x: p.x * small.width, y: p.y * small.height })
  const addPts = adds.map(toSmall)
  const removePts = removes.map(toSmall)
  const allowed = boxToAllowed(opts.box, small.width, small.height, scale)
  const tol = opts.tolerance ?? 26
  const stepTol = opts.stepTolerance ?? 6
  const mode = opts.mode ?? 'auto'

  let result: { mask: BinaryMask; mode: 'seed' | 'background'; confidence: number } | null = null

  if (mode !== 'seed') {
    const bg = backgroundForeground(pl, opts.backgroundTolerance ?? 12, allowed)
    if (bg && (mode === 'background' || bg.rimCoverage >= 0.6)) {
      const reach = Math.round(Math.max(small.width, small.height) * 0.05)
      const opened = openMask(bg.fg, 1)
      const under = componentsUnder(opened, addPts, reach)
      if (under) {
        const frac = under.data.reduce((s, v) => s + (v ? 1 : 0), 0) / under.data.length
        if (mode === 'background' || (frac >= 0.01 && frac <= 0.85)) {
          result = { mask: under, mode: 'background', confidence: clamp(bg.rimCoverage, 0, 1) }
        }
      }
    }
  }
  if (!result) {
    result = { mask: seedMask(pl, addPts, tol, stepTol, allowed), mode: 'seed', confidence: 0.4 }
  }

  let mask = result.mask
  if (removePts.length) mask = subtractMask(mask, seedMask(pl, removePts, tol, stepTol, null))
  mask = keepSignificantComponents(mask, { minRel: 0.15, mustInclude: addPts })

  return { mask: resampleMask(mask, img.width, img.height), mode: result.mode, confidence: result.confidence }
}
