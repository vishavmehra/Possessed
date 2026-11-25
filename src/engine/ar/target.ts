/**
 * Compile a MindAR tracking target (.mind) from a product photo, entirely in the browser (docs/06 §8.2
 * flow 1-4). Camera frames and photos never leave the device.
 *
 * Threading, honestly: MindAR's compile has two phases. Matching-feature extraction runs on the main thread
 * through TensorFlow.js (WebGL) and yields to the event loop between scale levels; tracking-feature
 * extraction runs in a MindAR-owned inline Worker. The prebuilt runtime does not allow moving the first
 * phase into our own worker, so the page stays interactive but not perfectly smooth while compiling.
 */
import type { ImageRef, Product } from '@shared/schemas'
import { loadMindAr, type MindArImageInput } from './mindar'
import {
  QUALITY_WARNINGS,
  assessQuality,
  computeImageStats,
  fitWithin,
  type QualityReport,
  type QualityWarning,
} from './quality'

export type CompileStage = 'preparing' | 'analysing' | 'loading-engine' | 'compiling' | 'finalising' | 'done'

export interface CompileProgress {
  stage: CompileStage
  /** overall 0..100, monotonically increasing */
  percent: number
  message: string
}

export type TargetSourceKind = 'original' | 'cutout' | 'upload'

export interface CompileOptions {
  /** longest edge of the tracking image in px. Bigger = slower compile and a larger .mind, not necessarily better. */
  maxDim?: number
  sourceKind?: TargetSourceKind
  onProgress?: (p: CompileProgress) => void
  /** Checked between stages. A compile already running inside MindAR cannot be interrupted; its result is discarded. */
  signal?: AbortSignal
}

export interface CompiledTarget {
  /** the .mind file */
  blob: Blob
  /** pixel size of the tracking image (the unit of the anchor's local space is this width) */
  width: number
  height: number
  byteLength: number
  featureCount: number
  quality: QualityReport
  sourceKind: TargetSourceKind
  compileMs: number
}

export const DEFAULT_TARGET_MAX_DIM = 800
export const MIN_TARGET_DIM = 100
const GREY = '#808080'

export class TargetCompileError extends Error {
  readonly code: 'bad-image' | 'engine' | 'compile-failed'
  constructor(code: 'bad-image' | 'engine' | 'compile-failed', message: string, options?: { cause?: unknown }) {
    super(message, options)
    this.name = 'TargetCompileError'
    this.code = code
  }
}

const abortError = () => new DOMException('Target compile aborted', 'AbortError')
const throwIfAborted = (s?: AbortSignal) => {
  if (s?.aborted) throw abortError()
}

/** Source accepted by the compiler: a stored image reference, a file/blob, or an already decoded element. */
export type TargetSource = ImageRef | Blob | HTMLImageElement | HTMLCanvasElement

async function sourceToDrawable(src: TargetSource): Promise<{ drawable: CanvasImageSource; width: number; height: number; close?: () => void }> {
  if (!(src instanceof Blob) && !('kind' in src)) {
    // an already decoded element (HTMLImageElement | HTMLCanvasElement); ImageRefs have `kind`
    if (typeof HTMLImageElement !== 'undefined' && src instanceof HTMLImageElement) {
      if (!src.complete) await src.decode()
      return { drawable: src, width: src.naturalWidth, height: src.naturalHeight }
    }
    return { drawable: src, width: src.width, height: src.height }
  }
  let blob: Blob
  if (src instanceof Blob) blob = src
  else if (src.kind === 'url') {
    const res = await fetch(src.url)
    if (!res.ok) throw new TargetCompileError('bad-image', `Could not load the image (${res.status}).`)
    blob = await res.blob()
  } else {
    const { db } = await import('@/services/db')
    const rec = await db.blobs.get(src.blobId)
    if (!rec) throw new TargetCompileError('bad-image', 'The stored image could not be found.')
    blob = rec.blob
  }
  try {
    const bmp = await createImageBitmap(blob) // honours EXIF orientation
    return { drawable: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() }
  } catch (cause) {
    throw new TargetCompileError('bad-image', 'That file could not be read as an image.', { cause })
  }
}

interface Prepared {
  canvas: HTMLCanvasElement
  quality: QualityReport
  hadTransparency: boolean
}

async function prepareCanvas(src: TargetSource, maxDim: number): Promise<Prepared> {
  const { drawable, width, height, close } = await sourceToDrawable(src)
  try {
    if (width < 1 || height < 1) throw new TargetCompileError('bad-image', 'The image is empty.')
    const { w, h } = fitWithin(width, height, maxDim)
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) throw new TargetCompileError('bad-image', 'Canvas is not available in this browser.')
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(drawable, 0, 0, w, h)
    // transparency check, then fill transparent areas with neutral grey (the compiler ignores alpha)
    const probe = ctx.getImageData(0, 0, w, h)
    let transparent = 0
    for (let i = 3; i < probe.data.length; i += 4) if (probe.data[i] < 250) transparent++
    const hadTransparency = transparent / (w * h) > 0.02
    if (transparent > 0) {
      ctx.globalCompositeOperation = 'destination-over'
      ctx.fillStyle = GREY
      ctx.fillRect(0, 0, w, h)
      ctx.globalCompositeOperation = 'source-over'
    }
    const flat = transparent > 0 ? ctx.getImageData(0, 0, w, h) : probe
    const stats = computeImageStats({ data: flat.data, width: w, height: h })
    return { canvas, quality: assessQuality(stats), hadTransparency }
  } finally {
    close?.()
  }
}

/**
 * Compile a tracking target. Rejects with TargetCompileError (or an AbortError DOMException).
 * Never writes anywhere: persist with saveTrackingTarget().
 */
export async function compileTrackingTarget(src: TargetSource, opts: CompileOptions = {}): Promise<CompiledTarget> {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now()
  const maxDim = Math.max(MIN_TARGET_DIM, opts.maxDim ?? DEFAULT_TARGET_MAX_DIM)
  let last = 0
  const report = (stage: CompileStage, percent: number, message: string) => {
    last = Math.max(last, Math.min(100, percent))
    opts.onProgress?.({ stage, percent: last, message })
  }

  report('preparing', 1, 'Preparing the photo')
  const prepared = await prepareCanvas(src, maxDim)
  const { canvas } = prepared
  try {
    throwIfAborted(opts.signal)
    if (Math.min(canvas.width, canvas.height) < MIN_TARGET_DIM) {
      throw new TargetCompileError('bad-image', 'The photo is too small to track. Use one at least 100 px on the short side.')
    }
    report('analysing', 6, 'Checking the photo for trackable detail')
    throwIfAborted(opts.signal)

    report('loading-engine', 10, 'Loading the tracking engine')
    let mod
    try {
      mod = await loadMindAr()
    } catch (cause) {
      throw new TargetCompileError('engine', 'The tracking engine could not be loaded. Check your connection and try again.', { cause })
    }
    throwIfAborted(opts.signal)

    report('compiling', 15, 'Finding features to lock onto')
    const compiler = new mod.Compiler()
    let entries
    try {
      entries = await compiler.compileImageTargets([canvas as MindArImageInput], (pct) =>
        report('compiling', 15 + (Math.min(100, Math.max(0, pct)) / 100) * 80, pct < 50 ? 'Finding features to lock onto' : 'Building the tracking map'),
      )
    } catch (cause) {
      throw new TargetCompileError('compile-failed', 'Compiling the tracking target failed on this device.', { cause })
    }
    throwIfAborted(opts.signal)

    report('finalising', 97, 'Packing the target')
    const bytes = compiler.exportData()
    // copy out of the encoder's (possibly larger) buffer
    const blob = new Blob([bytes.slice().buffer as ArrayBuffer], { type: 'application/octet-stream' })
    const kf = entries[0]?.matchingData?.[0]
    const featureCount = kf ? kf.maximaPoints.length + kf.minimaPoints.length : 0

    const extra: QualityWarning[] = []
    if (opts.sourceKind === 'cutout') extra.push(QUALITY_WARNINGS.cutoutOnly)
    if (prepared.hadTransparency) extra.push(QUALITY_WARNINGS.transparent)
    const quality = assessQuality(prepared.quality.stats, featureCount, extra)

    const result: CompiledTarget = {
      blob,
      width: canvas.width,
      height: canvas.height,
      byteLength: blob.size,
      featureCount,
      quality,
      sourceKind: opts.sourceKind ?? 'upload',
      compileMs: Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0),
    }
    report('done', 100, 'Target ready')
    return result
  } finally {
    canvas.width = 0
    canvas.height = 0
  }
}

/* ───────────── storage (IndexedDB blobs; db is imported lazily so this module stays testable in Node) ───────────── */

/** Stores the .mind in db.blobs and returns the ImageRef to put in Product.trackingTarget. */
export async function saveTrackingTarget(target: Pick<CompiledTarget, 'blob'>): Promise<ImageRef> {
  const { putBlob } = await import('@/services/db')
  return { kind: 'blob', blobId: await putBlob(target.blob) }
}

/** Reads a stored/served .mind as an ArrayBuffer. */
export async function loadTargetBuffer(src: ImageRef | Blob | ArrayBuffer): Promise<ArrayBuffer> {
  if (src instanceof ArrayBuffer) return src
  if (src instanceof Blob) return src.arrayBuffer()
  if (src.kind === 'url') {
    const res = await fetch(src.url)
    if (!res.ok) throw new TargetCompileError('bad-image', `Could not load the tracking target (${res.status}).`)
    return res.arrayBuffer()
  }
  const { db } = await import('@/services/db')
  const rec = await db.blobs.get(src.blobId)
  if (!rec) throw new TargetCompileError('bad-image', 'The stored tracking target is missing. Recompile it from the product photo.')
  return rec.blob.arrayBuffer()
}

export interface EnsuredTarget {
  ref: ImageRef
  /** only set when a compile actually ran */
  compiled?: CompiledTarget
  reused: boolean
}

/**
 * Returns the product's tracking target, compiling + storing one if it has none (or its blob is gone).
 * Prefers the ORIGINAL photo (real surroundings = more features); falls back to the cutout and says so in
 * the quality warnings. The caller persists `ref` into Product.trackingTarget (via the crypt store).
 */
export async function ensureTrackingTarget(
  product: Pick<Product, 'original' | 'cutout' | 'trackingTarget'>,
  opts: Omit<CompileOptions, 'sourceKind'> = {},
): Promise<EnsuredTarget> {
  const existing = product.trackingTarget
  if (existing) {
    if (existing.kind === 'url') return { ref: existing, reused: true }
    const { db } = await import('@/services/db')
    if (await db.blobs.get(existing.blobId)) return { ref: existing, reused: true }
  }
  const sourceKind: TargetSourceKind = product.original ? 'original' : 'cutout'
  const compiled = await compileTrackingTarget(product.original ?? product.cutout, { ...opts, sourceKind })
  const ref = await saveTrackingTarget(compiled)
  return { ref, compiled, reused: false }
}
