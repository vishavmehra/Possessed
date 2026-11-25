/**
 * Silhouette polygon of a cutout: trace the boundary of the largest opaque blob of an alpha grid.
 * Pure (plain arrays, no DOM) so the "always a closed, non-empty, simple polygon" invariant is property-testable.
 *
 * Pipeline: threshold -> largest 8-connected component -> Moore-neighbour boundary trace -> Douglas-Peucker ->
 * validate (closed, area > 0, not self-intersecting). Anything that fails validation falls back to the convex hull of
 * the component's boundary cells, which is always a valid simple polygon.
 */
import { area, isClosedPolygon, selfIntersects, withWinding, type Pt } from './geometry'

/** Convex hull (Andrew monotone chain). Returns the ring without a repeated closing vertex, clockwise on screen. */
export function convexHull(points: Pt[]): Pt[] {
  const pts = [...points].filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y)).sort((a, b) => a.x - b.x || a.y - b.y)
  const uniq = pts.filter((p, i) => i === 0 || p.x !== pts[i - 1].x || p.y !== pts[i - 1].y)
  if (uniq.length < 3) return uniq
  const cross = (o: Pt, a: Pt, b: Pt) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x)
  const build = (src: Pt[]) => {
    const h: Pt[] = []
    for (const p of src) {
      while (h.length >= 2 && cross(h[h.length - 2], h[h.length - 1], p) <= 0) h.pop()
      h.push(p)
    }
    h.pop()
    return h
  }
  const hull = [...build(uniq), ...build([...uniq].reverse())]
  return withWinding(hull, 1)
}

/** Douglas-Peucker on a CLOSED ring (split at the point farthest from vertex 0 so both halves are open polylines). */
function simplifyRing(ring: Pt[], eps: number): Pt[] {
  if (ring.length <= 3 || eps <= 0) return ring
  const dseg = (p: Pt, a: Pt, b: Pt) => {
    const dx = b.x - a.x
    const dy = b.y - a.y
    const l2 = dx * dx + dy * dy
    const t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0
    return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy))
  }
  const dp = (pts: Pt[]): Pt[] => {
    if (pts.length <= 2) return pts
    let worst = 0
    let at = -1
    for (let i = 1; i < pts.length - 1; i++) {
      const d = dseg(pts[i], pts[0], pts[pts.length - 1])
      if (d > worst) {
        worst = d
        at = i
      }
    }
    if (worst <= eps || at < 0) return [pts[0], pts[pts.length - 1]]
    return [...dp(pts.slice(0, at + 1)).slice(0, -1), ...dp(pts.slice(at))]
  }
  let far = 1
  let best = -1
  ring.forEach((p, i) => {
    const d = Math.hypot(p.x - ring[0].x, p.y - ring[0].y)
    if (d > best) {
      best = d
      far = i
    }
  })
  const first = dp(ring.slice(0, far + 1))
  const second = dp([...ring.slice(far), ring[0]])
  return [...first.slice(0, -1), ...second.slice(0, -1)]
}

// clockwise on screen (y down), starting west
const DX = [-1, -1, 0, 1, 1, 1, 0, -1]
const DY = [0, -1, -1, -1, 0, 1, 1, 1]
const dirIndex = (dx: number, dy: number) => DX.findIndex((v, i) => v === dx && DY[i] === dy)

/** Normalised silhouette polygon (clockwise on screen) of the largest opaque blob, or [] when nothing is opaque. */
export function traceOutline(alpha: ArrayLike<number>, w: number, h: number, opts: { threshold?: number; epsilon?: number } = {}): Pt[] {
  const thr = opts.threshold ?? 24
  const eps = opts.epsilon ?? 0.9
  if (!(w >= 1 && h >= 1)) return []
  // padded grid so the trace never leaves the array
  const PW = w + 2
  const PH = h + 2
  const on = new Uint8Array(PW * PH)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (alpha[y * w + x] >= thr) on[(y + 1) * PW + x + 1] = 1

  // largest 8-connected component (BFS), remembering its first cell in raster order
  const label = new Int32Array(PW * PH)
  let bestId = 0
  let bestCount = 0
  let bestStart = -1
  let id = 0
  const stack = new Int32Array(PW * PH)
  for (let i = 0; i < on.length; i++) {
    if (!on[i] || label[i]) continue
    id++
    let sp = 0
    let count = 0
    stack[sp++] = i
    label[i] = id
    while (sp) {
      const c = stack[--sp]
      count++
      const cx = c % PW
      const cy = (c / PW) | 0
      for (let d = 0; d < 8; d++) {
        const n = (cy + DY[d]) * PW + cx + DX[d]
        if (on[n] && !label[n]) {
          label[n] = id
          stack[sp++] = n
        }
      }
    }
    if (count > bestCount) {
      bestCount = count
      bestId = id
      bestStart = i
    }
  }
  if (!bestId) return []
  const inComp = (x: number, y: number) => x >= 0 && y >= 0 && x < PW && y < PH && label[y * PW + x] === bestId

  // Moore-neighbour trace with Jacob's stopping criterion
  const sx = bestStart % PW
  const sy = (bestStart / PW) | 0
  let cx = sx
  let cy = sy
  let b = 0 // backtrack direction: the west neighbour of the raster-first cell is background
  const ring: Pt[] = []
  const limit = 8 * PW * PH + 16
  for (let steps = 0; steps < limit; steps++) {
    ring.push({ x: cx, y: cy })
    let moved = false
    for (let k = 1; k <= 8; k++) {
      const d = (b + k) & 7
      const nx = cx + DX[d]
      const ny = cy + DY[d]
      if (inComp(nx, ny)) {
        const prev = (d + 7) & 7
        b = dirIndex(DX[prev] - DX[d], DY[prev] - DY[d])
        cx = nx
        cy = ny
        moved = true
        break
      }
    }
    if (!moved) break // isolated pixel
    if (cx === sx && cy === sy && b === 0) break
  }

  const toNorm = (p: Pt): Pt => ({ x: (p.x - 1 + 0.5) / w, y: (p.y - 1 + 0.5) / h })
  const valid = (poly: Pt[]) => poly.length >= 3 && isClosedPolygon(poly) && !selfIntersects(poly)
  for (const e of [eps, eps / 2, 0]) {
    const poly = simplifyRing(ring, e).map(toNorm)
    if (valid(poly)) return withWinding(poly, 1)
  }

  // fallback: hull of the corners of the component's boundary cells (always simple, area > 0)
  const corners: Pt[] = []
  for (let y = 1; y <= h; y++)
    for (let x = 1; x <= w; x++) {
      if (!inComp(x, y)) continue
      if (inComp(x - 1, y) && inComp(x + 1, y) && inComp(x, y - 1) && inComp(x, y + 1)) continue
      const nx = x - 1
      const ny = y - 1
      corners.push({ x: nx / w, y: ny / h }, { x: (nx + 1) / w, y: ny / h }, { x: nx / w, y: (ny + 1) / h }, { x: (nx + 1) / w, y: (ny + 1) / h })
    }
  const hull = convexHull(corners)
  return area(hull) > 0 && hull.length >= 3 ? hull : []
}
