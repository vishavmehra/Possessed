/**
 * The demo shelf: four Demo Crypt cut-outs (public/assets/demo, our own fictional products) standing on a plank
 * against a flat wall. Synthetic, so the UI labels it demo; the search that runs on it is the real one.
 * The wall is flat and the plank touches three edges on purpose: a spot on either is rejected as background.
 */
import { readPixels } from '@/engine/vision/browser'
import type { PixelImage } from '@/engine/vision/types'

export const DEMO_SHELF = { width: 1500, height: 880, plankTop: 720 } as const

/** slug, height on the shelf in px (aspect comes from the PNG) */
const ITEMS: Array<[slug: string, height: number]> = [
  ['sauce-boss', 560],
  ['gloomies-snack', 500],
  ['zap-can', 460],
  ['dhamaka-cooker', 250],
]

async function loadBitmap(url: string, signal?: AbortSignal): Promise<ImageBitmap> {
  const res = await fetch(url, { signal })
  if (!res.ok) throw new Error(`The demo product ${url} did not load (${res.status}).`)
  return createImageBitmap(await res.blob())
}

export async function composeDemoShelf(signal?: AbortSignal): Promise<PixelImage> {
  const { width: W, height: H, plankTop } = DEMO_SHELF
  const base = import.meta.env.BASE_URL ?? '/'
  const bitmaps = await Promise.all(ITEMS.map(([slug]) => loadBitmap(`${base}assets/demo/${slug}.png`, signal)))
  try {
    const canvas = document.createElement('canvas')
    canvas.width = W
    canvas.height = H
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('This browser cannot draw the demo shelf.')
    ctx.fillStyle = '#4b4559'
    ctx.fillRect(0, 0, W, H)
    ctx.fillStyle = '#6b4a31'
    ctx.fillRect(0, plankTop, W, H - plankTop)
    const sizes = bitmaps.map((b, i) => {
      const h = ITEMS[i]![1]
      return { w: Math.round((b.width / b.height) * h), h }
    })
    const gap = (W - sizes.reduce((s, z) => s + z.w, 0)) / (sizes.length + 1)
    let x = gap
    bitmaps.forEach((b, i) => {
      const { w, h } = sizes[i]!
      ctx.drawImage(b, Math.round(x), plankTop - h, w, h)
      x += w + gap
    })
    return readPixels(canvas, W, H)
  } finally {
    for (const b of bitmaps) b.close()
  }
}
