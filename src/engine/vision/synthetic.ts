/**
 * Deterministic synthetic scenes for tests and the /lab/vision sandbox. These are NOT real photographs: the lab
 * labels them "synthetic". They exist so the segmentation maths can be verified without a camera.
 */
import type { BinaryMask, PixelImage } from './types'
import { createMask } from './types'

export function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function solidImage(w: number, h: number, rgb: [number, number, number]): PixelImage {
  const data = new Uint8ClampedArray(w * h * 4)
  for (let i = 0; i < w * h; i++) {
    data[i * 4] = rgb[0]
    data[i * 4 + 1] = rgb[1]
    data[i * 4 + 2] = rgb[2]
    data[i * 4 + 3] = 255
  }
  return { data, width: w, height: h }
}

/** Calls `paint(x, y)` for every pixel inside the shape; returns the shape as a mask. */
export function paintShape(
  img: PixelImage,
  inside: (x: number, y: number) => boolean,
  colorAt: (x: number, y: number) => [number, number, number],
): BinaryMask {
  const mask = createMask(img.width, img.height)
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      if (!inside(x + 0.5, y + 0.5)) continue
      const c = colorAt(x, y)
      const o = (y * img.width + x) * 4
      img.data[o] = c[0]
      img.data[o + 1] = c[1]
      img.data[o + 2] = c[2]
      mask.data[y * img.width + x] = 255
    }
  }
  return mask
}

export function addNoise(img: PixelImage, amplitude: number, seed = 1): void {
  const rnd = mulberry32(seed)
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (rnd() - 0.5) * 2 * amplitude
    img.data[i] += n
    img.data[i + 1] += n
    img.data[i + 2] += n
  }
}

/** 3x3 box blur (RGB), edge clamped. For making a deliberately soft copy of an image. */
export function boxBlurImage(img: PixelImage, passes = 1): PixelImage {
  let cur = img
  for (let p = 0; p < passes; p++) {
    const out = new Uint8ClampedArray(cur.data.length)
    for (let y = 0; y < cur.height; y++) {
      for (let x = 0; x < cur.width; x++) {
        let r = 0
        let g = 0
        let b = 0
        let c = 0
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const xx = Math.min(cur.width - 1, Math.max(0, x + dx))
            const yy = Math.min(cur.height - 1, Math.max(0, y + dy))
            const i = (yy * cur.width + xx) * 4
            r += cur.data[i]
            g += cur.data[i + 1]
            b += cur.data[i + 2]
            c++
          }
        }
        const o = (y * cur.width + x) * 4
        out[o] = r / c
        out[o + 1] = g / c
        out[o + 2] = b / c
        out[o + 3] = 255
      }
    }
    cur = { data: out, width: cur.width, height: cur.height }
  }
  return cur
}

export function iou(a: BinaryMask, b: BinaryMask): number {
  let inter = 0
  let union = 0
  for (let i = 0; i < a.data.length; i++) {
    const x = a.data[i] !== 0
    const y = b.data[i] !== 0
    if (x && y) inter++
    if (x || y) union++
  }
  return union === 0 ? 1 : inter / union
}

export interface SyntheticScene {
  image: PixelImage
  /** ground-truth silhouette */
  truth: BinaryMask
  /** a point on the product, normalised 0..1 */
  tap: { x: number; y: number }
}

/**
 * A bottle-ish product: dark cap, red shaded body with a white label band, on a soft grey-blue gradient wall with
 * sensor-like noise. Multi-coloured on purpose (so single-colour region growing is genuinely tested).
 */
export function makeBottleScene(w = 480, h = 640, seed = 7): SyntheticScene {
  const img = solidImage(w, h, [0, 0, 0])
  // background gradient
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const t = y / h
      const o = (y * w + x) * 4
      img.data[o] = 205 - 25 * t
      img.data[o + 1] = 212 - 22 * t
      img.data[o + 2] = 222 - 20 * t
    }
  }
  const cx = w * 0.5
  const bodyHalf = w * 0.2
  const bodyTop = h * 0.32
  const bodyBot = h * 0.88
  const neckHalf = w * 0.07
  const capTop = h * 0.12
  const capBot = h * 0.2
  const neckTop = capBot
  const inBody = (x: number, y: number) => {
    if (y < bodyTop || y > bodyBot) return false
    // rounded shoulders: narrow toward the top 12% of the body
    const t = Math.min(1, (y - bodyTop) / (h * 0.08))
    const half = neckHalf + (bodyHalf - neckHalf) * Math.sqrt(t)
    return Math.abs(x - cx) <= half
  }
  const inNeck = (x: number, y: number) => y >= neckTop && y < bodyTop && Math.abs(x - cx) <= neckHalf
  const inCap = (x: number, y: number) => y >= capTop && y < capBot && Math.abs(x - cx) <= neckHalf * 1.2
  const inside = (x: number, y: number) => inBody(x, y) || inNeck(x, y) || inCap(x, y)
  const color = (x: number, y: number): [number, number, number] => {
    if (inCap(x, y)) return [38, 34, 44]
    const shade = 1 - 0.35 * Math.pow(Math.abs(x - cx) / bodyHalf, 2)
    if (y > h * 0.5 && y < h * 0.7 && inBody(x, y) && Math.abs(x - cx) <= bodyHalf * 0.7) return [Math.round(245 * shade), Math.round(240 * shade), Math.round(228 * shade)] // label
    return [Math.round(200 * shade), Math.round(32 * shade), Math.round(48 * shade)]
  }
  const truth = paintShape(img, inside, color)
  addNoise(img, 3, seed)
  return { image: img, truth, tap: { x: 0.5, y: 0.62 } }
}

/** Three flat colour bands covering the given shares (left to right). For palette tests. */
export function makeBandsImage(w: number, h: number, bands: Array<{ rgb: [number, number, number]; share: number }>): PixelImage {
  const img = solidImage(w, h, [0, 0, 0])
  let edge = 0
  let x0 = 0
  bands.forEach((b, i) => {
    edge += b.share
    const x1 = i === bands.length - 1 ? w : Math.round(edge * w)
    for (let y = 0; y < h; y++) {
      for (let x = x0; x < x1; x++) {
        const o = (y * w + x) * 4
        img.data[o] = b.rgb[0]
        img.data[o + 1] = b.rgb[1]
        img.data[o + 2] = b.rgb[2]
      }
    }
    x0 = x1
  })
  return img
}

/** Union of ellipses / rectangles described as plain data (for property tests). */
export type Blob2D = { kind: 'ellipse'; cx: number; cy: number; rx: number; ry: number } | { kind: 'rect'; x: number; y: number; w: number; h: number }

export function maskFromBlobs(w: number, h: number, blobs: Blob2D[]): BinaryMask {
  const m = createMask(w, h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const px = x + 0.5
      const py = y + 0.5
      for (const b of blobs) {
        const hit =
          b.kind === 'ellipse'
            ? ((px - b.cx) / b.rx) ** 2 + ((py - b.cy) / b.ry) ** 2 <= 1
            : px >= b.x && px <= b.x + b.w && py >= b.y && py <= b.y + b.h
        if (hit) {
          m.data[y * w + x] = 255
          break
        }
      }
    }
  }
  return m
}
