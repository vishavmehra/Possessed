/**
 * Ghost Light - pure geometry. CLAUDE.md §4.10, docs/06 §10.7.
 * All coordinates are CSS pixels in the Ghost Light container's local space (origin top-left, y down).
 * No DOM access here: the component measures rects and feeds them in, so everything is unit-testable.
 */

export interface Point {
  x: number
  y: number
}

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export interface HitItem {
  id: string
  rect: Rect
}

export interface LitItem {
  id: string
  /** Distance from the light centre to the rect (0 when the centre is inside it). */
  distance: number
}

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v)

/** Point of `r` closest to `p` (p itself when it is inside). */
export function closestPointOnRect(p: Point, r: Rect): Point {
  return { x: clamp(p.x, r.x, r.x + r.width), y: clamp(p.y, r.y, r.y + r.height) }
}

/** Euclidean distance from `p` to the rect; 0 when inside. */
export function distanceToRect(p: Point, r: Rect): number {
  const c = closestPointOnRect(p, r)
  return Math.hypot(p.x - c.x, p.y - c.y)
}

/**
 * Circle-rect intersection (boundary inclusive). A rect with no area (display:none, collapsed) never
 * intersects; a negative / non-finite radius never intersects.
 */
export function circleIntersectsRect(center: Point, radius: number, rect: Rect): boolean {
  if (!Number.isFinite(radius) || radius < 0) return false
  if (!(rect.width > 0) || !(rect.height > 0)) return false
  return distanceToRect(center, rect) <= radius
}

/** Items touched by the light, nearest first (ties broken by id so the order is deterministic). radius <= 0 = light off. */
export function litItems(items: readonly HitItem[], center: Point, radius: number): LitItem[] {
  if (!(radius > 0)) return []
  const out: LitItem[] = []
  for (const it of items) {
    if (circleIntersectsRect(center, radius, it.rect)) out.push({ id: it.id, distance: distanceToRect(center, it.rect) })
  }
  return out.sort((a, b) => a.distance - b.distance || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
}

export interface LitDiff {
  entered: string[]
  left: string[]
  changed: boolean
}

/** Which ids started / stopped being lit between two frames. */
export function diffLit(prev: ReadonlySet<string>, next: ReadonlySet<string>): LitDiff {
  const entered: string[] = []
  const left: string[] = []
  for (const id of next) if (!prev.has(id)) entered.push(id)
  for (const id of prev) if (!next.has(id)) left.push(id)
  return { entered, left, changed: entered.length > 0 || left.length > 0 }
}

export type LightDirection = 'left' | 'right' | 'up' | 'down'

/** Keyboard movement: one step in a direction, clamped to the container. */
export function moveLight(pos: Point, dir: LightDirection, step: number, bounds: { width: number; height: number }): Point {
  const dx = dir === 'left' ? -step : dir === 'right' ? step : 0
  const dy = dir === 'up' ? -step : dir === 'down' ? step : 0
  return {
    x: clamp(pos.x + dx, 0, Math.max(0, bounds.width)),
    y: clamp(pos.y + dy, 0, Math.max(0, bounds.height)),
  }
}

/** Frame-rate independent exponential smoothing. tauMs <= 0 snaps. Never overshoots. */
export function smoothToward(current: number, target: number, dtMs: number, tauMs: number): number {
  if (!(tauMs > 0)) return target
  if (!(dtMs > 0)) return current
  const a = 1 - Math.exp(-dtMs / tauMs)
  return current + (target - current) * a
}

/** Translate a viewport DOMRect-like into the container's local space. */
export function toLocalRect(
  r: { left: number; top: number; width: number; height: number },
  origin: { left: number; top: number },
): Rect {
  return { x: r.left - origin.left, y: r.top - origin.top, width: r.width, height: r.height }
}

export const rectCenter = (r: Rect): Point => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 })
