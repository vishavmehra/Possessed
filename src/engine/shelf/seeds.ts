/**
 * Seed generation for Shelf Seance: where to aim the interactive segmenter.
 *  - tapSeeds: the user's taps, cleaned (out-of-photo taps dropped, near-duplicates merged, capped).
 *  - gridSeeds: an automatic, deterministic grid used when the user asks Possessed to find products itself.
 */
import { SHELF_MAX_PRODUCTS, type ShelfSeed } from './types'

export interface GridOptions {
  /** columns of seeds across the shelf (default 8: shelves are wide and products narrow) */
  cols?: number
  /** rows of seeds (default 3) */
  rows?: number
  /** normalised border kept free of seeds (default 0.06); edges are usually other products or the frame */
  margin?: number
}

export const GRID_LIMITS = { minCells: 1, maxCells: 12, maxMargin: 0.4 } as const

const clampInt = (v: number, lo: number, hi: number) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : lo)

/** Cell-centre seeds, row-major, inside [margin, 1 - margin]. Invalid options are clamped, never thrown. */
export function gridSeeds(opts: GridOptions = {}): ShelfSeed[] {
  const cols = clampInt(opts.cols ?? 8, GRID_LIMITS.minCells, GRID_LIMITS.maxCells)
  const rows = clampInt(opts.rows ?? 3, GRID_LIMITS.minCells, GRID_LIMITS.maxCells)
  const m = Number.isFinite(opts.margin) ? Math.min(GRID_LIMITS.maxMargin, Math.max(0, opts.margin as number)) : 0.06
  const span = 1 - 2 * m
  const out: ShelfSeed[] = []
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      out.push({ id: `g${r}-${c}`, x: m + ((c + 0.5) / cols) * span, y: m + ((r + 0.5) / rows) * span, source: 'grid' })
    }
  }
  return out
}

export interface TapOptions {
  /** taps closer than this (normalised distance) to an earlier kept tap are treated as the same product (default 0.03) */
  minDistance?: number
  /** at most this many taps are kept (default and hard cap: SHELF_MAX_PRODUCTS) */
  max?: number
}

/**
 * The user's taps in order. Taps outside the photo or with non-finite coordinates are dropped; a tap within
 * `minDistance` of an earlier kept tap is dropped (double taps); the first `max` survivors are kept.
 * The id keeps the tap's original index so the UI can match results to taps.
 */
export function tapSeeds(taps: ReadonlyArray<{ x: number; y: number }>, opts: TapOptions = {}): ShelfSeed[] {
  const minD = Math.max(0, opts.minDistance ?? 0.03)
  const max = Math.min(SHELF_MAX_PRODUCTS, Math.max(0, Math.floor(opts.max ?? SHELF_MAX_PRODUCTS)))
  const out: ShelfSeed[] = []
  taps.forEach((t, i) => {
    if (out.length >= max) return
    if (!(Number.isFinite(t.x) && Number.isFinite(t.y) && t.x >= 0 && t.x <= 1 && t.y >= 0 && t.y <= 1)) return
    if (out.some((s) => Math.hypot(s.x - t.x, s.y - t.y) < minD)) return
    out.push({ id: `t${i}`, x: t.x, y: t.y, source: 'tap' })
  })
  return out
}

/** Normalised seed -> integer pixel inside the image. */
export function seedToPixel(seed: { x: number; y: number }, width: number, height: number): { x: number; y: number } {
  return {
    x: Math.min(width - 1, Math.max(0, Math.floor(seed.x * width))),
    y: Math.min(height - 1, Math.max(0, Math.floor(seed.y * height))),
  }
}
