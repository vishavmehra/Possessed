/**
 * Haunted Calling Card renderer (F48): one Canvas 2D composition -> PNG. Local only: no network, no AI.
 * Creature art comes from the shared offscreen creature renderer (a real rigged frame); without WebGL the
 * plain cutout is used and `flatArt` says so. Every text box is recorded in `manifest` for checks.
 */
import type { Creature, Product } from '@shared/schemas'
import { getCardView, STAT_LABELS, statsFromSliders, type CardPattern } from '@shared/personalities'
import { contrastRatio, MIN_QR_CONTRAST } from '@/engine/ar/qr'
import { loadImage } from '@/services/images'
import { currentPalette, palette as basePalette, readToken } from '@/styles/tokens'
import { artShift, buildCardUrl, CARD_SIZES, filedOn, fitText, qrScale, QR_QUIET, specimenTag, tagLayout, TAG_FONT_SIZE, type CallingCardResult, type CardSize, type TextBox } from './callingCard'

/**
 * The creature is framed in a rect this many times taller than the visible well, then slid up so its face stays in
 * view (artShift). The well's edge crops the rest: the creature fills far more of the well than a fit-to-height
 * portrait (about 1.7 / 1.3 = 1.3 times the old zoom), like a collector card bust.
 */
const ART_OVERSCAN = 1.7

export interface RenderCardOptions {
  creature: Creature
  product: Product
  size?: CardSize
  origin: string
  onStep?: (i: number) => void
}

const fam = (token: `--${string}`, fallback: string) => readToken(token) || fallback

export async function renderCallingCard({ creature, product, size = 'feed', origin, onStep }: RenderCardOptions): Promise<CallingCardResult> {
  const { w: W, h: H } = CARD_SIZES[size]
  const url = buildCardUrl(origin, creature.id)
  const P = currentPalette()
  const lang = creature.voiceConfig.language
  const view = getCardView(creature.personalityCardId, lang, creature.cursedVariant)
  const DISPLAY = fam('--font-display', '"Unbounded Variable", sans-serif')
  const SANS = fam('--font-sans', '"Space Grotesk Variable", sans-serif')
  const MONO = fam('--font-mono', '"Space Mono", monospace')

  // 1 fonts: canvas silently falls back unless the faces are loaded first
  onStep?.(0)
  const catchphrase = creature.catchphrase?.trim() || ''
  const fontSpecs = [`700 80px ${DISPLAY}`, `500 32px ${SANS}`, `600 28px ${SANS}`, `700 24px ${MONO}`, `400 24px ${MONO}`]
  let fontsReady: boolean
  try {
    await Promise.race([
      Promise.all(fontSpecs.map((f) => document.fonts.load(f, `${creature.name} ${catchphrase} 0123`))),
      new Promise((_, rej) => setTimeout(() => rej(new Error('font timeout')), 4000)),
    ])
    fontsReady = fontSpecs.every((f) => document.fonts.check(f))
  } catch {
    fontsReady = false
  }

  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas 2D is unavailable.')
  const manifest: TextBox[] = []
  const measure = (font: (s: number) => string) => (t: string, s: number) => {
    ctx.font = font(s)
    return ctx.measureText(t).width
  }
  const put = (key: string, text: string, x: number, y: number, size: number, font: string, color: string, align: CanvasTextAlign = 'left') => {
    ctx.font = font
    ctx.fillStyle = color
    ctx.textAlign = align
    ctx.textBaseline = 'top'
    ctx.fillText(text, x, y)
    const w = ctx.measureText(text).width
    manifest.push({ key, text, x: align === 'right' ? x - w : x, y, w, h: size * 1.2, size, font })
    return w
  }
  const F = {
    display: (s: number) => `700 ${s}px ${DISPLAY}`,
    sans: (s: number) => `500 ${s}px ${SANS}`,
    sansBold: (s: number) => `600 ${s}px ${SANS}`,
    mono: (s: number) => `400 ${s}px ${MONO}`,
    monoBold: (s: number) => `700 ${s}px ${MONO}`,
  }
  const [accent, second, deep] = view.palette

  // ── frame ──────────────────────────────────────────────────────────
  const SHADOW = 14
  const card = { x: 40, y: 40, w: W - 80 - SHADOW, h: H - 80 - SHADOW }
  const pad = 46
  const ix = card.x + pad
  const iw = card.w - pad * 2
  const iy = card.y + pad
  const ibottom = card.y + card.h - pad

  ctx.fillStyle = P.void
  ctx.fillRect(0, 0, W, H)
  sheen(ctx, 0, 0, W, H, accent, P.violet, 0.14)
  ctx.fillStyle = P.ink
  ctx.beginPath()
  ctx.roundRect(card.x + SHADOW, card.y + SHADOW, card.w, card.h, 40)
  ctx.fill()
  ctx.fillStyle = P.crypt
  ctx.beginPath()
  ctx.roundRect(card.x, card.y, card.w, card.h, 40)
  ctx.fill()
  ctx.save()
  ctx.clip()
  sheen(ctx, card.x, card.y, card.w, card.h, accent, second, 0.16)
  grain(ctx, card, P.bone, creature.id)
  ctx.restore()
  ctx.lineWidth = 6
  ctx.strokeStyle = P.bone
  ctx.beginPath()
  ctx.roundRect(card.x, card.y, card.w, card.h, 40)
  ctx.stroke()

  // ── header + footer ────────────────────────────────────────────────
  put('number', `No. ${String(view.number).padStart(2, '0')} · ${creature.cursedVariant ? 'CURSED' : view.rarity.toUpperCase()}`, ix, iy, 24, F.monoBold(24), P.ash)
  put('wordmark', 'POSSESSED', ix + iw, iy - 2, 28, F.display(28), P.bone, 'right')
  const footY = ibottom - 26
  put('tagline', 'EVERY PRODUCT ON EARTH JUST GOT A SOUL', ix, footY, 22, F.mono(22), P.dust)
  put('filed', `FILED ${filedOn(creature.createdAt)}`, ix + iw, footY, 22, F.mono(22), P.dust, 'right')

  // ── bottom block: QR right, catchphrase + stats left ───────────────
  onStep?.(2)
  const QRCode = (await import('qrcode')).default
  const qr = QRCode.create(url, { errorCorrectionLevel: 'Q' })
  const n = qr.modules.size
  const { scale, side } = qrScale(n, size === 'story' ? 340 : 300)
  const blockBottom = footY - 34
  const qrX = Math.round(ix + iw - side)
  const qrY = Math.round(blockBottom - side - 40)
  const qrDark = P.void
  const qrLight = P.bone
  const contrast = contrastRatio(qrDark, qrLight)
  const [dark, light] = contrast >= MIN_QR_CONTRAST ? [qrDark, qrLight] : [basePalette.void, basePalette.bone]
  ctx.fillStyle = light
  ctx.beginPath()
  ctx.roundRect(qrX, qrY, side, side, scale * 2)
  ctx.fill()
  ctx.fillStyle = dark
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) if (qr.modules.get(r, c)) ctx.fillRect(qrX + (c + QR_QUIET) * scale, qrY + (r + QR_QUIET) * scale, scale, scale)
  put('qrLabel', 'SCAN TO WAKE IT', qrX + side, qrY + side + 12, 22, F.monoBold(22), P.bone, 'right')

  const colW = iw - side - 44
  const statsTop = blockBottom - 4 * 52 + 8
  const stats = statsFromSliders(creature.sliders)
  ;(Object.keys(STAT_LABELS) as Array<keyof typeof STAT_LABELS>).forEach((k, i) => {
    const y = statsTop + i * 52
    const v = Math.round(stats[k] ?? 0)
    put(`stat.${k}`, STAT_LABELS[k].toUpperCase(), ix, y, 22, F.mono(22), P.ash)
    put(`stat.${k}.value`, String(v), ix + colW, y - 2, 24, F.monoBold(24), P.bone, 'right')
    ctx.fillStyle = P.slab
    ctx.beginPath()
    ctx.roundRect(ix, y + 30, colW, 10, 5)
    ctx.fill()
    ctx.fillStyle = accent
    ctx.beginPath()
    ctx.roundRect(ix, y + 30, Math.max(10, (colW * v) / 100), 10, 5)
    ctx.fill()
  })

  let blockTop = Math.min(qrY, statsTop)
  if (catchphrase) {
    const quoted = `“${catchphrase}”`
    const fit = fitText(quoted, colW, measure(F.sans), size === 'story' ? 38 : 34, 24, size === 'story' ? 4 : 3)
    const lh = Math.round(fit.size * 1.32)
    const top = statsTop - 26 - fit.lines.length * lh
    fit.lines.forEach((l, i) => put(`catchphrase.${i}`, l, ix, top + i * lh, fit.size, F.sans(fit.size), P.bone))
    blockTop = Math.min(blockTop, top)
  }

  // ── identity: name, product, personality pill ─────────────────────
  const pillH = 56
  const pillTop = blockTop - 34 - pillH
  const pillText = view.name
  ctx.font = F.sansBold(28)
  const pillW = Math.min(iw, ctx.measureText(pillText).width + 48)
  ctx.fillStyle = P.tomb
  ctx.beginPath()
  ctx.roundRect(ix, pillTop, pillW, pillH, pillH / 2)
  ctx.fill()
  ctx.lineWidth = 3
  ctx.strokeStyle = accent
  ctx.stroke()
  put('personality', pillText, ix + 24, pillTop + 13, 28, F.sansBold(28), P.bone)
  const voice = view.voiceSummary.toUpperCase()
  ctx.font = F.mono(22)
  if (pillW + 24 + ctx.measureText(voice).width <= iw) put('voice', voice, ix + pillW + 24, pillTop + 17, 22, F.mono(22), P.ash)

  const prod = fitText(`FROM ${product.name.toUpperCase()}`, iw, measure(F.mono), 26, 22, 2)
  const prodLh = Math.round(prod.size * 1.3)
  const prodTop = pillTop - 20 - prod.lines.length * prodLh
  prod.lines.forEach((l, i) => put(`product.${i}`, l, ix, prodTop + i * prodLh, prod.size, F.mono(prod.size), P.ash))

  const name = fitText(creature.name, iw, measure(F.display), size === 'story' ? 92 : 84, 40, 3)
  const nameLh = Math.round(name.size * 1.08)
  const nameTop = prodTop - 14 - name.lines.length * nameLh
  name.lines.forEach((l, i) => put(`name.${i}`, l, ix, nameTop + i * nameLh, name.size, F.display(name.size), P.bone))

  // ── art well + creature ────────────────────────────────────────────
  onStep?.(1)
  const well = { x: ix, y: iy + 54, w: iw, h: Math.max(160, nameTop - 30 - (iy + 54)) }
  ctx.save()
  ctx.beginPath()
  ctx.roundRect(well.x, well.y, well.w, well.h, 28)
  ctx.fillStyle = deep
  ctx.fill()
  ctx.clip()
  drawPattern(ctx, well, view.pattern, accent, second)
  const glow = ctx.createRadialGradient(well.x + well.w / 2, well.y + well.h * 0.62, 10, well.x + well.w / 2, well.y + well.h * 0.62, well.w * 0.62)
  glow.addColorStop(0, withAlpha(accent, 0.55))
  glow.addColorStop(1, withAlpha(accent, 0))
  ctx.fillStyle = glow
  ctx.fillRect(well.x, well.y, well.w, well.h)
  const image = await loadImage(product.cutout)
  const art = { x: well.x + 24, y: well.y + 24, w: well.w - 48, h: well.h - 36 }
  const bust = { ...art, y: art.y - artShift(product.faceAnchor.y, art.h, ART_OVERSCAN), h: art.h * ART_OVERSCAN }
  const flatArt = !(await drawCreature(ctx, product, creature, image, bust))
  if (flatArt) drawContain(ctx, image, art)
  ctx.restore()
  ctx.lineWidth = 4
  ctx.strokeStyle = P.ink
  ctx.beginPath()
  ctx.roundRect(well.x, well.y, well.w, well.h, 28)
  ctx.stroke()
  // stitched seam: the creature is sewn into its well (ink thread under bone thread, like the Stitch ritual)
  ctx.save()
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.roundRect(well.x + 12, well.y + 12, well.w - 24, well.h - 24, 18)
  ctx.setLineDash([16, 12])
  ctx.lineWidth = 6
  ctx.strokeStyle = withAlpha(P.ink, 0.85)
  ctx.stroke()
  ctx.lineWidth = 3
  ctx.strokeStyle = withAlpha(P.bone, 0.8)
  ctx.stroke()
  ctx.restore()
  tiedTag(ctx, put, 'tag.specimen', specimenTag(creature.id), well, P.bone, P.void, P.ink, F.monoBold(TAG_FONT_SIZE))
  if (creature.isDemo || product.isDemo) stamp(ctx, put, 'stamp.demo', 'DEMO SPECIMEN', well.x + 24, well.y + 24, P.candy, -4, F.monoBold(22))
  if (creature.cursedVariant) stamp(ctx, put, 'stamp.cursed', 'CURSED', well.x + well.w - 24, well.y + 24, P.blood, 5, F.monoBold(24), true)
  else if (creature.isFusion) stamp(ctx, put, 'stamp.fused', 'FUSED', well.x + well.w - 24, well.y + 24, P.violet, 5, F.monoBold(24), true)

  // ── press ──────────────────────────────────────────────────────────
  onStep?.(3)
  const blob = await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('The PNG could not be pressed.'))), 'image/png'))
  return {
    blob,
    width: W,
    height: H,
    url,
    manifest,
    flatArt,
    fontsReady,
    qr: { modules: n, scale, side, x: qrX, y: qrY, contrast: contrastRatio(dark, light), ecc: 'Q' },
  }
}

/** Draw a real rigged frame through the shared offscreen renderer. false = WebGL unavailable (caller draws flat). */
async function drawCreature(ctx: CanvasRenderingContext2D, product: Product, creature: Creature, image: HTMLImageElement, rect: { x: number; y: number; w: number; h: number }): Promise<boolean> {
  let dispose: (() => void) | undefined
  try {
    const [{ createCreatureFrameRenderer }, { createAnimator }, { motionFor }] = await Promise.all([
      import('@/engine/creature/frameRenderer'),
      import('@/engine/rig/animator'),
      import('@/engine/rig/motion'),
    ])
    const real = createCreatureFrameRenderer(product, creature, image, { quality: 'high', align: 0.25, padding: 0.03 })
    dispose = () => real.dispose()
    const anim = createAnimator({
      seed: creature.id,
      motion: motionFor(creature.personalityCardId, creature.sliders),
      eyeStyle: creature.appearance.eyeStyle,
      mouthStyle: creature.appearance.mouthStyle,
      reducedMotion: true,
    })
    const inputs = { emotion: 'smug' as const, awake: true, cursed: creature.cursedVariant, pointer: { x: 0.08, y: -0.05 } }
    let pose = anim.update(0, inputs)
    // settle the emotion blend, then wait for open eyes (never print a mid-blink portrait)
    for (let t = 100; t <= 6000; t += 100) {
      pose = anim.update(t, inputs)
      if (t >= 1200 && pose.blink < 0.05) break
    }
    real.draw(ctx, rect, pose)
    return true
  } catch {
    return false
  } finally {
    dispose?.()
  }
}

function drawContain(ctx: CanvasRenderingContext2D, img: HTMLImageElement, r: { x: number; y: number; w: number; h: number }) {
  const k = Math.min(r.w / img.naturalWidth, r.h / img.naturalHeight) * 0.92
  const w = img.naturalWidth * k
  const h = img.naturalHeight * k
  ctx.drawImage(img, r.x + (r.w - w) / 2, r.y + r.h - h, w, h)
}

function withAlpha(hex: string, a: number) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return hex
  const v = Number.parseInt(m[1], 16)
  return `rgba(${(v >> 16) & 255},${(v >> 8) & 255},${v & 255},${a})`
}

function sheen(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, a: string, b: string, alpha: number) {
  const g = ctx.createLinearGradient(x, y, x + w, y + h)
  g.addColorStop(0, withAlpha(a, 0))
  g.addColorStop(0.38, withAlpha(a, alpha))
  g.addColorStop(0.5, withAlpha(b, alpha * 0.8))
  g.addColorStop(0.62, withAlpha(a, 0))
  g.addColorStop(1, withAlpha(b, alpha * 0.5))
  ctx.fillStyle = g
  ctx.fillRect(x, y, w, h)
}

function grain(ctx: CanvasRenderingContext2D, r: { x: number; y: number; w: number; h: number }, color: string, seed: string) {
  let s = 0
  for (const ch of seed) s = (Math.imul(s, 31) + ch.charCodeAt(0)) >>> 0
  const rnd = () => ((s = (Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x9e3779b9) >>> 0) / 4294967296)
  ctx.fillStyle = withAlpha(color, 0.06)
  for (let i = 0; i < 3200; i++) ctx.fillRect(r.x + rnd() * r.w, r.y + rnd() * r.h, 1.5, 1.5)
}

function drawPattern(ctx: CanvasRenderingContext2D, r: { x: number; y: number; w: number; h: number }, p: CardPattern, a: string, b: string) {
  const A = withAlpha(a, 0.32)
  const B = withAlpha(b, 0.26)
  ctx.save()
  ctx.lineWidth = 3
  if (p === 'stripes' || p === 'sigils') {
    ctx.strokeStyle = A
    for (let d = -r.h; d < r.w; d += p === 'stripes' ? 30 : 22) {
      ctx.beginPath()
      ctx.moveTo(r.x + d, r.y + r.h)
      ctx.lineTo(r.x + d + r.h, r.y)
      ctx.stroke()
    }
    if (p === 'sigils') {
      ctx.strokeStyle = B
      for (let d = 0; d < r.w + r.h; d += 22) {
        ctx.beginPath()
        ctx.moveTo(r.x + d, r.y + r.h)
        ctx.lineTo(r.x + d - r.h, r.y)
        ctx.stroke()
      }
    }
  } else if (p === 'waves') {
    ctx.strokeStyle = A
    for (let rad = 20; rad < r.w * 1.2; rad += 26) {
      ctx.beginPath()
      ctx.arc(r.x + r.w / 2, r.y + r.h * 1.18, rad, Math.PI, Math.PI * 2)
      ctx.stroke()
    }
  } else if (p === 'checker') {
    ctx.fillStyle = A
    const s = 34
    for (let y = 0; y < r.h; y += s) for (let x = (y / s) % 2 ? s : 0; x < r.w; x += s * 2) ctx.fillRect(r.x + x, r.y + y, s, s)
  } else {
    const step = p === 'stars' ? 44 : 26
    for (let y = 0; y < r.h + step; y += step)
      for (let x = 0; x < r.w + step; x += step) {
        ctx.fillStyle = (x + y) % (step * 2) ? B : A
        ctx.beginPath()
        ctx.arc(r.x + x + ((y / step) % 2) * (step / 2), r.y + y, p === 'stars' ? 2.5 + ((x * 7 + y) % 3) : 3.4, 0, Math.PI * 2)
        ctx.fill()
      }
  }
  ctx.restore()
}

/** A paper specimen tag tied to the stitched seam in the well's bottom-left corner (string, hole, hard shadow). */
function tiedTag(
  ctx: CanvasRenderingContext2D,
  put: (key: string, text: string, x: number, y: number, size: number, font: string, color: string, align?: CanvasTextAlign) => number,
  key: string,
  text: string,
  well: { x: number; y: number; w: number; h: number },
  paper: string,
  textColor: string,
  edge: string,
  font: string,
) {
  ctx.font = font
  const t = tagLayout(well, ctx.measureText(text).width)
  const cx = t.x + t.w / 2
  const cy = t.y + t.h / 2
  // the string runs from the tag's hole to a knot on the stitched seam
  const knot = { x: well.x + 22, y: well.y + well.h - 22 }
  ctx.save()
  ctx.lineCap = 'round'
  ctx.strokeStyle = paper
  ctx.lineWidth = 3
  ctx.beginPath()
  ctx.moveTo(t.x + 20, cy)
  ctx.quadraticCurveTo(t.x - 4, cy + 26, knot.x, knot.y)
  ctx.stroke()
  ctx.fillStyle = paper
  ctx.beginPath()
  ctx.arc(knot.x, knot.y, 6, 0, Math.PI * 2)
  ctx.fill()
  ctx.lineWidth = 2
  ctx.strokeStyle = edge
  ctx.stroke()

  ctx.translate(cx, cy)
  ctx.rotate((-3 * Math.PI) / 180)
  const shape = () => {
    ctx.beginPath()
    ctx.moveTo(-t.w / 2 + 18, -t.h / 2)
    ctx.lineTo(t.w / 2, -t.h / 2)
    ctx.lineTo(t.w / 2, t.h / 2)
    ctx.lineTo(-t.w / 2 + 18, t.h / 2)
    ctx.lineTo(-t.w / 2, 0)
    ctx.closePath()
  }
  ctx.save()
  ctx.translate(4, 4)
  shape()
  ctx.fillStyle = withAlpha(edge, 0.9)
  ctx.fill()
  ctx.restore()
  shape()
  ctx.fillStyle = paper
  ctx.fill()
  ctx.lineWidth = 3
  ctx.strokeStyle = edge
  ctx.stroke()
  ctx.beginPath()
  ctx.arc(-t.w / 2 + 20, 0, 6, 0, Math.PI * 2)
  ctx.fillStyle = edge
  ctx.fill()
  ctx.translate(-cx, -cy)
  put(key, text, t.textX, t.textY, TAG_FONT_SIZE, font, textColor)
  ctx.restore()
}

function stamp(
  ctx: CanvasRenderingContext2D,
  put: (key: string, text: string, x: number, y: number, size: number, font: string, color: string, align?: CanvasTextAlign) => number,
  key: string,
  text: string,
  x: number,
  y: number,
  color: string,
  deg: number,
  font: string,
  alignRight = false,
) {
  ctx.font = font
  const size = Number.parseInt(/(\d+)px/.exec(font)?.[1] ?? '22', 10)
  const w = ctx.measureText(text).width + 28
  const h = size + 22
  const left = alignRight ? x - w : x
  ctx.save()
  ctx.translate(left + w / 2, y + h / 2)
  ctx.rotate((deg * Math.PI) / 180)
  ctx.fillStyle = withAlpha(basePalette.void, 0.72)
  ctx.fillRect(-w / 2, -h / 2, w, h)
  ctx.lineWidth = 3
  ctx.strokeStyle = color
  ctx.strokeRect(-w / 2, -h / 2, w, h)
  ctx.translate(-(left + w / 2), -(y + h / 2))
  put(key, text, left + 14, y + 11, size, font, color)
  ctx.restore()
}
