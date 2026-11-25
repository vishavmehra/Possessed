/**
 * The heavy, pure half of the Summon pipeline: mask cleanup -> validation -> cutout -> colours -> polygon ->
 * face anchor -> identify crop. Runs inside src/workers/vision.worker.ts in the browser and inline in node tests.
 * No DOM, no encoders: encoding (PNG/JPEG) stays on the main thread via OffscreenCanvas.
 */
import type { BinaryMask, Box, PixelImage, Prompt, Pt } from './types'
import { cleanupMask, extractCutout, flattenOnColor, maskBBox, validateMask, type CleanupOptions, type MaskValidation } from './mask'
import { dominantColors } from './colors'
import { computeFaceAnchor, type FaceAnchorResult } from './anchor'
import { silhouettePolygon } from './polygon'
import { downscaleImage } from './color'

export type ProcessStage = 'refine' | 'extract' | 'anchor'

export interface ProcessOptions {
  cleanup?: CleanupOptions
  padFraction?: number
  featherRadius?: number
  edgeShrink?: number
  /** long side of the identify crop (docs/16 §7: 512 px). Hard-capped at 768. */
  identifyMaxPx?: number
  /** flat colour the identify crop is composited on so no background is ever sent */
  identifyBackground?: [number, number, number]
  maxColors?: number
}

export interface ProcessInput {
  image: PixelImage
  /** mask at image size from the segmenter */
  rawMask: BinaryMask
  prompts: Prompt[]
  options?: ProcessOptions
}

export interface ProcessResult {
  validation: MaskValidation
  /** cleaned mask at image size (present even when validation failed, for UI feedback) */
  workingMask: BinaryMask
  /** everything below is only present when validation.ok */
  cutout?: PixelImage
  /** binary mask aligned 1:1 with `cutout` */
  cutoutMask?: BinaryMask
  /** padded crop box in image pixels */
  cutoutBox?: Box
  colors?: string[]
  accent?: string
  anchor?: FaceAnchorResult
  polygon?: Pt[]
  identifyCrop?: PixelImage
  timings: Record<ProcessStage, number>
}

export const IDENTIFY_MAX_PX_CAP = 768
export const IDENTIFY_DEFAULT_PX = 512

const nowMs = () => (typeof performance !== 'undefined' ? performance.now() : Date.now())

export function processMask(input: ProcessInput, onStage?: (stage: ProcessStage, status: 'start' | 'done') => void): ProcessResult {
  const { image, rawMask, prompts } = input
  const o = input.options ?? {}
  const timings: Record<ProcessStage, number> = { refine: 0, extract: 0, anchor: 0 }
  const tick = (stage: ProcessStage, t0: number) => {
    timings[stage] = nowMs() - t0
    onStage?.(stage, 'done')
  }

  // refine
  onStage?.('refine', 'start')
  let t = nowMs()
  const k = Math.max(0.5, Math.max(image.width, image.height) / 1536)
  const tapped = prompts
    .filter((p) => p.kind === 'add')
    .map((p) => ({ x: p.x * image.width, y: p.y * image.height }))
  const workingMask = cleanupMask(rawMask, {
    openRadius: Math.max(1, Math.round(k)),
    closeRadius: Math.max(1, Math.round(2 * k)),
    keepPoints: tapped,
    ...o.cleanup,
  })
  const validation = validateMask(workingMask)
  tick('refine', t)
  if (!validation.ok) return { validation, workingMask, timings }

  // extract
  onStage?.('extract', 'start')
  t = nowMs()
  const cut = extractCutout(image, workingMask, { padFraction: o.padFraction, featherRadius: o.featherRadius, edgeShrink: o.edgeShrink })
  const alpha = new Uint8Array(cut.image.width * cut.image.height)
  for (let i = 0; i < alpha.length; i++) alpha[i] = cut.image.data[i * 4 + 3]
  const palette = dominantColors(cut.image, alpha, { maxColors: o.maxColors ?? 5 })
  const polygon = silhouettePolygon(cut.mask)
  tick('extract', t)

  // anchor + identify crop
  onStage?.('anchor', 'start')
  t = nowMs()
  const anchor = computeFaceAnchor(cut.mask)
  const maxPx = Math.min(IDENTIFY_MAX_PX_CAP, o.identifyMaxPx ?? IDENTIFY_DEFAULT_PX)
  const flat = flattenOnColor(cut.image, o.identifyBackground ?? [255, 255, 255])
  const identifyCrop = downscaleImage(flat, maxPx)
  tick('anchor', t)

  return {
    validation,
    workingMask,
    cutout: cut.image,
    cutoutMask: cut.mask,
    cutoutBox: cut.box,
    colors: palette.colors.map((c) => c.hex),
    accent: palette.accent.hex,
    anchor: anchor ?? undefined,
    polygon,
    identifyCrop,
    timings,
  }
}

/** ArrayBuffers owned by a result, for postMessage transfer lists. */
export function resultBuffers(r: ProcessResult): ArrayBuffer[] {
  const out: ArrayBuffer[] = []
  const add = (b: ArrayBufferLike | undefined) => {
    if (b instanceof ArrayBuffer) out.push(b)
  }
  add(r.workingMask.data.buffer)
  add(r.cutout?.data.buffer)
  add(r.cutoutMask?.data.buffer)
  add(r.identifyCrop?.data.buffer)
  return out
}

/** Convenience used by tests: has the mask any foreground at all? */
export const hasForeground = (m: BinaryMask) => maskBBox(m) !== null
