/**
 * Shelf Seance (F50) engine types. DOM-free: a shelf photo goes in as a PixelImage, up to four prepared products
 * come out. See .kiro/specs/shelf-seance/design.md.
 */
import type { FaceAnchor, NormPoint } from '@shared/schemas'
import type { BinaryMask, Box, PixelImage } from '@/engine/vision/types'

/** docs/06 §12.2: at most four creatures share one scene. */
export const SHELF_MAX_PRODUCTS = 4

export type SeedSource = 'tap' | 'grid'

/** A point the segmenter is aimed at, normalised 0..1 to the shelf image (origin top-left, y down). */
export interface ShelfSeed {
  /** stable id: `t<i>` for the i-th user tap, `g<row>-<col>` for an automatic grid seed */
  id: string
  x: number
  y: number
  source: SeedSource
}

/** Foreground area and bounding box of a mask, in image pixels. */
export interface MaskStats {
  area: number
  areaFraction: number
  /** null only for an empty mask */
  bbox: Box | null
}

export interface ScoreBreakdown {
  /** area / bbox area: products are compact, spills across the shelf are not */
  solidity: number
  /** 1 - 0.15 per image edge the mask touches */
  edgeFactor: number
  /** ramps from 0 to 1 as the mask grows to 2% of the image */
  sizeFactor: number
  /** segmenter-reported confidence, 1 when the backend reports none */
  confidence: number
}

/** A seed that produced a plausible single-product mask. */
export interface ShelfCandidate {
  seed: ShelfSeed
  /** raw segmenter mask at image size */
  mask: BinaryMask
  stats: MaskStats & { bbox: Box }
  /** 0..1, higher = more product-like */
  score: number
  breakdown: ScoreBreakdown
}

export type SeedRejectReason = 'segment-failed' | 'seed-outside' | 'empty' | 'too-small' | 'too-large' | 'background'

export interface RejectedSeed {
  seed: ShelfSeed
  reason: SeedRejectReason
  message: string
}

export type ProductFailureCode = 'bad-mask' | 'no-anchor' | 'bad-polygon' | 'process-failed'

export type ReviewState = 'pending' | 'confirmed' | 'rejected'

interface ShelfProductBase {
  /** the seed id that found this product (stable across re-runs with the same input) */
  id: string
  /** left-to-right shelf position, 0..n-1 */
  slot: number
  /** detection rank, 0 = best score */
  rank: number
  seed: ShelfSeed
  score: number
  /** mask bounding box in shelf-image pixels (for the confirm overlay) */
  box: Box
  review: ReviewState
}

export interface ShelfProductReady extends ShelfProductBase {
  status: 'ready'
  /** RGBA cutout, alpha = feathered mask */
  cutout: PixelImage
  /** binary mask aligned 1:1 with `cutout` */
  cutoutMask: BinaryMask
  /** padded crop box in shelf-image pixels */
  cutoutBox: Box
  /** silhouette normalised to the cutout bounds */
  polygon: NormPoint[]
  /** schema-valid face anchor normalised to the cutout bounds */
  faceAnchor: FaceAnchor
  colors: string[]
  accent: string
  /** product-only crop on a flat background: the only pixels that may later go to /identify */
  identifyCrop: PixelImage
  /** fraction of the shelf image this product covers after cleanup */
  areaFraction: number
}

export interface ShelfProductFailed extends ShelfProductBase {
  status: 'failed'
  failure: { code: ProductFailureCode; message: string }
}

export type ShelfProduct = ShelfProductReady | ShelfProductFailed
