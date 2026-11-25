/**
 * Stitch marks + zig-zag thread for the "seam sews itself shut" animation (docs/06 §6.5, docs/04 §12.3).
 * Pure geometry, no DOM; consumed by the FX StitchSeam effect, the Stitch screen and compose.ts (baked stitches).
 *
 * Model: n stitches sit at even ARC-LENGTH spacing along the seam, each one a short segment crossing the seam.
 * The thread zig-zags through them (a_0 b_0 b_1 a_1 a_2 b_2 ...): every stitch is one "cross" segment, joined by
 * short runs along alternating sides. Progress 0..1 walks the thread vertex by vertex, so the visible count and the
 * thread head always agree and are monotone.
 */
import { clamp01 } from './util'
import { cumulative, pointAtLength, polylineLength, type Pt } from './geometry'

export interface StitchMark {
  index: number
  /** arc length along the seam, px */
  s: number
  /** s / seam length, 0..1 */
  t: number
  /** centre in output pixels */
  x: number
  y: number
  /** centre normalised to the canvas */
  nx: number
  ny: number
  /** direction the stitch crosses the seam, radians (pixel space) */
  angle: number
  /** stitch length, px */
  length: number
}

export interface StitchOptions {
  /** exact number of stitches (wins over spacing) */
  count?: number
  /** target arc-length spacing in px (default 5 % of the longer canvas side) */
  spacing?: number
  /** stitch length in px (default 3.6 % of the longer canvas side) */
  length?: number
}

/** Stitches at even arc-length spacing along a seam given in NORMALISED canvas coordinates. */
export function stitchMarks(seamNorm: Pt[], size: { w: number; h: number }, opts: StitchOptions = {}): StitchMark[] {
  if (seamNorm.length < 2) return []
  const seam = seamNorm.map((p) => ({ x: p.x * size.w, y: p.y * size.h }))
  const L = polylineLength(seam)
  if (!(L > 0)) return []
  const longSide = Math.max(size.w, size.h)
  const spacing = opts.spacing ?? longSide * 0.05
  const count = Math.max(1, Math.round(opts.count ?? L / Math.max(spacing, 1e-6)))
  const length = opts.length ?? longSide * 0.036
  const cum = cumulative(seam)
  return Array.from({ length: count }, (_, i) => {
    const s = ((i + 0.5) * L) / count
    const { p, tangent } = pointAtLength(seam, s, cum)
    return {
      index: i,
      s,
      t: s / L,
      x: p.x,
      y: p.y,
      nx: p.x / size.w,
      ny: p.y / size.h,
      angle: Math.atan2(tangent.y, tangent.x) + Math.PI / 2,
      length,
    }
  })
}

/** Thread parameter u in [0, 2n-1]: vertex k of the thread is revealed when u >= k. */
const threadParam = (progress: number, count: number) => clamp01(progress) * Math.max(0, 2 * count - 1)

/** Number of FULLY sewn stitches at `progress` (0..1). Monotone non-decreasing; 0 at p=0, `count` at p=1. */
export function stitchesVisible(progress: number, count: number): number {
  if (count <= 0) return 0
  return Math.min(count, Math.floor((threadParam(progress, count) + 1 + 1e-9) / 2))
}

/** 0..1: how far stitch i's cross is drawn at `progress` (0 = not started, 1 = sewn). */
export function stitchProgress(progress: number, count: number, i: number): number {
  return clamp01(threadParam(progress, count) - 2 * i)
}

const endpoints = (m: StitchMark): [Pt, Pt] => {
  const dx = (Math.cos(m.angle) * m.length) / 2
  const dy = (Math.sin(m.angle) * m.length) / 2
  return [
    { x: m.x - dx, y: m.y - dy },
    { x: m.x + dx, y: m.y + dy },
  ]
}

/** Every vertex of the finished zig-zag thread (2 per stitch), px. */
export function threadVertices(marks: StitchMark[]): Pt[] {
  const v: Pt[] = []
  marks.forEach((m, i) => {
    const [a, b] = endpoints(m)
    if (i % 2 === 0) v.push(a, b)
    else v.push(b, a)
  })
  return v
}

/**
 * The thread as drawn at `progress`: all revealed vertices plus the needle position interpolated on the next segment.
 * `head` is null before the first vertex shows (progress 0) so effects can hide the needle.
 */
export function threadPath(marks: StitchMark[], progress: number): { points: Pt[]; head: Pt | null } {
  const v = threadVertices(marks)
  if (v.length === 0) return { points: [], head: null }
  const u = threadParam(progress, marks.length)
  const k = Math.min(Math.floor(u + 1e-9), v.length - 1)
  const points = v.slice(0, k + 1)
  const frac = u - k
  if (k < v.length - 1 && frac > 1e-9) {
    const a = v[k]
    const b = v[k + 1]
    const head = { x: a.x + (b.x - a.x) * frac, y: a.y + (b.y - a.y) * frac }
    return { points: [...points, head], head }
  }
  return { points, head: progress > 0 ? points[points.length - 1] : null }
}
