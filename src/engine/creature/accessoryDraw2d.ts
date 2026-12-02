/**
 * Accessories on a plain 2D canvas: the fallback reel creature (reel/stubCreature.ts) draws the same sprites at the
 * same anchors as the WebGL CreatureView, so a reel looks the same whichever renderer produced it. Canvas only (no
 * three.js) so it can live in the reel chunk. Browser or worker.
 */
import { layoutFace, type FaceLayout } from '../rig/face'
import {
  SPRITE_RECTS,
  motionInput,
  normalizeAccessories,
  partMotion,
  placeAccessories,
  probeFromFace,
  probeFromMask,
  resolvePart,
  type PartPlacement,
  type SilhouetteProbe,
} from './accessories'
import { getSpriteCanvas, spriteSize } from './accessorySprites'

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D

/** Alpha mask of a decoded image, small (<= 160 px), or null when the pixels cannot be read here. */
export function readAlphaMask(image: CanvasImageSource | null | undefined, w: number, h: number): { width: number; height: number; alpha: Uint8Array } | null {
  if (!image || !(w > 0 && h > 0)) return null
  try {
    const s = Math.min(1, 160 / Math.max(w, h))
    const mw = Math.max(1, Math.round(w * s))
    const mh = Math.max(1, Math.round(h * s))
    const cv: HTMLCanvasElement | OffscreenCanvas = typeof document !== 'undefined' ? Object.assign(document.createElement('canvas'), { width: mw, height: mh }) : new OffscreenCanvas(mw, mh)
    const g = cv.getContext('2d', { willReadFrequently: true }) as Ctx | null
    if (!g) return null
    g.drawImage(image, 0, 0, mw, mh)
    const px = g.getImageData(0, 0, mw, mh).data
    const alpha = new Uint8Array(mw * mh)
    for (let i = 0; i < alpha.length; i++) alpha[i] = px[i * 4 + 3] as number
    return { width: mw, height: mh, alpha }
  } catch {
    return null
  }
}

export interface Accessories2D {
  /** draw every part at its anchor; call inside the creature's own transform (squash, lean) */
  draw(ctx: Ctx, pose: { lean: number; breath: number; mouthOpen: number; cursed: boolean }, frame: { x: number; y: number; w: number; h: number }): void
  readonly placements: readonly PartPlacement[]
  readonly layout: FaceLayout
}

/**
 * Prepare the accessories of one creature. `faceAnchor` is the product's FaceAnchor (normalised to the cutout);
 * `frame` at draw time is where the whole cutout lands on the canvas (x, y = top left, w, h = its size in px).
 */
export function createAccessories2D(
  ids: readonly unknown[] | undefined,
  faceAnchor: { x: number; y: number; scale: number; rotation?: number },
  image: CanvasImageSource | null | undefined,
  imageSize: { w: number; h: number },
): Accessories2D | null {
  const kinds = normalizeAccessories(ids)
  if (kinds.length === 0) return null
  const aspect = imageSize.w / imageSize.h
  const layout = layoutFace(faceAnchor, aspect, null)
  const mask = readAlphaMask(image, imageSize.w, imageSize.h)
  const probe: SilhouetteProbe = mask ? probeFromMask(mask, aspect) : probeFromFace(layout)
  const placements = placeAccessories(kinds, layout, probe)
  return {
    placements,
    layout,
    draw(ctx, pose, frame) {
      let sprites: { part: (typeof placements)[number]['part']; canvas: CanvasImageSource }[]
      try {
        sprites = placements.map((p) => ({ part: p.part, canvas: getSpriteCanvas(p.part) as CanvasImageSource }))
      } catch {
        return // no 2D canvas to paint the art with (headless test): the creature simply goes without
      }
      const mi = motionInput({ lean: pose.lean, breath: pose.breath, mouthOpen: pose.mouthOpen }, null)
      // rig space (image 1 unit tall, x right, y up, origin at the bottom centre) → canvas px
      const ox = frame.x + frame.w / 2
      const oy = frame.y + frame.h
      placements.forEach((p, i) => {
        const r = resolvePart(p, layout, partMotion(p.part, mi))
        const rect = SPRITE_RECTS[p.part]
        const { w: sw, h: sh } = spriteSize(p.part)
        const k = r.scale * frame.h
        ctx.save()
        ctx.translate(ox + r.x * frame.h, oy - r.y * frame.h)
        ctx.rotate(-r.rot)
        ctx.scale(k, k)
        ctx.drawImage(sprites[i]!.canvas, pose.cursed ? sw : 0, 0, sw, sh, rect.x0, -rect.y1, rect.x1 - rect.x0, rect.y1 - rect.y0)
        ctx.restore()
      })
    },
  }
}
