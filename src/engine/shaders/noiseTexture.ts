/**
 * One shared, tileable RGBA noise texture for smoke, light shafts and foil (docs/04 §13.3: avoid creating
 * GPU resources per effect / per frame). Generated once on the CPU from a seed — deterministic everywhere.
 * Channels: R billowy fbm, G finer fbm, B fine grain, A very low-frequency drift.
 */
import { DataTexture, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, RepeatWrapping, RGBAFormat } from 'three'
import { mulberry32 } from '../particles/rng'

const CHANNEL_PERIODS = [
  [4, 8, 16, 32],
  [8, 16, 32, 64],
  [16, 32, 64],
  [2, 4, 8],
]

const smooth = (t: number) => t * t * (3 - 2 * t)

/** Pure: size×size RGBA8 tileable value-noise fbm. `size` must be divisible by every period (power of 2 ≥ 64). */
export function makeTileableNoise(size = 128, seed = 7): Uint8Array {
  const out = new Uint8Array(size * size * 4)
  const tmp = new Float32Array(size * size)
  CHANNEL_PERIODS.forEach((periods, ch) => {
    const rng = mulberry32(seed * 31 + ch)
    const lattices = periods.map((p) => Float32Array.from({ length: p * p }, rng))
    let min = Infinity
    let max = -Infinity
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        let v = 0
        let amp = 0.5
        periods.forEach((p, o) => {
          const lat = lattices[o]
          const fx = (x / size) * p
          const fy = (y / size) * p
          const ix = Math.floor(fx)
          const iy = Math.floor(fy)
          const tx = smooth(fx - ix)
          const ty = smooth(fy - iy)
          const x1 = (ix + 1) % p
          const y1 = (iy + 1) % p
          const top = lat[iy * p + ix] + (lat[iy * p + x1] - lat[iy * p + ix]) * tx
          const bot = lat[y1 * p + ix] + (lat[y1 * p + x1] - lat[y1 * p + ix]) * tx
          v += amp * (top + (bot - top) * ty)
          amp *= 0.5
        })
        tmp[y * size + x] = v
        if (v < min) min = v
        if (v > max) max = v
      }
    }
    // stretch to the full 8-bit range: value-noise fbm clusters around the middle otherwise
    const k = max > min ? 255 / (max - min) : 0
    for (let i = 0; i < size * size; i++) out[i * 4 + ch] = Math.round((tmp[i] - min) * k)
  })
  return out
}

let shared: DataTexture | null = null

/** Lazily created singleton (64 KB). Never disposed: it is shared by every FX instance for the app lifetime. */
export function getNoiseTexture(): DataTexture {
  if (shared) return shared
  const size = 128
  const tex = new DataTexture(makeTileableNoise(size), size, size, RGBAFormat)
  tex.wrapS = tex.wrapT = RepeatWrapping
  tex.magFilter = LinearFilter
  tex.minFilter = LinearMipmapLinearFilter
  tex.generateMipmaps = true
  tex.colorSpace = NoColorSpace
  tex.needsUpdate = true
  shared = tex
  return tex
}
