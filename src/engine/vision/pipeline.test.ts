import { describe, expect, it, vi } from 'vitest'
import { acquireSegmenter, releaseSegmenter, runSummonPipeline, type PipelineDeps, type SummonProgress } from './pipeline'
import { anchorInsideMask } from './anchor'
import { createFloodFillSegmenter, createSegmenter, type Segmenter } from './segment'
import { makeBottleScene } from './synthetic'
import { SUMMON_STAGES, createMask } from './types'

// Fake encoders: node has Blob but no canvas. Bytes are irrelevant; sizes/dimensions are what we assert.
const deps: PipelineDeps = {
  encodePng: async (img) => new Blob([new Uint8Array(img.width + img.height)], { type: 'image/png' }),
  encodeJpeg: async (img) => new Blob([new Uint8Array(img.width * 2)], { type: 'image/jpeg' }),
  blobToBase64: async (b) => Buffer.from(await b.arrayBuffer()).toString('base64'),
}

describe('runSummonPipeline (colour backend, node)', { timeout: 60_000 }, () => {
  const scene = makeBottleScene(360, 480)

  it('produces a complete, consistent result', async () => {
    const progress: SummonProgress[] = []
    const r = await runSummonPipeline(scene.image, scene.tap, { backend: 'floodfill' }, (p) => progress.push(p), deps)

    expect(r.backend).toBe('floodfill')
    expect(r.size.w).toBeGreaterThan(50)
    expect(r.size.h).toBeGreaterThan(r.size.w) // bottle is taller than wide
    expect(r.colors.length).toBeGreaterThanOrEqual(2)
    expect(r.colors.length).toBeLessThanOrEqual(5)
    for (const c of r.colors) expect(c).toMatch(/^#[0-9A-F]{6}$/)
    expect(r.accent).toMatch(/^#[0-9A-F]{6}$/)
    expect(r.areaFraction).toBeGreaterThan(0.05)
    expect(r.areaFraction).toBeLessThan(0.5)
    expect(r.polygon.length).toBeGreaterThanOrEqual(4)

    // anchor is a schema-valid normalised point; recompute the cutout mask size to check it lies in the product
    expect(r.faceAnchor.x).toBeGreaterThan(0)
    expect(r.faceAnchor.x).toBeLessThan(1)
    expect(r.faceAnchor.scale).toBeGreaterThanOrEqual(0.05)
    expect(r.cutoutBox.w).toBe(r.size.w)
    expect(r.cutoutBox.h).toBe(r.size.h)
    const local = createMask(r.size.w, r.size.h)
    for (let y = 0; y < r.size.h; y++) {
      for (let x = 0; x < r.size.w; x++) {
        const sx = x + r.cutoutBox.x
        const sy = y + r.cutoutBox.y
        if (sx >= 0 && sy >= 0 && sx < r.workingSize.w && sy < r.workingSize.h) local.data[y * r.size.w + x] = r.workingMask.data[sy * r.workingSize.w + sx]
      }
    }
    expect(anchorInsideMask(local, r.faceAnchor)).toBe(true)

    expect(r.timings.total).toBeGreaterThan(0)
    for (const s of SUMMON_STAGES) expect(r.timings[s]).toBeGreaterThanOrEqual(0)
  })

  it('reports each named stage in order with monotonic progress, ending at 1', async () => {
    const progress: SummonProgress[] = []
    await runSummonPipeline(scene.image, scene.tap, { backend: 'floodfill' }, (p) => progress.push(p), deps)
    const doneOrder = progress.filter((p) => p.status === 'done').map((p) => p.stage)
    expect(doneOrder).toEqual([...SUMMON_STAGES])
    const startOrder = progress.filter((p) => p.status === 'start').map((p) => p.stage)
    expect(startOrder).toEqual([...SUMMON_STAGES])
    for (let i = 1; i < progress.length; i++) expect(progress[i].progress).toBeGreaterThanOrEqual(progress[i - 1].progress)
    expect(progress[progress.length - 1].progress).toBeCloseTo(1, 5)
  })

  it('the identify crop is product-only, <= 512 px by default (docs/16), never above the 768 cap', async () => {
    const def = await runSummonPipeline(scene.image, scene.tap, { backend: 'floodfill' }, undefined, deps)
    expect(Math.max(def.identifyCrop.width, def.identifyCrop.height)).toBeLessThanOrEqual(512)
    expect(def.identifyCrop.mimeType).toBe('image/jpeg')
    expect(def.identifyCrop.base64.length).toBeGreaterThan(16)
    const big = await runSummonPipeline(scene.image, scene.tap, { backend: 'floodfill', identifyMaxPx: 5000 }, undefined, deps)
    expect(Math.max(big.identifyCrop.width, big.identifyCrop.height)).toBeLessThanOrEqual(768)
  })

  it('the identify crop is flat white outside the product: its whole rim is padding, none of the wall survives', async () => {
    let seen = false
    const spy: PipelineDeps = {
      ...deps,
      encodeJpeg: async (img, q) => {
        seen = true
        const px = (x: number, y: number) => img.data[(y * img.width + x) * 4]
        for (let x = 0; x < img.width; x++) {
          expect(px(x, 0)).toBeGreaterThanOrEqual(250)
          expect(px(x, img.height - 1)).toBeGreaterThanOrEqual(250)
        }
        for (let y = 0; y < img.height; y++) {
          expect(px(0, y)).toBeGreaterThanOrEqual(250)
          expect(px(img.width - 1, y)).toBeGreaterThanOrEqual(250)
        }
        // no pixel is partially see-through: the crop is fully flattened (alpha 255 everywhere)
        for (let i = 3; i < img.data.length; i += 4) if (img.data[i] !== 255) throw new Error('crop still has alpha')
        return deps.encodeJpeg(img, q)
      },
    }
    await runSummonPipeline(scene.image, scene.tap, { backend: 'floodfill' }, undefined, spy)
    expect(seen).toBe(true)
  })

  it('refinement: a remove tap on the cap shrinks the result', async () => {
    const base = await runSummonPipeline(scene.image, scene.tap, { backend: 'floodfill' }, undefined, deps)
    const refined = await runSummonPipeline(scene.image, scene.tap, { backend: 'floodfill', refine: [{ x: 0.5, y: 0.16, kind: 'remove' }] }, undefined, deps)
    expect(refined.areaFraction).toBeLessThan(base.areaFraction)
  })

  it('rejects a tap outside the photo and a missing tap', async () => {
    await expect(runSummonPipeline(scene.image, { x: 1.4, y: 0.5 }, { backend: 'floodfill' }, undefined, deps)).rejects.toThrow(/outside/)
    await expect(runSummonPipeline(scene.image, [], { backend: 'floodfill' }, undefined, deps)).rejects.toThrow()
  })

  it('never builds a creature from an unusable mask (whole-image / empty selection)', async () => {
    const empty: Segmenter = {
      backend: 'mediapipe-cpu',
      async segment(img) {
        return { mask: createMask(img.width, img.height), backend: 'mediapipe-cpu', ms: 1 }
      },
      dispose() {},
    }
    await expect(runSummonPipeline(scene.image, scene.tap, { segmenter: empty, backend: 'mediapipe' }, undefined, deps)).rejects.toMatchObject({ code: 'bad-mask:empty' })
  })

  it("'auto' switches to the colour fallback when the neural segmenter fails, and says so", async () => {
    const broken: Segmenter = {
      backend: 'mediapipe-gpu',
      async segment() {
        throw new Error('webgl context lost')
      },
      dispose() {},
    }
    const r = await runSummonPipeline(scene.image, scene.tap, { segmenter: broken }, undefined, deps)
    expect(r.backend).toBe('floodfill')
    expect(r.fallbackReason).toMatch(/webgl context lost/)
  })

  it('honours an abort signal', async () => {
    const ac = new AbortController()
    ac.abort()
    await expect(runSummonPipeline(scene.image, scene.tap, { backend: 'floodfill', signal: ac.signal }, undefined, deps)).rejects.toMatchObject({ code: 'aborted' })
  })

  it("createSegmenter('floodfill') never touches MediaPipe; 'auto' falls back with a reason when it cannot load", async () => {
    expect((await createSegmenter('floodfill')).segmenter.backend).toBe('floodfill')
    expect(createFloodFillSegmenter().backend).toBe('floodfill')
    const auto = await createSegmenter('auto', { wasmBase: 'http://127.0.0.1:1/none', modelUrl: 'http://127.0.0.1:1/none.tflite' })
    // node has no browser WebGL/wasm environment for MediaPipe: auto must degrade, not throw
    expect(auto.segmenter.backend).toBe('floodfill')
    expect(auto.fallbackReason).toBeTruthy()
  })
})

describe('shared segmenter lifecycle', () => {
  it('release is deferred and cancelled by a re-acquire (StrictMode remount must not reload the model)', () => {
    vi.useFakeTimers()
    try {
      const first = acquireSegmenter('floodfill')
      releaseSegmenter()
      expect(acquireSegmenter('floodfill')).toBe(first)
      vi.advanceTimersByTime(10_000) // the cancelled timer never fires
      expect(acquireSegmenter('floodfill')).toBe(first)
      releaseSegmenter(0) // immediate: the next acquire builds a new one
      const second = acquireSegmenter('floodfill')
      expect(second).not.toBe(first)
      releaseSegmenter(0)
    } finally {
      vi.useRealTimers()
    }
  })
})
