/**
 * Outer silhouette polygon (docs/06 §4.4 step 10): Moore-neighbour boundary tracing of the largest component,
 * Douglas-Peucker simplification, normalisation to the mask bounds. Pure.
 */
import type { BinaryMask, Pt } from './types'
import { largestComponent } from './mask'

// clockwise from east, y down
const DIRS: ReadonlyArray<readonly [number, number]> = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]]
const dirIndex = (dx: number, dy: number) => DIRS.findIndex((d) => d[0] === dx && d[1] === dy)

/** Boundary pixel centres, clockwise, of the largest 8-connected component. Empty for an empty mask. */
export function traceOuterContour(input: BinaryMask): Pt[] {
  const m = largestComponent(input, 8)
  const { data, width: w, height: h } = m
  let start = -1
  for (let i = 0; i < data.length; i++) {
    if (data[i]) {
      start = i
      break
    }
  }
  if (start < 0) return []
  const fg = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && data[y * w + x] !== 0
  const sx = start % w
  const sy = Math.floor(start / w)
  const contour: Pt[] = [{ x: sx, y: sy }]
  let cx = sx
  let cy = sy
  let back = 4 // the cell west of the raster-first pixel is background
  let fgArea = 0
  for (let i = 0; i < data.length; i++) if (data[i]) fgArea++
  const maxSteps = fgArea * 4 + 16
  for (let step = 0; step < maxSteps; step++) {
    let moved = false
    for (let i = 1; i <= 8; i++) {
      const d = (back + i) % 8
      const nx = cx + DIRS[d][0]
      const ny = cy + DIRS[d][1]
      if (fg(nx, ny)) {
        const prev = (d + 7) % 8
        const bx = cx + DIRS[prev][0]
        const by = cy + DIRS[prev][1]
        cx = nx
        cy = ny
        back = dirIndex(bx - cx, by - cy)
        moved = true
        break
      }
    }
    if (!moved) break // isolated pixel
    if (cx === sx && cy === sy) break
    contour.push({ x: cx, y: cy })
  }
  return contour
}

function perpDistSq(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const len2 = dx * dx + dy * dy
  if (len2 === 0) return (p.x - a.x) ** 2 + (p.y - a.y) ** 2
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2))
  const qx = a.x + t * dx
  const qy = a.y + t * dy
  return (p.x - qx) ** 2 + (p.y - qy) ** 2
}

/** Douglas-Peucker on an open polyline (iterative, no recursion limit). */
function dp(points: Pt[], eps: number): Pt[] {
  const n = points.length
  if (n < 3) return points.slice()
  const keep = new Uint8Array(n)
  keep[0] = 1
  keep[n - 1] = 1
  const stack: Array<[number, number]> = [[0, n - 1]]
  const e2 = eps * eps
  while (stack.length) {
    const [lo, hi] = stack.pop() as [number, number]
    let maxD = 0
    let idx = -1
    for (let i = lo + 1; i < hi; i++) {
      const d = perpDistSq(points[i], points[lo], points[hi])
      if (d > maxD) {
        maxD = d
        idx = i
      }
    }
    if (idx >= 0 && maxD > e2) {
      keep[idx] = 1
      stack.push([lo, idx], [idx, hi])
    }
  }
  return points.filter((_, i) => keep[i])
}

/** Simplifies a closed contour to at most `maxPoints` vertices (epsilon grows until it fits). */
export function simplifyClosed(contour: Pt[], epsilon = 1.2, maxPoints = 160): Pt[] {
  if (contour.length <= 3) return contour.slice()
  // split the ring at its two farthest-apart extremes so DP does not collapse a closed loop
  let far = 0
  let best = -1
  for (let i = 1; i < contour.length; i++) {
    const d = (contour[i].x - contour[0].x) ** 2 + (contour[i].y - contour[0].y) ** 2
    if (d > best) {
      best = d
      far = i
    }
  }
  const a = contour.slice(0, far + 1)
  const b = [...contour.slice(far), contour[0]]
  let eps = epsilon
  for (let guard = 0; guard < 24; guard++) {
    const sa = dp(a, eps)
    const sb = dp(b, eps)
    const ring = [...sa.slice(0, -1), ...sb.slice(0, -1)]
    if (ring.length <= maxPoints || guard === 23) return ring
    eps *= 1.35
  }
  return contour.slice(0, maxPoints)
}

/** Normalise to 0..1 against a (w,h) frame, origin top-left. Uses pixel centres. */
export function normalizePolygon(pts: Pt[], w: number, h: number): Pt[] {
  return pts.map((p) => ({ x: Math.min(1, Math.max(0, (p.x + 0.5) / w)), y: Math.min(1, Math.max(0, (p.y + 0.5) / h)) }))
}

/** One call: contour -> simplified -> normalised. */
export function silhouettePolygon(mask: BinaryMask, opts: { epsilon?: number; maxPoints?: number } = {}): Pt[] {
  const c = traceOuterContour(mask)
  if (c.length === 0) return []
  return normalizePolygon(simplifyClosed(c, opts.epsilon ?? 1.2, opts.maxPoints ?? 160), mask.width, mask.height)
}
