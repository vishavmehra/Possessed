/**
 * Search-mode guard for the shelf: an interactive segmenter aimed at bare wall still returns a tidy blob, and a
 * blob of flat wall scores like a product. A real product looks different from what is right around it, a wall
 * patch does not, so a search-mode mask whose surrounding ring is mostly its own colour is turned into an empty
 * mask (the engine then rejects that seed as `empty`). User taps are never filtered: a tap is explicit intent.
 * ponytail: plain RGB distance to the median; a busy wallpaper or a product the exact colour of its backdrop fools it.
 */
import type { ShelfSegmenter } from '@/engine/shelf'
import type { BinaryMask, PixelImage } from '@/engine/vision/types'
import { createMask } from '@/engine/vision/types'

/** a ring pixel this close (RGB distance, 0..441) to the mask's typical colour "looks the same" */
export const SAME_COLOUR = 24
/** a mask whose ring is mostly the same colour as the mask itself is a patch of background */
export const MAX_BLEND = 0.5

/**
 * Fraction (0..1) of a thin ring around the mask (bbox grown by 6% of its size, at least 3 px) whose colour
 * matches the mask's typical colour (per-channel median, so a blob that clips the edge of a neighbouring product
 * still reads as wall). A product on a shelf: near 0. A blob of wall: near 1.
 */
export function blendFraction(image: PixelImage, mask: BinaryMask, same = SAME_COLOUR): number {
  const { width: w, height: h } = mask
  let x0 = w
  let y0 = h
  let x1 = -1
  let y1 = -1
  let n = 0
  const hist = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)] as const
  for (let y = 0; y < h; y++) {
    const row = y * w
    for (let x = 0; x < w; x++) {
      const i = row + x
      if (!mask.data[i]) continue
      if (x < x0) x0 = x
      if (x > x1) x1 = x
      if (y < y0) y0 = y
      if (y > y1) y1 = y
      hist[0][image.data[i * 4]!]++
      hist[1][image.data[i * 4 + 1]!]++
      hist[2][image.data[i * 4 + 2]!]++
      n++
    }
  }
  if (n === 0) return 0
  const median = (hc: Uint32Array) => {
    let acc = 0
    for (let v = 0; v < 256; v++) if ((acc += hc[v]!) * 2 >= n) return v
    return 255
  }
  const [mr, mg, mb] = [median(hist[0]), median(hist[1]), median(hist[2])]
  const pad = Math.max(3, Math.round(Math.max(x1 - x0, y1 - y0) * 0.06))
  let ring = 0
  let alike = 0
  for (let y = Math.max(0, y0 - pad); y <= Math.min(h - 1, y1 + pad); y++) {
    for (let x = Math.max(0, x0 - pad); x <= Math.min(w - 1, x1 + pad); x++) {
      if (x >= x0 && x <= x1 && y >= y0 && y <= y1) continue // only the band outside the bbox
      const p = (y * w + x) * 4
      ring++
      if (Math.hypot(image.data[p]! - mr, image.data[p + 1]! - mg, image.data[p + 2]! - mb) < same) alike++
    }
  }
  return ring === 0 ? 0 : alike / ring
}

/** Wraps a segmenter for search mode: blobs that match their surroundings come back empty. */
export function withBackgroundFilter(seg: ShelfSegmenter, maxBlend = MAX_BLEND): ShelfSegmenter {
  return {
    get backend() {
      return seg.backend
    },
    async segment(image, prompts, opts) {
      const r = await seg.segment(image, prompts, opts)
      if (blendFraction(image, r.mask) <= maxBlend) return r
      return { ...r, mask: createMask(r.mask.width, r.mask.height) }
    },
  }
}
