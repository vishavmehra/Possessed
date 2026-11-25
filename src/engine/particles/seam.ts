/**
 * Stitch layout for the StitchSeam effect (CLAUDE.md §3.3 "seams sew themselves shut", docs/04 §12.3).
 * Pure + deterministic: evenly spaced stitches along a 2D/3D polyline, each with a tangent (along the seam)
 * and a side vector (across the seam, inside the surface whose normal is given).
 */
import type { Vec3 } from './bolt'

export interface StitchLayout {
  count: number
  /** xyz per stitch centre */
  centers: Float32Array
  /** unit vector along the seam, per stitch */
  tangents: Float32Array
  /** unit vector across the seam (perpendicular to tangent and surface normal), per stitch */
  sides: Float32Array
  /** arc position of each stitch along the seam, 0..1 */
  t: Float32Array
  /** spacing actually used: path length / count (≥ the requested spacing) */
  spacing: number
  /** total path length */
  length: number
}

const EMPTY: StitchLayout = {
  count: 0,
  centers: new Float32Array(0),
  tangents: new Float32Array(0),
  sides: new Float32Array(0),
  t: new Float32Array(0),
  spacing: 0,
  length: 0,
}

export function layoutStitches(path: readonly Vec3[], spacing: number, normal: Vec3 = [0, 0, 1]): StitchLayout {
  if (path.length < 2 || !(spacing > 0)) return EMPTY
  const cum = [0]
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]
    const b = path[i]
    cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]))
  }
  const length = cum[cum.length - 1]
  if (!(length > 0)) return EMPTY

  const count = Math.max(1, Math.floor(length / spacing))
  const step = length / count
  const centers = new Float32Array(count * 3)
  const tangents = new Float32Array(count * 3)
  const sides = new Float32Array(count * 3)
  const t = new Float32Array(count)
  const [nx, ny, nz] = normal

  let j = 0
  for (let i = 0; i < count; i++) {
    const s = (i + 0.5) * step
    while (j < path.length - 2 && cum[j + 1] < s) j++
    // skip zero-length segments so the tangent is defined
    let k = j
    while (k < path.length - 2 && cum[k + 1] - cum[k] <= 0) k++
    const a = path[k]
    const b = path[k + 1]
    const segLen = cum[k + 1] - cum[k] || 1
    const u = Math.min(1, Math.max(0, (s - cum[k]) / segLen))
    const tx = (b[0] - a[0]) / segLen
    const ty = (b[1] - a[1]) / segLen
    const tz = (b[2] - a[2]) / segLen
    centers.set([a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u], i * 3)
    tangents.set([tx, ty, tz], i * 3)
    // side = normal × tangent; if the seam runs along the normal, fall back to any perpendicular
    let sx = ny * tz - nz * ty
    let sy = nz * tx - nx * tz
    let sz = nx * ty - ny * tx
    let sl = Math.hypot(sx, sy, sz)
    if (sl < 1e-6) {
      ;[sx, sy, sz] = Math.abs(tx) < 0.9 ? [0, -tz, ty] : [-tz, 0, tx]
      sl = Math.hypot(sx, sy, sz) || 1
    }
    sides.set([sx / sl, sy / sl, sz / sl], i * 3)
    t[i] = s / length
  }
  return { count, centers, tangents, sides, t, spacing: step, length }
}

/**
 * Fusion seamPath (NormPoint[] normalised to the fused cutout, origin top-left, y DOWN — shared/schemas.ts) →
 * local-space points on a plane of size `frame` = [width, height] centred on the origin (y UP, z = `z`).
 * Non-finite points are dropped and coordinates clamped to 0..1, so a bad plan can never explode the mesh.
 */
export function seamPathToLocal(seamPath: readonly { x: number; y: number }[], frame: readonly [number, number], z = 0): [number, number, number][] {
  const [w, h] = frame
  const c = (v: number) => Math.min(1, Math.max(0, v))
  return seamPath
    .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y))
    .map((p) => [(c(p.x) - 0.5) * w, (0.5 - c(p.y)) * h, z])
}
