/**
 * renderFrame(ctx, tMs, plan): THE reel renderer. A pure function of (tMs, plan) — no Date.now, no unseeded
 * randomness, no accumulated state — so the live preview and the frame-by-frame MP4 export produce the same
 * picture for the same timestamp (docs/06 §7.6: "do not build a separate visual implementation for preview and
 * export"). The context may be any size with a 9:16 aspect; drawing happens in 1080x1920 logical units.
 */
import type { CreaturePose, Rect } from '../contracts'
import { C } from './palette'
import { drawBackdrop } from './backdrops'
import { castFor, endCardIndices } from './cast'
import { activeGroup, drawCaptions } from './captions'
import { canvasOf, type Ctx2D } from './draw'
import { clamp, easeOutCubic, rgba, springOut } from './math'
import { drawBrandBug, drawEndCard, drawFormatBadge, drawHookCard, drawOnScreenText, drawPost, drawSpeedLines } from './overlays'
import { cameraFor, poseFor, whipStrength } from './poses'
import { speakerSlot } from './plan'
import { sceneIndexAt, transitionAt } from './timing'
import { drawStitchSeam, drawTransitionOverlay, stitchClip } from './transitions'
import { REEL_H as H, REEL_W as W } from './types'
import type { ReelPlan, TimelineScene } from './types'

export type { Ctx2D }

/** Where creature `slot` of `count` stands (logical px). */
export const creatureRect = (plan: ReelPlan, slot: number, count: number): Rect => {
  // the lab stands its creatures on the operating table and lets them rise towards the tesla arcs
  const lab = plan.theme.backdrop === 'lab'
  const bottom = plan.theme.floorY + (lab ? -12 : 8)
  const top = count === 1 ? (lab ? 400 : 520) : count === 2 ? (lab ? 470 : 560) : 760
  const w = count === 1 ? 780 : count === 2 ? 520 : (W - 60) / count
  const cx = (W * (slot + 0.5)) / count
  return { x: cx - w / 2, y: top, w, h: bottom - top }
}

const drawCreatures = (ctx: Ctx2D, tMs: number, plan: ReelPlan, scene: TimelineScene) => {
  const n = plan.creatures.length
  const speaker = speakerSlot(plan, scene.speaker)
  // listeners first so the speaker is on top
  const order = plan.creatures.map((_, i) => i).sort((a, b) => (a === speaker ? 1 : 0) - (b === speaker ? 1 : 0) || a - b)
  for (const i of order) {
    const slot = plan.creatures[i]
    if (!slot) continue
    const rect = creatureRect(plan, i, n)
    const isSpeaker = i === speaker
    const k = n > 1 ? (isSpeaker ? 1.08 : 0.94) : 1
    const cx = rect.x + rect.w / 2
    const bottom = rect.y + rect.h

    if (plan.theme.backdrop !== 'lab') {
      ctx.fillStyle = rgba(C.void, 0.5)
      ctx.beginPath()
      ctx.ellipse(cx, bottom, rect.w * 0.33 * k, 24, 0, 0, Math.PI * 2)
      ctx.fill()
    }
    if (isSpeaker) {
      const gy = rect.y + rect.h * 0.5
      const gr = rect.w * 0.85
      const g = ctx.createRadialGradient(cx, gy, 20, cx, gy, gr)
      g.addColorStop(0, rgba(slot.accent, 0.26))
      g.addColorStop(1, rgba(slot.accent, 0))
      ctx.fillStyle = g
      ctx.fillRect(cx - gr, gy - gr, gr * 2, gr * 2) // square covers the whole gradient: no clipped edge
    }

    ctx.save()
    ctx.translate(cx, bottom)
    ctx.scale(k, k)
    ctx.translate(-cx, -bottom)
    slot.renderer.draw(ctx, rect, poseFor({ plan, scene, slot: i, tMs }))
    ctx.restore()
  }
}

const drawWorld = (ctx: Ctx2D, tMs: number, plan: ReelPlan, scene: TimelineScene) => {
  const local = tMs - scene.startMs
  const cam = cameraFor(scene.camera, local, scene.durationMs, plan.seed + scene.index * 31)
  // who is on stage in this scene (every creature, except a Fusion Birth: parents, then the newborn alone)
  const cast = castFor(plan, scene)
  const speaker = speakerSlot(cast.plan, cast.scene.speaker)
  ctx.save()
  ctx.translate(W / 2 + cam.tx, H / 2 + cam.ty)
  ctx.rotate(cam.rot)
  ctx.scale(cam.scale, cam.scale)
  ctx.translate(-W / 2, -H / 2)
  drawBackdrop(ctx, {
    tSec: tMs / 1000,
    localSec: local / 1000,
    theme: plan.theme,
    seed: plan.seed,
    speakerSide: cast.plan.creatures.length > 1 ? speaker % 2 : 0,
    creatureCount: cast.plan.creatures.length,
    cursed: plan.cursed,
  })
  drawCreatures(ctx, tMs, cast.plan, cast.scene)
  ctx.restore()
}

const drawScreenLayer = (ctx: Ctx2D, tMs: number, plan: ReelPlan, scene: TimelineScene) => {
  drawSpeedLines(ctx, whipStrength(scene.camera, tMs - scene.startMs), plan.seed + scene.index)
  drawFormatBadge(ctx, tMs, plan)
  drawBrandBug(ctx, plan)
  drawOnScreenText(ctx, tMs, plan, scene)
  if (activeGroup(scene, tMs)) drawCaptions(ctx, tMs, plan, scene)
  drawHookCard(ctx, tMs, plan)
}

const endCardPose = (plan: ReelPlan, slot: number, tMs: number): CreaturePose => {
  const sec = tMs / 1000
  const local = Math.max(0, (tMs - plan.timeline.endCard.startMs) / 1000)
  const period = 3.1 + slot * 0.83
  const phase = (sec + slot * 1.37) % period
  return {
    tMs,
    emotion: 'happy',
    viseme: 'smile',
    mouthOpen: 0.1,
    lookAt: { x: 0, y: -0.05 },
    blink: phase < 0.16 ? Math.sin((phase / 0.16) * Math.PI) : 0,
    squash: clamp((springOut(Math.max(0, local - 0.15), 13, 8) - 1) * 1.2 + 0.1 * Math.sin(sec * 3 + slot), -1, 1),
    lean: 0.06 * Math.sin(sec * 1.4 + slot),
    breath: 0.5 + 0.5 * Math.sin(sec * 2 + slot),
    awake: 1,
    cursed: plan.cursed,
  }
}

const drawEnd = (ctx: Ctx2D, tMs: number, plan: ReelPlan) => {
  drawEndCard(ctx, tMs, plan, (c, t) => {
    const onCard = endCardIndices(plan)
    const n = onCard.length
    for (let k = 0; k < n; k++) {
      const i = onCard[k]!
      const slot = plan.creatures[i]
      if (!slot) continue
      const w = n === 1 ? 600 : 460
      const cx = (W * (k + 0.5)) / n
      const rect: Rect = { x: cx - w / 2, y: 730, w, h: 590 }
      c.save()
      const pop = easeOutCubic(Math.max(0, (t - plan.timeline.endCard.startMs) / 1000) / 0.4)
      c.translate(cx, rect.y + rect.h)
      c.scale(0.9 + 0.1 * pop, 0.9 + 0.1 * pop)
      c.translate(-cx, -(rect.y + rect.h))
      slot.renderer.draw(c, rect, endCardPose(plan, i, t))
      c.restore()
    }
  })
}

/** One full layer: a scene (world + screen overlays) or the end card (index === scenes.length). */
const drawLayer = (ctx: Ctx2D, tMs: number, plan: ReelPlan, index: number) => {
  const scene = plan.timeline.scenes[index]
  if (!scene) {
    drawEnd(ctx, tMs, plan)
    return
  }
  drawWorld(ctx, tMs, plan, scene)
  drawScreenLayer(ctx, tMs, plan, scene)
}

export const renderFrame = (ctx: Ctx2D, tMs: number, plan: ReelPlan): void => {
  const tl = plan.timeline
  const t = clamp(tMs, 0, tl.totalMs)
  const cv = canvasOf(ctx)
  const scale = cv ? cv.width / W : 1

  ctx.save()
  ctx.setTransform(scale, 0, 0, scale, 0, 0)
  ctx.globalAlpha = 1
  ctx.globalCompositeOperation = 'source-over'
  ctx.shadowBlur = 0
  ctx.shadowColor = 'rgba(0,0,0,0)'
  ctx.fillStyle = C.void
  ctx.fillRect(0, 0, W, H)
  ctx.beginPath()
  ctx.rect(0, 0, W, H)
  ctx.clip()

  const tr = transitionAt(tl, t)
  if (tr) {
    const to = tr.transition.toIndex
    const from = to - 1
    if (tr.transition.kind === 'stitch') {
      drawLayer(ctx, t, plan, from)
      ctx.save()
      stitchClip(ctx, tr.p, t)
      drawLayer(ctx, t, plan, to)
      ctx.restore()
      drawStitchSeam(ctx, tr.p, t, plan.theme)
    } else {
      drawLayer(ctx, t, plan, tr.p < 0.5 ? from : to)
      drawTransitionOverlay(ctx, { kind: tr.transition.kind, p: tr.p, tMs: t, seed: plan.seed + to * 17, theme: plan.theme })
    }
  } else {
    drawLayer(ctx, t, plan, sceneIndexAt(tl, t))
  }

  drawPost(ctx, t, plan)
  ctx.restore()
}
