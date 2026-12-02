import { describe, expect, it } from 'vitest'
import { detectShelfProducts, type ShelfSegmenter } from '@/engine/shelf'
import { makeShelfScene, rectMask } from '@/engine/shelf/fakes'
import { blendFraction, MAX_BLEND, withBackgroundFilter } from './backgroundFilter'

const W = 160
const H = 100
const products = [
  { x: 10, y: 20, w: 30, h: 70 },
  { x: 60, y: 30, w: 40, h: 60 },
  { x: 115, y: 15, w: 30, h: 75 },
]

/** Like MediaPipe on a flat wall: a product under the point -> that product; bare wall -> a tidy blob of wall (up to 20x20, never into a product). */
function blobbySegmenter(): ShelfSegmenter {
  const scene = makeShelfScene(W, H, products)
  return {
    backend: 'mediapipe-cpu',
    async segment(_img, prompts) {
      const p = prompts[0]!
      const px = p.x * W
      const py = p.y * H
      const hit = products.find((r) => px >= r.x && px < r.x + r.w && py >= r.y && py < r.y + r.h)
      const blob = { x: Math.max(0, Math.round(px) - 10), y: Math.max(0, Math.round(py) - 10), w: 20, h: 20 }
      const mask = hit ? scene.truth[products.indexOf(hit)]! : rectMask(W, H, blob)
      if (!hit) for (const t of scene.truth) for (let k = 0; k < t.data.length; k++) if (t.data[k]) mask.data[k] = 0
      return { mask: { ...mask, data: mask.data.slice() }, backend: 'mediapipe-cpu', ms: 0 }
    },
  }
}

describe('blendFraction', () => {
  const scene = makeShelfScene(W, H, products)
  it('is ~0 for a product and ~1 for a patch of flat wall, even one touching a product', () => {
    for (const t of scene.truth) expect(blendFraction(scene.image, t)).toBeLessThan(0.05)
    expect(blendFraction(scene.image, rectMask(W, H, { x: 45, y: 2, w: 12, h: 12 }))).toBeGreaterThan(0.95)
    expect(blendFraction(scene.image, rectMask(W, H, { x: 61, y: 11, w: 20, h: 20 }))).toBeGreaterThan(MAX_BLEND)
  })
  it('is 0 for an empty mask', () => {
    expect(blendFraction(scene.image, rectMask(W, H, { x: 0, y: 0, w: 0, h: 0 }))).toBe(0)
  })
})

describe('withBackgroundFilter', () => {
  it('stops wall blobs from crowding real products out of the four seats', async () => {
    const scene = makeShelfScene(W, H, products)
    const raw = await detectShelfProducts(scene.image, { mode: { kind: 'auto' } }, { segmenter: blobbySegmenter() })
    const filtered = await detectShelfProducts(scene.image, { mode: { kind: 'auto' } }, { segmenter: withBackgroundFilter(blobbySegmenter()) })
    const boxes = (d: typeof raw) => d.products.map((p) => p.box)
    // without the filter, wall blobs take seats and push a real product over the cap
    expect(boxes(raw)).not.toEqual(expect.arrayContaining(products))
    // with it, every real product sits down; open-wall blobs are rejected as empty
    expect(boxes(filtered)).toEqual(expect.arrayContaining(products))
    expect(filtered.rejected.filter((r) => r.reason === 'empty').length).toBeGreaterThan(raw.rejected.filter((r) => r.reason === 'empty').length)
  })
})
