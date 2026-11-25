/**
 * The example specimen: a Demo Crypt cutout (fictional product) laid on a painted wall + table with grain and a
 * soft shadow, so the REAL pipeline has a background to remove. Same recipe as the vision lab's demoOnBackground
 * (not exported there). The colours below paint a fake photograph, they are not UI tokens.
 */
import type { LoadedImage } from '@/engine/vision'
import { ctx2d, makeCanvas } from '@/engine/vision/browser'

export const EXAMPLE_SLUG = 'sauce-boss'
export const exampleCutoutUrl = (slug = EXAMPLE_SLUG) => `${import.meta.env.BASE_URL}assets/demo/${slug}.png`

export async function loadExampleScene(slug = EXAMPLE_SLUG): Promise<LoadedImage> {
  const res = await fetch(exampleCutoutUrl(slug))
  if (!res.ok) throw new Error(`The example specimen could not be loaded (HTTP ${res.status}).`)
  const art = await createImageBitmap(await res.blob())
  const W = 1024
  const H = 768
  const k = Math.min((H * 0.7) / art.height, (W * 0.62) / art.width)
  const w = art.width * k
  const h = art.height * k
  const x = (W - w) / 2
  const y = H * 0.08 + (H * 0.84 - h) / 2

  const c = ctx2d(makeCanvas(W, H))
  const wall = c.createLinearGradient(0, 0, 0, H * 0.72)
  wall.addColorStop(0, '#7b8396')
  wall.addColorStop(1, '#5d6579')
  c.fillStyle = wall
  c.fillRect(0, 0, W, H)
  const table = c.createLinearGradient(0, H * 0.72, 0, H)
  table.addColorStop(0, '#6b5646')
  table.addColorStop(1, '#4a3a2f')
  c.fillStyle = table
  c.fillRect(0, H * 0.72, W, H * 0.28)
  const px = c.getImageData(0, 0, W, H)
  let seed = 12345
  for (let i = 0; i < px.data.length; i += 4) {
    seed = (seed * 1664525 + 1013904223) >>> 0
    const n = ((seed >>> 24) / 255 - 0.5) * 10
    px.data[i] += n
    px.data[i + 1] += n
    px.data[i + 2] += n
  }
  c.putImageData(px, 0, 0)
  const shadow = c.createRadialGradient(W / 2, y + h, 4, W / 2, y + h, w * 0.6)
  shadow.addColorStop(0, 'rgba(0,0,0,0.45)')
  shadow.addColorStop(1, 'rgba(0,0,0,0)')
  c.save()
  c.translate(0, y + h)
  c.scale(1, 0.18)
  c.translate(0, -(y + h))
  c.fillStyle = shadow
  c.fillRect(0, 0, W, H * 6)
  c.restore()
  c.drawImage(art, x, y, w, h)
  art.close()
  const photo = c.getImageData(0, 0, W, H)
  const bitmap = await createImageBitmap(photo)
  return { bitmap, pixels: { data: photo.data, width: W, height: H }, width: W, height: H, originalWidth: W, originalHeight: H, source: 'upload' }
}
