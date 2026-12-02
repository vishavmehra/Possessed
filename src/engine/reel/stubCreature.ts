/**
 * LOCAL STUB creature renderer: the cutout image (when supplied) with a simple procedural 2D face driven by the
 * same CreaturePose the real renderer consumes. It exists so the reel engine is testable and visually checkable
 * before / without `src/engine/creature/frameRenderer.ts`. It is NOT the product creature — see handoff REEL.md.
 * Pure function of (rect, pose): no clocks, no randomness.
 */
import type { CreatureFrameRenderer, CreaturePose, Rect, VisemeId } from '../contracts'
import { createAccessories2D, type Accessories2D } from '../creature/accessoryDraw2d'
import { C } from './palette'
import { rgba } from './math'

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D

export interface StubCreatureOptions {
  image?: CanvasImageSource | null
  /** pixel size of `image` (needed for aspect fit) */
  imageSize?: { w: number; h: number }
  /** normalised to the cutout bounds, same contract as Product.faceAnchor */
  faceAnchor?: { x: number; y: number; scale: number; rotation?: number }
  accent: string
  /** the creature's worn accessories (appearance.accessories): drawn with the same art and anchors as the WebGL creature */
  accessories?: readonly string[]
}

const BROW_ANGLE: Record<string, number> = {
  anger: 0.55, sadness: -0.5, fear: -0.35, surprise: -0.05, shock: -0.1, smug: 0.2, laugh: -0.12, happy: -0.12, recoil: 0.3, idle: 0,
}
const BROW_LIFT: Record<string, number> = {
  surprise: 0.14, shock: 0.18, fear: 0.08, happy: 0.04, laugh: 0.05, smug: 0.03, anger: -0.03, sadness: 0, recoil: 0.02, idle: 0,
}

const mouth = (ctx: Ctx, v: VisemeId, open: number, emotion: string, w: number, cx: number, cy: number) => {
  ctx.lineWidth = Math.max(2, w * 0.045)
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  ctx.strokeStyle = C.void
  ctx.fillStyle = C.void
  const happy = emotion === 'happy' || emotion === 'laugh' || emotion === 'smug'
  const sad = emotion === 'sadness' || emotion === 'fear'
  ctx.beginPath()
  switch (v) {
    case 'open': {
      ctx.ellipse(cx, cy + open * w * 0.05, w * 0.2, w * (0.06 + open * 0.17), 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = rgba(C.blood, 0.9)
      ctx.beginPath()
      ctx.ellipse(cx, cy + open * w * 0.11, w * 0.11, w * Math.max(0.01, open * 0.07), 0, 0, Math.PI * 2)
      ctx.fill()
      break
    }
    case 'wide':
      ctx.roundRect(cx - w * 0.23, cy - w * (0.03 + open * 0.05), w * 0.46, w * (0.06 + open * 0.12), w * 0.04)
      ctx.fill()
      break
    case 'round':
      ctx.ellipse(cx, cy, w * (0.07 + open * 0.06), w * (0.07 + open * 0.08), 0, 0, Math.PI * 2)
      ctx.fill()
      break
    case 'teeth':
      ctx.roundRect(cx - w * 0.2, cy - w * 0.045, w * 0.4, w * 0.09, w * 0.03)
      ctx.fill()
      ctx.fillStyle = C.bone
      ctx.fillRect(cx - w * 0.17, cy - w * 0.04, w * 0.34, w * 0.035)
      break
    case 'smile':
      ctx.moveTo(cx - w * 0.2, cy - w * 0.02)
      ctx.quadraticCurveTo(cx, cy + w * 0.14, cx + w * 0.2, cy - w * 0.02)
      ctx.stroke()
      break
    case 'frown':
      ctx.moveTo(cx - w * 0.18, cy + w * 0.04)
      ctx.quadraticCurveTo(cx, cy - w * 0.08, cx + w * 0.18, cy + w * 0.04)
      ctx.stroke()
      break
    case 'narrow':
      ctx.ellipse(cx, cy, w * 0.11, w * (0.025 + open * 0.05), 0, 0, Math.PI * 2)
      ctx.fill()
      break
    default: {
      // rest / closed: expression carried by the emotion
      const bend = happy ? 0.1 : sad ? -0.08 : 0.0
      ctx.moveTo(cx - w * 0.16, cy)
      ctx.quadraticCurveTo(cx, cy + w * bend * 1.4, cx + w * 0.16, cy)
      ctx.stroke()
    }
  }
}

const face = (ctx: Ctx, cx: number, cy: number, w: number, pose: CreaturePose) => {
  const awake = pose.awake
  const blink = Math.max(pose.blink, 1 - awake)
  const eyeDX = w * 0.27
  const eyeRX = w * 0.16
  const eyeRY = Math.max(w * 0.012, w * 0.2 * (1 - blink) * (pose.emotion === 'surprise' || pose.emotion === 'shock' ? 1.2 : pose.emotion === 'sadness' ? 0.8 : 1))
  const glow = pose.cursed
  for (const side of [-1, 1]) {
    const ex = cx + side * eyeDX
    const ey = cy - w * 0.06
    if (glow) {
      ctx.fillStyle = rgba(C.blood, 0.35)
      ctx.beginPath()
      ctx.arc(ex, ey, eyeRX * 1.7, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.fillStyle = glow ? C.blood : C.bone
    ctx.strokeStyle = C.void
    ctx.lineWidth = Math.max(2, w * 0.035)
    ctx.beginPath()
    ctx.ellipse(ex, ey, eyeRX, eyeRY, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
    if (eyeRY > w * 0.05) {
      const pr = Math.min(eyeRX, eyeRY) * 0.55
      ctx.fillStyle = C.void
      ctx.beginPath()
      ctx.arc(ex + pose.lookAt.x * (eyeRX - pr) * 0.9, ey + pose.lookAt.y * (eyeRY - pr) * 0.9, pr, 0, Math.PI * 2)
      ctx.fill()
    }
    const ang = (BROW_ANGLE[pose.emotion] ?? 0) * -side
    const lift = (BROW_LIFT[pose.emotion] ?? 0) * w
    const by = ey - eyeRY - w * 0.07 - lift
    ctx.strokeStyle = C.void
    ctx.lineWidth = Math.max(3, w * 0.05)
    ctx.beginPath()
    ctx.moveTo(ex - eyeRX * 0.95, by + Math.sin(ang) * eyeRX * 0.95)
    ctx.lineTo(ex + eyeRX * 0.95, by - Math.sin(ang) * eyeRX * 0.95)
    ctx.stroke()
  }
  mouth(ctx, pose.viseme, pose.mouthOpen, pose.emotion, w, cx, cy + w * 0.3)
}

export const createStubCreatureRenderer = (opts: StubCreatureOptions): CreatureFrameRenderer => {
  let acc: Accessories2D | null | undefined // built on the first frame (needs the decoded pixels for the silhouette)
  return {
    draw(ctx: Ctx, rect: Rect, pose: CreaturePose) {
      const size = opts.imageSize ?? { w: 3, h: 4 }
      const fit = Math.min(rect.w / size.w, rect.h / size.h)
      const w = size.w * fit
      const h = size.h * fit
      const x = rect.x + (rect.w - w) / 2
      const y = rect.y + rect.h - h
      ctx.save()
      // pivot = bottom centre so squash plants the feet
      ctx.translate(x + w / 2, y + h)
      ctx.rotate(pose.lean * 0.09)
      const sy = 1 + pose.squash * 0.14 + (pose.breath - 0.5) * 0.02
      ctx.scale(1 - pose.squash * 0.09, sy)
      ctx.translate(-(x + w / 2), -(y + h))

      if (opts.image) {
        ctx.drawImage(opts.image, x, y, w, h)
      } else {
        ctx.fillStyle = opts.accent
        ctx.strokeStyle = C.bone
        ctx.lineWidth = 8
        ctx.beginPath()
        ctx.roundRect(x + w * 0.12, y + h * 0.08, w * 0.76, h * 0.9, w * 0.2)
        ctx.fill()
        ctx.stroke()
      }
      const a = opts.faceAnchor ?? { x: 0.5, y: 0.45, scale: 0.55 }
      const fw = a.scale * w
      ctx.save()
      ctx.translate(x + a.x * w, y + a.y * h)
      ctx.rotate(a.rotation ?? 0)
      face(ctx, 0, 0, fw, pose)
      ctx.restore()

      if (acc === undefined) acc = opts.accessories?.length ? createAccessories2D(opts.accessories, a, opts.image, size) : null
      acc?.draw(ctx, { lean: pose.lean, breath: pose.breath, mouthOpen: pose.mouthOpen, cursed: pose.cursed }, { x, y, w, h })

      if (pose.awake < 1) {
        ctx.fillStyle = rgba(C.void, 0.55 * (1 - pose.awake))
        ctx.fillRect(x - 4, y - 4, w + 8, h + 8)
      }
      ctx.restore()
    },
    dispose() {
      /* nothing held: the image is owned by the caller */
    },
  }
}
