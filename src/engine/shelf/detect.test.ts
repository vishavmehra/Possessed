import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { processMask, type ProcessInput } from '@/engine/vision/process'
import { VisionError } from '@/engine/vision/types'
import { FaceAnchor, NormPoint } from '@shared/schemas'
import { createFakeShelfSegmenter, makeShelfScene, type ShelfRect, type ShelfScene } from './fakes'
import { detectShelfProducts, type ShelfProgress } from './detect'
import { gridSeeds } from './seeds'
import { SCORE_DEFAULTS } from './score'
import { SHELF_MAX_PRODUCTS, type ShelfProduct } from './types'

const W = 120
const H = 80

/** k non-overlapping products, one per column, never touching the image edge. */
const sceneArb = fc.integer({ min: 1, max: 6 }).chain((k) => {
  const cw = Math.floor(W / k)
  const col = fc.record({
    l: fc.integer({ min: 1, max: Math.max(1, Math.floor(cw * 0.25)) }),
    r: fc.integer({ min: 1, max: Math.max(1, Math.floor(cw * 0.25)) }),
    top: fc.integer({ min: 4, max: 30 }),
    bottom: fc.integer({ min: 50, max: 76 }),
  })
  return fc.array(col, { minLength: k, maxLength: k }).map((cols) =>
    cols.map((c, i): ShelfRect => ({ x: i * cw + c.l, y: c.top, w: cw - c.l - c.r, h: c.bottom - c.top })),
  )
})

const inside = (r: ShelfRect, x: number, y: number) => x * W >= r.x && x * W < r.x + r.w && y * H >= r.y && y * H < r.y + r.h
const sameBox = (p: ShelfProduct, r: ShelfRect) => p.box.x === r.x && p.box.y === r.y && p.box.w === r.w && p.box.h === r.h

/** Products a correct detector must find: hit by at least one usable seed and of a plausible size. */
function reachable(rects: ShelfRect[], seedOk: (x: number, y: number) => boolean = () => true): number[] {
  const seeds = gridSeeds().filter((s) => seedOk(s.x, s.y))
  return rects
    .map((r, i) => ({ r, i }))
    .filter(({ r }) => {
      const f = (r.w * r.h) / (W * H)
      return f >= SCORE_DEFAULTS.minFraction && f <= SCORE_DEFAULTS.maxFractionGrid && seeds.some((s) => inside(r, s.x, s.y))
    })
    .map(({ i }) => i)
}

function checkReady(products: ShelfProduct[], scene: ShelfScene, allowed: number[]) {
  const used = new Set<number>()
  for (const p of products) {
    const i = scene.products.findIndex((r) => sameBox(p, r))
    expect(allowed).toContain(i)
    expect(used.has(i)).toBe(false)
    used.add(i)
    if (p.status !== 'ready') continue
    expect(FaceAnchor.safeParse(p.faceAnchor).success).toBe(true)
    expect(NormPoint.array().min(3).safeParse(p.polygon).success).toBe(true)
    expect(p.cutoutMask.width).toBe(p.cutout.width)
    expect(p.review).toBe('pending')
  }
  expect(products.map((p) => p.slot)).toEqual(products.map((_, i) => i))
  const cx = products.map((p) => p.box.x + p.box.w / 2)
  for (let i = 1; i < cx.length; i++) expect(cx[i]).toBeGreaterThan(cx[i - 1])
}

describe('detectShelfProducts: tap mode', () => {
  const scene = makeShelfScene(W, H, [
    { x: 6, y: 10, w: 22, h: 60 },
    { x: 36, y: 10, w: 22, h: 60 },
    { x: 66, y: 10, w: 22, h: 60 },
  ])

  it('prepares one product per tapped product and explains the rejected taps', async () => {
    const det = await detectShelfProducts(
      scene.image,
      {
        mode: {
          kind: 'taps',
          taps: [
            { x: 0.62, y: 0.5 }, // product 3
            { x: 0.15, y: 0.3 }, // product 1
            { x: 0.151, y: 0.3 }, // double tap: dropped before segmentation
            { x: 0.97, y: 0.5 }, // the wall
          ],
        },
      },
      { segmenter: createFakeShelfSegmenter(scene) },
    )
    expect(det.seeds.map((s) => s.id)).toEqual(['t0', 't1', 't3'])
    expect(det.segmentCalls).toBe(3)
    expect(det.products.map((p) => [p.id, p.slot, p.status])).toEqual([
      ['t1', 0, 'ready'],
      ['t0', 1, 'ready'],
    ])
    expect(det.rejected).toEqual([expect.objectContaining({ seed: expect.objectContaining({ id: 't3' }), reason: 'background' })])
    checkReady(det.products, scene, [0, 2])
  })

  it('two taps on the same product give one product', async () => {
    const det = await detectShelfProducts(
      scene.image,
      { mode: { kind: 'taps', taps: [{ x: 0.15, y: 0.2 }, { x: 0.15, y: 0.8 }] } },
      { segmenter: createFakeShelfSegmenter(scene) },
    )
    expect(det.products).toHaveLength(1)
    expect(det.suppressed).toHaveLength(1)
  })

  it('no taps: nothing to do, no segmenter calls', async () => {
    const seg = createFakeShelfSegmenter(scene)
    const det = await detectShelfProducts(scene.image, { mode: { kind: 'taps', taps: [] } }, { segmenter: seg })
    expect(det.products).toEqual([])
    expect(seg.calls).toBe(0)
  })
})

describe('detectShelfProducts: auto mode', () => {
  it('finds up to four of six products, best scores first, and reports the rest as over the cap', async () => {
    const rects = Array.from({ length: 6 }, (_, i) => ({ x: i * 20 + 2, y: 8, w: 16, h: 64 }))
    const scene = makeShelfScene(W, H, rects)
    const det = await detectShelfProducts(scene.image, { mode: { kind: 'auto' } }, { segmenter: createFakeShelfSegmenter(scene) })
    expect(det.products).toHaveLength(SHELF_MAX_PRODUCTS)
    expect(det.products.every((p) => p.status === 'ready')).toBe(true)
    expect(det.overCap).toHaveLength(2)
    expect(det.segmentCalls).toBe(24)
  })

  it('reports progress with real counts and does not modify the photo', async () => {
    const scene = makeShelfScene(W, H, [{ x: 10, y: 10, w: 30, h: 60 }])
    const before = scene.image.data.slice()
    const events: ShelfProgress[] = []
    await detectShelfProducts(scene.image, { mode: { kind: 'auto' }, onProgress: (p) => events.push(p) }, { segmenter: createFakeShelfSegmenter(scene) })
    expect(scene.image.data).toEqual(before)
    const scan = events.filter((e) => e.phase === 'scan')
    expect(scan.map((e) => e.done)).toEqual(Array.from({ length: 25 }, (_, i) => i))
    expect(events.filter((e) => e.phase === 'prepare').map((e) => `${e.done}/${e.total}`)).toEqual(['0/1', '1/1'])
  })

  it('property: one distinct, ready product per reachable product, at most four, in shelf order', async () => {
    await fc.assert(
      fc.asyncProperty(sceneArb, async (rects) => {
        const scene = makeShelfScene(W, H, rects)
        const det = await detectShelfProducts(scene.image, { mode: { kind: 'auto' } }, { segmenter: createFakeShelfSegmenter(scene) })
        const want = reachable(rects)
        expect(det.products).toHaveLength(Math.min(SHELF_MAX_PRODUCTS, want.length))
        expect(det.products.every((p) => p.status === 'ready')).toBe(true)
        checkReady(det.products, scene, want)
      }),
      { numRuns: 40 },
    )
  })

  it('property: segmenter failures on some seeds never break the products found by the others', async () => {
    const seeds = gridSeeds()
    await fc.assert(
      fc.asyncProperty(sceneArb, fc.subarray(seeds.map((s) => s.id)), async (rects, failIds) => {
        const scene = makeShelfScene(W, H, rects)
        const failing = new Set(failIds)
        const isFailing = (x: number, y: number) => seeds.some((s) => failing.has(s.id) && s.x === x && s.y === y)
        const det = await detectShelfProducts(scene.image, { mode: { kind: 'auto' } }, { segmenter: createFakeShelfSegmenter(scene, { failAt: isFailing }) })
        const want = reachable(rects, (x, y) => !isFailing(x, y))
        expect(det.products).toHaveLength(Math.min(SHELF_MAX_PRODUCTS, want.length))
        checkReady(det.products, scene, want)
        expect(det.rejected.filter((r) => r.reason === 'segment-failed').map((r) => r.seed.id).sort()).toEqual([...failing].sort())
      }),
      { numRuns: 30 },
    )
  })

  it('property: a product whose preparation throws becomes a failed entry; the others stay ready', async () => {
    await fc.assert(
      fc.asyncProperty(sceneArb, fc.integer({ min: 0, max: 63 }), async (rects, failBits) => {
        const scene = makeShelfScene(W, H, rects)
        const failsFor = (i: number) => ((failBits >> i) & 1) === 1
        const truthIndex = (input: ProcessInput) => scene.truth.findIndex((t) => t.data.every((v, k) => v === input.rawMask.data[k]))
        const process = (input: ProcessInput) => {
          if (failsFor(truthIndex(input))) throw new Error('injected worker crash')
          return processMask(input)
        }
        const clean = await detectShelfProducts(scene.image, { mode: { kind: 'auto' } }, { segmenter: createFakeShelfSegmenter(scene) })
        const det = await detectShelfProducts(scene.image, { mode: { kind: 'auto' } }, { segmenter: createFakeShelfSegmenter(scene), process })
        expect(det.products.map((p) => p.id)).toEqual(clean.products.map((p) => p.id))
        for (const p of det.products) {
          const i = scene.products.findIndex((r) => sameBox(p, r))
          if (failsFor(i)) {
            expect(p.status).toBe('failed')
            if (p.status === 'failed') expect(p.failure.code).toBe('process-failed')
          } else expect(p.status).toBe('ready')
        }
      }),
      { numRuns: 25 },
    )
  })
})

describe('detectShelfProducts: failure paths', () => {
  const scene = makeShelfScene(W, H, [{ x: 10, y: 10, w: 30, h: 60 }])

  it('rejects a segmenter mask of the wrong size for that seed only', async () => {
    const good = createFakeShelfSegmenter(scene)
    let n = 0
    const seg = {
      backend: good.backend,
      async segment(...args: Parameters<typeof good.segment>) {
        const r = await good.segment(...args)
        return n++ === 0 ? { ...r, mask: { data: new Uint8Array(4), width: 2, height: 2 } } : r
      },
    }
    const det = await detectShelfProducts(scene.image, { mode: { kind: 'taps', taps: [{ x: 0.2, y: 0.5 }, { x: 0.2, y: 0.3 }] } }, { segmenter: seg })
    expect(det.rejected[0]).toMatchObject({ reason: 'segment-failed' })
    expect(det.products).toHaveLength(1)
    expect(det.products[0].status).toBe('ready')
  })

  it('an aborted seance rejects with VisionError("aborted")', async () => {
    const ac = new AbortController()
    ac.abort()
    await expect(detectShelfProducts(scene.image, { mode: { kind: 'auto' }, signal: ac.signal }, { segmenter: createFakeShelfSegmenter(scene) })).rejects.toMatchObject({
      code: 'aborted',
    })
  })

  it('a malformed image is refused up front', async () => {
    await expect(
      detectShelfProducts({ data: new Uint8ClampedArray(3), width: 2, height: 2 }, { mode: { kind: 'auto' } }, { segmenter: createFakeShelfSegmenter(scene) }),
    ).rejects.toBeInstanceOf(VisionError)
  })
})
