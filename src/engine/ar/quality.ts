/**
 * Tracking-target quality hints (docs/06 §8.2 "plain, reflective or low-texture surfaces perform poorly").
 *
 * MindAR does not expose a quality score, so we estimate one from the photo itself (contrast, edge
 * density, spatial coverage of texture, sharpness, exposure) and, after compiling, from the number of
 * feature points the compiler found. The weights/thresholds are HEURISTICS tuned on a handful of images;
 * they are hints for the user, not a guarantee that tracking will (or will not) work on a device.
 *
 * Pure: no DOM, no three. Input is raw RGBA (ImageData-like).
 */

export interface RgbaImage {
  data: Uint8ClampedArray | Uint8Array
  width: number
  height: number
}

export const ANALYSIS_LONG_EDGE = 192
export const MIN_RECOMMENDED_SIZE = 240
/** feature points (maxima + minima of the first keyframe) at/above which we call the target rich */
export const FEATURES_FAIR = 150
export const FEATURES_GOOD = 700

export type QualityLevel = 'good' | 'fair' | 'poor'
export type QualityWarningCode =
  | 'too-small'
  | 'low-contrast'
  | 'low-texture'
  | 'uneven-texture'
  | 'blurry'
  | 'too-dark'
  | 'too-bright'
  | 'few-features'
  | 'cutout-only'
  | 'transparent-background'

export interface QualityWarning {
  code: QualityWarningCode
  /** short, plain-language problem */
  message: string
  /** what the user can do */
  tip: string
}

export interface ImageStats {
  width: number
  height: number
  /** 0..255 */
  mean: number
  stdDev: number
  /** fraction of analysis pixels with a clear gradient, 0..1 */
  edgeDensity: number
  /** fraction of a 6x6 grid that contains texture, 0..1 (features must be spread out for a stable pose) */
  coverage: number
  /** variance of the Laplacian at the analysis scale */
  sharpness: number
  /** fraction of near-black/near-white pixels */
  clipped: number
}

export interface QualityReport {
  level: QualityLevel
  /** 0..1 */
  score: number
  stats: ImageStats
  featureCount?: number
  warnings: QualityWarning[]
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v)
const ramp = (v: number, lo: number, hi: number) => clamp01((v - lo) / (hi - lo))

/** Largest size that fits `maxDim` on the long edge, never upscaling. Integer output, at least 1px. */
export function fitWithin(width: number, height: number, maxDim: number): { w: number; h: number; scale: number } {
  const long = Math.max(width, height)
  const scale = long > maxDim ? maxDim / long : 1
  return { w: Math.max(1, Math.round(width * scale)), h: Math.max(1, Math.round(height * scale)), scale }
}

/** Rec. 709 luma, alpha ignored (the compiler ignores alpha too, so transparent pixels count as their RGB). */
export function rgbaToGray(img: RgbaImage): Float32Array {
  const n = img.width * img.height
  const out = new Float32Array(n)
  const d = img.data
  for (let i = 0, p = 0; i < n; i++, p += 4) out[i] = 0.2126 * d[p] + 0.7152 * d[p + 1] + 0.0722 * d[p + 2]
  return out
}

/** Box-filter downsample so every image is analysed at a comparable scale. */
export function downsampleGray(
  gray: Float32Array,
  width: number,
  height: number,
  longEdge = ANALYSIS_LONG_EDGE,
): { data: Float32Array; width: number; height: number } {
  const { w, h } = fitWithin(width, height, longEdge)
  if (w === width && h === height) return { data: gray, width, height }
  const out = new Float32Array(w * h)
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor((y * height) / h)
    const y1 = Math.max(y0 + 1, Math.floor(((y + 1) * height) / h))
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor((x * width) / w)
      const x1 = Math.max(x0 + 1, Math.floor(((x + 1) * width) / w))
      let sum = 0
      for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) sum += gray[yy * width + xx]
      out[y * w + x] = sum / ((y1 - y0) * (x1 - x0))
    }
  }
  return { data: out, width: w, height: h }
}

const EDGE_THRESHOLD = 24 // |gx|+|gy| on a 0..255 scale at analysis size
const GRID = 6
const CELL_TEXTURED = 0.06 // fraction of edge pixels for a grid cell to count as textured

export function computeImageStats(img: RgbaImage): ImageStats {
  const full = rgbaToGray(img)
  const { data: g, width: w, height: h } = downsampleGray(full, img.width, img.height)
  const n = w * h
  let sum = 0
  for (let i = 0; i < n; i++) sum += g[i]
  const mean = n ? sum / n : 0
  let varSum = 0
  let clippedCount = 0
  for (let i = 0; i < n; i++) {
    const d = g[i] - mean
    varSum += d * d
    if (g[i] <= 8 || g[i] >= 247) clippedCount++
  }
  const stdDev = n ? Math.sqrt(varSum / n) : 0

  let edgePx = 0
  let lapSum = 0
  let lapSq = 0
  let lapN = 0
  const cellEdges = new Array<number>(GRID * GRID).fill(0)
  const cellPx = new Array<number>(GRID * GRID).fill(0)
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x
      const gx = g[i + 1] - g[i - 1]
      const gy = g[i + w] - g[i - w]
      const isEdge = Math.abs(gx) + Math.abs(gy) > EDGE_THRESHOLD
      const cell = Math.min(GRID - 1, Math.floor((y / h) * GRID)) * GRID + Math.min(GRID - 1, Math.floor((x / w) * GRID))
      cellPx[cell]++
      if (isEdge) {
        edgePx++
        cellEdges[cell]++
      }
      const lap = g[i - w] + g[i + w] + g[i - 1] + g[i + 1] - 4 * g[i]
      lapSum += lap
      lapSq += lap * lap
      lapN++
    }
  }
  const interior = Math.max(1, lapN)
  const lapMean = lapSum / interior
  let texturedCells = 0
  let usedCells = 0
  for (let c = 0; c < cellEdges.length; c++) {
    if (cellPx[c] === 0) continue
    usedCells++
    if (cellEdges[c] / cellPx[c] >= CELL_TEXTURED) texturedCells++
  }
  return {
    width: img.width,
    height: img.height,
    mean,
    stdDev,
    edgeDensity: edgePx / interior,
    coverage: usedCells ? texturedCells / usedCells : 0,
    sharpness: lapSq / interior - lapMean * lapMean,
    clipped: n ? clippedCount / n : 0,
  }
}

/** Image-only score 0..1 from stats. */
export function scoreImageStats(s: ImageStats): number {
  const contrast = ramp(s.stdDev, 15, 50)
  const edge = ramp(s.edgeDensity, 0.03, 0.15)
  const coverage = ramp(s.coverage, 0.3, 0.8)
  const sharp = ramp(s.sharpness, 30, 300)
  const exposurePenalty = s.clipped > 0.5 ? 0.5 : s.clipped > 0.3 ? 0.8 : 1
  const sizePenalty = ramp(Math.min(s.width, s.height), 100, MIN_RECOMMENDED_SIZE) * 0.4 + 0.6
  return clamp01((0.25 * contrast + 0.3 * edge + 0.3 * coverage + 0.15 * sharp) * exposurePenalty * sizePenalty)
}

/** Feature-point score 0..1 (after compile). */
export function scoreFeatureCount(count: number): number {
  return ramp(count, 40, FEATURES_GOOD)
}

export function levelForScore(score: number): QualityLevel {
  return score >= 0.65 ? 'good' : score >= 0.4 ? 'fair' : 'poor'
}

const W = {
  tooSmall: {
    code: 'too-small',
    message: 'The photo is small, so there is little detail to lock onto.',
    tip: 'Use a sharper, larger photo of the label (at least ~600 px on the short side).',
  },
  lowContrast: {
    code: 'low-contrast',
    message: 'The packaging looks flat: very little contrast between areas.',
    tip: 'Photograph a busier part of the label, or add a printed label with artwork and text.',
  },
  lowTexture: {
    code: 'low-texture',
    message: 'Few edges or details were found. Plain or glossy packaging is hard to track.',
    tip: 'Track a printed label with detailed artwork and text instead of a plain surface.',
  },
  unevenTexture: {
    code: 'uneven-texture',
    message: 'Detail is concentrated in one part of the photo.',
    tip: 'Frame the photo so artwork or text spreads across the whole label.',
  },
  blurry: {
    code: 'blurry',
    message: 'The photo looks soft or out of focus.',
    tip: 'Retake it in good light with the label sharp and filling the frame.',
  },
  tooDark: {
    code: 'too-dark',
    message: 'The photo is very dark.',
    tip: 'Retake it in brighter, even light.',
  },
  tooBright: {
    code: 'too-bright',
    message: 'The photo is washed out (glare or overexposure).',
    tip: 'Avoid glare and flash on glossy packaging; shoot in even light.',
  },
  fewFeatures: {
    code: 'few-features',
    message: 'The tracker found few usable feature points.',
    tip: 'Expect the creature to appear late or drift. A more detailed label will track far better.',
  },
  cutoutOnly: {
    code: 'cutout-only',
    message: 'No original photo was stored, so the cutout (on a grey background) was used.',
    tip: 'Re-summon from a photo of the real label, or upload a photo of the packaging as the tracking image.',
  },
  transparent: {
    code: 'transparent-background',
    message: 'The image has transparent areas, which were filled with grey for tracking.',
    tip: 'Use a normal photo of the packaging so the real surroundings are part of the target.',
  },
} as const satisfies Record<string, QualityWarning>

export const QUALITY_WARNINGS = W

/** Warnings derived from image stats only. */
export function warningsForStats(s: ImageStats): QualityWarning[] {
  const out: QualityWarning[] = []
  if (Math.min(s.width, s.height) < MIN_RECOMMENDED_SIZE) out.push(W.tooSmall)
  if (s.mean < 40) out.push(W.tooDark)
  else if (s.mean > 225 || s.clipped > 0.4) out.push(W.tooBright)
  if (s.stdDev < 25) out.push(W.lowContrast)
  if (s.edgeDensity < 0.05) out.push(W.lowTexture)
  else if (s.coverage < 0.5) out.push(W.unevenTexture)
  if (s.sharpness < 40 && s.edgeDensity >= 0.05) out.push(W.blurry)
  return out
}

/**
 * Combine image stats with an optional compiled feature count. When the feature count is known it carries
 * half the weight (it is what the tracker actually sees).
 */
export function assessQuality(stats: ImageStats, featureCount?: number, extra: QualityWarning[] = []): QualityReport {
  const imageScore = scoreImageStats(stats)
  const score = featureCount === undefined ? imageScore : clamp01(0.5 * imageScore + 0.5 * scoreFeatureCount(featureCount))
  const warnings = [...extra, ...warningsForStats(stats)]
  if (featureCount !== undefined && featureCount < FEATURES_FAIR && !warnings.some((w) => w.code === 'low-texture')) {
    warnings.push(W.fewFeatures)
  }
  // Warnings cap the level: a photo with a hard problem is never labelled "good".
  let level = levelForScore(score)
  if (level === 'good' && warnings.some((w) => w.code !== 'cutout-only' && w.code !== 'transparent-background')) level = 'fair'
  return { level, score, stats, featureCount, warnings }
}
