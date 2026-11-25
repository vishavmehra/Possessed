import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import {
  assessQuality,
  computeImageStats,
  downsampleGray,
  fitWithin,
  levelForScore,
  rgbaToGray,
  scoreImageStats,
  type RgbaImage,
} from './quality'

/** Deterministic pseudo-random so the test never flakes. */
const rng = (seed: number) => () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296

function make(w: number, h: number, px: (x: number, y: number) => number): RgbaImage {
  const data = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const v = px(x, y)
      const i = (y * w + x) * 4
      data[i] = data[i + 1] = data[i + 2] = v
      data[i + 3] = 255
    }
  return { data, width: w, height: h }
}

describe('fitWithin', () => {
  it('never upscales and keeps aspect', () => {
    expect(fitWithin(400, 200, 800)).toMatchObject({ w: 400, h: 200, scale: 1 })
    expect(fitWithin(1600, 800, 800)).toMatchObject({ w: 800, h: 400 })
  })
  it('property: output fits maxDim (rounding aside), is >= 1px, and is untouched when already small', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 6000 }), fc.integer({ min: 1, max: 6000 }), fc.integer({ min: 16, max: 2000 }), (w, h, m) => {
        const r = fitWithin(w, h, m)
        expect(r.w).toBeGreaterThanOrEqual(1)
        expect(r.h).toBeGreaterThanOrEqual(1)
        expect(Math.max(r.w, r.h)).toBeLessThanOrEqual(Math.max(m, 1))
        if (Math.max(w, h) <= m) expect([r.w, r.h]).toEqual([w, h])
      }),
    )
  })
})

describe('rgbaToGray / downsampleGray', () => {
  it('converts white to ~255 and black to 0', () => {
    const g = rgbaToGray(make(2, 1, (x) => (x ? 255 : 0)))
    expect(g[0]).toBe(0)
    expect(g[1]).toBeCloseTo(255, 3)
  })
  it('box downsample preserves the mean', () => {
    const img = make(256, 128, (x, y) => (x * 7 + y * 3) % 256)
    const g = rgbaToGray(img)
    const d = downsampleGray(g, 256, 128, 64)
    expect([d.width, d.height]).toEqual([64, 32])
    const mean = (a: Float32Array) => a.reduce((s, v) => s + v, 0) / a.length
    expect(mean(d.data)).toBeCloseTo(mean(g), 0)
  })
})

describe('target quality assessment', () => {
  const rand = rng(42)
  const flat = make(640, 640, () => 128)
  const gradient = make(640, 640, (x) => (x / 640) * 255)
  const dark = make(640, 640, (x, y) => (((x >> 3) + (y >> 3)) % 2 === 0 ? 10 : 30))
  const noisy = make(640, 640, () => rand() * 255)
  // blocky "artwork": 16px checker with jittered tone, textured across the whole image
  const checker = make(640, 640, (x, y) => (((x >> 4) + (y >> 4)) % 2 === 0 ? 40 : 215) + (rand() - 0.5) * 20)
  const small = make(120, 120, (x, y) => (((x >> 3) + (y >> 3)) % 2 === 0 ? 40 : 215))
  const cornerOnly = make(640, 640, (x, y) => (x < 200 && y < 200 ? (((x >> 3) + (y >> 3)) % 2 === 0 ? 30 : 220) : 128))

  it('flat image is poor with low-contrast + low-texture warnings', () => {
    const r = assessQuality(computeImageStats(flat))
    expect(r.level).toBe('poor')
    expect(r.warnings.map((w) => w.code)).toEqual(expect.arrayContaining(['low-contrast', 'low-texture']))
  })
  it('smooth gradient is poor (no edges)', () => {
    expect(assessQuality(computeImageStats(gradient)).level).toBe('poor')
  })
  it('textured image outscores flat and gradient', () => {
    const t = scoreImageStats(computeImageStats(checker))
    expect(t).toBeGreaterThan(scoreImageStats(computeImageStats(flat)))
    expect(t).toBeGreaterThan(scoreImageStats(computeImageStats(gradient)))
    expect(assessQuality(computeImageStats(checker)).level).not.toBe('poor')
  })
  it('noise is not penalised as flat', () => {
    expect(computeImageStats(noisy).edgeDensity).toBeGreaterThan(0.5)
  })
  it('detail concentrated in one corner is flagged, and never labelled good', () => {
    const r = assessQuality(computeImageStats(cornerOnly))
    expect(r.stats.coverage).toBeLessThan(0.5)
    expect(r.warnings.some((w) => w.code === 'uneven-texture' || w.code === 'low-texture')).toBe(true)
    expect(r.level).not.toBe('good')
  })
  it('flags small and very dark photos', () => {
    expect(assessQuality(computeImageStats(small)).warnings.map((w) => w.code)).toContain('too-small')
    expect(assessQuality(computeImageStats(dark)).warnings.map((w) => w.code)).toContain('too-dark')
  })
  it('few compiled features add a warning and drag the score down', () => {
    const stats = computeImageStats(checker)
    const rich = assessQuality(stats, 1200)
    const poor = assessQuality(stats, 20)
    expect(poor.score).toBeLessThan(rich.score)
    expect(poor.warnings.map((w) => w.code)).toContain('few-features')
    expect(rich.warnings.map((w) => w.code)).not.toContain('few-features')
  })
  it('extra (cutout) warnings are kept first', () => {
    const r = assessQuality(computeImageStats(checker), 1500, [{ code: 'cutout-only', message: 'm', tip: 't' }])
    expect(r.warnings[0].code).toBe('cutout-only')
  })
  it('property: score stays in [0,1] for arbitrary images; level is monotone in score', () => {
    fc.assert(
      fc.property(fc.integer({ min: 8, max: 96 }), fc.integer({ min: 8, max: 96 }), fc.integer({ min: 0, max: 1e6 }), (w, h, seed) => {
        const r = rng(seed)
        const s = scoreImageStats(computeImageStats(make(w, h, () => r() * 255)))
        expect(s).toBeGreaterThanOrEqual(0)
        expect(s).toBeLessThanOrEqual(1)
      }),
    )
    const order = ['poor', 'fair', 'good']
    for (let a = 0; a < 1; a += 0.05) expect(order.indexOf(levelForScore(a + 0.05))).toBeGreaterThanOrEqual(order.indexOf(levelForScore(a)))
  })
})
