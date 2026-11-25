import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { assessFrame, exposureFactor, laplacianVariance, selectSharpest, sharpnessScore, toGrayscale } from './quality'
import { boxBlurImage, makeBottleScene, mulberry32, solidImage } from './synthetic'
import type { PixelImage } from './types'

function noiseImage(w: number, h: number, seed: number, mean = 128, amp = 90): PixelImage {
  const rnd = mulberry32(seed)
  const img = solidImage(w, h, [0, 0, 0])
  for (let i = 0; i < w * h; i++) {
    const v = Math.max(0, Math.min(255, mean + (rnd() - 0.5) * 2 * amp))
    img.data[i * 4] = v
    img.data[i * 4 + 1] = v
    img.data[i * 4 + 2] = v
  }
  return img
}

describe('sharpness (variance of Laplacian)', () => {
  it('ranks a blurred image below the sharp original', () => {
    const sharp = makeBottleScene(320, 420).image
    const soft = boxBlurImage(sharp, 3)
    expect(sharpnessScore(soft)).toBeLessThan(sharpnessScore(sharp))
  })

  it('is exactly 0 for a flat image', () => {
    expect(laplacianVariance(toGrayscale(solidImage(40, 40, [90, 90, 90])))).toBe(0)
  })

  it('property: blurring never increases sharpness of textured images', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 10_000 }), fc.integer({ min: 24, max: 64 }), (seed, size) => {
        const img = noiseImage(size, size, seed)
        const blurred = boxBlurImage(img, 1)
        expect(laplacianVariance(toGrayscale(blurred))).toBeLessThan(laplacianVariance(toGrayscale(img)))
      }),
      { numRuns: 40 },
    )
  })

  it('selectSharpest picks the sharp frame out of a burst of blurred ones', () => {
    const sharp = makeBottleScene(320, 420).image
    const frames = [boxBlurImage(sharp, 4), boxBlurImage(sharp, 2), sharp, boxBlurImage(sharp, 1), boxBlurImage(sharp, 3)]
    expect(selectSharpest(frames.map((f) => assessFrame(f)))).toBe(2)
  })

  it('throws on an empty burst', () => {
    expect(() => selectSharpest([])).toThrow()
  })
})

describe('exposure', () => {
  it('flags dark and bright frames and penalises them in ranking', () => {
    const dark = noiseImage(80, 80, 3, 18, 14)
    const bright = noiseImage(80, 80, 4, 245, 10)
    const ok = noiseImage(80, 80, 5, 128, 60)
    expect(assessFrame(dark).issues).toContain('too_dark')
    expect(assessFrame(bright).issues).toContain('too_bright')
    expect(assessFrame(ok).issues).not.toContain('too_dark')
    expect(assessFrame(dark).exposureFactor).toBeLessThan(assessFrame(ok).exposureFactor)
  })

  it('a well-exposed frame beats a slightly sharper but badly exposed one', () => {
    const good = assessFrame(noiseImage(80, 80, 6, 128, 60))
    const blownOut = { ...assessFrame(noiseImage(80, 80, 7, 250, 20)) }
    // make the blown-out frame nominally sharper than the good one
    blownOut.sharpness = good.sharpness * 1.2
    blownOut.score = blownOut.sharpness * blownOut.exposureFactor
    expect(selectSharpest([blownOut, good])).toBe(1)
  })

  it('property: exposureFactor stays in [0.2, 1]', () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 255, noNaN: true }), fc.double({ min: 0, max: 1, noNaN: true }), fc.double({ min: 0, max: 1, noNaN: true }), (mean, dark, bright) => {
        const f = exposureFactor({ mean, stdDev: 30, darkFraction: dark, brightFraction: bright })
        expect(f).toBeGreaterThanOrEqual(0.2)
        expect(f).toBeLessThanOrEqual(1)
      }),
    )
  })
})
