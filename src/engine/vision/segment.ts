/**
 * Segmentation backends for Summon (docs/06 §4.4).
 *
 *  1. MediaPipe Interactive Segmenter ("magic touch", InteractiveSegmenterLegacy) — neural, runs fully in the
 *     browser. Model + wasm are self-hosted (public/models, public/mediapipe) and lazy-loaded only when Summon
 *     needs them. GPU delegate first, CPU delegate if the GPU path fails.
 *  2. Colour region growing in Lab (floodfill.ts) — pure fallback used when MediaPipe cannot load or run.
 *
 * Prompts are normalised (0..1) taps. The magic-touch model takes one keypoint per call, so refinement is composed
 * at the mask level: union of 'add' masks minus 'remove' masks. A 'remove' tap on a separate object (table, neighbour,
 * shadow) subtracts what the model finds there; a remove tap on the product itself would erase it, so removalMask()
 * falls back to the local colour patch. An optional box restricts the result.
 *
 * Future (not implemented): SlimSAM via transformers.js as a stronger second neural fallback; the v2 split-mode
 * MediaPipe model (interactive_segmentation.task, 30 MB) would allow multi-stroke prompts with one encoder pass.
 */
import type * as MediaPipeVision from '@mediapipe/tasks-vision'
import type { InteractiveSegmenterLegacy } from '@mediapipe/tasks-vision'
import type { BinaryMask, Box, PixelImage, Prompt, SegmentBackend } from './types'
import { VisionError, createMask } from './types'
import { removalMask, resampleFloatToMask, restrictToBox, subtractMask, unionMasks } from './mask'
import { segmentByColor } from './floodfill'

export interface RawSegmentation {
  /** foreground mask at the INPUT image size, before cleanup */
  mask: BinaryMask
  backend: SegmentBackend
  /** heuristic / model-reported quality 0..1 when available */
  confidence?: number
  ms: number
}

export interface SegmentOptions {
  /** normalised box (0..1) the product must lie inside; optional refinement */
  box?: Box
}

export interface Segmenter {
  readonly backend: SegmentBackend
  segment(image: PixelImage, prompts: Prompt[], opts?: SegmentOptions): Promise<RawSegmentation>
  dispose(): void
}

const base = (): string => {
  const b = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/'
  return b.endsWith('/') ? b : b + '/'
}

export const MEDIAPIPE_MODEL_URL = () => `${base()}models/magic_touch.tflite`
export const MEDIAPIPE_WASM_BASE = () => `${base()}mediapipe`

const nowMs = () => (typeof performance !== 'undefined' ? performance.now() : Date.now())

/** Box prompt in normalised coordinates -> pixel box. */
const boxToPixels = (box: Box, w: number, h: number): Box => ({ x: box.x * w, y: box.y * h, w: box.w * w, h: box.h * h })

/** When only a box is supplied, aim the model at its centre. */
function effectivePrompts(prompts: Prompt[], box?: Box): Prompt[] {
  if (prompts.some((p) => p.kind === 'add')) return prompts
  if (box) return [...prompts, { x: box.x + box.w / 2, y: box.y + box.h / 2, kind: 'add' }]
  throw new VisionError('no-prompt', 'Tap the product to select it.')
}

/* ───────────────────────── Colour fallback ───────────────────────── */

export function createFloodFillSegmenter(): Segmenter {
  return {
    backend: 'floodfill',
    async segment(image, prompts, opts = {}) {
      const t0 = nowMs()
      const ps = effectivePrompts(prompts, opts.box)
      const r = segmentByColor(image, ps, {
        mode: 'auto',
        box: opts.box ? boxToPixels(opts.box, image.width, image.height) : undefined,
      })
      return { mask: r.mask, backend: 'floodfill', confidence: r.confidence, ms: nowMs() - t0 }
    },
    dispose() {},
  }
}

/* ───────────────────────── MediaPipe ───────────────────────── */

type MpModule = typeof MediaPipeVision
type LegacySegmenter = InteractiveSegmenterLegacy

export interface MediaPipeOptions {
  modelUrl?: string
  wasmBase?: string
  /** try the GPU delegate first (default true) */
  preferGpu?: boolean
  /** confidence threshold for the foreground (default 0.5) */
  threshold?: number
}

/**
 * Loads MediaPipe lazily. Rejects with VisionError('segmenter-unavailable') when the model, wasm or WebGL is not
 * usable, so callers can drop to the colour fallback.
 */
const MEDIAPIPE_TELEMETRY = 'https://odml.pa.googleapis.com/'
const telemetryMuted = new WeakSet<object>()

/**
 * @mediapipe/tasks-vision posts usage telemetry to Google once a minute through the global fetch, with no option to turn
 * it off. The site CSP blocks that host (nothing leaves the device until the user chooses to identify), which left a
 * console error per session. Answer that one URL locally instead, so no request is made and nothing is logged.
 */
export function muteMediaPipeTelemetry(scope: { fetch: typeof fetch } = globalThis): void {
  if (telemetryMuted.has(scope) || typeof scope.fetch !== 'function') return
  telemetryMuted.add(scope)
  const real = scope.fetch.bind(scope)
  scope.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    return url.startsWith(MEDIAPIPE_TELEMETRY) ? Promise.resolve(new Response(null, { status: 204 })) : real(input, init)
  }) as typeof fetch
}

export async function createMediaPipeSegmenter(opts: MediaPipeOptions = {}): Promise<Segmenter> {
  const modelUrl = opts.modelUrl ?? MEDIAPIPE_MODEL_URL()
  const wasmBase = opts.wasmBase ?? MEDIAPIPE_WASM_BASE()
  const threshold = opts.threshold ?? 0.5

  let mp: MpModule
  let fileset: Awaited<ReturnType<MpModule['FilesetResolver']['forVisionTasks']>>
  try {
    muteMediaPipeTelemetry()
    mp = await import('@mediapipe/tasks-vision')
    fileset = await mp.FilesetResolver.forVisionTasks(wasmBase)
  } catch (e) {
    throw new VisionError('segmenter-unavailable', `Could not load the segmentation runtime: ${(e as Error).message}`)
  }

  let backend: SegmentBackend = 'mediapipe-gpu'
  let inner: LegacySegmenter | null = null

  const build = async (delegate: 'GPU' | 'CPU'): Promise<LegacySegmenter> => {
    const canvas = delegate === 'GPU' && typeof document !== 'undefined' ? document.createElement('canvas') : undefined
    return mp.InteractiveSegmenterLegacy.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: modelUrl, delegate },
      canvas,
      outputConfidenceMasks: true,
      outputCategoryMask: false,
    })
  }

  // The first inference compiles GPU shaders and allocates buffers (seconds). Pay it here, while the user is still
  // framing the shot, so the first real tap is as fast as the rest. A GPU that fails the warm-up drops to the CPU path.
  const warm = (s: LegacySegmenter): void => {
    s.segment(new ImageData(96, 96), { keypoint: { x: 0.5, y: 0.5 } }).close()
  }

  try {
    if (opts.preferGpu === false) throw new Error('gpu disabled')
    inner = await build('GPU')
    warm(inner)
    backend = 'mediapipe-gpu'
  } catch {
    try {
      try {
        inner?.close() // a GPU segmenter that built but failed its warm-up
      } catch {
        /* already closed */
      }
      inner = await build('CPU')
      try {
        warm(inner)
      } catch {
        /* a degenerate blank frame is not worth failing the load for */
      }
      backend = 'mediapipe-cpu'
    } catch (e) {
      throw new VisionError('segmenter-unavailable', `Could not start the segmentation model: ${(e as Error).message}`)
    }
  }

  // One ImageData per PixelImage, one mask per (image, tap). Refinement taps therefore only run the model once each.
  const imageData = new WeakMap<PixelImage, ImageData>()
  const maskCache = new WeakMap<PixelImage, Map<string, BinaryMask>>()

  const toImageData = (img: PixelImage): ImageData => {
    let d = imageData.get(img)
    if (!d) {
      d = new ImageData(new Uint8ClampedArray(img.data), img.width, img.height)
      imageData.set(img, d)
    }
    return d
  }

  const runOne = async (img: PixelImage, p: Prompt): Promise<BinaryMask> => {
    let cache = maskCache.get(img)
    if (!cache) maskCache.set(img, (cache = new Map()))
    const key = `${p.x.toFixed(4)},${p.y.toFixed(4)}`
    const hit = cache.get(key)
    if (hit) return hit

    const attempt = (): BinaryMask => {
      const result = (inner as LegacySegmenter).segment(toImageData(img), { keypoint: { x: p.x, y: p.y } })
      try {
        const m = result.confidenceMasks?.[0]
        if (!m) return createMask(img.width, img.height)
        const f = m.getAsFloat32Array()
        return resampleFloatToMask(f, m.width, m.height, img.width, img.height, threshold)
      } finally {
        result.close()
      }
    }
    let out: BinaryMask
    try {
      out = attempt()
    } catch (e) {
      if (backend !== 'mediapipe-gpu') throw new VisionError('segment-failed', `Segmentation failed: ${(e as Error).message}`)
      // GPU path died at inference time (driver / WebGL context). Rebuild on CPU and retry once.
      try {
        inner?.close()
        inner = await build('CPU')
        backend = 'mediapipe-cpu'
        out = attempt()
      } catch (e2) {
        throw new VisionError('segment-failed', `Segmentation failed: ${(e2 as Error).message}`)
      }
    }
    cache.set(key, out)
    return out
  }

  return {
    get backend() {
      return backend
    },
    async segment(image, prompts, so = {}) {
      const t0 = nowMs()
      const ps = effectivePrompts(prompts, so.box)
      let mask = createMask(image.width, image.height)
      for (const p of ps) if (p.kind === 'add') mask = unionMasks(mask, await runOne(image, p))
      for (const p of ps) {
        if (p.kind !== 'remove') continue
        const patch = () => segmentByColor(image, [{ ...p, kind: 'add' }], { mode: 'seed' }).mask
        mask = subtractMask(mask, removalMask(mask, await runOne(image, p), patch))
      }
      if (so.box) mask = restrictToBox(mask, boxToPixels(so.box, image.width, image.height))
      return { mask, backend, ms: nowMs() - t0 }
    },
    dispose() {
      try {
        inner?.close()
      } catch {
        /* already closed */
      }
      inner = null
    },
  }
}

/* ───────────────────────── Strategy ───────────────────────── */

export type SegmenterPreference = 'auto' | 'mediapipe' | 'floodfill'

export interface CreatedSegmenter {
  segmenter: Segmenter
  /** set when 'auto' fell back because MediaPipe failed: the reason, for the UI */
  fallbackReason?: string
}

/** 'auto' = MediaPipe, else colour fallback. 'mediapipe' rethrows on failure (used by the lab to expose errors). */
export async function createSegmenter(pref: SegmenterPreference = 'auto', mp: MediaPipeOptions = {}): Promise<CreatedSegmenter> {
  if (pref === 'floodfill') return { segmenter: createFloodFillSegmenter() }
  try {
    return { segmenter: await createMediaPipeSegmenter(mp) }
  } catch (e) {
    if (pref === 'mediapipe') throw e
    return { segmenter: createFloodFillSegmenter(), fallbackReason: (e as Error).message }
  }
}
