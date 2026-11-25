/** sRGB <-> CIE L*a*b* (D65) plus small resampling helpers shared by the vision modules. Pure, DOM-free. */
import type { PixelImage } from './types'
import { clamp } from './types'

const srgbToLinear = (c: number) => {
  const v = c / 255
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
}
const linearToSrgb = (v: number) => {
  const c = v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055
  return clamp(Math.round(c * 255), 0, 255)
}

// D65 reference white
const XN = 0.95047
const YN = 1.0
const ZN = 1.08883
const EPS = 216 / 24389
const KAPPA = 24389 / 27

const fLab = (t: number) => (t > EPS ? Math.cbrt(t) : (KAPPA * t + 16) / 116)
const fLabInv = (t: number) => {
  const t3 = t * t * t
  return t3 > EPS ? t3 : (116 * t - 16) / KAPPA
}

// 256-entry LUT keeps the per-pixel conversion cheap.
const LIN_LUT = new Float32Array(256)
for (let i = 0; i < 256; i++) LIN_LUT[i] = srgbToLinear(i)

export function rgbToLab(r: number, g: number, b: number, out: Float32Array | number[] = [0, 0, 0], o = 0) {
  const lr = LIN_LUT[r & 255]
  const lg = LIN_LUT[g & 255]
  const lb = LIN_LUT[b & 255]
  const x = (0.4124564 * lr + 0.3575761 * lg + 0.1804375 * lb) / XN
  const y = (0.2126729 * lr + 0.7151522 * lg + 0.072175 * lb) / YN
  const z = (0.0193339 * lr + 0.119192 * lg + 0.9503041 * lb) / ZN
  const fx = fLab(x)
  const fy = fLab(y)
  const fz = fLab(z)
  out[o] = 116 * fy - 16
  out[o + 1] = 500 * (fx - fy)
  out[o + 2] = 200 * (fy - fz)
  return out
}

export function labToRgb(L: number, a: number, b: number): [number, number, number] {
  const fy = (L + 16) / 116
  const fx = fy + a / 500
  const fz = fy - b / 200
  const x = fLabInv(fx) * XN
  const y = fLabInv(fy) * YN
  const z = fLabInv(fz) * ZN
  const lr = 3.2404542 * x - 1.5371385 * y - 0.4985314 * z
  const lg = -0.969266 * x + 1.8760108 * y + 0.041556 * z
  const lb = 0.0556434 * x - 0.2040259 * y + 1.0572252 * z
  return [linearToSrgb(clamp(lr, 0, 1)), linearToSrgb(clamp(lg, 0, 1)), linearToSrgb(clamp(lb, 0, 1))]
}

export const rgbToHex = (r: number, g: number, b: number) =>
  '#' + [r, g, b].map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('').toUpperCase()

export function hexToRgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex)
  if (!m) throw new Error(`bad hex colour: ${hex}`)
  const n = parseInt(m[1], 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

/** CIE76 colour difference. Good enough for clustering and region growing. */
export const deltaE = (L1: number, a1: number, b1: number, L2: number, a2: number, b2: number) => {
  const dl = L1 - L2
  const da = a1 - a2
  const db = b1 - b2
  return Math.sqrt(dl * dl + da * da + db * db)
}

/** Whole-image Lab conversion: interleaved L,a,b Float32Array (length = w*h*3). */
export function imageToLab(img: PixelImage): Float32Array {
  const n = img.width * img.height
  const lab = new Float32Array(n * 3)
  const d = img.data
  const tmp = [0, 0, 0]
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    rgbToLab(d[p], d[p + 1], d[p + 2], tmp)
    const o = i * 3
    lab[o] = tmp[0]
    lab[o + 1] = tmp[1]
    lab[o + 2] = tmp[2]
  }
  return lab
}

/** Area-average downscale so the longest side is <= maxDim. Returns the input untouched when already small. */
export function downscaleImage(img: PixelImage, maxDim: number): PixelImage {
  const longest = Math.max(img.width, img.height)
  if (longest <= maxDim) return img
  const s = maxDim / longest
  const w = Math.max(1, Math.round(img.width * s))
  const h = Math.max(1, Math.round(img.height * s))
  const out = new Uint8ClampedArray(w * h * 4)
  const sx = img.width / w
  const sy = img.height / h
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor(y * sy)
    const y1 = Math.max(y0 + 1, Math.min(img.height, Math.floor((y + 1) * sy)))
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor(x * sx)
      const x1 = Math.max(x0 + 1, Math.min(img.width, Math.floor((x + 1) * sx)))
      let r = 0
      let g = 0
      let b = 0
      let a = 0
      let c = 0
      for (let yy = y0; yy < y1; yy++) {
        let p = (yy * img.width + x0) * 4
        for (let xx = x0; xx < x1; xx++, p += 4) {
          r += img.data[p]
          g += img.data[p + 1]
          b += img.data[p + 2]
          a += img.data[p + 3]
          c++
        }
      }
      const o = (y * w + x) * 4
      out[o] = r / c
      out[o + 1] = g / c
      out[o + 2] = b / c
      out[o + 3] = a / c
    }
  }
  return { data: out, width: w, height: h }
}
