/**
 * Frame quality (docs/06 §4.2): sharpness via variance of the Laplacian, exposure statistics, and a burst
 * selector that samples ~30 frames over ~1.5 s and keeps the sharpest well-exposed one.
 * All scoring maths is pure (ImageData-like input). Only `captureBurst` touches the DOM, and only at call time.
 */
import type { PixelImage } from './types'
import { VisionError, clamp } from './types'
import { downscaleImage } from './color'

export interface GrayImage {
  data: Float32Array
  width: number
  height: number
}

/** Rec. 709 luma, 0..255. Alpha is ignored. */
export function toGrayscale(img: PixelImage): GrayImage {
  const n = img.width * img.height
  const out = new Float32Array(n)
  const d = img.data
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    out[i] = 0.2126 * d[p] + 0.7152 * d[p + 1] + 0.0722 * d[p + 2]
  }
  return { data: out, width: img.width, height: img.height }
}

/**
 * Variance of the 3x3 Laplacian response over interior pixels. Higher = sharper.
 * Scale-dependent: compare scores only at the same analysis size (see sharpnessScore).
 */
export function laplacianVariance(g: GrayImage): number {
  const { data, width: w, height: h } = g
  if (w < 3 || h < 3) return 0
  let sum = 0
  let sumSq = 0
  let n = 0
  for (let y = 1; y < h - 1; y++) {
    const row = y * w
    for (let x = 1; x < w - 1; x++) {
      const i = row + x
      const v = data[i - w] + data[i + w] + data[i - 1] + data[i + 1] - 4 * data[i]
      sum += v
      sumSq += v * v
      n++
    }
  }
  const mean = sum / n
  return sumSq / n - mean * mean
}

export const ANALYSIS_MAX_PX = 320

/** Sharpness normalised to a fixed analysis size so frames of different resolutions are comparable. */
export function sharpnessScore(img: PixelImage, analysisMax = ANALYSIS_MAX_PX): number {
  return laplacianVariance(toGrayscale(downscaleImage(img, analysisMax)))
}

export interface ExposureStats {
  /** mean luma 0..255 */
  mean: number
  /** luma standard deviation (contrast proxy) */
  stdDev: number
  /** fraction of pixels with luma < 16 */
  darkFraction: number
  /** fraction of pixels with luma > 240 */
  brightFraction: number
}

export function exposureStats(g: GrayImage): ExposureStats {
  const n = g.data.length
  if (n === 0) return { mean: 0, stdDev: 0, darkFraction: 1, brightFraction: 0 }
  let sum = 0
  let sumSq = 0
  let dark = 0
  let bright = 0
  for (let i = 0; i < n; i++) {
    const v = g.data[i]
    sum += v
    sumSq += v * v
    if (v < 16) dark++
    else if (v > 240) bright++
  }
  const mean = sum / n
  return {
    mean,
    stdDev: Math.sqrt(Math.max(0, sumSq / n - mean * mean)),
    darkFraction: dark / n,
    brightFraction: bright / n,
  }
}

export type FrameIssue = 'blurry' | 'too_dark' | 'too_bright' | 'low_contrast'

export interface FrameAssessment {
  sharpness: number
  exposure: ExposureStats
  /** 0..1 multiplier applied to sharpness when ranking frames */
  exposureFactor: number
  /** sharpness * exposureFactor, the ranking key */
  score: number
  issues: FrameIssue[]
}

/** Soft thresholds, tuned for webcam/phone frames analysed at 320 px. Heuristics, not guarantees. */
export const QUALITY_THRESHOLDS = {
  blurry: 20,
  tooDarkMean: 45,
  tooBrightMean: 215,
  lowContrastStd: 18,
} as const

export function exposureFactor(e: ExposureStats): number {
  let f = 1
  if (e.mean < 70) f = Math.min(f, 0.35 + 0.65 * clamp((e.mean - 20) / 50, 0, 1))
  if (e.mean > 195) f = Math.min(f, 0.35 + 0.65 * clamp((235 - e.mean) / 40, 0, 1))
  if (e.darkFraction > 0.4) f = Math.min(f, 0.5)
  if (e.brightFraction > 0.4) f = Math.min(f, 0.5)
  return clamp(f, 0.2, 1)
}

export function assessFrame(img: PixelImage, analysisMax = ANALYSIS_MAX_PX): FrameAssessment {
  const gray = toGrayscale(downscaleImage(img, analysisMax))
  const sharpness = laplacianVariance(gray)
  const exposure = exposureStats(gray)
  const factor = exposureFactor(exposure)
  const issues: FrameIssue[] = []
  if (sharpness < QUALITY_THRESHOLDS.blurry) issues.push('blurry')
  if (exposure.mean < QUALITY_THRESHOLDS.tooDarkMean) issues.push('too_dark')
  if (exposure.mean > QUALITY_THRESHOLDS.tooBrightMean) issues.push('too_bright')
  if (exposure.stdDev < QUALITY_THRESHOLDS.lowContrastStd) issues.push('low_contrast')
  return { sharpness, exposure, exposureFactor: factor, score: sharpness * factor, issues }
}

export const QUALITY_HINTS: Record<FrameIssue, string> = {
  blurry: 'Hold steady and let the camera focus on the product.',
  too_dark: 'Too dark. Move toward a window or turn on a light.',
  too_bright: 'Too bright or glaring. Tilt the product away from the light.',
  low_contrast: 'Low contrast. Place the product against a plainer, differently coloured background.',
}

/** Index of the best frame by score (ties resolve to the earliest). */
export function selectSharpest(assessments: readonly FrameAssessment[]): number {
  if (assessments.length === 0) throw new VisionError('no-frames', 'No frames to choose from.')
  let best = 0
  for (let i = 1; i < assessments.length; i++) {
    if (assessments[i].score > assessments[best].score) best = i
  }
  return best
}

/* ───────────────────────── Burst capture (browser only) ───────────────────────── */

export interface BurstOptions {
  /** candidate frames to score (docs/06 §4.2: ~30) */
  frames?: number
  /** total sampling window in ms (~1500) */
  durationMs?: number
  analysisMax?: number
  signal?: AbortSignal
  onProgress?: (done: number, total: number, bestScore: number) => void
}

export interface BurstResult {
  /** the sharpest frame at full video resolution (caller owns .close()) */
  bitmap: ImageBitmap
  assessment: FrameAssessment
  bestIndex: number
  framesScored: number
  scores: number[]
  elapsedMs: number
}

type VideoWithRvfc = HTMLVideoElement & {
  requestVideoFrameCallback?: (cb: () => void) => number
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

function nextVideoFrame(video: VideoWithRvfc, timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    let done = false
    const finish = (ok: boolean) => {
      if (!done) {
        done = true
        resolve(ok)
      }
    }
    setTimeout(() => finish(false), timeoutMs)
    if (typeof video.requestVideoFrameCallback === 'function') video.requestVideoFrameCallback(() => finish(true))
    else requestAnimationFrame(() => finish(true))
  })
}

/**
 * Samples ~`frames` frames from a playing <video> across ~`durationMs`, scores each locally at analysis
 * resolution and returns the sharpest. Only the winning frame is ever read back at full resolution; the rest
 * are discarded immediately (docs/16 §7.2: do not retain unused camera frames).
 */
export async function captureBurst(video: HTMLVideoElement, opts: BurstOptions = {}): Promise<BurstResult> {
  const total = opts.frames ?? 30
  const durationMs = opts.durationMs ?? 1500
  const analysisMax = opts.analysisMax ?? ANALYSIS_MAX_PX
  if (video.readyState < 2 || !video.videoWidth || !video.videoHeight) {
    throw new VisionError('camera-not-ready', 'The camera preview is not ready yet.')
  }

  const scale = Math.min(1, analysisMax / Math.max(video.videoWidth, video.videoHeight))
  const aw = Math.max(1, Math.round(video.videoWidth * scale))
  const ah = Math.max(1, Math.round(video.videoHeight * scale))
  const canvas: OffscreenCanvas | HTMLCanvasElement =
    typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(aw, ah) : Object.assign(document.createElement('canvas'), { width: aw, height: ah })
  const ctx = canvas.getContext('2d', { willReadFrequently: true }) as
    | CanvasRenderingContext2D
    | OffscreenCanvasRenderingContext2D
    | null
  if (!ctx) throw new VisionError('canvas-unavailable', 'This browser could not create a 2D canvas.')

  const interval = durationMs / total
  const t0 = performance.now()
  const scores: number[] = []
  let best: { bitmap: ImageBitmap; assessment: FrameAssessment; index: number } | null = null
  const v = video as VideoWithRvfc

  try {
    for (let i = 0; i < total; i++) {
      if (opts.signal?.aborted) throw new VisionError('aborted', 'Capture cancelled.')
      const wait = t0 + i * interval - performance.now()
      if (wait > 4) await sleep(wait)
      const gotFrame = await nextVideoFrame(v, 500)
      if (!gotFrame && scores.length > 0) break // tab hidden / stream stalled: use what we have
      ctx.drawImage(video, 0, 0, aw, ah)
      const px = ctx.getImageData(0, 0, aw, ah)
      const a = assessFrame({ data: px.data, width: aw, height: ah }, analysisMax)
      scores.push(a.score)
      if (!best || a.score > best.assessment.score) {
        const bmp = await createImageBitmap(video)
        best?.bitmap.close()
        best = { bitmap: bmp, assessment: a, index: i }
      }
      opts.onProgress?.(scores.length, total, best.assessment.score)
    }
  } catch (err) {
    best?.bitmap.close()
    throw err
  }
  if (!best) throw new VisionError('capture-failed', 'No frames arrived from the camera.')
  return {
    bitmap: best.bitmap,
    assessment: best.assessment,
    bestIndex: best.index,
    framesScored: scores.length,
    scores,
    elapsedMs: performance.now() - t0,
  }
}
