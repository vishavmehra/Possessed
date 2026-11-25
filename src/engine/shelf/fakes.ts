/**
 * Deterministic fakes for tests and a future /lab bench: a synthetic shelf scene and a segmenter that "finds" the
 * ground-truth product under each tap. These are NOT real photographs or a real model; anything showing them must
 * label them synthetic.
 */
import type { BinaryMask, PixelImage, SegmentBackend } from '@/engine/vision/types'
import { createMask } from '@/engine/vision/types'
import { solidImage } from '@/engine/vision/synthetic'
import type { ShelfSegmenter } from './detect'

export interface ShelfRect {
  x: number
  y: number
  w: number
  h: number
}

export interface ShelfScene {
  image: PixelImage
  /** ground-truth product rectangles, pixels */
  products: ShelfRect[]
  /** ground-truth masks, aligned with `products` */
  truth: BinaryMask[]
}

const PALETTE: Array<[number, number, number]> = [
  [200, 32, 48],
  [40, 120, 200],
  [230, 190, 40],
  [60, 170, 90],
  [150, 70, 180],
  [240, 120, 40],
]

export function rectMask(w: number, h: number, r: ShelfRect): BinaryMask {
  const m = createMask(w, h)
  for (let y = Math.max(0, r.y); y < Math.min(h, r.y + r.h); y++) {
    for (let x = Math.max(0, r.x); x < Math.min(w, r.x + r.w); x++) m.data[y * w + x] = 255
  }
  return m
}

/** Flat-coloured rectangles (products) on a grey wall. Rectangles must lie inside the image. */
export function makeShelfScene(width: number, height: number, products: ShelfRect[]): ShelfScene {
  const image = solidImage(width, height, [180, 184, 190])
  const truth = products.map((r, i) => {
    const c = PALETTE[i % PALETTE.length]
    const m = rectMask(width, height, r)
    for (let p = 0; p < m.data.length; p++) {
      if (!m.data[p]) continue
      image.data[p * 4] = c[0]
      image.data[p * 4 + 1] = c[1]
      image.data[p * 4 + 2] = c[2]
    }
    return m
  })
  return { image, products, truth }
}

export interface FakeSegmenterOptions {
  backend?: SegmentBackend
  /** throw for prompts where this returns true (fault injection) */
  failAt?: (x: number, y: number) => boolean
  confidence?: number
}

/**
 * Tap on a product -> that product's mask (the first rectangle containing the tap). Tap on the wall -> the whole
 * wall (everything that is not a product), which a correct scorer rejects as "the shelf, not one product".
 */
export function createFakeShelfSegmenter(scene: ShelfScene, opts: FakeSegmenterOptions = {}): ShelfSegmenter & { calls: number } {
  const { width: w, height: h } = scene.image
  const fake = {
    backend: opts.backend ?? ('floodfill' as SegmentBackend),
    calls: 0,
    async segment(_image: PixelImage, prompts: { x: number; y: number; kind: 'add' | 'remove' }[]) {
      fake.calls++
      const p = prompts.find((q) => q.kind === 'add')
      if (!p) throw new Error('no add prompt')
      if (opts.failAt?.(p.x, p.y)) throw new Error('injected segmenter failure')
      const px = p.x * w
      const py = p.y * h
      const i = scene.products.findIndex((r) => px >= r.x && px < r.x + r.w && py >= r.y && py < r.y + r.h)
      let mask: BinaryMask
      if (i >= 0) mask = scene.truth[i]
      else {
        mask = createMask(w, h, 255)
        for (const t of scene.truth) for (let k = 0; k < t.data.length; k++) if (t.data[k]) mask.data[k] = 0
      }
      return { mask: { data: mask.data.slice(), width: w, height: h }, backend: fake.backend, confidence: opts.confidence, ms: 0 }
    },
  }
  return fake
}
