/**
 * Kinetic captions: pages of up to three words; the spoken word pops in the speaker's accent, spoken words sit in
 * bone, upcoming words are dimmed. Text is fitted to the safe width so nothing clips (docs/06 §7.6, §7.7).
 */
import { C } from './palette'
import { FONT_DISPLAY, FONT_MONO } from './fonts'
import { clamp01, easeOutBack, hash01, rgba } from './math'
import { sticker, type Ctx2D } from './draw'
import type { CaptionGroup, ReelPlan, TimelineScene } from './types'
import { REEL_W } from './types'
import { speakerSlot } from './plan'

/** Captions sit above the platform UI zone (bottom ~360 px) and clear of the right-hand action rail. */
export const CAPTION_CENTER_Y = 1405
export const CAPTION_MAX_W = 880
const BASE_SIZE = 78

export interface CaptionLayout {
  fontSize: number
  /** per word: centre x/y (reel px) and measured width */
  words: { x: number; y: number; w: number }[]
  lineHeight: number
  blockTop: number
}

/** Pure layout (given a measuring ctx). Exported for tests. */
export const layoutCaptionGroup = (ctx: Ctx2D, group: CaptionGroup, maxW = CAPTION_MAX_W): CaptionLayout => {
  const texts = group.words.map((w) => w.text.toUpperCase())
  const measure = (size: number) => {
    ctx.font = `800 ${size}px ${FONT_DISPLAY}`
    // the 0.22em void outline eats the gap between words: add room so neighbours never fuse (also clears the active word's pop)
    const space = ctx.measureText(' ').width + size * 0.3
    const widths = texts.map((t) => ctx.measureText(t).width)
    const lines: number[][] = []
    let cur: number[] = []
    let curW = 0
    widths.forEach((w, i) => {
      const add = cur.length ? space + w : w
      if (cur.length && curW + add > maxW) {
        lines.push(cur)
        cur = [i]
        curW = w
      } else {
        cur.push(i)
        curW += add
      }
    })
    if (cur.length) lines.push(cur)
    const lineW = lines.map((l) => l.reduce((s, i, k) => s + (widths[i] as number) + (k ? space : 0), 0))
    return { widths, space, lines, lineW }
  }
  let size = BASE_SIZE
  let m = measure(size)
  const widest = Math.max(...m.lineW)
  if (widest > maxW) {
    size = Math.max(36, Math.floor((size * maxW) / widest))
    m = measure(size)
  }
  const lh = size * 1.2
  const blockH = m.lines.length * lh
  const top = CAPTION_CENTER_Y - blockH / 2
  const words: CaptionLayout['words'] = new Array(texts.length)
  m.lines.forEach((l, li) => {
    let x = (REEL_W - (m.lineW[li] as number)) / 2
    for (const i of l) {
      const w = m.widths[i] as number
      words[i] = { x: x + w / 2, y: top + li * lh + lh / 2, w }
      x += w + m.space
    }
  })
  return { fontSize: size, words, lineHeight: lh, blockTop: top }
}

export const activeGroup = (scene: TimelineScene, tMs: number): CaptionGroup | null => {
  for (const g of scene.groups) if (tMs >= g.startMs && tMs < g.endMs) return g
  return null
}

export const drawCaptions = (ctx: Ctx2D, tMs: number, plan: ReelPlan, scene: TimelineScene) => {
  const group = activeGroup(scene, tMs)
  if (!group) return
  const slot = plan.creatures[speakerSlot(plan, scene.speaker)]
  const accent = slot?.accent ?? C.ecto
  const layout = layoutCaptionGroup(ctx, group)
  const gp = (tMs - group.startMs) / 1000
  const popIn = easeOutBack(gp / 0.2, 2.2)
  const alpha = clamp01(gp / 0.07)
  const fs = layout.fontSize

  ctx.save()
  ctx.globalAlpha *= alpha
  // whole page pops in from the baseline of the caption block
  ctx.translate(REEL_W / 2, CAPTION_CENTER_Y)
  ctx.scale(0.84 + 0.16 * popIn, 0.84 + 0.16 * popIn)
  ctx.translate(-REEL_W / 2, -CAPTION_CENTER_Y)

  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  group.words.forEach((w, i) => {
    const pos = layout.words[i]
    if (!pos) return
    const active = tMs >= w.startMs && tMs < w.endMs
    const spoken = tMs >= w.endMs
    const ap = Math.max(0, (tMs - w.startMs) / 1000)
    const pop = active || (spoken && ap < 0.3) ? 1 + 0.3 * Math.exp(-ap * 11) : 1
    const tilt = (hash01(w.index, group.index, plan.seed) - 0.5) * 0.07 * (active ? 1 : 0.4)

    ctx.save()
    ctx.translate(pos.x, pos.y - (active ? fs * 0.04 : 0))
    ctx.rotate(tilt)
    ctx.scale(pop, pop)
    ctx.font = `800 ${fs}px ${FONT_DISPLAY}`
    const text = w.text.toUpperCase()
    ctx.lineJoin = 'round'
    ctx.miterLimit = 2
    // hard offset shadow in the ritual accent, then void outline, then fill
    ctx.globalAlpha *= spoken || active ? 1 : 0.42
    ctx.fillStyle = rgba(plan.theme.primary, 1)
    ctx.strokeStyle = rgba(plan.theme.primary, 1)
    ctx.lineWidth = fs * 0.22
    ctx.strokeText(text, fs * 0.07, fs * 0.08)
    ctx.fillText(text, fs * 0.07, fs * 0.08)
    ctx.strokeStyle = C.void
    ctx.lineWidth = fs * 0.22
    ctx.strokeText(text, 0, 0)
    ctx.fillStyle = active ? accent : C.bone
    ctx.fillText(text, 0, 0)
    ctx.restore()
  })

  // speaker tag
  const name = (slot?.name ?? '').toUpperCase().slice(0, 22)
  if (name) {
    ctx.font = `700 30px ${FONT_MONO}`
    const tw = ctx.measureText(name).width + 56
    const ty = layout.blockTop - 46
    ctx.save()
    ctx.translate(REEL_W / 2, ty)
    ctx.rotate(-0.025)
    sticker(ctx, () => { ctx.beginPath(); ctx.roundRect(-tw / 2, -26, tw, 52, 26) }, { fill: accent, lineWidth: 4, shadow: 5 })
    ctx.fillStyle = C.void
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(name, 0, 2)
    ctx.restore()
  }
  ctx.restore()
}
