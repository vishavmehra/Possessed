import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { FaceAnchor } from '@shared/schemas'
import { anchorInsideMask, computeFaceAnchor, distanceTransform } from './anchor'
import { extractCutout, maskBBox } from './mask'
import { makeBottleScene, maskFromBlobs, type Blob2D } from './synthetic'
import { createMask } from './types'

const blobArb = fc.oneof(
  fc.record({
    kind: fc.constant('ellipse' as const),
    cx: fc.integer({ min: 20, max: 140 }),
    cy: fc.integer({ min: 20, max: 140 }),
    rx: fc.integer({ min: 2, max: 50 }),
    ry: fc.integer({ min: 2, max: 50 }),
  }),
  fc.record({
    kind: fc.constant('rect' as const),
    x: fc.integer({ min: 2, max: 150 }),
    y: fc.integer({ min: 2, max: 150 }),
    w: fc.integer({ min: 1, max: 70 }),
    h: fc.integer({ min: 1, max: 70 }),
  }),
) as fc.Arbitrary<Blob2D>

describe('distance transform', () => {
  it('matches the exact distance for a rectangle', () => {
    const m = maskFromBlobs(30, 20, [{ kind: 'rect', x: 5, y: 5, w: 20, h: 10 }])
    const dt = distanceTransform(m)
    // pixel (14,9) is 5 columns... nearest background is 5 rows up (y=4) -> distance 5 from row 9? row 5 is first fg row
    expect(dt[9 * 30 + 14]).toBeCloseTo(5, 5)
    expect(dt[5 * 30 + 14]).toBeCloseTo(1, 5)
    expect(dt[0]).toBe(0)
  })
})

describe('face anchor', () => {
  it('returns null for an empty mask', () => {
    expect(computeFaceAnchor(createMask(40, 40))).toBeNull()
  })

  it('property: always inside the mask, schema-valid and deterministic for random blobby masks', () => {
    fc.assert(
      fc.property(fc.array(blobArb, { minLength: 1, maxLength: 5 }), (blobs) => {
        const m = maskFromBlobs(160, 160, blobs)
        if (!maskBBox(m)) return
        const a = computeFaceAnchor(m)
        expect(a).not.toBeNull()
        expect(anchorInsideMask(m, a!)).toBe(true)
        const parsed = FaceAnchor.safeParse({ x: a!.x, y: a!.y, scale: a!.scale, rotation: a!.rotation, width: a!.width, height: a!.height, confidence: a!.confidence })
        expect(parsed.success).toBe(true)
        expect(computeFaceAnchor(m)).toEqual(a)
      }),
      { numRuns: 80 },
    )
  })

  it('stays inside the mask when the work copy is downscaled (large masks)', () => {
    fc.assert(
      fc.property(fc.array(blobArb, { minLength: 1, maxLength: 4 }), (blobs) => {
        // 160 -> 1040 px: forces the 384 px working copy and the snap-back path
        const small = maskFromBlobs(160, 160, blobs)
        if (!maskBBox(small)) return
        const big = createMask(1040, 1040)
        for (let y = 0; y < 1040; y++) for (let x = 0; x < 1040; x++) big.data[y * 1040 + x] = small.data[Math.floor(y / 6.5) * 160 + Math.floor(x / 6.5)]
        const a = computeFaceAnchor(big)
        expect(a).not.toBeNull()
        expect(anchorInsideMask(big, a!)).toBe(true)
      }),
      { numRuns: 12 },
    )
  })

  it('puts the face on the bottle body, in the upper part, centred, sized to the body', () => {
    const scene = makeBottleScene(480, 640)
    const cut = extractCutout(scene.image, scene.truth)
    const a = computeFaceAnchor(cut.mask)!
    expect(anchorInsideMask(cut.mask, a)).toBe(true)
    expect(Math.abs(a.x - 0.5)).toBeLessThan(0.08)
    expect(a.y).toBeGreaterThan(0.25)
    expect(a.y).toBeLessThan(0.7)
    // face = 70% of the body width; body is ~92% of the (padded) cutout width
    expect(a.scale).toBeGreaterThan(0.5)
    expect(a.scale).toBeLessThan(0.7)
  })

  it('is invariant to where the product sits in the frame (normalised coordinates)', () => {
    const a = computeFaceAnchor(cropToBBox(maskFromBlobs(100, 100, [{ kind: 'ellipse', cx: 40, cy: 50, rx: 25, ry: 35 }])))!
    const b = computeFaceAnchor(cropToBBox(maskFromBlobs(140, 140, [{ kind: 'ellipse', cx: 90, cy: 60, rx: 25, ry: 35 }])))!
    expect(a.x).toBeCloseTo(b.x, 1)
    expect(a.y).toBeCloseTo(b.y, 1)
  })
})

function cropToBBox(m: ReturnType<typeof createMask>) {
  const bb = maskBBox(m)!
  const out = createMask(bb.w, bb.h)
  for (let y = 0; y < bb.h; y++) for (let x = 0; x < bb.w; x++) out.data[y * bb.w + x] = m.data[(y + bb.y) * m.width + x + bb.x]
  return out
}
