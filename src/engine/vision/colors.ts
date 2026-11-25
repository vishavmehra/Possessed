/**
 * Dominant colours of the product (docs/06 §4.5 "Colours") via deterministic k-means in CIE Lab, restricted to
 * product pixels. No randomness: the same pixels always give the same palette (docs/06 §4.6 determinism).
 */
import type { PixelImage } from './types'
import { clamp } from './types'
import { deltaE, labToRgb, rgbToHex, rgbToLab } from './color'

export interface ColorCluster {
  lab: [number, number, number]
  rgb: [number, number, number]
  hex: string
  /** share of the sampled product pixels, 0..1 (clusters sum to ~1 before pruning) */
  coverage: number
}

export interface KMeansResult {
  /** k*3 Lab centres */
  centers: Float32Array
  counts: Int32Array
  k: number
}

/**
 * Deterministic k-means over interleaved Lab samples. Seeds come from the most populated coarse Lab bins that
 * are at least `minSeparation` apart (no random init, no outlier-chasing farthest-point init).
 */
export function kmeansLab(samples: Float32Array, kMax: number, iterations = 12, minSeparation = 18): KMeansResult {
  const n = samples.length / 3
  if (n === 0) return { centers: new Float32Array(0), counts: new Int32Array(0), k: 0 }

  // 8 x 8 x 8 histogram over L (0..100), a/b (-128..128)
  const bins = new Map<number, { count: number; l: number; a: number; b: number }>()
  for (let i = 0; i < n; i++) {
    const L = samples[i * 3]
    const a = samples[i * 3 + 1]
    const b = samples[i * 3 + 2]
    const key =
      clamp(Math.floor(L / 12.5), 0, 7) * 64 + clamp(Math.floor((a + 128) / 32), 0, 7) * 8 + clamp(Math.floor((b + 128) / 32), 0, 7)
    const e = bins.get(key)
    if (e) {
      e.count++
      e.l += L
      e.a += a
      e.b += b
    } else bins.set(key, { count: 1, l: L, a, b })
  }
  const ranked = [...bins.entries()].sort((x, y) => y[1].count - x[1].count || x[0] - y[0]).map((e) => e[1])
  const seeds: number[] = []
  for (const e of ranked) {
    const c: [number, number, number] = [e.l / e.count, e.a / e.count, e.b / e.count]
    let ok = true
    for (let s = 0; s < seeds.length; s += 3) {
      if (deltaE(c[0], c[1], c[2], seeds[s], seeds[s + 1], seeds[s + 2]) < minSeparation) {
        ok = false
        break
      }
    }
    if (ok) seeds.push(c[0], c[1], c[2])
    if (seeds.length / 3 >= kMax) break
  }
  const k = seeds.length / 3
  const centers = Float32Array.from(seeds)
  const counts = new Int32Array(k)
  const assign = new Int32Array(n)

  for (let it = 0; it < iterations; it++) {
    const sum = new Float64Array(k * 3)
    counts.fill(0)
    let moved = 0
    for (let i = 0; i < n; i++) {
      const L = samples[i * 3]
      const a = samples[i * 3 + 1]
      const b = samples[i * 3 + 2]
      let best = 0
      let bd = Infinity
      for (let c = 0; c < k; c++) {
        const dl = L - centers[c * 3]
        const da = a - centers[c * 3 + 1]
        const db = b - centers[c * 3 + 2]
        const d = dl * dl + da * da + db * db
        if (d < bd) {
          bd = d
          best = c
        }
      }
      if (assign[i] !== best) moved++
      assign[i] = best
      counts[best]++
      sum[best * 3] += L
      sum[best * 3 + 1] += a
      sum[best * 3 + 2] += b
    }
    for (let c = 0; c < k; c++) {
      if (counts[c] > 0) {
        centers[c * 3] = sum[c * 3] / counts[c]
        centers[c * 3 + 1] = sum[c * 3 + 1] / counts[c]
        centers[c * 3 + 2] = sum[c * 3 + 2] / counts[c]
      }
    }
    if (moved === 0 && it > 0) break
  }
  return { centers, counts, k }
}

const toCluster = (lab: [number, number, number], coverage: number): ColorCluster => {
  const rgb = labToRgb(lab[0], lab[1], lab[2])
  return { lab, rgb, hex: rgbToHex(rgb[0], rgb[1], rgb[2]), coverage }
}

export interface DominantColorOptions {
  /** max palette size (default 5; ProductIdentity allows up to 6) */
  maxColors?: number
  /** pixels with alpha below this are ignored (default 250: skips the feathered rim) */
  minAlpha?: number
  /** cap on samples; sampling is strided, not random (default 20000) */
  maxSamples?: number
  /** clusters closer than this (CIE76) are merged (default 12) */
  mergeDistance?: number
  /** clusters covering less than this share are dropped (default 0.015) */
  minCoverage?: number
}

export interface Palette {
  colors: ColorCluster[]
  /** vivid colour for glow / UI tint, lifted so it stays visible on the Void background */
  accent: ColorCluster
}

/**
 * `alpha` = per-pixel coverage 0..255 (cutout alpha or a binary mask), same length as width*height.
 * Pass null to use every pixel (e.g. a flat swatch).
 */
export function dominantColors(img: PixelImage, alpha: ArrayLike<number> | null, opts: DominantColorOptions = {}): Palette {
  const maxColors = opts.maxColors ?? 5
  const minAlpha = opts.minAlpha ?? 250
  const maxSamples = opts.maxSamples ?? 20000
  const total = img.width * img.height

  let eligible = 0
  for (let i = 0; i < total; i++) if (!alpha || alpha[i] >= minAlpha) eligible++
  // Tiny cutouts: relax the alpha gate rather than return nothing.
  const gate = eligible >= 16 ? minAlpha : 1
  if (eligible < 16) {
    eligible = 0
    for (let i = 0; i < total; i++) if (!alpha || alpha[i] >= gate) eligible++
  }
  const stride = Math.max(1, Math.ceil(eligible / maxSamples))

  const buf: number[] = []
  const tmp = [0, 0, 0]
  let seen = 0
  for (let i = 0; i < total; i++) {
    if (alpha && alpha[i] < gate) continue
    if (seen++ % stride !== 0) continue
    const p = i * 4
    rgbToLab(img.data[p], img.data[p + 1], img.data[p + 2], tmp)
    buf.push(tmp[0], tmp[1], tmp[2])
  }
  const fallback = toCluster([50, 0, 0], 1)
  if (buf.length === 0) return { colors: [fallback], accent: fallback }

  const samples = Float32Array.from(buf)
  const n = samples.length / 3
  const km = kmeansLab(samples, maxColors + 3)
  let clusters: Array<{ lab: [number, number, number]; count: number }> = []
  for (let c = 0; c < km.k; c++) {
    if (km.counts[c] > 0) {
      clusters.push({ lab: [km.centers[c * 3], km.centers[c * 3 + 1], km.centers[c * 3 + 2]], count: km.counts[c] })
    }
  }

  // merge near-duplicates (shading splits one paint colour into several nearby clusters)
  const mergeDist = opts.mergeDistance ?? 12
  clusters.sort((a, b) => b.count - a.count)
  const merged: typeof clusters = []
  for (const c of clusters) {
    const hit = merged.find((m) => deltaE(m.lab[0], m.lab[1], m.lab[2], c.lab[0], c.lab[1], c.lab[2]) < mergeDist)
    if (hit) {
      const t = hit.count + c.count
      hit.lab = [
        (hit.lab[0] * hit.count + c.lab[0] * c.count) / t,
        (hit.lab[1] * hit.count + c.lab[1] * c.count) / t,
        (hit.lab[2] * hit.count + c.lab[2] * c.count) / t,
      ]
      hit.count = t
    } else merged.push({ lab: [...c.lab], count: c.count })
  }
  clusters = merged.filter((c) => c.count / n >= (opts.minCoverage ?? 0.015))
  if (clusters.length === 0) clusters = merged.slice(0, 1)
  clusters.sort((a, b) => b.count - a.count)
  clusters = clusters.slice(0, maxColors)
  const kept = clusters.reduce((s, c) => s + c.count, 0)
  const colors = clusters.map((c) => toCluster(c.lab, c.count / kept))

  return { colors, accent: pickAccent(colors) }
}

/** Most vivid substantial colour; lightness lifted into [50, 88] so a black product still glows on #0B0A10. */
export function pickAccent(colors: ColorCluster[]): ColorCluster {
  const substantial = colors.filter((c) => c.coverage >= 0.04)
  const pool = substantial.length ? substantial : colors
  let best = pool[0]
  let bestScore = -Infinity
  for (const c of pool) {
    const chroma = Math.hypot(c.lab[1], c.lab[2])
    const score = chroma * (0.6 + c.coverage)
    if (score > bestScore) {
      bestScore = score
      best = c
    }
  }
  const lifted: [number, number, number] = [clamp(best.lab[0], 50, 88), best.lab[1], best.lab[2]]
  return toCluster(lifted, best.coverage)
}
