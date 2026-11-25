import { describe, expect, it } from 'vitest'
import { deltaE, hexToRgb, rgbToLab } from './color'
import { dominantColors } from './colors'
import { makeBandsImage, solidImage } from './synthetic'

const lab = (hex: string) => {
  const [r, g, b] = hexToRgb(hex)
  return rgbToLab(r, g, b, [0, 0, 0]) as number[]
}
const near = (hex: string, rgb: [number, number, number], tol = 6) => {
  const a = lab(hex)
  const b = rgbToLab(rgb[0], rgb[1], rgb[2], [0, 0, 0]) as number[]
  return deltaE(a[0], a[1], a[2], b[0], b[1], b[2]) < tol
}

describe('dominant colours (Lab k-means)', () => {
  const RED: [number, number, number] = [200, 30, 40]
  const GREEN: [number, number, number] = [40, 170, 70]
  const BLUE: [number, number, number] = [30, 60, 200]

  it('recovers a synthetic 3-colour image, ordered by coverage', () => {
    const img = makeBandsImage(200, 100, [
      { rgb: RED, share: 0.5 },
      { rgb: GREEN, share: 0.3 },
      { rgb: BLUE, share: 0.2 },
    ])
    const { colors } = dominantColors(img, null)
    expect(colors).toHaveLength(3)
    expect(near(colors[0].hex, RED)).toBe(true)
    expect(near(colors[1].hex, GREEN)).toBe(true)
    expect(near(colors[2].hex, BLUE)).toBe(true)
    expect(colors[0].coverage).toBeGreaterThan(colors[1].coverage)
    expect(colors[1].coverage).toBeGreaterThan(colors[2].coverage)
    expect(colors[0].coverage).toBeCloseTo(0.5, 1)
    expect(colors.reduce((s, c) => s + c.coverage, 0)).toBeCloseTo(1, 5)
  })

  it('only looks at masked pixels', () => {
    const img = makeBandsImage(200, 100, [
      { rgb: RED, share: 0.5 },
      { rgb: BLUE, share: 0.5 },
    ])
    const alpha = new Uint8Array(200 * 100)
    for (let y = 0; y < 100; y++) for (let x = 0; x < 100; x++) alpha[y * 200 + x] = 255 // left half only (red)
    const { colors } = dominantColors(img, alpha)
    expect(colors).toHaveLength(1)
    expect(near(colors[0].hex, RED)).toBe(true)
  })

  it('is deterministic', () => {
    const img = makeBandsImage(160, 80, [
      { rgb: RED, share: 0.4 },
      { rgb: GREEN, share: 0.35 },
      { rgb: BLUE, share: 0.25 },
    ])
    expect(dominantColors(img, null)).toEqual(dominantColors(img, null))
  })

  it('returns at most maxColors valid hex strings', () => {
    const img = makeBandsImage(
      240,
      40,
      [
        [200, 30, 40],
        [40, 170, 70],
        [30, 60, 200],
        [240, 220, 40],
        [150, 60, 180],
        [30, 200, 210],
        [250, 250, 250],
      ].map((rgb) => ({ rgb: rgb as [number, number, number], share: 1 / 7 })),
    )
    const { colors } = dominantColors(img, null, { maxColors: 5 })
    expect(colors.length).toBeLessThanOrEqual(5)
    for (const c of colors) expect(c.hex).toMatch(/^#[0-9A-F]{6}$/)
  })

  it('accent prefers the vivid colour over a bigger grey one', () => {
    const img = makeBandsImage(200, 100, [
      { rgb: [120, 120, 120], share: 0.7 },
      { rgb: [230, 40, 120], share: 0.3 },
    ])
    const { accent, colors } = dominantColors(img, null)
    expect(colors[0].rgb[0]).toBeCloseTo(colors[0].rgb[1], -1) // grey is dominant
    expect(Math.hypot(...(rgbToLab(...hexToRgb(accent.hex), [0, 0, 0]) as number[]).slice(1) as [number, number])).toBeGreaterThan(40)
  })

  it('accent of a black product is lifted so it stays visible on the Void background', () => {
    const { accent } = dominantColors(solidImage(40, 40, [8, 8, 10]), null)
    expect(accent.lab[0]).toBeGreaterThanOrEqual(50)
  })
})
