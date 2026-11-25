/**
 * Pixel analysis for the fused cutout: face anchor + palette. Pure (operates on plain RGBA / alpha arrays),
 * so the invariants (anchor inside the mask, valid FaceAnchor) are property-testable in node.
 */
import type { FaceAnchor } from '@shared/schemas'
import { pointInPolygon, type Pt } from './geometry'

const OPAQUE = 24 // alpha threshold (0..255) for "inside the creature"

/**
 * Face anchor = centre of the largest circle that fits inside one part of the mask (a chamfer distance transform on a
 * coarse grid whose cells must be square in pixel space). Keeping the face inside ONE part means it never straddles the seam. `parts[0]` is preferred (the upper /
 * first part) unless the other part's circle is more than 25 % larger.
 *
 * @param alpha  w*h alpha values 0..255 of the cropped cutout, row-major
 * @param parts  optional part polygons, normalised to the cutout (point-in-polygon decides membership)
 */
export function computeFaceAnchor(input: { alpha: ArrayLike<number>; w: number; h: number; parts?: Pt[][] }): FaceAnchor & { part: number } {
  const { alpha, w, h } = input
  const parts = input.parts?.length ? input.parts : [null]
  const fallback = { x: 0.5, y: 0.4, scale: 0.3, rotation: 0, width: 0.3, height: 0.24, confidence: 0.1, part: 0 }
  if (w < 2 || h < 2) return fallback

  const results: Array<{ r: number; ci: number; cj: number } | null> = []
  for (const part of parts) {
    // 1-cell background frame so the grid border counts as an edge
    const W = w + 2
    const H = h + 2
    const d = new Float32Array(W * H)
    const INF = 1e6
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) {
        const on = alpha[j * w + i] >= OPAQUE && (!part || pointInPolygon({ x: (i + 0.5) / w, y: (j + 0.5) / h }, part))
        d[(j + 1) * W + (i + 1)] = on ? INF : 0
      }
    }
    // two-pass chamfer (3-4 weights, /3 => ~Euclidean in cell units)
    for (let j = 1; j < H - 1; j++)
      for (let i = 1; i < W - 1; i++) {
        const k = j * W + i
        if (d[k] === 0) continue
        d[k] = Math.min(d[k], d[k - 1] + 3, d[k - W] + 3, d[k - W - 1] + 4, d[k - W + 1] + 4)
      }
    let top: { r: number; ci: number; cj: number } | null = null
    for (let j = H - 2; j >= 1; j--)
      for (let i = W - 2; i >= 1; i--) {
        const k = j * W + i
        if (d[k] === 0) continue
        d[k] = Math.min(d[k], d[k + 1] + 3, d[k + W] + 3, d[k + W + 1] + 4, d[k + W - 1] + 4)
        const r = d[k] / 3
        if (!top || r > top.r) top = { r, ci: i - 1, cj: j - 1 }
      }
    results.push(top)
  }
  // part 0 wins unless a later part's circle is more than 25 % larger
  const pick = results.reduce<{ r: number; ci: number; cj: number; part: number } | null>((acc, r, part) => {
    if (!r) return acc
    if (!acc) return { ...r, part }
    return r.r > acc.r * 1.25 ? { ...r, part } : acc
  }, null)
  if (!pick) return fallback

  const diameter = (2 * Math.max(0.5, pick.r - 0.5)) / w // inscribed circle, normalised to cutout width
  const scale = Math.min(0.9, Math.max(0.05, diameter * 0.85))
  const aspect = w / h
  return {
    x: (pick.ci + 0.5) / w,
    y: (pick.cj + 0.5) / h,
    scale,
    rotation: 0,
    width: scale,
    height: Math.min(1, scale * 0.8 * aspect),
    confidence: 0.6,
    part: pick.part,
  }
}

const hex = (n: number) => Math.round(n).toString(16).padStart(2, '0')
export const rgbToHex = (r: number, g: number, b: number) => `#${hex(r)}${hex(g)}${hex(b)}`

/** Mean colour of the opaque pixels, or null when nothing is opaque. */
export function averageOpaqueColor(rgba: ArrayLike<number>): { r: number; g: number; b: number } | null {
  let r = 0
  let g = 0
  let b = 0
  let n = 0
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    if (rgba[i + 3] < 128) continue
    r += rgba[i]
    g += rgba[i + 1]
    b += rgba[i + 2]
    n++
  }
  return n ? { r: r / n, g: g / n, b: b / n } : null
}

/** Up to `n` visually distinct dominant colours of the opaque pixels (3-bit-per-channel bins, greedy distinctness). */
export function dominantColors(rgba: ArrayLike<number>, n = 4): string[] {
  const bins = new Map<number, { c: number; r: number; g: number; b: number }>()
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    if (rgba[i + 3] < 128) continue
    const key = ((rgba[i] >> 5) << 6) | ((rgba[i + 1] >> 5) << 3) | (rgba[i + 2] >> 5)
    const e = bins.get(key) ?? { c: 0, r: 0, g: 0, b: 0 }
    e.c++
    e.r += rgba[i]
    e.g += rgba[i + 1]
    e.b += rgba[i + 2]
    bins.set(key, e)
  }
  const sorted = [...bins.values()].sort((a, b) => b.c - a.c).map((e) => ({ r: e.r / e.c, g: e.g / e.c, b: e.b / e.c }))
  const out: Array<{ r: number; g: number; b: number }> = []
  for (const c of sorted) {
    if (out.every((o) => Math.hypot(o.r - c.r, o.g - c.g, o.b - c.b) > 70)) out.push(c)
    if (out.length >= Math.min(n, 6)) break
  }
  return out.length ? out.map((c) => rgbToHex(c.r, c.g, c.b)) : ['#17141f']
}
