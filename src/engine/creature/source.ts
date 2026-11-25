/**
 * Cutout image handling for the creature renderer: size, alpha-mask extraction (cached), texture creation.
 * Works on the main thread (HTMLImageElement / HTMLCanvasElement) and in workers (OffscreenCanvas / ImageBitmap).
 */
import * as THREE from 'three'
import type { AlphaMask } from '../rig/mesh'

export type CreatureImageSource = HTMLImageElement | HTMLCanvasElement | ImageBitmap | OffscreenCanvas

export function sourceSize(src: CreatureImageSource): { w: number; h: number } {
  if (typeof HTMLImageElement !== 'undefined' && src instanceof HTMLImageElement) return { w: src.naturalWidth || src.width, h: src.naturalHeight || src.height }
  return { w: src.width, h: src.height }
}

const make2d = (w: number, h: number): { canvas: HTMLCanvasElement | OffscreenCanvas; ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D } => {
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) throw new Error('2D canvas unavailable')
    return { canvas, ctx }
  }
  const canvas = new OffscreenCanvas(w, h)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('OffscreenCanvas 2D unavailable')
  return { canvas, ctx }
}

const maskCache = new WeakMap<object, Map<number, AlphaMask>>()

/** Downsampled alpha (≤ maxDim on the long side). Cached per source + size. */
export function extractAlphaMask(src: CreatureImageSource, maxDim = 256): AlphaMask {
  const per = maskCache.get(src) ?? new Map<number, AlphaMask>()
  const hit = per.get(maxDim)
  if (hit) return hit
  const { w: W, h: H } = sourceSize(src)
  if (!(W > 0 && H > 0)) throw new Error('extractAlphaMask: image has no size (not decoded yet?)')
  const s = Math.min(1, maxDim / Math.max(W, H))
  const w = Math.max(1, Math.round(W * s))
  const h = Math.max(1, Math.round(H * s))
  const { ctx } = make2d(w, h)
  ctx.clearRect(0, 0, w, h)
  ctx.drawImage(src as CanvasImageSource, 0, 0, w, h)
  const data = ctx.getImageData(0, 0, w, h).data
  const alpha = new Uint8Array(w * h)
  for (let i = 0; i < w * h; i++) alpha[i] = data[i * 4 + 3] as number
  const mask: AlphaMask = { width: w, height: h, alpha }
  per.set(maxDim, mask)
  maskCache.set(src, per)
  return mask
}

/**
 * WebGL ignores flipY / premultiply flags for ImageBitmap uploads (three.js skips them), so bitmaps are copied
 * into a canvas once. Other sources are used as-is.
 */
export function textureSource(src: CreatureImageSource): HTMLImageElement | HTMLCanvasElement | OffscreenCanvas {
  if (typeof ImageBitmap !== 'undefined' && src instanceof ImageBitmap) {
    const { canvas, ctx } = make2d(src.width, src.height)
    ctx.drawImage(src, 0, 0)
    return canvas
  }
  return src as HTMLImageElement | HTMLCanvasElement | OffscreenCanvas
}

/** Cutout texture: sRGB, premultiplied on upload (no dark fringes), flipY false (uv y down), mipmapped. */
export function createCutoutTexture(src: CreatureImageSource, anisotropy = 4): THREE.Texture {
  const tex = new THREE.Texture(textureSource(src) as TexImageSource)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.flipY = false
  tex.premultiplyAlpha = true
  tex.generateMipmaps = true
  tex.minFilter = THREE.LinearMipmapLinearFilter
  tex.magFilter = THREE.LinearFilter
  tex.wrapS = THREE.ClampToEdgeWrapping
  tex.wrapT = THREE.ClampToEdgeWrapping
  tex.anisotropy = anisotropy
  tex.needsUpdate = true
  return tex
}
