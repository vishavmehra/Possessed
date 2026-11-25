/**
 * Summon vision pipeline — shared types. Everything here is DOM-free so the pixel math is testable in node.
 * Pixel buffers are ImageData-like: RGBA, row-major, 4 bytes per pixel.
 */

export interface PixelImage {
  /** RGBA, length = width * height * 4. Compatible with ImageData.data. */
  data: Uint8ClampedArray | Uint8Array
  width: number
  height: number
}

/** Single-channel binary mask. Values are 0 (background) or 255 (foreground). */
export interface BinaryMask {
  data: Uint8Array
  width: number
  height: number
}

/** Pixel-space point. */
export interface Pt {
  x: number
  y: number
}

/** Pixel-space box. x/y inclusive origin, w/h extent. */
export interface Box {
  x: number
  y: number
  w: number
  h: number
}

/** A user prompt in normalised (0..1) image coordinates. */
export interface Prompt {
  x: number
  y: number
  /** add = "this is the product", remove = "this is NOT the product". */
  kind: 'add' | 'remove'
}

/** Named stages for the ritual UI (docs/06 §4.4 + §4.7). */
export const SUMMON_STAGES = ['frame', 'isolate', 'refine', 'extract', 'anchor'] as const
export type SummonStage = (typeof SUMMON_STAGES)[number]

export type SegmentBackend = 'mediapipe-gpu' | 'mediapipe-cpu' | 'floodfill'

export class VisionError extends Error {
  readonly code: string
  constructor(code: string, message: string) {
    super(message)
    this.name = 'VisionError'
    this.code = code
  }
}

export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v)

export function createMask(width: number, height: number, fill = 0): BinaryMask {
  const data = new Uint8Array(width * height)
  if (fill) data.fill(fill)
  return { data, width, height }
}

export function cloneMask(m: BinaryMask): BinaryMask {
  return { data: m.data.slice(), width: m.width, height: m.height }
}

export function assertPixelImage(img: PixelImage): void {
  if (!(img.width > 0 && img.height > 0) || img.data.length !== img.width * img.height * 4) {
    throw new VisionError('bad-image', 'Pixel buffer does not match its declared size.')
  }
}
