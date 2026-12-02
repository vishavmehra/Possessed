/**
 * Brand-kit inputs for the end card and the corner bug: colour validation + contrast guard, logo fit, and the
 * one-time logo decode. Everything the renderer calls here is a pure function of its arguments; the only async,
 * browser-bound piece (`loadReelLogo`) runs BEFORE the plan is built, so preview and MP4 export draw the same pixels.
 */
import { contrastRatio } from '@/styles/tokens'
import { C } from './palette'
import { mixHex } from './math'
import type { ReelBrand, ReelLogo } from './types'

const HEX6 = /^#[0-9a-f]{6}$/i
const HEX3 = /^#[0-9a-f]{3}$/i

/** '#abc' | '#AABBCC' -> '#AABBCC'. Anything else (named colours, rgb(), garbage, non-strings) -> undefined. */
export const normaliseHex = (v: unknown): string | undefined => {
  if (typeof v !== 'string') return undefined
  const s = v.trim()
  if (HEX6.test(s)) return s.toUpperCase()
  if (HEX3.test(s)) return `#${[...s.slice(1)].map((c) => c + c).join('')}`.toUpperCase()
  return undefined
}

/** WCAG non-text contrast: a brand mark must stand off the Void end-card background by at least 3:1. */
export const MIN_MARK_CONTRAST = 3

/** `hex` itself when it reads on Void, else the first step of a mix toward Bone that does. */
export const legibleOnVoid = (hex: string): string => {
  if (contrastRatio(hex, C.void) >= MIN_MARK_CONTRAST) return hex
  for (let k = 1; k <= 20; k++) {
    const m = mixHex(hex, C.bone, k / 20).toUpperCase()
    if (contrastRatio(m, C.void) >= MIN_MARK_CONTRAST) return m
  }
  return C.bone
}

/** Text colour (Void or Bone) with the better contrast on `fill`. */
export const inkOn = (fill: string): string => (contrastRatio(fill, C.void) >= contrastRatio(fill, C.bone) ? C.void : C.bone)

export interface BrandColours {
  /** validated, legible brand primary (the format theme's primary when the brand gave none) */
  accent: string
  /** validated, legible brand secondary; undefined = none given or not a hex */
  secondary: string | undefined
  /** the brand supplied a usable primary: the CTA pill takes it, otherwise the pill stays Ectoplasm */
  branded: boolean
}

export const endCardColours = (brand: Pick<ReelBrand, 'accent' | 'secondary'>, themePrimary: string): BrandColours => {
  const a = normaliseHex(brand.accent)
  const s = normaliseHex(brand.secondary)
  return { accent: legibleOnVoid(a ?? themePrimary), secondary: s ? legibleOnVoid(s) : undefined, branded: a !== undefined }
}

/** Largest w x h with the logo's aspect that fits maxW x maxH (scales up as well as down). */
export const fitInside = (w: number, h: number, maxW: number, maxH: number): { w: number; h: number } => {
  if (!(w > 0 && h > 0)) return { w: 0, h: 0 }
  const k = Math.min(maxW / w, maxH / h)
  return { w: w * k, h: h * k }
}

/* ───────────────────────── logo decode (once, before the plan) ───────────────────────── */

const SAMPLE = 24

/**
 * 'void' when the logo is LIGHT drawn on transparency (a white wordmark would vanish on a Bone plate), else 'bone'.
 * `data` is RGBA (un-premultiplied) from a SAMPLE x SAMPLE downscale. Opaque images always get Bone.
 */
export const plateForPixels = (data: ArrayLike<number>): 'bone' | 'void' => {
  let px = 0
  let clear = 0
  let weight = 0
  let luma = 0
  for (let i = 0; i + 3 < data.length; i += 4) {
    px++
    const a = (data[i + 3] ?? 0) / 255
    if (a < 0.98) clear++
    weight += a
    luma += a * (0.2126 * (data[i] ?? 0) + 0.7152 * (data[i + 1] ?? 0) + 0.0722 * (data[i + 2] ?? 0)) / 255
  }
  if (px === 0 || clear / px < 0.05 || weight === 0) return 'bone'
  return luma / weight > 0.6 ? 'void' : 'bone'
}

const samplePlate = (img: ImageBitmap): 'bone' | 'void' => {
  try {
    const cv: HTMLCanvasElement | OffscreenCanvas =
      typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(SAMPLE, SAMPLE) : Object.assign(document.createElement('canvas'), { width: SAMPLE, height: SAMPLE })
    const g = cv.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null
    if (!g) return 'bone'
    g.drawImage(img, 0, 0, SAMPLE, SAMPLE)
    return plateForPixels(g.getImageData(0, 0, SAMPLE, SAMPLE).data)
  } catch {
    return 'bone'
  }
}

/**
 * Decode a stored logo blob once. Any failure (no createImageBitmap, corrupt or empty image) resolves undefined, and
 * the reel simply keeps the wordmark. The bitmap is deliberately not closed: plans built earlier may still hold it.
 */
export async function loadReelLogo(blob: Blob): Promise<ReelLogo | undefined> {
  try {
    if (typeof createImageBitmap !== 'function') return undefined
    const bmp = await createImageBitmap(blob)
    if (!(bmp.width > 0 && bmp.height > 0)) {
      bmp.close()
      return undefined
    }
    return { image: bmp, width: bmp.width, height: bmp.height, plate: samplePlate(bmp) }
  } catch {
    return undefined
  }
}
