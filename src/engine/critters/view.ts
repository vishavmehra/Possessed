/**
 * Page ↔ viewport geometry for critters that roam the whole window. The simulation runs in PAGE coordinates
 * (document space: an element's box does not change when the visitor scrolls, so silk pinned to it scrolls
 * with it for free); the fixed full-window canvas draws with the viewport origin subtracted.
 * Pure functions, no DOM.
 */
import type { Rect } from './silk'

/** A box measured with getBoundingClientRect() while the page was scrolled to (sx, sy), in page coordinates. */
export function toPageRect(client: { left: number; top: number; width: number; height: number }, sx: number, sy: number, id?: number): Rect {
  return { x: client.left + sx, y: client.top + sy, w: client.width, h: client.height, id }
}

/** Page point → where it is drawn on the fixed canvas when the viewport origin is (ox, oy). */
export function toView(x: number, y: number, ox: number, oy: number, out: { x: number; y: number }) {
  out.x = x - ox
  out.y = y - oy
  return out
}

/** Viewport point (a pointer event's client x/y) → page point. */
export function toPage(x: number, y: number, ox: number, oy: number, out: { x: number; y: number }) {
  out.x = x + ox
  out.y = y + oy
  return out
}

/** Distance from (x, y) to the box (0 inside it). */
export function rectDist(r: Rect, x: number, y: number) {
  const dx = Math.max(r.x - x, 0, x - r.x - r.w)
  const dy = Math.max(r.y - y, 0, y - r.y - r.h)
  return Math.hypot(dx, dy)
}

export const overlaps = (r: Rect, x: number, y: number, w: number, h: number) => r.x < x + w && r.x + r.w > x && r.y < y + h && r.y + r.h > y

/** Smallest distance from (x, y) to any box, each box inflated by its list's pad. */
export function clearance(x: number, y: number, lists: readonly (readonly Rect[])[], pads: readonly number[]) {
  let best = Number.POSITIVE_INFINITY
  for (let k = 0; k < lists.length; k++) {
    for (const r of lists[k]) {
      const d = rectDist(r, x, y) - pads[k]
      if (d < best) best = d
    }
  }
  return best
}

/**
 * Move a point out of every keep-out box (inflated by its list's pad) by the shortest route that stays inside
 * `stage`. A few passes resolve neighbouring boxes; if the stage is packed solid the point is left where the last
 * pass put it (a critter may then cross text, but it never settles on it: the behaviour layer keeps it moving).
 */
export function pushOut(p: { x: number; y: number }, lists: readonly (readonly Rect[])[], pads: readonly number[], stage: Rect) {
  for (let pass = 0; pass < 3; pass++) {
    let moved = false
    for (let k = 0; k < lists.length; k++) {
      const pad = pads[k]
      for (const r of lists[k]) {
        const x0 = r.x - pad
        const x1 = r.x + r.w + pad
        const y0 = r.y - pad
        const y1 = r.y + r.h + pad
        if (p.x <= x0 || p.x >= x1 || p.y <= y0 || p.y >= y1) continue
        // four exits; prefer the nearest one that is still on the stage
        let bx = p.x
        let by = p.y
        let bd = Number.POSITIVE_INFINITY
        const tryExit = (x: number, y: number) => {
          const on = x >= stage.x && x <= stage.x + stage.w && y >= stage.y && y <= stage.y + stage.h
          const d = Math.hypot(x - p.x, y - p.y) + (on ? 0 : 1e6)
          if (d < bd) {
            bd = d
            bx = x
            by = y
          }
        }
        tryExit(x0 - 0.5, p.y)
        tryExit(x1 + 0.5, p.y)
        tryExit(p.x, y0 - 0.5)
        tryExit(p.x, y1 + 0.5)
        p.x = bx
        p.y = by
        moved = true
      }
    }
    if (!moved) break
  }
  return p
}

/**
 * Critter size for a viewport width: full size on large desktops, smaller on laptops, about half on phones
 * (0.85 at 390 px vs 1.6 at 1440 px), capped at 1.75 on very wide screens. Leg reach, silk and webs scale with it.
 */
export const viewportScale = (width: number) => Math.min(1.75, Math.max(0.8, 0.85 + ((width - 390) * 0.75) / 1050))
