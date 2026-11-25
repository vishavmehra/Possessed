import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { FaceAnchor } from '@shared/schemas'
import { averageOpaqueColor, computeFaceAnchor, dominantColors } from './analysis'
import { pointInPolygon, type Pt } from './geometry'

const GW = 48
const GH = 64
const top: Pt[] = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 0.4 }, { x: 0, y: 0.4 }]
const bottom: Pt[] = [{ x: 0, y: 0.4 }, { x: 1, y: 0.4 }, { x: 1, y: 1 }, { x: 0, y: 1 }]

/** alpha mask of an axis-aligned union of rectangles (cell coordinates) */
function mask(rects: Array<[number, number, number, number]>) {
  const a = new Uint8Array(GW * GH)
  for (const [x0, y0, x1, y1] of rects) for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) a[y * GW + x] = 255
  return a
}

describe('computeFaceAnchor', () => {
  it('returns a valid FaceAnchor whose centre is inside the mask and inside its part', () => {
    const rect = fc.record({
      x0: fc.integer({ min: 0, max: GW - 8 }),
      y0: fc.integer({ min: 0, max: GH - 8 }),
      w: fc.integer({ min: 4, max: GW }),
      h: fc.integer({ min: 4, max: GH }),
    })
    fc.assert(
      fc.property(fc.array(rect, { minLength: 1, maxLength: 4 }), fc.boolean(), (rects, withParts) => {
        const a = mask(rects.map((r) => [r.x0, r.y0, Math.min(GW, r.x0 + r.w), Math.min(GH, r.y0 + r.h)]))
        const parts = withParts ? [top, bottom] : undefined
        const res = computeFaceAnchor({ alpha: a, w: GW, h: GH, parts })
        const { part, ...anchor } = res
        expect(FaceAnchor.safeParse(anchor).success).toBe(true)
        const hasOpaque = a.some((v) => v > 0)
        if (!hasOpaque) return
        const ci = Math.floor(res.x * GW)
        const cj = Math.floor(res.y * GH)
        // the anchor cell is on the creature…
        if (res.confidence! > 0.1) expect(a[cj * GW + ci]).toBeGreaterThan(0)
        // …and in the part it claims
        if (parts && res.confidence! > 0.1) expect(pointInPolygon({ x: res.x, y: res.y }, parts[part])).toBe(true)
      }),
      { numRuns: 200 },
    )
  })

  it('puts the face in the larger part, but prefers the first part when sizes are comparable', () => {
    // small top (rows 0..24 => 40% of 64 = 25), big bottom
    const topSmall = mask([[20, 2, 28, 24]]) // narrow neck on top
    const bigBottom = mask([[2, 26, 46, 62]])
    const a = new Uint8Array(GW * GH)
    for (let i = 0; i < a.length; i++) a[i] = Math.max(topSmall[i], bigBottom[i])
    const res = computeFaceAnchor({ alpha: a, w: GW, h: GH, parts: [top, bottom] })
    expect(res.part).toBe(1)
    expect(res.y).toBeGreaterThan(0.4)

    const similar = mask([[8, 2, 40, 24], [8, 26, 40, 50]])
    expect(computeFaceAnchor({ alpha: similar, w: GW, h: GH, parts: [top, bottom] }).part).toBe(0)
  })

  it('face never straddles the seam: the circle fits wholly inside one part', () => {
    const solid = mask([[0, 0, GW, GH]])
    const res = computeFaceAnchor({ alpha: solid, w: GW, h: GH, parts: [top, bottom] })
    const half = (res.width ?? res.scale) / 2
    const halfV = half * (GW / GH)
    const [lo, hi] = res.part === 0 ? [0, 0.4] : [0.4, 1]
    expect(res.y - halfV * 0.8).toBeGreaterThanOrEqual(lo - 0.05)
    expect(res.y + halfV * 0.8).toBeLessThanOrEqual(hi + 0.05)
  })

  it('empty mask falls back to a safe low-confidence anchor', () => {
    const res = computeFaceAnchor({ alpha: new Uint8Array(GW * GH), w: GW, h: GH })
    expect(FaceAnchor.safeParse({ ...res }).success).toBe(true)
    expect(res.confidence).toBeLessThanOrEqual(0.1)
  })
})

describe('colours', () => {
  const px = (r: number, g: number, b: number, a = 255) => [r, g, b, a]
  it('dominant colours are distinct hex values ordered by area; transparent pixels are ignored', () => {
    const data = [...Array(60).fill(px(220, 20, 30)).flat(), ...Array(30).fill(px(20, 40, 220)).flat(), ...Array(500).fill(px(0, 255, 0, 0)).flat()]
    const cols = dominantColors(data, 4)
    expect(cols).toHaveLength(2)
    expect(cols[0]).toMatch(/^#[0-9a-f]{6}$/)
    expect(cols[0]).toBe('#dc141e')
    expect(new Set(cols).size).toBe(cols.length)
  })

  it('always returns 1..6 valid hex colours', () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 0, max: 255 }), { minLength: 0, maxLength: 400 }), fc.integer({ min: 1, max: 9 }), (raw, n) => {
        const cols = dominantColors(raw.slice(0, raw.length - (raw.length % 4)), n)
        expect(cols.length).toBeGreaterThanOrEqual(1)
        expect(cols.length).toBeLessThanOrEqual(6)
        for (const c of cols) expect(c).toMatch(/^#[0-9a-f]{6}$/)
      }),
    )
  })

  it('average ignores transparent pixels', () => {
    expect(averageOpaqueColor([255, 0, 0, 255, 0, 0, 255, 0])).toEqual({ r: 255, g: 0, b: 0 })
    expect(averageOpaqueColor([1, 2, 3, 0])).toBeNull()
  })
})
