/**
 * Brand Pitch Pack renderer (N7): paints a PitchLayout onto one A4 Canvas 2D page -> PNG. Local only: no network, no AI.
 * Bone paper with ink text (print and print-to-PDF friendly). Uses the base palette, not Midnight, so the printed
 * page never turns red. The creature comes from the shared offscreen renderer (a real rigged frame); without WebGL the
 * plain cutout is drawn and `flatArt` says so. Pattern: src/rituals/codex/rites/renderCallingCard.ts.
 */
import type { Creature, Fusion, ImageRef, Product } from '@shared/schemas'
import type { WhisperInsights } from '@shared/whispers'
import { contrastRatio, MIN_QR_CONTRAST } from '@/engine/ar/qr'
import { loadImage } from '@/services/images'
import { palette as P, readToken } from '@/styles/tokens'
import {
  buildPitchLayout,
  checkPitchLayout,
  pitchInputFrom,
  PITCH_QR_QUIET,
  type FontRole,
  type PitchLayout,
  type PitchSlot,
  type PitchStamp,
  type Rect,
  type StampTone,
  type TextTone,
} from './pitchPack'

export interface RenderPitchOptions {
  creature: Creature
  product: Product
  fusion?: Fusion | null
  /** the reel thumbnail (ReelRecord.thumbnailBlobId resolved by the screen) or a still ImageRef; omit when none exists */
  reelStill?: Blob | ImageRef | null
  insights?: WhisperInsights | null
  origin: string
  now?: Date
  onStep?: (i: number) => void
}

export interface PitchPackResult {
  blob: Blob
  width: number
  height: number
  url: string
  layout: PitchLayout
  /** checkPitchLayout problems with the REAL font metrics (empty = ok) */
  problems: string[]
  flatArt: boolean
  fontsReady: boolean
  /** a reel still was supplied but could not be decoded, so its slot was left out */
  reelFailed: boolean
  qrContrast: number
}

const fam = (token: `--${string}`, fallback: string) => readToken(token) || fallback

export async function renderPitchPack(o: RenderPitchOptions): Promise<PitchPackResult> {
  const { creature, product, onStep } = o
  const DISPLAY = fam('--font-display', '"Unbounded Variable", sans-serif')
  const SANS = fam('--font-sans', '"Space Grotesk Variable", sans-serif')
  const MONO = fam('--font-mono', '"Space Mono", monospace')
  const font = (role: FontRole, s: number) =>
    role === 'display' ? `700 ${s}px ${DISPLAY}` : role === 'sans' ? `500 ${s}px ${SANS}` : role === 'sansBold' ? `600 ${s}px ${SANS}` : role === 'mono' ? `400 ${s}px ${MONO}` : `700 ${s}px ${MONO}`

  // 1 fonts (canvas silently falls back unless the faces are loaded first)
  onStep?.(0)
  const roles: FontRole[] = ['display', 'sans', 'sansBold', 'mono', 'monoBold']
  let fontsReady: boolean
  try {
    await Promise.race([
      Promise.all(roles.map((r) => document.fonts.load(font(r, 32), `${creature.name} ${product.name} 0123`))),
      new Promise((_, rej) => setTimeout(() => rej(new Error('font timeout')), 4000)),
    ])
    fontsReady = roles.every((r) => document.fonts.check(font(r, 32)))
  } catch {
    fontsReady = false
  }

  // reel still decode first: a broken still drops the slot instead of leaving an empty frame
  let reelImg: CanvasImageSource | null = null
  let reelFailed = false
  if (o.reelStill) {
    try {
      reelImg = o.reelStill instanceof Blob ? await createImageBitmap(o.reelStill) : await loadImage(o.reelStill)
    } catch {
      reelFailed = true
    }
  }

  const QRCode = (await import('qrcode')).default
  const draft = pitchInputFrom({ creature, product, fusion: o.fusion, reelStill: !!reelImg, insights: o.insights, origin: o.origin, now: o.now ?? new Date() })
  const qrData = QRCode.create(draft.haunt.url, { errorCorrectionLevel: 'Q' })
  const input = { ...draft, haunt: { url: draft.haunt.url, modules: qrData.modules.size } }

  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas 2D is unavailable.')
  const measure = (t: string, role: FontRole, s: number) => {
    ctx.font = font(role, s)
    return ctx.measureText(t).width
  }
  const layout = buildPitchLayout(input, measure)
  canvas.width = layout.width
  canvas.height = layout.height
  const problems = checkPitchLayout(layout, input)

  const accent = /^#[0-9a-f]{6}$/i.test(creature.appearance.accent) ? creature.appearance.accent : P.violet
  const TONE: Record<TextTone, string> = { ink: P.ink, muted: P.rune, accent: P.ink }
  const STAMP: Record<StampTone, string> = { demo: P.candy, fiction: P.violet, cursed: P.blood, fused: P.violet }

  // paper
  ctx.fillStyle = P.bone
  ctx.fillRect(0, 0, layout.width, layout.height)
  ctx.fillStyle = accent
  ctx.fillRect(0, 0, layout.width, 14)
  for (const s of layout.sections) {
    if (s.id === 'header' || s.id === 'footer' || s.id === 'art') continue
    ctx.strokeStyle = withAlpha(P.ink, 0.14)
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(s.rect.x, s.rect.y - 12)
    ctx.lineTo(s.rect.x + s.rect.w, s.rect.y - 12)
    ctx.stroke()
  }

  // 2 creature art
  onStep?.(1)
  let flatArt = true
  const slot = (k: string) => layout.elements.find((e): e is PitchSlot => e.kind === 'slot' && e.key === k)
  const art = layout.sections.find((s) => s.id === 'art')?.rect
  if (art) {
    ctx.save()
    ctx.beginPath()
    ctx.roundRect(art.x, art.y, art.w, art.h, 20)
    ctx.fillStyle = P.crypt
    ctx.fill()
    ctx.clip()
    const glow = ctx.createRadialGradient(art.x + art.w / 2, art.y + art.h * 0.62, 10, art.x + art.w / 2, art.y + art.h * 0.62, art.w * 0.7)
    glow.addColorStop(0, withAlpha(accent, 0.45))
    glow.addColorStop(1, withAlpha(accent, 0))
    ctx.fillStyle = glow
    ctx.fillRect(art.x, art.y, art.w, art.h)
    const cut = slot('cutout')
    if (cut) {
      const image = await loadImage(product.cutout)
      flatArt = !(await drawCreature(ctx, product, creature, image, cut))
      if (flatArt) drawContain(ctx, image, cut)
    }
    ctx.restore()
    ctx.lineWidth = 4
    ctx.strokeStyle = P.ink
    ctx.beginPath()
    ctx.roundRect(art.x, art.y, art.w, art.h, 20)
    ctx.stroke()
  }

  const reel = slot('reel')
  if (reel && reelImg) {
    ctx.save()
    ctx.beginPath()
    ctx.roundRect(reel.x, reel.y, reel.w, reel.h, 10)
    ctx.clip()
    drawCover(ctx, reelImg, reel)
    ctx.restore()
    ctx.lineWidth = 3
    ctx.strokeStyle = P.ink
    ctx.beginPath()
    ctx.roundRect(reel.x, reel.y, reel.w, reel.h, 10)
    ctx.stroke()
  }

  // 3 QR: ink on bone with whole-pixel modules
  onStep?.(2)
  const q = slot('qr')
  const qrContrast = contrastRatio(P.ink, P.bone)
  if (q) {
    const n = qrData.modules.size
    const scale = layout.qr.scale
    ctx.fillStyle = qrContrast >= MIN_QR_CONTRAST ? P.bone : '#ffffff'
    ctx.fillRect(q.x, q.y, q.w, q.h)
    ctx.fillStyle = P.ink
    for (let r = 0; r < n; r++)
      for (let c = 0; c < n; c++) if (qrData.modules.get(r, c)) ctx.fillRect(q.x + (c + PITCH_QR_QUIET) * scale, q.y + (r + PITCH_QR_QUIET) * scale, scale, scale)
    ctx.lineWidth = 2
    ctx.strokeStyle = P.ink
    ctx.strokeRect(q.x + 1, q.y + 1, q.w - 2, q.h - 2)
  }

  // text + stamps
  ctx.textBaseline = 'top'
  ctx.textAlign = 'left'
  for (const e of layout.elements) {
    if (e.kind === 'text') {
      ctx.font = font(e.role, e.size)
      ctx.fillStyle = TONE[e.tone]
      // line box is size * 1.3: centre the glyphs in it
      ctx.fillText(e.text, e.x, e.y + (e.h - e.size) / 2)
      if (e.tone === 'accent') {
        ctx.fillStyle = accent
        ctx.fillRect(e.x - 12, e.y + 4, 4, e.h - 8)
      }
    } else if (e.kind === 'stamp') drawStamp(ctx, e, STAMP[e.tone], font('monoBold', e.size))
  }

  // 4 press
  onStep?.(3)
  const blob = await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('The PNG could not be pressed.'))), 'image/png'))
  if (reelImg && 'close' in reelImg && typeof reelImg.close === 'function') reelImg.close()
  return { blob, width: layout.width, height: layout.height, url: input.haunt.url, layout, problems, flatArt, fontsReady, reelFailed, qrContrast }
}

/** Filled stamp: void-ink text on a candy/violet/blood face (AA), slight tilt that stays inside its box. */
function drawStamp(ctx: CanvasRenderingContext2D, s: PitchStamp, color: string, f: string) {
  ctx.save()
  ctx.translate(s.x + s.w / 2, s.y + s.h / 2)
  ctx.rotate((-1.5 * Math.PI) / 180)
  ctx.fillStyle = color
  ctx.fillRect(-s.w / 2 + 2, -s.h / 2 + 2, s.w - 4, s.h - 4)
  ctx.lineWidth = 2
  ctx.strokeStyle = P.ink
  ctx.strokeRect(-s.w / 2 + 2, -s.h / 2 + 2, s.w - 4, s.h - 4)
  ctx.font = f
  ctx.fillStyle = P.void
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(s.text, 0, 1)
  ctx.restore()
  ctx.textAlign = 'left'
  ctx.textBaseline = 'top'
}

/** A real rigged frame through the shared offscreen renderer. false = WebGL unavailable (caller draws flat). */
async function drawCreature(ctx: CanvasRenderingContext2D, product: Product, creature: Creature, image: HTMLImageElement, rect: Rect): Promise<boolean> {
  let dispose: (() => void) | undefined
  try {
    const [{ createCreatureFrameRenderer }, { createAnimator }, { motionFor }] = await Promise.all([
      import('@/engine/creature/frameRenderer'),
      import('@/engine/rig/animator'),
      import('@/engine/rig/motion'),
    ])
    const real = createCreatureFrameRenderer(product, creature, image, { quality: 'high', align: 0.25, padding: 0.03, zoom: 1.2 })
    dispose = () => real.dispose()
    const anim = createAnimator({
      seed: creature.id,
      motion: motionFor(creature.personalityCardId, creature.sliders),
      eyeStyle: creature.appearance.eyeStyle,
      mouthStyle: creature.appearance.mouthStyle,
      reducedMotion: true,
    })
    const inputs = { emotion: 'smug' as const, awake: true, cursed: creature.cursedVariant, pointer: { x: 0.05, y: -0.04 } }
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

function drawContain(ctx: CanvasRenderingContext2D, img: HTMLImageElement, r: Rect) {
  const k = Math.min(r.w / img.naturalWidth, r.h / img.naturalHeight) * 0.92
  const w = img.naturalWidth * k
  const h = img.naturalHeight * k
  ctx.drawImage(img, r.x + (r.w - w) / 2, r.y + r.h - h, w, h)
}

function drawCover(ctx: CanvasRenderingContext2D, img: CanvasImageSource, r: Rect) {
  const iw = 'naturalWidth' in img ? img.naturalWidth : (img as { width: number }).width
  const ih = 'naturalHeight' in img ? img.naturalHeight : (img as { height: number }).height
  if (!iw || !ih) return
  const k = Math.max(r.w / iw, r.h / ih)
  ctx.drawImage(img, r.x + (r.w - iw * k) / 2, r.y + (r.h - ih * k) / 2, iw * k, ih * k)
}

function withAlpha(hex: string, a: number) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return hex
  const v = Number.parseInt(m[1], 16)
  return `rgba(${(v >> 16) & 255},${(v >> 8) & 255},${v & 255},${a})`
}
