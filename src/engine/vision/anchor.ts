/**
 * Heuristic face anchor (docs/06 §4.6): the point of the product's upper region where the largest circle still
 * fits inside the silhouette (distance-transform maximum), sized from that circle. Always inside the mask,
 * deterministic, normalised to the mask (= cutout) bounds with origin top-left, y down.
 *
 * This is a geometric heuristic, not semantic understanding. The AI identity step may propose a better anchor
 * (label position); the Possess studio lets the user drag it. This one is the dependable default.
 */
import type { BinaryMask } from './types'
import { clamp } from './types'
import { isInside, maskBBox, resampleMask } from './mask'

const INF = 1e20

/** 1-D squared Euclidean distance transform (Felzenszwalb & Huttenlocher). */
function edt1d(f: Float64Array, n: number, d: Float64Array, v: Int32Array, z: Float64Array): void {
  let k = 0
  v[0] = 0
  z[0] = -INF
  z[1] = INF
  for (let q = 1; q < n; q++) {
    let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k])
    while (s <= z[k]) {
      k--
      s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k])
    }
    k++
    v[k] = q
    z[k] = s
    z[k + 1] = INF
  }
  k = 0
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++
    d[q] = (q - v[k]) * (q - v[k]) + f[v[k]]
  }
}

/** Exact Euclidean distance from every foreground pixel to the nearest background pixel (0 on background). */
export function distanceTransform(mask: BinaryMask): Float32Array {
  const { width: w, height: h, data } = mask
  const sq = new Float64Array(w * h)
  for (let i = 0; i < sq.length; i++) sq[i] = data[i] ? INF : 0
  const m = Math.max(w, h)
  const f = new Float64Array(m)
  const d = new Float64Array(m)
  const v = new Int32Array(m)
  const z = new Float64Array(m + 1)
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) f[y] = sq[y * w + x]
    edt1d(f, h, d, v, z)
    for (let y = 0; y < h; y++) sq[y * w + x] = d[y]
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) f[x] = sq[y * w + x]
    edt1d(f, w, d, v, z)
    for (let x = 0; x < w; x++) sq[y * w + x] = d[x]
  }
  const out = new Float32Array(w * h)
  for (let i = 0; i < out.length; i++) out[i] = data[i] ? Math.sqrt(sq[i]) : 0
  return out
}

export interface FaceAnchorResult {
  /** 0..1 across the mask width / height, origin top-left, y down */
  x: number
  y: number
  /** face width / mask (cutout) width; within the schema range 0.05..1 */
  scale: number
  rotation: number
  /** face width / cutout width and face height / cutout height */
  width: number
  height: number
  /** heuristic fit score 0..1: how much of the product's thickest region the face occupies */
  confidence: number
  /** debug: inscribed radius in mask pixels at the anchor */
  radiusPx: number
}

export interface AnchorOptions {
  /** fraction of the bbox height, from the top, that is searched (default 0.6) */
  searchFraction?: number
  /** face width as a fraction of the local inscribed diameter (default 0.7: the face sits inside the body with margin) */
  faceFill?: number
  /** face height / face width (default 0.8) */
  aspect?: number
  /** long side of the working copy used for the transform (default 384) */
  workMax?: number
}

/** Nearest foreground pixel to (x,y) by ring search; null only if the mask is empty. */
function snapInside(m: BinaryMask, x: number, y: number): { x: number; y: number } | null {
  const xi = clamp(Math.round(x), 0, m.width - 1)
  const yi = clamp(Math.round(y), 0, m.height - 1)
  if (m.data[yi * m.width + xi]) return { x: xi, y: yi }
  const maxR = Math.max(m.width, m.height)
  for (let r = 1; r <= maxR; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue
        const px = xi + dx
        const py = yi + dy
        if (px >= 0 && py >= 0 && px < m.width && py < m.height && m.data[py * m.width + px]) return { x: px, y: py }
      }
    }
  }
  return null
}

/** Returns null for an empty mask. `mask` must be aligned with the cutout image (padded crop). */
export function computeFaceAnchor(mask: BinaryMask, opts: AnchorOptions = {}): FaceAnchorResult | null {
  const full = maskBBox(mask)
  if (!full) return null
  const workMax = opts.workMax ?? 384
  const longest = Math.max(mask.width, mask.height)
  const s = longest > workMax ? workMax / longest : 1
  const work = s < 1 ? resampleMask(mask, Math.max(1, Math.round(mask.width * s)), Math.max(1, Math.round(mask.height * s))) : mask
  const bb = maskBBox(work) ?? { x: 0, y: 0, w: work.width, h: work.height }

  const dt = distanceTransform(work)
  const searchBottom = bb.y + Math.max(1, Math.ceil(bb.h * (opts.searchFraction ?? 0.6)))
  const cx = bb.x + bb.w / 2
  let maxAll = 0
  for (let i = 0; i < dt.length; i++) if (dt[i] > maxAll) maxAll = dt[i]

  let best = -1
  let bx = 0
  let by = 0
  let br = 0
  for (let y = bb.y; y < Math.min(work.height, searchBottom); y++) {
    const rise = 1 - (y - bb.y) / Math.max(1, searchBottom - bb.y)
    for (let x = bb.x; x < bb.x + bb.w; x++) {
      const r = dt[y * work.width + x]
      if (r <= 0) continue
      const centred = 1 - Math.abs(x - cx) / Math.max(1, bb.w / 2)
      const score = r * (1 + 0.12 * centred) * (1 + 0.08 * rise)
      if (score > best) {
        best = score
        bx = x
        by = y
        br = r
      }
    }
  }
  if (best < 0) {
    // search band held no foreground (cannot happen for a non-empty bbox top row, kept as a safety net)
    for (let i = 0; i < dt.length; i++) {
      if (dt[i] > br) {
        br = dt[i]
        bx = i % work.width
        by = Math.floor(i / work.width)
      }
    }
  }

  // back to full-resolution mask pixels, guaranteed inside the product
  const fxy = snapInside(mask, (bx + 0.5) / s - 0.5, (by + 0.5) / s - 0.5)
  if (!fxy) return null
  const radiusFull = Math.max(0.5, br / s)

  const faceW = 2 * radiusFull * (opts.faceFill ?? 0.7)
  const faceH = faceW * (opts.aspect ?? 0.8)
  const scale = clamp(faceW / mask.width, 0.05, 1)
  const width = scale
  const height = clamp(faceH / mask.height, 0.01, 1)
  const confidence = clamp(maxAll > 0 ? br / maxAll : 0, 0, 1)

  return {
    x: clamp((fxy.x + 0.5) / mask.width, 0, 1),
    y: clamp((fxy.y + 0.5) / mask.height, 0, 1),
    scale,
    rotation: 0,
    width,
    height,
    confidence,
    radiusPx: radiusFull,
  }
}

/** Convenience for tests / UI: is the normalised anchor inside the mask? */
export function anchorInsideMask(mask: BinaryMask, a: { x: number; y: number }): boolean {
  return isInside(mask, a.x * mask.width, a.y * mask.height)
}
