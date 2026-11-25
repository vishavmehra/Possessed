/**
 * Thin browser-only helpers (canvas, encoding). Kept separate so every other vision module stays DOM-free.
 * Nothing here runs at import time.
 */
import type { PixelImage } from './types'
import { VisionError } from './types'

export type AnyCanvas = OffscreenCanvas | HTMLCanvasElement
export type AnyCtx2D = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D

export function makeCanvas(width: number, height: number): AnyCanvas {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(width, height)
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas')
    c.width = width
    c.height = height
    return c
  }
  throw new VisionError('canvas-unavailable', 'No canvas implementation is available in this environment.')
}

export function ctx2d(canvas: AnyCanvas): AnyCtx2D {
  const ctx = canvas.getContext('2d', { willReadFrequently: true }) as AnyCtx2D | null
  if (!ctx) throw new VisionError('canvas-unavailable', 'This browser could not create a 2D canvas context.')
  return ctx
}

export function canvasToBlob(canvas: AnyCanvas, type: string, quality?: number): Promise<Blob> {
  if ('convertToBlob' in canvas) return canvas.convertToBlob({ type, quality })
  return new Promise((resolve, reject) =>
    (canvas as HTMLCanvasElement).toBlob(
      (b) => (b ? resolve(b) : reject(new VisionError('encode-failed', `Could not encode ${type}.`))),
      type,
      quality,
    ),
  )
}

export function pixelsToCanvas(img: PixelImage): AnyCanvas {
  const canvas = makeCanvas(img.width, img.height)
  const ctx = ctx2d(canvas)
  // Copy into a fresh ImageData-compatible buffer: ImageData rejects SharedArrayBuffer / foreign views.
  const clamped = new Uint8ClampedArray(img.data.length)
  clamped.set(img.data)
  ctx.putImageData(new ImageData(clamped, img.width, img.height), 0, 0)
  return canvas
}

export const encodePng = (img: PixelImage): Promise<Blob> => canvasToBlob(pixelsToCanvas(img), 'image/png')

export const encodeJpeg = (img: PixelImage, quality = 0.88): Promise<Blob> =>
  canvasToBlob(pixelsToCanvas(img), 'image/jpeg', quality)

/** Draw any bitmap-like source scaled to (width,height) and read the pixels back. */
export function readPixels(src: CanvasImageSource, width: number, height: number): PixelImage {
  const canvas = makeCanvas(width, height)
  const ctx = ctx2d(canvas)
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(src, 0, 0, width, height)
  const d = ctx.getImageData(0, 0, width, height)
  return { data: d.data, width, height }
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onerror = () => reject(new VisionError('encode-failed', 'Could not read the encoded image.'))
    r.onload = () => {
      const s = String(r.result)
      const i = s.indexOf(',')
      resolve(i >= 0 ? s.slice(i + 1) : s)
    }
    r.readAsDataURL(blob)
  })
}
