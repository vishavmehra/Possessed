/**
 * Screen-space overlays: format badge, on-screen text sticker, hook card (per hook style), brand end card,
 * film grain / vignette. Everything is a pure function of (tMs, plan).
 */
import { C } from './palette'
import { FONT_DISPLAY, FONT_MONO, FONT_SANS } from './fonts'
import {
  clamp01,
  easeInCubic,
  easeOutBack,
  easeOutCubic,
  hash01,
  mixHex,
  rgba,
  springOut,
  valueNoise,
} from './math'
import { fitWrapped, getGrainTile, pathStar, sticker, stickerText, wrapLines, type Ctx2D } from './draw'
import { endCardColours, fitInside, inkOn } from './brandKit'
import { REEL_H, REEL_W } from './types'
import type { ReelLogo, ReelPlan, TimelineScene } from './types'

/* ───────────────────────── format badge ───────────────────────── */

const mmss = (ms: number) => {
  const s = Math.floor(ms / 1000)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

export const drawFormatBadge = (ctx: Ctx2D, tMs: number, plan: ReelPlan) => {
  const label = `${plan.theme.label}  ${mmss(tMs)}`
  ctx.save()
  ctx.font = `700 26px ${FONT_MONO}`
  const w = ctx.measureText(label).width + 90
  ctx.translate(58, 236)
  sticker(ctx, () => { ctx.beginPath(); ctx.roundRect(0, 0, w, 48, 24) }, { fill: C.void, lineWidth: 3, shadow: 5, shadowColor: plan.theme.primary })
  // slow 1.25 Hz soft pulse — a REC dot, not a strobe
  const pulse = 0.65 + 0.35 * Math.sin((tMs / 1000) * 2 * Math.PI * 1.25)
  ctx.fillStyle = rgba(C.blood, pulse)
  ctx.beginPath()
  ctx.arc(28, 24, 9, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = C.bone
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.fillText(label, 50, 26)
  ctx.restore()
}

/* ───────────────────────── brand logo (plate + corner bug) ───────────────────────── */

/** Logo on a sticker plate centred at (cx, cy). Plate is Bone, or Void for light logos on transparency. */
const drawLogoPlate = (
  ctx: Ctx2D,
  logo: ReelLogo,
  cx: number,
  cy: number,
  o: { maxW: number; maxH: number; padX: number; padY: number; lineWidth: number; shadow: number; shadowColor: string },
) => {
  const f = fitInside(logo.width, logo.height, o.maxW, o.maxH)
  if (!(f.w > 0 && f.h > 0)) return
  const w = f.w + o.padX * 2
  const h = f.h + o.padY * 2
  sticker(ctx, () => { ctx.beginPath(); ctx.roundRect(cx - w / 2, cy - h / 2, w, h, Math.min(26, h / 4)) }, {
    fill: logo.plate === 'void' ? C.void : C.bone,
    lineWidth: o.lineWidth,
    shadow: o.shadow,
    shadowColor: o.shadowColor,
  })
  ctx.save()
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  try {
    ctx.drawImage(logo.image, cx - f.w / 2, cy - f.h / 2, f.w, f.h)
  } catch {
    // a bitmap that can no longer be drawn leaves the bare plate; the wordmark below still carries the brand
  }
  ctx.restore()
}

/** Small brand logo in the top-right corner of every scene, mirroring the format badge on the left. */
export const drawBrandBug = (ctx: Ctx2D, plan: ReelPlan) => {
  const logo = plan.brand.logo
  if (!logo) return
  const f = fitInside(logo.width, logo.height, 150, 40)
  if (!(f.w > 0)) return
  const { secondary } = endCardColours(plan.brand, plan.theme.primary)
  const w = f.w + 24
  drawLogoPlate(ctx, logo, REEL_W - 58 - w / 2, 260, { maxW: 150, maxH: 40, padX: 12, padY: 8, lineWidth: 3, shadow: 5, shadowColor: secondary ?? plan.theme.secondary })
}

/* ───────────────────────── on-screen text ───────────────────────── */

const ON_SCREEN_Y = 395

export const drawOnScreenText = (ctx: Ctx2D, tMs: number, plan: ReelPlan, scene: TimelineScene) => {
  if (!scene.onScreenText) return
  const startMs = scene.startMs + (scene.index === 0 ? Math.max(0, plan.timeline.hook.endMs - scene.startMs) : 150)
  const local = (tMs - startMs) / 1000
  const out = (scene.endMs - tMs) / 1000
  if (local < 0 || out < 0) return
  const pin = springOut(local, 12, 8)
  const pout = clamp01(out / 0.18)
  const k = Math.max(0, pin) * (0.8 + 0.2 * pout)
  const qa = plan.theme.format === 'customer_qa'

  const { size, lines } = fitWrapped(ctx, scene.onScreenText.toUpperCase(), (s) => `800 ${s}px ${FONT_DISPLAY}`, 760, 2, 54, 30)
  const lh = size * 1.18
  const h = lines.length * lh + 52
  const w = Math.min(860, Math.max(...lines.map((l) => ctx.measureText(l).width)) + 80)

  ctx.save()
  ctx.globalAlpha *= pout
  ctx.translate(REEL_W / 2, ON_SCREEN_Y)
  ctx.rotate(qa ? 0.015 : -0.035 + Math.sin((tMs / 1000) * 1.3) * 0.006)
  ctx.scale(k, k)
  sticker(
    ctx,
    () => {
      ctx.beginPath()
      ctx.roundRect(-w / 2, -h / 2, w, h, qa ? 34 : 20)
      if (qa) {
        // speech-bubble tail
        ctx.moveTo(-w / 2 + 90, h / 2 - 2)
        ctx.lineTo(-w / 2 + 70, h / 2 + 52)
        ctx.lineTo(-w / 2 + 150, h / 2 - 2)
      }
    },
    { fill: C.bone, lineWidth: 5, shadow: 9, shadowColor: plan.theme.primary },
  )
  ctx.font = `800 ${size}px ${FONT_DISPLAY}`
  ctx.fillStyle = C.void
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  lines.forEach((l, i) => ctx.fillText(l, 0, (i - (lines.length - 1) / 2) * lh + 3))
  ctx.restore()
}

/* ───────────────────────── hook card ───────────────────────── */

const HOOK_LABEL = { question: 'THE QUESTION', shock: 'WAIT. WHAT?!', joke: 'HEAR ME OUT' } as const

export const drawHookCard = (ctx: Ctx2D, tMs: number, plan: ReelPlan) => {
  const { hook } = plan.timeline
  if (tMs < hook.startMs || tMs >= hook.endMs) return
  const style = plan.script.hookStyle
  const sec = tMs / 1000
  const pin = easeOutBack((tMs - hook.startMs) / 420, 1.9)
  const pout = easeInCubic((tMs - (hook.endMs - 340)) / 340)
  const slide = -(1 - Math.min(1, pin)) * 520 - pout * 520
  const x = 70
  const w = 940
  const y = 215
  const h = 340
  const shake = style === 'shock' ? Math.max(0, 1 - (tMs - hook.startMs) / 900) : 0

  const fill = style === 'question' ? C.bone : style === 'shock' ? C.candy : C.ecto
  const ink = C.void
  const accent = style === 'shock' ? C.blood : C.violet

  ctx.save()
  ctx.translate(REEL_W / 2, y + h / 2 + slide)
  ctx.translate(valueNoise(sec * 9, 3) * 10 * shake, valueNoise(sec * 9, 8) * 8 * shake)
  ctx.rotate(style === 'joke' ? -0.04 + Math.sin(sec * 3.2) * 0.012 : style === 'question' ? 0.012 : -0.015)
  ctx.translate(-REEL_W / 2, -(y + h / 2))

  const cardPath = () => {
    ctx.beginPath()
    if (style === 'shock') {
      // jagged "impact" edge
      const n = 26
      const pts: [number, number][] = []
      for (let k = 0; k < n; k++) {
        const f = k / n
        const perim = f * (2 * (w + h))
        let px: number
        let py: number
        if (perim < w) { px = x + perim; py = y }
        else if (perim < w + h) { px = x + w; py = y + (perim - w) }
        else if (perim < 2 * w + h) { px = x + w - (perim - w - h); py = y + h }
        else { px = x; py = y + h - (perim - 2 * w - h) }
        const inset = k % 2 ? 22 : 0
        const cx = x + w / 2
        const cy = y + h / 2
        const dx = cx - px
        const dy = cy - py
        const d = Math.hypot(dx, dy) || 1
        pts.push([px + (dx / d) * inset, py + (dy / d) * inset])
      }
      pts.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)))
      ctx.closePath()
    } else ctx.roundRect(x, y, w, h, style === 'joke' ? 48 : 28)
  }
  sticker(ctx, cardPath, { fill, lineWidth: 6, shadow: 14, shadowColor: C.void })

  // style tag
  ctx.font = `700 26px ${FONT_MONO}`
  const tag = HOOK_LABEL[style]
  const tw = ctx.measureText(tag).width + 48
  ctx.save()
  ctx.translate(x + 40, y - 6)
  ctx.rotate(-0.04)
  sticker(ctx, () => { ctx.beginPath(); ctx.roundRect(0, -22, tw, 44, 22) }, { fill: accent, lineWidth: 4, shadow: 5 })
  ctx.fillStyle = C.bone
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.fillText(tag, 24, 2)
  ctx.restore()

  // glyph sticker: ? / ! / star burst
  const gx = x + w - 96
  const gy = y + 78
  ctx.save()
  ctx.translate(gx, gy)
  ctx.rotate(0.12 + Math.sin(sec * 4) * 0.04)
  const gs = 1 + 0.06 * Math.sin(sec * 6)
  ctx.scale(gs, gs)
  sticker(ctx, () => pathStar(ctx, 0, 0, 78, style === 'joke' ? 60 : 46, style === 'question' ? 8 : 12), { fill: accent, lineWidth: 5, shadow: 7 })
  ctx.fillStyle = C.bone
  ctx.font = `900 84px ${FONT_DISPLAY}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(style === 'question' ? '?' : style === 'shock' ? '!' : 'HA', 0, 6)
  ctx.restore()

  // hook text
  const { size, lines } = fitWrapped(ctx, plan.script.hook, (s) => `700 ${s}px ${FONT_SANS}`, w - 220, 4, 60, 32)
  const lh = size * 1.14
  ctx.font = `700 ${size}px ${FONT_SANS}`
  ctx.fillStyle = ink
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  const top = y + h / 2 + 18 - (lines.length * lh) / 2
  lines.forEach((l, i) => ctx.fillText(l, x + 44, top + i * lh + lh / 2))
  ctx.restore()
}

/* ───────────────────────── brand end card ───────────────────────── */

export const drawEndCard = (
  ctx: Ctx2D,
  tMs: number,
  plan: ReelPlan,
  drawCreature: (ctx: Ctx2D, tMs: number) => void,
) => {
  const { endCard } = plan.timeline
  const local = Math.max(0, (tMs - endCard.startMs) / 1000)
  const sec = tMs / 1000
  const brand = plan.brand
  const { accent, secondary, branded } = endCardColours(brand, plan.theme.primary)

  const g = ctx.createLinearGradient(0, 0, 0, REEL_H)
  g.addColorStop(0, C.void)
  g.addColorStop(1, mixHex(C.crypt, accent, 0.18))
  ctx.fillStyle = g
  ctx.fillRect(0, 0, REEL_W, REEL_H)

  // slow sunburst: accent rays, and the brand secondary in the gaps between them
  ctx.save()
  ctx.translate(REEL_W / 2, 1000)
  const rays = 18
  const burst = (from: number, color: string, alpha: number) => {
    ctx.fillStyle = rgba(color, alpha)
    for (let k = from; k < rays; k += 2) {
      const a = (k / rays) * Math.PI * 2 + sec * 0.08
      ctx.beginPath()
      ctx.moveTo(0, 0)
      ctx.lineTo(Math.cos(a) * 2200, Math.sin(a) * 2200)
      ctx.lineTo(Math.cos(a + Math.PI / rays) * 2200, Math.sin(a + Math.PI / rays) * 2200)
      ctx.closePath()
      ctx.fill()
    }
  }
  burst(0, accent, 0.1)
  if (secondary) burst(1, secondary, 0.07)
  ctx.restore()

  drawCreature(ctx, tMs)

  const pop = (delay: number) => Math.max(0, springOut(local - delay, 12, 8))

  // logo plate above the wordmark (no logo, or one that failed to load: the wordmark alone, as before)
  const logo = brand.logo
  if (logo) {
    const k = pop(0.0)
    ctx.save()
    ctx.translate(REEL_W / 2, 280)
    ctx.scale(k, k)
    ctx.rotate(0.025)
    drawLogoPlate(ctx, logo, 0, 0, { maxW: 360, maxH: 180, padX: 30, padY: 30, lineWidth: 6, shadow: 12, shadowColor: secondary ?? accent })
    ctx.restore()
  }
  const nameY = logo ? 600 : 560

  // brand name
  const name = brand.name.toUpperCase()
  const nameFit = fitWrapped(ctx, name, (s) => `900 ${s}px ${FONT_DISPLAY}`, 900, 3, 120, 46)
  const nlh = nameFit.size * 1.12
  ctx.save()
  ctx.translate(REEL_W / 2, nameY)
  const kn = pop(0.0)
  ctx.scale(kn, kn)
  ctx.rotate(-0.02)
  ctx.font = `900 ${nameFit.size}px ${FONT_DISPLAY}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  nameFit.lines.forEach((l, i) =>
    stickerText(ctx, l, 0, (i - (nameFit.lines.length - 1) / 2) * nlh, { fill: C.bone, outlineWidth: nameFit.size * 0.2, shadow: accent, shadowOffset: nameFit.size * 0.07 }),
  )
  ctx.restore()

  // tagline
  if (brand.tagline) {
    const tl = fitWrapped(ctx, brand.tagline, (s) => `700 ${s}px ${FONT_SANS}`, 840, 2, 50, 30)
    ctx.save()
    ctx.globalAlpha *= clamp01((local - 0.2) / 0.3)
    ctx.translate(REEL_W / 2, nameY + (nameFit.lines.length * nlh) / 2 + 90 + (1 - easeOutCubic((local - 0.2) / 0.4)) * 30)
    ctx.font = `700 ${tl.size}px ${FONT_SANS}`
    ctx.fillStyle = C.bone
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    tl.lines.forEach((l, i) => ctx.fillText(l, 0, (i - (tl.lines.length - 1) / 2) * tl.size * 1.2))
    ctx.restore()
  }

  // CTA pill: brand primary (Ectoplasm when the brand gave none), hard shadow in the brand secondary, ink picked by contrast
  const cta = (brand.cta ?? plan.script.callToAction ?? '').trim()
  const pill = branded ? accent : C.ecto
  const ink = inkOn(pill)
  if (cta) {
    const kc = pop(0.42) * (1 + 0.025 * Math.sin(sec * 5))
    ctx.save()
    ctx.translate(REEL_W / 2, 1400)
    ctx.scale(kc, kc)
    ctx.font = `800 48px ${FONT_DISPLAY}`
    const ctaFont = (s: number) => `800 ${s}px ${FONT_DISPLAY}`
    const one = fitWrapped(ctx, cta.toUpperCase(), ctaFont, 760, 1, 48, 28)
    // a call to action too long for one line at the smallest size takes two lines, never a sentence cut in half
    const f = wrapLines(ctx, cta.toUpperCase(), 760).length <= 1 ? one : fitWrapped(ctx, cta.toUpperCase(), ctaFont, 760, 2, 40, 28)
    ctx.font = ctaFont(f.size)
    const lh = f.size * 1.15
    const h = f.lines.length > 1 ? Math.round(lh * f.lines.length + 56) : 116
    const w = f.lines.reduce((m, l) => Math.max(m, ctx.measureText(l).width), 0) + 150
    sticker(ctx, () => { ctx.beginPath(); ctx.roundRect(-w / 2, -h / 2, w, h, h / 2 > 58 ? 58 : h / 2) }, { fill: pill, lineWidth: 6, shadow: 10, shadowColor: secondary })
    ctx.fillStyle = ink
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    f.lines.forEach((l, i) => ctx.fillText(l, -w / 2 + 50, 4 + (i - (f.lines.length - 1) / 2) * lh))
    // arrow glyph (drawn, so it never depends on font coverage)
    ctx.strokeStyle = ink
    ctx.lineWidth = 9
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    const ax = w / 2 - 62
    ctx.beginPath()
    ctx.moveTo(ax - 22, 0)
    ctx.lineTo(ax + 22, 0)
    ctx.moveTo(ax + 4, -18)
    ctx.lineTo(ax + 24, 0)
    ctx.lineTo(ax + 4, 18)
    ctx.stroke()
    ctx.restore()
  }

  // two-tone rule: brand primary | brand secondary
  if (secondary) {
    const kr = pop(0.55)
    ctx.save()
    ctx.translate(REEL_W / 2, 1522)
    ctx.scale(kr, 1)
    ctx.fillStyle = accent
    ctx.beginPath()
    ctx.roundRect(-150, -5, 150, 10, [5, 0, 0, 5])
    ctx.fill()
    ctx.fillStyle = secondary
    ctx.beginPath()
    ctx.roundRect(0, -5, 150, 10, [0, 5, 5, 0])
    ctx.fill()
    ctx.restore()
  }

  // footer: provenance, honest about what made the reel
  ctx.save()
  ctx.globalAlpha *= clamp01((local - 0.6) / 0.4) * 0.8
  ctx.font = `700 26px ${FONT_MONO}`
  ctx.fillStyle = C.bone
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText('POSSESSED  /  EVERY PRODUCT JUST GOT A SOUL', REEL_W / 2, 1600)
  ctx.restore()
}

/* ───────────────────────── whip speed lines ───────────────────────── */

export const drawSpeedLines = (ctx: Ctx2D, strength: number, seed: number) => {
  if (strength <= 0.02) return
  ctx.save()
  ctx.fillStyle = rgba(C.bone, 0.22 * strength)
  for (let k = 0; k < 16; k++) {
    const y = 160 + hash01(k, seed, 77) * 1500
    const len = 380 + hash01(k, seed, 78) * 520
    const x = hash01(k, seed, 79) * (REEL_W - len / 2) - len / 4
    ctx.fillRect(x, y, len, 4 + hash01(k, seed, 80) * 6)
  }
  ctx.restore()
}

/* ───────────────────────── post: vignette, grain, cursed ───────────────────────── */

export const drawPost = (ctx: Ctx2D, tMs: number, plan: ReelPlan) => {
  ctx.save()
  const v = ctx.createRadialGradient(REEL_W / 2, REEL_H / 2, 520, REEL_W / 2, REEL_H / 2, 1250)
  v.addColorStop(0, rgba(C.void, 0))
  v.addColorStop(1, rgba(C.void, 0.62))
  ctx.fillStyle = v
  ctx.fillRect(0, 0, REEL_W, REEL_H)

  if (plan.cursed) {
    ctx.fillStyle = rgba(C.blood, 0.12)
    ctx.fillRect(0, 0, REEL_W, REEL_H)
  }

  // film grain ~6%: seeded tile, offset re-rolled 12x/s (deterministic from t)
  const tile = getGrainTile()
  if (tile) {
    const slice = Math.floor(tMs / (1000 / 12))
    const ox = Math.floor(hash01(slice, plan.seed, 1) * 256)
    const oy = Math.floor(hash01(slice, plan.seed, 2) * 256)
    const pat = ctx.createPattern(tile as CanvasImageSource, 'repeat')
    if (pat) {
      ctx.globalAlpha = 0.06
      ctx.globalCompositeOperation = 'overlay'
      ctx.translate(-ox, -oy)
      ctx.fillStyle = pat
      ctx.fillRect(ox, oy, REEL_W, REEL_H)
    }
  }
  ctx.restore()
}
