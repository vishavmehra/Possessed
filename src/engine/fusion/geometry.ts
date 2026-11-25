/**
 * Pure 2D polygon / polyline helpers for the Stitch (fusion) engine.
 * No DOM, no canvas: everything here runs in node so it can be property-tested.
 *
 * Conventions: a polygon is an array of vertices, implicitly closed (the last vertex is NOT repeated).
 * Screen space, y down: a POSITIVE signed area means clockwise on screen.
 */

export interface Pt {
  x: number
  y: number
}

export const EPS = 1e-9

export const isFinitePt = (p: Pt): boolean => Number.isFinite(p.x) && Number.isFinite(p.y)
export const isFinitePoly = (poly: Pt[]): boolean => poly.every(isFinitePt)

export const dist = (a: Pt, b: Pt): number => Math.hypot(b.x - a.x, b.y - a.y)
export const lerpPt = (a: Pt, b: Pt, t: number): Pt => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })

/** Shoelace. > 0 = clockwise on screen (y down). */
export function signedArea(poly: Pt[]): number {
  let s = 0
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]
    const b = poly[(i + 1) % poly.length]
    s += a.x * b.y - b.x * a.y
  }
  return s / 2
}

export const area = (poly: Pt[]): number => Math.abs(signedArea(poly))

/** 1 = clockwise (screen), -1 = counter-clockwise, 0 = degenerate. */
export function orientation(poly: Pt[]): 1 | -1 | 0 {
  const a = signedArea(poly)
  return a > EPS ? 1 : a < -EPS ? -1 : 0
}

/** Returns the polygon wound the requested way (reversed copy when needed). */
export function withWinding(poly: Pt[], sign: 1 | -1): Pt[] {
  return orientation(poly) === -sign ? [...poly].reverse() : poly
}

/** Remove consecutive duplicate vertices (including last == first). */
export function dedupe(pts: Pt[], eps = EPS): Pt[] {
  const out: Pt[] = []
  for (const p of pts) if (!out.length || dist(out[out.length - 1], p) > eps) out.push(p)
  while (out.length > 1 && dist(out[out.length - 1], out[0]) <= eps) out.pop()
  return out
}

/** Closed, finite, non-degenerate ring: >= 3 vertices, no zero-length edge (incl. the closing one), area > EPS. */
export function isClosedPolygon(poly: Pt[]): boolean {
  if (poly.length < 3 || !isFinitePoly(poly)) return false
  for (let i = 0; i < poly.length; i++) if (dist(poly[i], poly[(i + 1) % poly.length]) <= EPS) return false
  return area(poly) > EPS
}

export function bbox(pts: Pt[]): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const p of pts) {
    if (p.x < minX) minX = p.x
    if (p.y < minY) minY = p.y
    if (p.x > maxX) maxX = p.x
    if (p.y > maxY) maxY = p.y
  }
  return { minX, minY, maxX, maxY }
}

/* ───────────── segment / polygon tests ───────────── */

const cross = (o: Pt, a: Pt, b: Pt) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x)
const sgn = (v: number) => (v > EPS ? 1 : v < -EPS ? -1 : 0)
/** q is within the bounding box of segment p-r (callers guarantee collinearity). */
const within = (p: Pt, q: Pt, r: Pt) =>
  q.x <= Math.max(p.x, r.x) + EPS && q.x >= Math.min(p.x, r.x) - EPS && q.y <= Math.max(p.y, r.y) + EPS && q.y >= Math.min(p.y, r.y) - EPS

/** Closed-segment intersection: proper crossings, T-touches and collinear overlaps all count. */
export function segmentsIntersect(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  const d1 = sgn(cross(c, d, a))
  const d2 = sgn(cross(c, d, b))
  const d3 = sgn(cross(a, b, c))
  const d4 = sgn(cross(a, b, d))
  if (d1 * d2 < 0 && d3 * d4 < 0) return true // proper crossing
  if (d1 === 0 && within(c, a, d)) return true
  if (d2 === 0 && within(c, b, d)) return true
  if (d3 === 0 && within(a, c, b)) return true
  if (d4 === 0 && within(a, d, b)) return true
  return false
}

/** True when any two NON-adjacent edges of the closed polygon touch or cross. O(n^2) — n stays < ~200 here. */
export function selfIntersects(poly: Pt[]): boolean {
  const n = poly.length
  if (n < 4) return false
  for (let i = 0; i < n; i++) {
    const a = poly[i]
    const b = poly[(i + 1) % n]
    for (let j = i + 1; j < n; j++) {
      if (j === i + 1 || (i === 0 && j === n - 1)) continue
      if (segmentsIntersect(a, b, poly[j], poly[(j + 1) % n])) return true
    }
  }
  return false
}

/** Even-odd ray casting. Points exactly on an edge may go either way (callers sample cell centres). */
export function pointInPolygon(p: Pt, poly: Pt[]): boolean {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]
    const b = poly[j]
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside
  }
  return inside
}

/* ───────────── polylines ───────────── */

export function polylineLength(pts: Pt[]): number {
  let L = 0
  for (let i = 1; i < pts.length; i++) L += dist(pts[i - 1], pts[i])
  return L
}

/** Cumulative arc length at every vertex (cum[0] = 0). */
export function cumulative(pts: Pt[]): number[] {
  const cum = [0]
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + dist(pts[i - 1], pts[i]))
  return cum
}

/** Chaikin corner cutting for OPEN polylines; the end points are preserved. */
export function chaikin(pts: Pt[], iterations = 2): Pt[] {
  let cur = pts
  for (let k = 0; k < iterations && cur.length >= 3; k++) {
    const next: Pt[] = [cur[0]]
    for (let i = 0; i < cur.length - 1; i++) next.push(lerpPt(cur[i], cur[i + 1], 0.25), lerpPt(cur[i], cur[i + 1], 0.75))
    next.push(cur[cur.length - 1])
    cur = next
  }
  return cur
}

/** Position + unit tangent at arc length s (clamped). `cum` may be passed to avoid recomputing. */
export function pointAtLength(pts: Pt[], s: number, cum: number[] = cumulative(pts)): { p: Pt; tangent: Pt } {
  const total = cum[cum.length - 1]
  const ss = Math.min(Math.max(s, 0), total)
  let i = 1
  while (i < pts.length - 1 && cum[i] < ss) i++
  const a = pts[i - 1]
  const b = pts[i]
  const seg = cum[i] - cum[i - 1]
  const t = seg > EPS ? (ss - cum[i - 1]) / seg : 0
  const len = dist(a, b) || 1
  return { p: lerpPt(a, b, t), tangent: { x: (b.x - a.x) / len, y: (b.y - a.y) / len } }
}

/** n points evenly spaced by arc length, first/last preserved (n >= 2). */
export function resample(pts: Pt[], n: number): Pt[] {
  if (pts.length === 0) return []
  if (pts.length === 1 || n < 2) return Array.from({ length: Math.max(n, 1) }, () => ({ ...pts[0] }))
  const cum = cumulative(pts)
  const total = cum[cum.length - 1]
  const out: Pt[] = []
  for (let k = 0; k < n; k++) out.push(pointAtLength(pts, (total * k) / (n - 1), cum).p)
  // pin the exact end points (guards against float drift)
  out[0] = { ...pts[0] }
  out[n - 1] = { ...pts[pts.length - 1] }
  return out
}
