/**
 * runSummonPipeline: frame -> isolate -> refine -> extract -> anchor (docs/06 §4.2-§4.6).
 *
 * Input is an already-decoded working-size image (see capture.ts) and a tap. Output is everything the rest of the
 * app needs to build a Product: cutout + mask PNGs, palette, schema-valid face anchor, silhouette polygon and the
 * ONLY pixels that may leave the device: a small product-only JPEG for /identify (docs/16 §7).
 */
import { FaceAnchor } from '@shared/schemas'
import type { NormPoint } from '@shared/schemas'
import type { BinaryMask, Box, PixelImage, Prompt, SegmentBackend, SummonStage } from './types'
import { VisionError, SUMMON_STAGES } from './types'
import { assessFrame, type FrameAssessment } from './quality'
import { downscaleImage } from './color'
import { maskToGrayRGBA } from './mask'
import {
  createFloodFillSegmenter,
  createSegmenter,
  type Segmenter,
  type SegmenterPreference,
} from './segment'
import { processMask, type ProcessInput, type ProcessOptions, type ProcessResult, type ProcessStage } from './process'

export interface SummonProgress {
  stage: SummonStage
  status: 'start' | 'done'
  /** 0..1 across the whole pipeline, monotonic */
  progress: number
  /** stage duration, on 'done' */
  ms?: number
  detail?: string
}

export interface PipelineOptions {
  /** which segmenter to use; 'auto' = MediaPipe then colour fallback (default) */
  backend?: SegmenterPreference
  /** reuse a created segmenter (recommended for refinement taps; the model is expensive to load) */
  segmenter?: Segmenter
  /** extra tap prompts after the first, e.g. add/remove refinement */
  refine?: Prompt[]
  /** optional box refinement, normalised 0..1 */
  box?: Box
  /** run the pixel half in a Web Worker when available (default true) */
  useWorker?: boolean
  signal?: AbortSignal
  assessQuality?: boolean
  /** long side of the identify crop in px; default 512 (docs/16 commits to a 512 px crop), hard cap 768 */
  identifyMaxPx?: number
  identifyJpegQuality?: number
  process?: ProcessOptions
  /** longest side of the working image (default 1536); larger inputs are downscaled defensively */
  maxPx?: number
}

export interface SummonResult {
  cutoutBlob: Blob
  /** binary mask aligned 1:1 with the cutout (white = product) */
  maskBlob: Blob
  /** cutout pixel size; normalised coordinates are relative to this */
  size: { w: number; h: number }
  /** up to 5 hex colours, by coverage */
  colors: string[]
  accent: string
  faceAnchor: FaceAnchor
  /** product silhouette, normalised to the cutout bounds */
  polygon: NormPoint[]
  identifyCrop: { base64: string; mimeType: 'image/jpeg'; width: number; height: number; bytes: number }
  /** padded crop box in working-image pixels */
  cutoutBox: Box
  /** cleaned mask at working-image size (for refine overlays) */
  workingMask: BinaryMask
  workingSize: { w: number; h: number }
  backend: SegmentBackend
  /** set when a fallback segmenter produced this result and why */
  fallbackReason?: string
  /** fraction of the working image the product covers */
  areaFraction: number
  quality?: FrameAssessment
  timings: Record<SummonStage, number> & { total: number }
}

/** Seams for tests: replace browser encoders / worker. */
export interface PipelineDeps {
  encodePng(img: PixelImage): Promise<Blob>
  encodeJpeg(img: PixelImage, quality: number): Promise<Blob>
  blobToBase64(blob: Blob): Promise<string>
  /** run the pixel half; defaults to worker-or-inline */
  process?(input: ProcessInput, onStage: (s: ProcessStage, st: 'start' | 'done') => void): Promise<ProcessResult>
}

async function browserDeps(): Promise<PipelineDeps> {
  const b = await import('./browser')
  return { encodePng: b.encodePng, encodeJpeg: b.encodeJpeg, blobToBase64: b.blobToBase64 }
}

// Shared segmenter so Summon creates the model once per session.
let shared: { pref: SegmenterPreference; promise: Promise<{ segmenter: Segmenter; fallbackReason?: string }> } | null = null

let releaseTimer: ReturnType<typeof setTimeout> | undefined

export function acquireSegmenter(pref: SegmenterPreference = 'auto') {
  clearTimeout(releaseTimer) // a pending release is cancelled: the screen came back (StrictMode remount, quick navigation)
  if (!shared || shared.pref !== pref) {
    shared?.promise.then((s) => s.segmenter.dispose()).catch(() => undefined)
    const promise = createSegmenter(pref)
    shared = { pref, promise }
    promise.catch(() => {
      if (shared?.promise === promise) shared = null
    })
  }
  return shared.promise
}

/**
 * Start loading the segmentation model (wasm + model, ~20 MB, cached by the browser) while the user is still
 * framing the shot, so the first tap is fast. Resolves with the backend that will be used. Never throws in 'auto'.
 */
export async function preloadSegmenter(pref: SegmenterPreference = 'auto'): Promise<{ backend: SegmentBackend; fallbackReason?: string }> {
  const { segmenter, fallbackReason } = await acquireSegmenter(pref)
  return { backend: segmenter.backend, fallbackReason }
}

/**
 * Frees the model (WebGL context + 6 MB). Deferred by `graceMs` and cancelled by any acquire/preload in the meantime,
 * so React StrictMode's mount -> unmount -> mount and fast route changes do not download the 20 MB twice.
 * `releaseSegmenter(0)` disposes immediately (use it before a deliberate retry).
 */
export function releaseSegmenter(graceMs = 1500): void {
  clearTimeout(releaseTimer)
  const target = shared
  const dispose = () => {
    if (shared !== target) return
    target?.promise.then((s) => s.segmenter.dispose()).catch(() => undefined)
    shared = null
  }
  if (graceMs <= 0) dispose()
  else releaseTimer = setTimeout(dispose, graceMs)
}

const asPixels = (img: PixelImage | { pixels: PixelImage }): PixelImage => ('pixels' in img ? img.pixels : img)

const STAGE_WEIGHT: Record<SummonStage, number> = { frame: 0.05, isolate: 0.5, refine: 0.1, extract: 0.2, anchor: 0.15 }

function makeReporter(onProgress?: (p: SummonProgress) => void) {
  let last = 0
  const frac = (stage: SummonStage, status: 'start' | 'done') => {
    let before = 0
    for (const s of SUMMON_STAGES) {
      if (s === stage) break
      before += STAGE_WEIGHT[s]
    }
    return Math.min(1, before + (status === 'done' ? STAGE_WEIGHT[stage] : 0))
  }
  return {
    start(stage: SummonStage, detail?: string) {
      last = Math.max(last, frac(stage, 'start'))
      onProgress?.({ stage, status: 'start', progress: last, detail })
    },
    finish(stage: SummonStage, ms: number, detail?: string) {
      last = Math.max(last, frac(stage, 'done'))
      onProgress?.({ stage, status: 'done', progress: last, ms, detail })
    },
  }
}

const nowMs = () => (typeof performance !== 'undefined' ? performance.now() : Date.now())

function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) throw new VisionError('aborted', 'Summoning was cancelled.')
}

/**
 * @param image working-size image (PixelImage or LoadedImage)
 * @param tap   the product tap in normalised 0..1 image coordinates, or the full ordered prompt list
 */
export async function runSummonPipeline(
  image: PixelImage | { pixels: PixelImage },
  tap: { x: number; y: number } | Prompt[],
  opts: PipelineOptions = {},
  onProgress?: (p: SummonProgress) => void,
  deps?: PipelineDeps,
): Promise<SummonResult> {
  const t00 = nowMs()
  const rep = makeReporter(onProgress)
  const timings = { frame: 0, isolate: 0, refine: 0, extract: 0, anchor: 0, total: 0 } as SummonResult['timings']
  const io = deps ?? (await browserDeps())

  const prompts: Prompt[] = Array.isArray(tap) ? tap.slice() : [{ x: tap.x, y: tap.y, kind: 'add' }, ...(opts.refine ?? [])]
  if (!prompts.some((p) => p.kind === 'add') && !opts.box) throw new VisionError('no-prompt', 'Tap the product to select it.')
  for (const p of prompts) {
    if (!(p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1)) throw new VisionError('bad-prompt', 'The tap was outside the photo.')
  }

  /* frame ─────────────────────────────── */
  rep.start('frame')
  let t = nowMs()
  let pixels = asPixels(image)
  const maxPx = opts.maxPx ?? 1536
  if (Math.max(pixels.width, pixels.height) > maxPx) pixels = downscaleImage(pixels, maxPx)
  const quality = opts.assessQuality === false ? undefined : assessFrame(pixels)
  timings.frame = nowMs() - t
  rep.finish('frame', timings.frame, quality?.issues.join(',') || undefined)
  throwIfAborted(opts.signal)

  /* isolate (+ refine, with one automatic strategy switch) ─────────────── */
  const wanted = opts.backend ?? 'auto'
  let primary: { segmenter: Segmenter; fallbackReason?: string } | null = opts.segmenter ? { segmenter: opts.segmenter } : null
  let canFallBack = wanted === 'auto'

  let processed: ProcessResult | null = null
  let usedBackend: SegmentBackend = primary?.segmenter.backend ?? 'floodfill'
  let fallbackReason: string | undefined
  let lastMessage = 'Segmentation failed.'
  const procTimings = { refine: 0, extract: 0, anchor: 0 }

  for (let i = 0; i < 2 && !processed; i++) {
    if (i === 1 && !canFallBack) break

    // 'isolate' covers model loading too: the first run downloads + compiles the model, and the UI must show it.
    rep.start('isolate', i === 0 && !primary ? 'loading model' : undefined)
    t = nowMs()
    let seg: Segmenter
    if (i === 0) {
      try {
        primary ??= await acquireSegmenter(wanted)
      } catch (e) {
        timings.isolate += nowMs() - t
        rep.finish('isolate', nowMs() - t, 'failed to load')
        throw e instanceof VisionError ? e : new VisionError('segmenter-unavailable', (e as Error).message)
      }
      seg = primary.segmenter
      fallbackReason = primary.fallbackReason
      canFallBack = wanted === 'auto' && seg.backend !== 'floodfill'
    } else {
      seg = createFloodFillSegmenter()
      fallbackReason = `${lastMessage} Used the colour-based fallback instead.`
    }
    usedBackend = seg.backend
    let raw
    try {
      raw = await seg.segment(pixels, prompts, { box: opts.box })
    } catch (e) {
      lastMessage = (e as Error).message
      timings.isolate += nowMs() - t
      rep.finish('isolate', nowMs() - t, `failed: ${lastMessage}`)
      if (i === 0 && canFallBack) continue
      throw e instanceof VisionError ? e : new VisionError('segment-failed', lastMessage)
    }
    usedBackend = raw.backend
    timings.isolate += nowMs() - t
    rep.finish('isolate', nowMs() - t, raw.backend)
    throwIfAborted(opts.signal)

    // refine + extract + anchor (pure half; worker when possible)
    const input: ProcessInput = { image: pixels, rawMask: raw.mask, prompts, options: { identifyMaxPx: opts.identifyMaxPx, ...opts.process } }
    const started: Partial<Record<ProcessStage, number>> = {}
    const runner = io.process ?? (await pickProcessRunner(opts.useWorker !== false))
    const result = await runner(input, (s, st) => {
      if (st === 'start') {
        started[s] = nowMs()
        rep.start(s)
      } else rep.finish(s, nowMs() - (started[s] ?? nowMs()))
    })
    procTimings.refine += result.timings.refine
    procTimings.extract += result.timings.extract
    procTimings.anchor += result.timings.anchor
    throwIfAborted(opts.signal)

    if (!result.validation.ok) {
      lastMessage = result.validation.message ?? 'The selection was not usable.'
      if (i === 0 && canFallBack) continue
      throw new VisionError(`bad-mask:${result.validation.problem}`, lastMessage)
    }
    processed = result
  }
  if (!processed || !processed.cutout || !processed.cutoutMask || !processed.cutoutBox || !processed.identifyCrop || !processed.anchor) {
    throw new VisionError('segment-failed', lastMessage)
  }
  timings.refine = procTimings.refine
  timings.extract = procTimings.extract
  timings.anchor = procTimings.anchor

  /* encode (counted under extract / anchor) ─────────────── */
  t = nowMs()
  const q = opts.identifyJpegQuality ?? 0.85
  const [cutoutBlob, maskBlob, identifyBlob] = await Promise.all([
    io.encodePng(processed.cutout),
    io.encodePng(maskToGrayRGBA(processed.cutoutMask)),
    io.encodeJpeg(processed.identifyCrop, q),
  ])
  const base64 = await io.blobToBase64(identifyBlob)
  timings.extract += nowMs() - t

  const a = processed.anchor
  const faceAnchor = FaceAnchor.parse({
    x: a.x,
    y: a.y,
    scale: a.scale,
    rotation: a.rotation,
    width: a.width,
    height: a.height,
    confidence: a.confidence,
  })

  timings.total = nowMs() - t00
  return {
    cutoutBlob,
    maskBlob,
    size: { w: processed.cutout.width, h: processed.cutout.height },
    colors: processed.colors ?? [],
    accent: processed.accent ?? '#B6FF3B',
    faceAnchor,
    polygon: (processed.polygon ?? []).map((p) => ({ x: p.x, y: p.y })),
    identifyCrop: {
      base64,
      mimeType: 'image/jpeg',
      width: processed.identifyCrop.width,
      height: processed.identifyCrop.height,
      bytes: identifyBlob.size,
    },
    cutoutBox: processed.cutoutBox,
    workingMask: processed.workingMask,
    workingSize: { w: pixels.width, h: pixels.height },
    backend: usedBackend,
    fallbackReason,
    areaFraction: processed.validation.areaFraction,
    quality,
    timings,
  }
}

type Runner = NonNullable<PipelineDeps['process']>

async function pickProcessRunner(useWorker: boolean): Promise<Runner> {
  const inline: Runner = async (input, onStage) => processMask(input, onStage)
  if (!useWorker || typeof Worker === 'undefined') return inline
  try {
    const wc = await import('./workerClient')
    return async (input, onStage) => {
      try {
        return await wc.processInWorker(input, onStage)
      } catch {
        // worker failed (blocked, crashed): the work is pure, so just do it inline
        return processMask(input, onStage)
      }
    }
  } catch {
    return inline
  }
}
