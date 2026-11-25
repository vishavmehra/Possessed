/**
 * detectShelfProducts: shelf photo -> up to four prepared products, each with cutout, polygon and face anchor.
 *
 *   seeds (user taps, or an automatic grid)
 *     -> one interactive segmentation per seed (the Summon Segmenter: MediaPipe magic touch or colour fallback)
 *     -> score each mask, reject unusable ones
 *     -> NMS on mask IoU, keep the best four
 *     -> Summon pixel pipeline (processMask) per kept product
 *     -> shelf order, every product `pending` review
 *
 * Browser-only work sits behind `ShelfDeps` (segmenter, process runner), so the whole flow runs in node with fakes.
 * No network and no UI. A failure on one seed or one product is recorded and the rest carry on; only an abort or an
 * invalid image rejects the promise.
 */
import type { PixelImage, SegmentBackend } from '@/engine/vision/types'
import { VisionError, assertPixelImage } from '@/engine/vision/types'
import type { RawSegmentation, SegmentOptions } from '@/engine/vision/segment'
import { processMask, type ProcessInput, type ProcessOptions, type ProcessResult } from '@/engine/vision/process'
import { gridSeeds, tapSeeds, type GridOptions, type TapOptions } from './seeds'
import { scoreMask, type ScoreOptions } from './score'
import { suppressDuplicates, type NmsOptions, type NmsResult } from './nms'
import { assembleProduct, failedProduct, orderShelf } from './assemble'
import type { RejectedSeed, ShelfCandidate, ShelfProduct, ShelfSeed } from './types'

/** The part of vision's Segmenter that Shelf Seance needs. The real Segmenter satisfies it. */
export interface ShelfSegmenter {
  readonly backend: SegmentBackend
  segment(image: PixelImage, prompts: { x: number; y: number; kind: 'add' | 'remove' }[], opts?: SegmentOptions): Promise<RawSegmentation>
}

export interface ShelfDeps {
  segmenter: ShelfSegmenter
  /** pixel half of Summon; default: processMask inline. The browser may pass the vision worker runner. */
  process?: (input: ProcessInput) => Promise<ProcessResult> | ProcessResult
}

export type ShelfMode = { kind: 'taps'; taps: ReadonlyArray<{ x: number; y: number }>; tap?: TapOptions } | { kind: 'auto'; grid?: GridOptions }

export interface ShelfProgress {
  phase: 'scan' | 'prepare'
  /** units finished in this phase */
  done: number
  /** units in this phase (seeds for scan, kept products for prepare) */
  total: number
}

export interface ShelfDetectOptions {
  mode: ShelfMode
  score?: ScoreOptions
  nms?: NmsOptions
  process?: ProcessOptions
  signal?: AbortSignal
  onProgress?: (p: ShelfProgress) => void
}

export interface ShelfDetection {
  /** shelf order, slot 0..n-1, at most SHELF_MAX_PRODUCTS; ready and failed products */
  products: ShelfProduct[]
  seeds: ShelfSeed[]
  rejected: RejectedSeed[]
  suppressed: NmsResult['suppressed']
  /** distinct products found beyond the cap of four (not prepared) */
  overCap: ShelfCandidate[]
  /** backend reported by the last segmentation call */
  backend: SegmentBackend
  /** number of segmenter calls made (one per seed) */
  segmentCalls: number
}

const errMessage = (e: unknown) => (e instanceof Error ? e.message : String(e))

function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) throw new VisionError('aborted', 'The shelf seance was cancelled.')
}

export async function detectShelfProducts(image: PixelImage, opts: ShelfDetectOptions, deps: ShelfDeps): Promise<ShelfDetection> {
  assertPixelImage(image)
  const seeds = opts.mode.kind === 'taps' ? tapSeeds(opts.mode.taps, opts.mode.tap) : gridSeeds(opts.mode.grid)
  const run = deps.process ?? processMask
  const rejected: RejectedSeed[] = []
  const candidates: ShelfCandidate[] = []
  let backend = deps.segmenter.backend
  let calls = 0

  /* scan: one segmentation per seed ───────────────────── */
  opts.onProgress?.({ phase: 'scan', done: 0, total: seeds.length })
  for (const [i, seed] of seeds.entries()) {
    throwIfAborted(opts.signal)
    let raw: RawSegmentation
    try {
      calls++
      raw = await deps.segmenter.segment(image, [{ x: seed.x, y: seed.y, kind: 'add' }])
      backend = raw.backend
      if (raw.mask.width !== image.width || raw.mask.height !== image.height || raw.mask.data.length !== image.width * image.height) {
        throw new Error('The segmenter returned a mask of the wrong size.')
      }
    } catch (e) {
      rejected.push({ seed, reason: 'segment-failed', message: `Segmentation failed here: ${errMessage(e)}` })
      opts.onProgress?.({ phase: 'scan', done: i + 1, total: seeds.length })
      continue
    }
    const s = scoreMask(raw.mask, seed, raw.confidence, opts.score)
    if (s.ok) candidates.push({ seed, mask: raw.mask, stats: s.stats, score: s.score, breakdown: s.breakdown })
    else rejected.push({ seed, reason: s.reason, message: s.message })
    opts.onProgress?.({ phase: 'scan', done: i + 1, total: seeds.length })
  }
  throwIfAborted(opts.signal)

  /* dedupe ───────────────────── */
  const nms = suppressDuplicates(candidates, opts.nms)

  /* prepare: Summon pixel pipeline per kept product ───────────────────── */
  const products: ShelfProduct[] = []
  opts.onProgress?.({ phase: 'prepare', done: 0, total: nms.kept.length })
  for (const [rank, c] of nms.kept.entries()) {
    throwIfAborted(opts.signal)
    try {
      const r = await run({
        image,
        rawMask: c.mask,
        prompts: [{ x: c.seed.x, y: c.seed.y, kind: 'add' }],
        options: opts.process,
      })
      products.push(assembleProduct(c, rank, r))
    } catch (e) {
      products.push(failedProduct(c, rank, 'process-failed', `This product could not be prepared: ${errMessage(e)}`))
    }
    opts.onProgress?.({ phase: 'prepare', done: rank + 1, total: nms.kept.length })
  }

  return {
    products: orderShelf(products),
    seeds,
    rejected,
    suppressed: nms.suppressed,
    overCap: nms.overCap,
    backend,
    segmentCalls: calls,
  }
}
