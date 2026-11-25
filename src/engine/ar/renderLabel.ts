/**
 * Haunted Label Kit, canvas renderer (browser only). Draws the pure layout from labelKit.ts into a 300 dpi
 * canvas: product cutout on a ritual stage, creature name, up to three facts (verified first, unverified ones say
 * so in words), the Haunt QR and the high-contrast texture band. Then, optionally, compiles that SAME canvas into
 * a MindAR target with the existing compile path (target.ts) and reports its quality honestly.
 *
 * Colours come from the print palette in @/styles/tokens (always the default theme: Midnight Mode is a screen
 * theme, paper is not). The creature's own accent (data, not a token) tints one stripe when it is a valid hex.
 */
import type { Creature, ImageRef, Product } from '@shared/schemas'
import QRCode from 'qrcode'
import { palette, readToken } from '@/styles/tokens'
import {
  ELLIPSIS,
  LABEL_DPI,
  layoutLabel,
  labelQualityAdvice,
  seededRandom,
  hashString,
  selectLabelFacts,
  withPngDpi,
  wrapWords,
  type LabelFact,
  type LabelLayout,
  type LabelQualityAdvice,
  type LabelSizeId,
  type MarkTone,
  type Rect,
  type TextureDensity,
} from './labelKit'
import { buildHauntUrl, generateHauntQr, type QrEcc, type QrResult } from './qr'
import { TargetCompileError, compileTrackingTarget, type CompileStage, type CompiledTarget } from './target'

export interface LabelArtInput {
  creature: Pick<Creature, 'id' | 'name'> & { isDemo?: boolean; appearance?: { accent?: string } }
  product: Pick<Product, 'name' | 'cutout' | 'facts'> & { isDemo?: boolean }
  size: LabelSizeId
  density?: TextureDensity
  /** origin the Haunt QR points at (default: current origin). Shopper path `/h/<creature id>`. */
  origin?: string
  /** reserved publish token (qr.ts) */
  token?: string
  /** default 'Q' (nothing covers the code) */
  ecc?: Extract<QrEcc, 'Q' | 'H'>
  /** an already decoded cutout; otherwise product.cutout is loaded */
  cutoutImage?: CanvasImageSource & { width: number; height: number }
}

export interface RenderedLabel {
  canvas: HTMLCanvasElement
  layout: LabelLayout
  qr: QrResult & { url: string }
  facts: LabelFact[]
  isDemo: boolean
  /** plain-language notes for the screen (QR colour fallback, shortened facts, no facts) */
  notes: string[]
  /** PNG with a 300 dpi pHYs chunk, so it prints at its real size */
  toPng(): Promise<Blob>
}

export class LabelRenderError extends Error {
  readonly code: 'cutout' | 'canvas' | 'qr'
  constructor(code: 'cutout' | 'canvas' | 'qr', message: string, options?: { cause?: unknown }) {
    super(message, options)
    this.name = 'LabelRenderError'
    this.code = code
  }
}

const HEX_RE = /^#[0-9a-f]{6}$/i
const FONT = {
  display: () => readToken('--font-display') || "'Unbounded Variable', 'Unbounded', system-ui, sans-serif",
  sans: () => readToken('--font-sans') || "'Space Grotesk Variable', 'Space Grotesk', system-ui, sans-serif",
  mono: () => readToken('--font-mono') || "'Space Mono', ui-monospace, monospace",
}
const toneColor = (t: MarkTone) => (t === 'ecto' ? palette.ecto : t === 'violet' ? palette.violet : palette.bone)

/** Best effort: wait for the shell's self-hosted fonts so the first render does not use a fallback face. */
async function ensureFonts(): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts) return
  const loads = [`800 64px ${FONT.display()}`, `600 32px ${FONT.sans()}`, `400 24px ${FONT.mono()}`, `700 24px ${FONT.mono()}`]
  await Promise.all(loads.map((f) => document.fonts.load(f).catch(() => []))).catch(() => undefined)
}

async function decodeBlob(blob: Blob): Promise<ImageBitmap> {
  return createImageBitmap(blob)
}

async function loadImageRef(ref: ImageRef): Promise<ImageBitmap> {
  let blob: Blob
  if (ref.kind === 'url') {
    const res = await fetch(ref.url)
    if (!res.ok) throw new LabelRenderError('cutout', `The creature cutout could not be loaded (${res.status}).`)
    blob = await res.blob()
  } else {
    const { db } = await import('@/services/db')
    const rec = await db.blobs.get(ref.blobId)
    if (!rec) throw new LabelRenderError('cutout', 'The stored creature cutout could not be found.')
    blob = rec.blob
  }
  try {
    return await decodeBlob(blob)
  } catch (cause) {
    throw new LabelRenderError('cutout', 'The creature cutout could not be read as an image.', { cause })
  }
}

function roundRect(ctx: CanvasRenderingContext2D, r: Rect, radius: number) {
  ctx.beginPath()
  ctx.roundRect(r.x, r.y, r.w, r.h, radius)
}

/** Largest font (step 2 px) whose wrap fits `maxLines` without truncation; else the smallest, truncated by words. */
function fitText(
  ctx: CanvasRenderingContext2D,
  text: string,
  font: (px: number) => string,
  maxWidth: number,
  maxLines: number,
  maxPx: number,
  minPx: number,
  maxHeight: (px: number, lines: number) => boolean = () => true,
): { px: number; lines: string[]; truncated: boolean } {
  const measure = (s: string) => ctx.measureText(s).width
  for (let px = maxPx; px >= minPx; px -= 2) {
    ctx.font = font(px)
    const w = wrapWords(text, maxWidth, measure, maxLines)
    if (!w.truncated && maxHeight(px, w.lines.length)) return { px, ...w }
  }
  ctx.font = font(minPx)
  return { px: minPx, ...wrapWords(text, maxWidth, measure, maxLines) }
}

function drawBands(ctx: CanvasRenderingContext2D, l: LabelLayout) {
  ctx.fillStyle = palette.void
  for (const b of l.bands) ctx.fillRect(b.rect.x, b.rect.y, b.rect.w, b.rect.h)
  ctx.lineCap = 'butt'
  for (const m of l.marks) {
    switch (m.kind) {
      case 'seam':
        ctx.strokeStyle = palette.ecto
        ctx.lineWidth = m.width
        ctx.setLineDash([m.dash, m.dash * 0.6])
        ctx.beginPath()
        ctx.moveTo(m.x1, m.y1)
        ctx.lineTo(m.x2, m.y2)
        ctx.stroke()
        ctx.setLineDash([])
        break
      case 'stitch': {
        ctx.strokeStyle = palette.bone
        ctx.lineWidth = m.width
        ctx.save()
        ctx.translate(m.cx, m.cy)
        ctx.rotate(m.angle)
        ctx.beginPath()
        ctx.moveTo(-m.half, -m.half)
        ctx.lineTo(m.half, m.half)
        ctx.moveTo(m.half, -m.half)
        ctx.lineTo(-m.half, m.half)
        ctx.stroke()
        ctx.restore()
        break
      }
      case 'block':
        ctx.fillStyle = toneColor(m.tone)
        ctx.fillRect(m.x, m.y, m.w, m.h)
        break
      case 'text':
        ctx.fillStyle = toneColor(m.tone)
        ctx.font = `700 ${m.fontPx}px ${FONT.mono()}`
        ctx.textBaseline = 'top'
        ctx.fillText(m.text, m.x, m.y + (m.h - m.fontPx) / 2, m.w)
        break
    }
  }
}

function drawStage(ctx: CanvasRenderingContext2D, r: Rect, cutout: CanvasImageSource & { width: number; height: number }, seed: string, accent: string) {
  ctx.save()
  roundRect(ctx, r, 28)
  ctx.fillStyle = palette.crypt
  ctx.fill()
  ctx.clip()
  // ritual circle: concentric rings with seeded, uneven tick marks (more trackable detail, never periodic)
  const rnd = seededRandom(hashString(`${seed}|stage`))
  const cx = r.x + r.w / 2
  const cy = r.y + r.h * 0.56
  const R = Math.min(r.w, r.h) * 0.44
  ctx.strokeStyle = palette.violet
  for (const [k, w] of [[1, 6], [0.86, 3], [0.62, 4]] as const) {
    ctx.lineWidth = w
    ctx.beginPath()
    ctx.arc(cx, cy, R * k, 0, Math.PI * 2)
    ctx.stroke()
  }
  ctx.strokeStyle = palette.bone
  for (let a = 0; a < Math.PI * 2; a += 0.05 + rnd() * 0.14) {
    const len = 10 + rnd() * 26
    ctx.lineWidth = 2 + Math.round(rnd() * 3)
    ctx.beginPath()
    ctx.moveTo(cx + Math.cos(a) * R * 0.88, cy + Math.sin(a) * R * 0.88)
    ctx.lineTo(cx + Math.cos(a) * (R * 0.88 + len), cy + Math.sin(a) * (R * 0.88 + len))
    ctx.stroke()
  }
  // accent stripe along the stage foot
  ctx.fillStyle = accent
  ctx.fillRect(r.x, r.y + r.h - 18, r.w, 18)

  // contain-fit cutout with a hard ink slab shadow (sticker grammar), no blur
  const pad = Math.min(r.w, r.h) * 0.07
  const s = Math.min((r.w - 2 * pad) / cutout.width, (r.h - 2 * pad - 18) / cutout.height)
  const w = cutout.width * s
  const h = cutout.height * s
  const x = r.x + (r.w - w) / 2
  const y = r.y + pad + (r.h - 2 * pad - 18 - h) / 2
  ctx.shadowColor = palette.ink
  ctx.shadowOffsetX = 14
  ctx.shadowOffsetY = 14
  ctx.shadowBlur = 0
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(cutout, x, y, w, h)
  ctx.restore()
  // tape on the top-left corner (rotated extent ~53 px, so it stays inside the stage and the safe area)
  ctx.save()
  ctx.translate(r.x + 60, r.y + 30)
  ctx.rotate(-0.5)
  ctx.globalAlpha = 0.85
  ctx.fillStyle = palette.bone
  ctx.fillRect(-60, -18, 120, 36)
  ctx.restore()
}

/** Renders the label artwork. Throws LabelRenderError (cutout unreadable, no canvas, QR failure) or HauntUrlError. */
export async function renderHauntedLabel(input: LabelArtInput): Promise<RenderedLabel> {
  const isDemo = Boolean(input.creature.isDemo || input.product.isDemo)
  const ecc = input.ecc ?? 'Q'
  const url = buildHauntUrl({ origin: input.origin, creatureId: input.creature.id, mode: 'shopper', token: input.token })
  const moduleCount = QRCode.create(url, { errorCorrectionLevel: ecc }).modules.size
  const layout = layoutLabel({ size: input.size, density: input.density, qrModules: moduleCount, seed: input.creature.id })
  const notes: string[] = []

  const [qr, cutout] = await Promise.all([
    generateHauntQr(
      { origin: input.origin, creatureId: input.creature.id, mode: 'shopper', token: input.token },
      { ecc, colors: { dark: palette.void, light: palette.bone }, pngWidth: layout.qr.box.w },
    ).catch((cause: unknown) => {
      throw new LabelRenderError('qr', 'The Haunt QR code could not be generated.', { cause })
    }),
    input.cutoutImage ? Promise.resolve(input.cutoutImage) : loadImageRef(input.product.cutout),
    ensureFonts(),
  ])
  if (qr.moduleCount !== moduleCount) throw new LabelRenderError('qr', 'The QR code size changed between layout and render.')
  if (qr.warnings.length) notes.push('The QR colours were replaced with Void on Bone so it stays scannable.')
  const qrImg = await decodeBlob(await (await fetch(qr.pngDataUrl)).blob())

  const { widthPx: W, heightPx: H } = layout.size
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new LabelRenderError('canvas', 'Canvas is not available in this browser.')
  const accent = input.creature.appearance?.accent && HEX_RE.test(input.creature.appearance.accent) ? input.creature.appearance.accent : palette.violet

  try {
    // paper
    ctx.fillStyle = palette.bone
    ctx.fillRect(0, 0, W, H)
    drawBands(ctx, layout)

    // header: creature name (display) + product name (sans)
    const hd = layout.header
    ctx.textBaseline = 'top'
    ctx.fillStyle = palette.void
    const subPx = 30
    const name = fitText(ctx, input.creature.name, (px) => `800 ${px}px ${FONT.display()}`, hd.w, 2, 96, 44, (px, n) => n * px * 1.05 + subPx * 1.3 <= hd.h)
    ctx.font = `800 ${name.px}px ${FONT.display()}`
    name.lines.forEach((line, i) => ctx.fillText(line, hd.x, hd.y + i * name.px * 1.05))
    ctx.font = `600 ${subPx}px ${FONT.sans()}`
    ctx.fillStyle = palette.slab
    const sub = wrapWords(input.product.name, hd.w, (s) => ctx.measureText(s).width, 1)
    if (sub.lines[0]) ctx.fillText(sub.lines[0], hd.x, hd.y + name.lines.length * name.px * 1.05 + 8)

    drawStage(ctx, layout.cutout, cutout, input.creature.id, accent)

    // specimen box
    const sp = layout.specimen
    roundRect(ctx, sp, 16)
    ctx.lineWidth = 5
    ctx.strokeStyle = palette.void
    ctx.stroke()
    const ix = sp.x + 24
    const iw = sp.w - 48
    let y = sp.y + 24
    ctx.fillStyle = palette.slab
    ctx.font = `700 24px ${FONT.mono()}`
    ctx.fillText('SPECIMEN', ix, y)
    y += 34
    ctx.fillStyle = palette.void
    const code = fitText(ctx, layout.specimenCode, (px) => `700 ${px}px ${FONT.mono()}`, iw, 1, 44, 24)
    ctx.fillText(code.lines[0] ?? layout.specimenCode, ix, y)
    y += code.px + 30
    if (isDemo) {
      ctx.save()
      ctx.translate(ix + 4, y)
      ctx.rotate(-0.06)
      ctx.strokeStyle = palette.blood
      ctx.fillStyle = palette.blood
      ctx.lineWidth = 5
      ctx.font = `700 30px ${FONT.mono()}`
      const t = 'DEMO SPECIMEN'
      const tw = Math.min(ctx.measureText(t).width, iw - 28)
      ctx.strokeRect(0, 0, tw + 28, 52)
      ctx.fillText(t, 14, 11, iw - 28)
      ctx.restore()
      y += 80
    }
    ctx.fillStyle = palette.void
    ctx.font = `700 30px ${FONT.mono()}`
    ctx.fillText('SCAN TO WAKE ME', ix, y, iw)
    y += 46
    ctx.fillStyle = palette.slab
    const hint = fitText(ctx, 'Point a phone camera at the code, then at this label.', (px) => `500 ${px}px ${FONT.sans()}`, iw, 4, 28, 20)
    hint.lines.forEach((line, i) => ctx.fillText(line, ix, y + i * hint.px * 1.25))
    // arrow toward the QR
    const ay = sp.y + sp.h - 30
    ctx.strokeStyle = palette.void
    ctx.lineWidth = 5
    ctx.beginPath()
    ctx.moveTo(sp.x + sp.w - 60, ay - 60)
    ctx.lineTo(sp.x + sp.w - 60, ay)
    ctx.moveTo(sp.x + sp.w - 78, ay - 18)
    ctx.lineTo(sp.x + sp.w - 60, ay)
    ctx.lineTo(sp.x + sp.w - 42, ay - 18)
    ctx.stroke()

    // QR, 1:1 whole pixels
    const q = layout.qr.box
    ctx.imageSmoothingEnabled = false
    if (qrImg.width !== q.w) notes.push('The QR image was scaled to fit; print at 100% and check it scans.')
    ctx.drawImage(qrImg, q.x, q.y, q.w, q.h)
    ctx.imageSmoothingEnabled = true

    // facts
    const facts = selectLabelFacts(input.product.facts)
    let shortened = false
    layout.factRows.forEach((row, i) => {
      ctx.strokeStyle = palette.void
      ctx.lineWidth = 3
      ctx.setLineDash([16, 10])
      ctx.beginPath()
      ctx.moveTo(row.x, row.y + 1.5)
      ctx.lineTo(row.x + row.w, row.y + 1.5)
      ctx.stroke()
      ctx.setLineDash([])
      const f = facts[i]
      if (!f) {
        if (i === 0) {
          ctx.fillStyle = palette.slab
          ctx.font = `600 30px ${FONT.sans()}`
          ctx.fillText('No product facts on file yet.', row.x, row.y + 18, row.w)
        }
        return
      }
      ctx.fillStyle = palette.slab
      ctx.font = `700 24px ${FONT.mono()}`
      const keyText = `${f.key.toUpperCase()}${f.verified ? '' : ' / NOT VERIFIED'}`
      const key = wrapWords(keyText, row.w, (s) => ctx.measureText(s).width, 1)
      ctx.fillText(key.lines[0] ?? ELLIPSIS, row.x, row.y + 12)
      ctx.fillStyle = palette.void
      const valueTop = row.y + 44
      const value = fitText(ctx, f.value, (px) => `600 ${px}px ${FONT.sans()}`, row.w, 2, 36, 24, (px, n) => n * px * 1.12 <= row.h - 44)
      shortened ||= value.truncated || key.truncated
      ctx.font = `600 ${value.px}px ${FONT.sans()}`
      value.lines.forEach((line, li) => ctx.fillText(line, row.x, valueTop + li * value.px * 1.12))
    })
    if (!facts.length) notes.push('This product has no facts yet, so the label shows none.')
    if (facts.some((f) => !f.verified)) notes.push('Unverified facts are printed with the words "not verified".')
    if (shortened) notes.push('A fact was shortened to fit the label (whole words only).')

    return {
      canvas,
      layout,
      qr,
      facts,
      isDemo,
      notes,
      toPng: async () => {
        const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'))
        if (!blob) throw new LabelRenderError('canvas', 'The label image could not be encoded.')
        const bytes = withPngDpi(new Uint8Array(await blob.arrayBuffer()), LABEL_DPI)
        return new Blob([bytes.slice().buffer as ArrayBuffer], { type: 'image/png' })
      },
    }
  } finally {
    qrImg.close()
    if (!input.cutoutImage && 'close' in cutout && typeof cutout.close === 'function') cutout.close()
  }
}

/* ───────────── render + compile ───────────── */

export type LabelBakeStage = 'rendering' | 'encoding' | CompileStage

export interface LabelBakeProgress {
  stage: LabelBakeStage
  /** 0..100, monotonic */
  percent: number
  message: string
}

export type LabelTargetResult =
  | { ok: true; compiled: CompiledTarget; advice: LabelQualityAdvice }
  | { ok: false; error: TargetCompileError; message: string }

export interface BakedLabel {
  label: RenderedLabel
  /** the PNG to print (300 dpi pHYs) */
  png: Blob
  /** the MindAR target compiled from the same pixels; absent when `compile: false` */
  target?: LabelTargetResult
}

export interface BakeOptions {
  /** default true. The PNG is still returned when the compile fails (target.ok === false). */
  compile?: boolean
  onProgress?: (p: LabelBakeProgress) => void
  signal?: AbortSignal
}

/**
 * Render the label, encode the PNG, then compile the same canvas into a .mind and grade it. Rejects only for
 * render failures and AbortError; a compile failure is reported in `target` so the PNG is never lost.
 */
export async function bakeHauntedLabel(input: LabelArtInput, opts: BakeOptions = {}): Promise<BakedLabel> {
  let last = 0
  const report = (stage: LabelBakeStage, percent: number, message: string) => {
    last = Math.max(last, Math.min(100, percent))
    opts.onProgress?.({ stage, percent: last, message })
  }
  const abortIfNeeded = () => {
    if (opts.signal?.aborted) throw new DOMException('Label bake aborted', 'AbortError')
  }
  report('rendering', 1, 'Drawing the label')
  const label = await renderHauntedLabel(input)
  abortIfNeeded()
  report('encoding', 8, 'Encoding the print file')
  const png = await label.toPng()
  abortIfNeeded()
  if (opts.compile === false) {
    report('done', 100, 'Label ready')
    return { label, png }
  }
  try {
    const compiled = await compileTrackingTarget(label.canvas, {
      sourceKind: 'upload',
      signal: opts.signal,
      onProgress: (p) => report(p.stage, 10 + p.percent * 0.9, p.message),
    })
    const advice = labelQualityAdvice({ level: compiled.quality.level, score: compiled.quality.score, featureCount: compiled.featureCount }, label.layout.density)
    return { label, png, target: { ok: true, compiled, advice } }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err
    const error = err instanceof TargetCompileError ? err : new TargetCompileError('compile-failed', 'Compiling the tracking target failed on this device.', { cause: err })
    report('done', 100, 'Label ready, tracking target failed')
    return { label, png, target: { ok: false, error, message: `${error.message} The label PNG is still ready to print.` } }
  }
}
