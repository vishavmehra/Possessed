import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import {
  cleanupMask,
  closeMask,
  dilate,
  erode,
  extractCutout,
  featherAlpha,
  fillHoles,
  keepSignificantComponents,
  labelComponents,
  largestComponent,
  maskArea,
  maskBBox,
  openMask,
  removalMask,
  resampleFloatToMask,
  resampleMask,
  validateMask,
} from './mask'
import { iou, makeBottleScene, maskFromBlobs, type Blob2D } from './synthetic'
import { createMask } from './types'
import type { BinaryMask } from './types'

const rect = (w: number, h: number, x: number, y: number, rw: number, rh: number) =>
  maskFromBlobs(w, h, [{ kind: 'rect', x, y, w: rw, h: rh }])

const blobArb = fc.oneof(
  fc.record({
    kind: fc.constant('ellipse' as const),
    cx: fc.integer({ min: 10, max: 54 }),
    cy: fc.integer({ min: 10, max: 54 }),
    rx: fc.integer({ min: 3, max: 20 }),
    ry: fc.integer({ min: 3, max: 20 }),
  }),
  fc.record({
    kind: fc.constant('rect' as const),
    x: fc.integer({ min: 2, max: 50 }),
    y: fc.integer({ min: 2, max: 50 }),
    w: fc.integer({ min: 3, max: 30 }),
    h: fc.integer({ min: 3, max: 30 }),
  }),
) as fc.Arbitrary<Blob2D>

const subset = (a: BinaryMask, b: BinaryMask) => a.data.every((v, i) => !v || b.data[i])

describe('connected components', () => {
  it('largestComponent keeps the larger blob and drops the smaller one', () => {
    const big = { kind: 'rect', x: 5, y: 5, w: 20, h: 20 } as const // 400 px
    const small = { kind: 'rect', x: 40, y: 40, w: 8, h: 8 } as const // 64 px
    const m = maskFromBlobs(60, 60, [big, small])
    const out = largestComponent(m)
    expect(maskArea(out)).toBe(400)
    expect(out.data[10 * 60 + 10]).toBe(255)
    expect(out.data[44 * 60 + 44]).toBe(0)
  })

  it('largestComponent of an empty mask is empty', () => {
    expect(maskArea(largestComponent(createMask(10, 10)))).toBe(0)
  })

  it('keepSignificantComponents keeps a detached part that is big enough, or the one under a tap', () => {
    const m = maskFromBlobs(80, 40, [
      { kind: 'rect', x: 2, y: 2, w: 30, h: 30 }, // 900
      { kind: 'rect', x: 50, y: 5, w: 15, h: 15 }, // 225 = 25% of largest
      { kind: 'rect', x: 70, y: 30, w: 4, h: 4 }, // 16 = noise
    ])
    const out = keepSignificantComponents(m, { minRel: 0.15 })
    expect(labelComponents(out).count).toBe(2)
    const forced = keepSignificantComponents(m, { minRel: 0.15, mustInclude: [{ x: 71, y: 31 }] })
    expect(labelComponents(forced).count).toBe(3)
  })

  it('property: largestComponent is a single component and a subset of the input', () => {
    fc.assert(
      fc.property(fc.array(blobArb, { minLength: 1, maxLength: 5 }), (blobs) => {
        const m = maskFromBlobs(64, 64, blobs)
        const out = largestComponent(m)
        expect(labelComponents(out).count).toBeLessThanOrEqual(1)
        expect(subset(out, m)).toBe(true)
        if (maskArea(m) > 0) expect(maskArea(out)).toBeGreaterThan(0)
      }),
      { numRuns: 60 },
    )
  })
})

describe('holes', () => {
  it('fills a small enclosed hole but keeps a large one (a handle)', () => {
    const m = rect(60, 60, 5, 5, 50, 50)
    // small 3x3 hole
    for (let y = 10; y < 13; y++) for (let x = 10; x < 13; x++) m.data[y * 60 + x] = 0
    // large 20x20 hole
    for (let y = 25; y < 45; y++) for (let x = 25; x < 45; x++) m.data[y * 60 + x] = 0
    const out = fillHoles(m, 0.02)
    expect(out.data[11 * 60 + 11]).toBe(255)
    expect(out.data[30 * 60 + 30]).toBe(0)
  })

  it('never fills background that touches the border', () => {
    const m = rect(30, 30, 5, 5, 20, 20)
    expect(maskArea(fillHoles(m, 1))).toBe(400)
  })
})

describe('morphology', () => {
  it('erode shrinks and dilate grows a rectangle by r on each side', () => {
    const m = rect(40, 40, 10, 10, 20, 20)
    expect(maskArea(erode(m, 2))).toBe(16 * 16)
    expect(maskArea(dilate(m, 2))).toBe(24 * 24)
  })

  it('erosion does not eat objects that touch the image border', () => {
    const m = rect(20, 20, 0, 0, 20, 20)
    expect(maskArea(erode(m, 2))).toBe(400)
  })

  it('property: open <= mask <= close, erode <= mask <= dilate', () => {
    fc.assert(
      fc.property(fc.array(blobArb, { minLength: 1, maxLength: 4 }), fc.integer({ min: 1, max: 3 }), (blobs, r) => {
        const m = maskFromBlobs(64, 64, blobs)
        expect(subset(openMask(m, r), m)).toBe(true)
        expect(subset(m, closeMask(m, r))).toBe(true)
        expect(subset(erode(m, r), m)).toBe(true)
        expect(subset(m, dilate(m, r))).toBe(true)
      }),
      { numRuns: 50 },
    )
  })
})

describe('resampling + feather', () => {
  it('resampleFloatToMask thresholds and keeps dimensions', () => {
    const f = new Float32Array(16)
    for (let y = 1; y < 3; y++) for (let x = 1; x < 3; x++) f[y * 4 + x] = 1
    const m = resampleFloatToMask(f, 4, 4, 16, 16, 0.5)
    expect(m.width).toBe(16)
    expect(m.height).toBe(16)
    expect(m.data[8 * 16 + 8]).toBe(255)
    expect(m.data[0]).toBe(0)
  })

  it('resampleMask round-trips a big blob within a small IoU loss', () => {
    const m = maskFromBlobs(100, 100, [{ kind: 'ellipse', cx: 50, cy: 50, rx: 30, ry: 38 }])
    const back = resampleMask(resampleMask(m, 50, 50), 100, 100)
    expect(iou(m, back)).toBeGreaterThan(0.9)
  })

  it('featherAlpha is 255 deep inside, 0 far outside and in between on the rim', () => {
    const m = rect(40, 40, 10, 10, 20, 20)
    const a = featherAlpha(m, 2)
    expect(a[20 * 40 + 20]).toBe(255)
    expect(a[2 * 40 + 2]).toBe(0)
    const rim = a[20 * 40 + 10]
    expect(rim).toBeGreaterThan(0)
    expect(rim).toBeLessThan(255)
  })
})

describe('cutout + validation', () => {
  it('cutout is padded, aligned with its mask, and transparent outside the product', () => {
    const scene = makeBottleScene(240, 320)
    const cut = extractCutout(scene.image, scene.truth)
    const bb = maskBBox(scene.truth)!
    expect(cut.image.width).toBe(bb.w + cut.padding * 2)
    expect(cut.image.height).toBe(bb.h + cut.padding * 2)
    expect(cut.mask.width).toBe(cut.image.width)
    expect(cut.mask.height).toBe(cut.image.height)
    // corner is padding -> fully transparent
    expect(cut.image.data[3]).toBe(0)
    // alpha is 0 wherever the aligned mask is 0 and far from the rim
    const cx = Math.floor(cut.image.width / 2)
    const cy = Math.floor(cut.image.height * 0.6)
    expect(cut.image.data[(cy * cut.image.width + cx) * 4 + 3]).toBe(255)
    expect(cut.mask.data[cy * cut.mask.width + cx]).toBe(255)
  })

  it('validateMask rejects empty, tiny and whole-image masks and accepts a normal one', () => {
    expect(validateMask(createMask(50, 50)).problem).toBe('empty')
    expect(validateMask(rect(100, 100, 10, 10, 3, 3)).problem).toBe('too-small')
    expect(validateMask(rect(100, 100, 0, 0, 100, 100)).problem).toBe('covers-image')
    expect(validateMask(rect(100, 100, 20, 20, 50, 50)).ok).toBe(true)
  })

  it('cleanupMask removes specks, fills pin-holes and keeps the main object', () => {
    const m = rect(120, 120, 20, 20, 70, 70)
    m.data[5 * 120 + 5] = 255 // speck
    m.data[50 * 120 + 50] = 0 // pin hole
    const out = cleanupMask(m)
    expect(out.data[5 * 120 + 5]).toBe(0)
    expect(out.data[50 * 120 + 50]).toBe(255)
    expect(iou(out, rect(120, 120, 20, 20, 70, 70))).toBeGreaterThan(0.97)
  })
})

describe('removalMask (remove-tap semantics)', () => {
  const sel = rect(20, 20, 4, 4, 12, 12)
  const patch = () => rect(20, 20, 6, 6, 3, 3)

  it('a remove tap on a separate object subtracts the model mask as-is', () => {
    const table = rect(20, 20, 0, 14, 20, 6) // overlaps only the bottom rows of the selection
    expect(removalMask(sel, table, patch)).toBe(table)
  })

  it('a remove tap that returns (almost) the whole selection scoops the local patch instead of erasing it', () => {
    const whole = rect(20, 20, 3, 3, 14, 14)
    const out = removalMask(sel, whole, patch)
    expect(maskArea(out)).toBe(9)
    expect(maskArea(sel)).toBe(144) // input untouched
  })

  it('an empty selection passes the model mask through', () => {
    const m = rect(20, 20, 1, 1, 4, 4)
    expect(removalMask(createMask(20, 20), m, patch)).toBe(m)
  })
})
