/**
 * Ranking and non-maximum suppression on mask IoU. Several seeds usually land on the same product; NMS keeps the
 * best-scoring mask per product and drops the rest. A second test, containment (intersection / smaller area),
 * removes a label or cap mask that sits inside a product mask, where IoU alone is low. Pure and deterministic:
 * the result does not depend on the input order.
 */
import type { BinaryMask, Box } from '@/engine/vision/types'
import { SHELF_MAX_PRODUCTS, type ShelfCandidate } from './types'

export interface Overlap {
  intersection: number
  iou: number
  /** intersection / smaller area */
  containment: number
}

const boxOverlap = (a: Box, b: Box): Box | null => {
  const x0 = Math.max(a.x, b.x)
  const y0 = Math.max(a.y, b.y)
  const x1 = Math.min(a.x + a.w, b.x + b.w)
  const y1 = Math.min(a.y + a.h, b.y + b.h)
  return x1 > x0 && y1 > y0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null
}

/** Mask overlap, counted only inside the bbox intersection. Masks must share dimensions. */
export function maskOverlap(
  a: { mask: BinaryMask; stats: { area: number; bbox: Box } },
  b: { mask: BinaryMask; stats: { area: number; bbox: Box } },
): Overlap {
  if (a.mask.width !== b.mask.width || a.mask.height !== b.mask.height) {
    throw new Error('maskOverlap: masks have different sizes')
  }
  const ov = boxOverlap(a.stats.bbox, b.stats.bbox)
  let inter = 0
  if (ov) {
    const w = a.mask.width
    for (let y = ov.y; y < ov.y + ov.h; y++) {
      const row = y * w
      for (let x = ov.x; x < ov.x + ov.w; x++) if (a.mask.data[row + x] && b.mask.data[row + x]) inter++
    }
  }
  const union = a.stats.area + b.stats.area - inter
  const smaller = Math.min(a.stats.area, b.stats.area)
  return { intersection: inter, iou: union > 0 ? inter / union : 0, containment: smaller > 0 ? inter / smaller : 0 }
}

/** Best first: score desc, then top-to-bottom, left-to-right, then id. A total order, so sorting is deterministic. */
export function compareCandidates(a: ShelfCandidate, b: ShelfCandidate): number {
  return b.score - a.score || a.seed.y - b.seed.y || a.seed.x - b.seed.x || (a.seed.id < b.seed.id ? -1 : a.seed.id > b.seed.id ? 1 : 0)
}

export const rankCandidates = (cands: readonly ShelfCandidate[]): ShelfCandidate[] => cands.slice().sort(compareCandidates)

export interface NmsOptions {
  /** suppress when IoU with a better kept mask is >= this (default 0.5) */
  iouThreshold?: number
  /** suppress when intersection / smaller area is >= this (default 0.85); set > 1 to disable */
  containmentThreshold?: number
  /** keep at most this many (default and hard cap SHELF_MAX_PRODUCTS) */
  max?: number
}

export const NMS_DEFAULTS = { iouThreshold: 0.5, containmentThreshold: 0.85 } as const

export interface NmsResult {
  /** survivors, best first */
  kept: ShelfCandidate[]
  /** duplicates, with the kept candidate that suppressed each */
  suppressed: Array<{ candidate: ShelfCandidate; by: string; overlap: Overlap }>
  /** distinct products beyond the cap, best first */
  overCap: ShelfCandidate[]
}

/** Greedy NMS: walk candidates best first, keep one unless it overlaps an already kept candidate. */
export function suppressDuplicates(cands: readonly ShelfCandidate[], opts: NmsOptions = {}): NmsResult {
  const iouT = opts.iouThreshold ?? NMS_DEFAULTS.iouThreshold
  const contT = opts.containmentThreshold ?? NMS_DEFAULTS.containmentThreshold
  const max = Math.min(SHELF_MAX_PRODUCTS, Math.max(0, Math.floor(opts.max ?? SHELF_MAX_PRODUCTS)))
  const kept: ShelfCandidate[] = []
  const suppressed: NmsResult['suppressed'] = []
  const overCap: ShelfCandidate[] = []
  for (const c of rankCandidates(cands)) {
    let hit: { by: string; overlap: Overlap } | null = null
    // compare against every distinct product seen so far, including those over the cap, so a duplicate of an
    // over-cap product is reported as a duplicate rather than as another over-cap product
    for (const k of [...kept, ...overCap]) {
      const o = maskOverlap(c, k)
      if (o.iou >= iouT || o.containment >= contT) {
        hit = { by: k.seed.id, overlap: o }
        break
      }
    }
    if (hit) suppressed.push({ candidate: c, ...hit })
    else if (kept.length < max) kept.push(c)
    else overCap.push(c)
  }
  return { kept, suppressed, overCap }
}
