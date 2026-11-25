/**
 * Result assembly: turn a kept candidate plus the Summon pixel pipeline's output (processMask) into a ShelfProduct,
 * and order products by their position on the shelf. A product that cannot be prepared becomes a `failed` entry
 * with a reason; it never removes or alters the other products.
 */
import { FaceAnchor, NormPoint } from '@shared/schemas'
import type { ProcessResult } from '@/engine/vision/process'
import type { ProductFailureCode, ShelfCandidate, ShelfProduct, ShelfProductFailed } from './types'

export function failedProduct(c: ShelfCandidate, rank: number, code: ProductFailureCode, message: string): ShelfProductFailed {
  return {
    id: c.seed.id,
    slot: -1,
    rank,
    seed: c.seed,
    score: c.score,
    box: c.stats.bbox,
    review: 'pending',
    status: 'failed',
    failure: { code, message },
  }
}

/** Validates the pipeline output against the shared schemas; anything unusable becomes a labelled failure. */
export function assembleProduct(c: ShelfCandidate, rank: number, r: ProcessResult): ShelfProduct {
  if (!r.validation.ok) {
    return failedProduct(c, rank, 'bad-mask', r.validation.message ?? 'This product could not be cut out cleanly.')
  }
  if (!r.cutout || !r.cutoutMask || !r.cutoutBox || !r.identifyCrop) {
    return failedProduct(c, rank, 'process-failed', 'This product could not be cut out cleanly.')
  }
  const anchor = r.anchor
    ? FaceAnchor.safeParse({
        x: r.anchor.x,
        y: r.anchor.y,
        scale: r.anchor.scale,
        rotation: r.anchor.rotation,
        width: r.anchor.width,
        height: r.anchor.height,
        confidence: r.anchor.confidence,
      })
    : null
  if (!anchor?.success) return failedProduct(c, rank, 'no-anchor', 'No place for a face was found on this product.')
  const poly = NormPoint.array().min(3).safeParse((r.polygon ?? []).map((p) => ({ x: p.x, y: p.y })))
  if (!poly.success) return failedProduct(c, rank, 'bad-polygon', 'The outline of this product could not be traced.')
  return {
    id: c.seed.id,
    slot: -1,
    rank,
    seed: c.seed,
    score: c.score,
    box: c.stats.bbox,
    review: 'pending',
    status: 'ready',
    cutout: r.cutout,
    cutoutMask: r.cutoutMask,
    cutoutBox: r.cutoutBox,
    polygon: poly.data,
    faceAnchor: anchor.data,
    colors: r.colors ?? [],
    accent: r.accent ?? r.colors?.[0] ?? '#B6FF3B',
    identifyCrop: r.identifyCrop,
    areaFraction: r.validation.areaFraction,
  }
}

/**
 * Shelf reading order: by bbox centre x, then centre y, then id. Assigns slot 0..n-1. Returns new objects;
 * the input is not mutated.
 */
export function orderShelf<T extends ShelfProduct>(products: readonly T[]): T[] {
  const cx = (p: T) => p.box.x + p.box.w / 2
  const cy = (p: T) => p.box.y + p.box.h / 2
  return products
    .slice()
    .sort((a, b) => cx(a) - cx(b) || cy(a) - cy(b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((p, slot) => ({ ...p, slot }))
}
