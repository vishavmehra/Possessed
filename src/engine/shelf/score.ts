/**
 * Mask quality scoring for shelf candidates. A good candidate is one compact product under its seed: not empty,
 * not a speck, not the whole shelf, and actually covering the point that was tapped. Pure and DOM-free.
 */
import type { BinaryMask } from '@/engine/vision/types'
import { seedToPixel } from './seeds'
import type { MaskStats, ScoreBreakdown, SeedRejectReason, ShelfSeed } from './types'

/** Single pass: foreground area and bounding box. */
export function maskStats(m: BinaryMask): MaskStats {
  const { data, width: w, height: h } = m
  let area = 0
  let x0 = w
  let y0 = h
  let x1 = -1
  let y1 = -1
  for (let y = 0; y < h; y++) {
    const row = y * w
    for (let x = 0; x < w; x++) {
      if (!data[row + x]) continue
      area++
      if (x < x0) x0 = x
      if (x > x1) x1 = x
      if (y < y0) y0 = y
      if (y > y1) y1 = y
    }
  }
  const total = w * h
  return {
    area,
    areaFraction: total > 0 ? area / total : 0,
    bbox: x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 },
  }
}

export interface ScoreOptions {
  /** below this image fraction the mask is a speck (default 0.004, the Summon floor) */
  minFraction?: number
  /** above this image fraction the mask is the shelf, not a product (default: 0.45 grid, 0.8 tap) */
  maxFraction?: number
  /** the seed counts as covered if any mask pixel lies within this fraction of the long side (default 0.01) */
  seedTolerance?: number
}

export const SCORE_DEFAULTS = {
  minFraction: 0.004,
  maxFractionGrid: 0.45,
  maxFractionTap: 0.8,
  seedTolerance: 0.01,
  /** sizeFactor reaches 1 at this image fraction */
  fullSizeFraction: 0.02,
  edgePenalty: 0.15,
  /** a mask touching this many image edges is background */
  backgroundEdges: 3,
} as const

export type ScoreResult =
  | { ok: true; score: number; breakdown: ScoreBreakdown; stats: MaskStats & { bbox: NonNullable<MaskStats['bbox']> } }
  | { ok: false; reason: SeedRejectReason; message: string; stats: MaskStats }

const clamp01 = (v: number) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0)

function coversSeed(m: BinaryMask, seed: ShelfSeed, tolerance: number): boolean {
  const p = seedToPixel(seed, m.width, m.height)
  const r = Math.max(1, Math.round(tolerance * Math.max(m.width, m.height)))
  for (let y = Math.max(0, p.y - r); y <= Math.min(m.height - 1, p.y + r); y++) {
    for (let x = Math.max(0, p.x - r); x <= Math.min(m.width - 1, p.x + r); x++) {
      if (m.data[y * m.width + x]) return true
    }
  }
  return false
}

/**
 * score = solidity x edgeFactor x sizeFactor x confidence, each in [0,1], so the score is in [0,1].
 * Rejections carry a user-facing message.
 */
export function scoreMask(m: BinaryMask, seed: ShelfSeed, confidence?: number, opts: ScoreOptions = {}): ScoreResult {
  const stats = maskStats(m)
  const minF = opts.minFraction ?? SCORE_DEFAULTS.minFraction
  const maxF = opts.maxFraction ?? (seed.source === 'tap' ? SCORE_DEFAULTS.maxFractionTap : SCORE_DEFAULTS.maxFractionGrid)
  if (!stats.bbox) return { ok: false, reason: 'empty', message: 'Nothing was found under this point.', stats }
  if (stats.areaFraction < minF) {
    return { ok: false, reason: 'too-small', message: 'Only a tiny scrap was found here. Move closer to the shelf.', stats }
  }
  if (stats.areaFraction > maxF) {
    return { ok: false, reason: 'too-large', message: 'This point selected the shelf, not one product.', stats }
  }
  const bb = stats.bbox
  let touches = 0
  if (bb.x === 0) touches++
  if (bb.y === 0) touches++
  if (bb.x + bb.w >= m.width) touches++
  if (bb.y + bb.h >= m.height) touches++
  // A close-up product can touch two opposite edges; a mask reaching three or four edges is the wall or shelf.
  if (touches >= SCORE_DEFAULTS.backgroundEdges) {
    return { ok: false, reason: 'background', message: 'This point selected the background, not a product.', stats }
  }
  if (!coversSeed(m, seed, opts.seedTolerance ?? SCORE_DEFAULTS.seedTolerance)) {
    return { ok: false, reason: 'seed-outside', message: 'The selection drifted away from the tapped point.', stats }
  }
  const solidity = clamp01(stats.area / (bb.w * bb.h))
  const edgeFactor = clamp01(1 - SCORE_DEFAULTS.edgePenalty * touches)
  const sizeFactor = clamp01(stats.areaFraction / SCORE_DEFAULTS.fullSizeFraction)
  const conf = confidence === undefined ? 1 : clamp01(confidence)
  const breakdown: ScoreBreakdown = { solidity, edgeFactor, sizeFactor, confidence: conf }
  return { ok: true, score: clamp01(solidity * edgeFactor * sizeFactor * conf), breakdown, stats: { ...stats, bbox: bb } }
}
