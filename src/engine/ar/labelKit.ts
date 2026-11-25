/**
 * Haunted Label Kit, pure layout maths (docs/_handoff/FEATURE-PROPOSALS.md N1 / J3).
 *
 * A printable specimen label for a creature: cutout, name, up to three product facts, the Haunt QR and a
 * high-contrast texture band whose only job is to give MindAR feature points (docs/17 A6.4 "use a textured
 * printed label"). Everything here is a pure function of its inputs: no DOM, no canvas, no randomness that a
 * test cannot reproduce (texture marks come from a seeded PRNG keyed on the creature id).
 *
 * Units: device pixels at LABEL_DPI (300). The canvas IS the trim size. The outer BLEED band may be cut off by
 * the trimmer or a printer's margin, so only background and non-text texture marks enter it; all text, the
 * cutout and the QR sit inside the SAFE rect.
 */
import type { ProductFact } from '@shared/schemas'
import { QR_QUIET_ZONE } from './qr'
import type { QualityLevel } from './quality'

export const LABEL_DPI = 300
export const MM_PER_INCH = 25.4
/** print bleed band, mm from the trim edge (no text in here) */
export const LABEL_BLEED_MM = 3
/** safe-area inset, mm from the trim edge (bleed plus 2 mm of slack) */
export const LABEL_SAFE_MM = 5
/** minimum printed side of the QR SYMBOL (modules only, quiet zone excluded) */
export const MIN_QR_SYMBOL_MM = 22
export const MAX_LABEL_FACTS = 3

export const mmToPx = (mm: number, dpi = LABEL_DPI) => (mm / MM_PER_INCH) * dpi
export const pxToMm = (px: number, dpi = LABEL_DPI) => (px / dpi) * MM_PER_INCH

export type LabelSizeId = 'a6' | 'us-4x6'

export interface LabelSize {
  id: LabelSizeId
  /** human name for a size picker */
  name: string
  widthMm: number
  heightMm: number
  widthPx: number
  heightPx: number
}

/** A6 = 105 x 148 mm, US 4x6 = 4 x 6 in, both portrait at 300 dpi. Pixel sizes are fixed by the acceptance spec. */
export const LABEL_SIZES: Readonly<Record<LabelSizeId, LabelSize>> = {
  a6: { id: 'a6', name: 'A6 (105 x 148 mm)', widthMm: 105, heightMm: 148, widthPx: 1240, heightPx: 1748 },
  'us-4x6': { id: 'us-4x6', name: 'US 4 x 6 in', widthMm: 101.6, heightMm: 152.4, widthPx: 1200, heightPx: 1800 },
}
export const LABEL_SIZE_IDS = Object.keys(LABEL_SIZES) as LabelSizeId[]

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

export const rectRight = (r: Rect) => r.x + r.w
export const rectBottom = (r: Rect) => r.y + r.h
/** `inner` lies fully inside `outer` (edges may touch). */
export const rectContains = (outer: Rect, inner: Rect) =>
  inner.x >= outer.x && inner.y >= outer.y && rectRight(inner) <= rectRight(outer) && rectBottom(inner) <= rectBottom(outer)
/** Interiors intersect (touching edges do not count). */
export const rectsOverlap = (a: Rect, b: Rect) =>
  a.x < rectRight(b) && b.x < rectRight(a) && a.y < rectBottom(b) && b.y < rectBottom(a)

/* ───────────── QR geometry ───────────── */

export interface QrGeometry {
  /** the square the QR PNG is drawn into, quiet zone included */
  box: Rect
  moduleCount: number
  quietZoneModules: number
  /** whole device pixels per module (crisp print, no 22/23 px module jitter) */
  pxPerModule: number
  /** printed side of the symbol (modules only) in mm */
  symbolMm: number
}

export const MIN_QR_MODULES = 21
export const MAX_QR_MODULES = 177

export function isValidModuleCount(n: number): boolean {
  return Number.isInteger(n) && n >= MIN_QR_MODULES && n <= MAX_QR_MODULES && (n - MIN_QR_MODULES) % 4 === 0
}

/** Smallest whole-pixel module size whose symbol is at least MIN_QR_SYMBOL_MM wide; box side includes the quiet zone. */
export function qrPixelSize(moduleCount: number, dpi = LABEL_DPI): { pxPerModule: number; boxPx: number; symbolMm: number } {
  if (!isValidModuleCount(moduleCount)) throw new RangeError(`Not a QR module count: ${moduleCount}`)
  const pxPerModule = Math.max(1, Math.ceil(mmToPx(MIN_QR_SYMBOL_MM, dpi) / moduleCount))
  return { pxPerModule, boxPx: pxPerModule * (moduleCount + 2 * QR_QUIET_ZONE), symbolMm: pxToMm(pxPerModule * moduleCount, dpi) }
}

/* ───────────── texture band ───────────── */

/** `dense` doubles the marks and adds side bands: the fix to try when the compiled quality is not good. */
export type TextureDensity = 'standard' | 'dense'

export type MarkTone = 'bone' | 'ecto' | 'violet'

export type TextureMark =
  /** a dashed stitched seam (axis-aligned, butt caps) */
  | { kind: 'seam'; x1: number; y1: number; x2: number; y2: number; width: number; dash: number }
  /** an X stitch across a seam */
  | { kind: 'stitch'; cx: number; cy: number; half: number; angle: number; width: number }
  /** a filled data block */
  | { kind: 'block'; x: number; y: number; w: number; h: number; tone: MarkTone }
  /** a specimen number (top-left box, mono). Always inside the safe area. */
  | { kind: 'text'; x: number; y: number; w: number; h: number; text: string; fontPx: number; tone: MarkTone }

export function markBounds(m: TextureMark): Rect {
  switch (m.kind) {
    case 'seam': {
      // seams are axis-aligned and drawn with butt caps, so the stroke only widens them across their axis
      const padX = m.x1 === m.x2 ? m.width / 2 : 0
      const padY = m.y1 === m.y2 ? m.width / 2 : 0
      return { x: Math.min(m.x1, m.x2) - padX, y: Math.min(m.y1, m.y2) - padY, w: Math.abs(m.x2 - m.x1) + 2 * padX, h: Math.abs(m.y2 - m.y1) + 2 * padY }
    }
    case 'stitch': {
      // an X rotated by any angle stays inside the circle of radius half*sqrt(2), plus the stroke
      const r = m.half * Math.SQRT2 + m.width / 2
      return { x: m.cx - r, y: m.cy - r, w: 2 * r, h: 2 * r }
    }
    case 'block':
    case 'text':
      return { x: m.x, y: m.y, w: m.w, h: m.h }
  }
}

/** 32-bit FNV-1a. */
export function hashString(s: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

/** mulberry32: small, fast, deterministic. Returns floats in [0, 1). */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Decorative label serial derived from the creature id (same id, same serial). It is NOT product data. */
export function specimenCode(seed: string): string {
  const h = hashString(seed)
  const n = 1000 + (h % 9000)
  const tail = ((h >>> 13) % 1296).toString(36).toUpperCase().padStart(2, '0')
  return `SPC-${n}-${tail}`
}

/** Space Mono advance width is 0.6 em for every glyph (monospace). */
export const MONO_ADVANCE_EM = 0.6
export const monoWidth = (text: string, fontPx: number) => text.length * fontPx * MONO_ADVANCE_EM

export interface TextureBand {
  rect: Rect
  orientation: 'horizontal' | 'vertical'
}

/**
 * Seeded, non-repeating marks for every band. Non-repeating matters: MindAR matches local features, and a
 * periodic pattern makes many places look alike. Every mark stays inside its band; text marks also stay inside
 * `safe` (text never enters the bleed).
 */
export function textureMarks(bands: TextureBand[], safe: Rect, seed: string, density: TextureDensity): TextureMark[] {
  const rnd = seededRandom(hashString(`${seed}|${density}`))
  const between = (lo: number, hi: number) => lo + rnd() * (hi - lo)
  const dense = density === 'dense'
  const marks: TextureMark[] = []
  const tones: MarkTone[] = ['bone', 'bone', 'bone', 'ecto', 'violet']
  const pickTone = () => tones[Math.floor(rnd() * tones.length)]

  bands.forEach((band, bi) => {
    const r = band.rect
    const horizontal = band.orientation === 'horizontal'
    const len = horizontal ? r.w : r.h
    const thick = horizontal ? r.h : r.w
    // map (along, across) band coordinates to canvas coordinates
    const at = (along: number, across: number) => (horizontal ? { x: r.x + along, y: r.y + across } : { x: r.x + across, y: r.y + along })

    // 1. stitched seam through the band centre + X stitches with jittered spacing
    const mid = thick / 2
    const seamW = Math.max(3, Math.round(thick * 0.04))
    const a = at(0, mid)
    const b = at(len, mid)
    marks.push({ kind: 'seam', x1: a.x, y1: a.y, x2: b.x, y2: b.y, width: seamW, dash: Math.round(between(14, 22)) })
    const half = Math.max(5, Math.min(thick * 0.16, 18))
    const stitchW = Math.max(3, Math.round(half * 0.32))
    const reach = half * Math.SQRT2 + stitchW / 2
    // spacing scales with the stitch so X marks never pile into one another
    const step = dense ? [half * 2.3, half * 3.6] : [half * 2.9, half * 5]
    for (let s = reach + between(0, step[0]); s <= len - reach; s += between(step[0], step[1])) {
      const c = at(s, mid)
      marks.push({ kind: 'stitch', cx: c.x, cy: c.y, half, angle: between(-0.35, 0.35), width: stitchW })
    }

    // 2. specimen numbers (placed before the blocks so blocks can keep clear of them; horizontal bands only; inside both the band and the safe area)
    const texts: Rect[] = []
    if (horizontal) {
      const zone = intersect(r, safe)
      if (zone) {
        const fontPx = Math.round(Math.min(26, thick * 0.2))
        const lineH = Math.round(fontPx * 1.2)
        const n = dense ? 5 : 3
        for (let i = 0; i < n; i++) {
          const text = `${String(bi + 1).padStart(2, '0')}-${String(Math.floor(rnd() * 1000)).padStart(3, '0')}`
          const w = Math.ceil(monoWidth(text, fontPx))
          // spread numbers across the width: one per slot, jittered inside its slot
          const slotW = zone.w / n
          if (w > slotW - 4 || lineH > zone.h) continue
          const x = zone.x + i * slotW + between(0, slotW - w)
          // the lanes above and below the seam that are inside the safe zone and tall enough for one line
          const lanes = [
            [zone.y, Math.min(rectBottom(zone), r.y + mid - reach - 2) - lineH],
            [Math.max(zone.y, r.y + mid + reach + 2), rectBottom(zone) - lineH],
          ].filter(([lo, hi]) => hi >= lo)
          if (!lanes.length) continue
          const [yLo, yHi] = lanes[Math.floor(rnd() * lanes.length)]
          const y = between(yLo, yHi)
          texts.push({ x: x - 6, y: y - 6, w: w + 12, h: lineH + 12 })
          marks.push({ kind: 'text', x, y, w, h: lineH, text, fontPx, tone: rnd() < 0.7 ? 'bone' : 'ecto' })
        }
      }
    }
    // 3. data blocks in the two lanes either side of the seam
    const laneDepth = mid - reach - 4
    if (laneDepth >= 6) {
      const perPx = dense ? 1 / 26 : 1 / 44
      const count = Math.floor(len * perPx)
      for (let i = 0; i < count; i++) {
        const along = between(4, len - 4)
        const bl = Math.min(between(8, 44), len - 4 - along)
        const bd = between(6, Math.min(laneDepth, 34))
        if (bl < 6 || bd < 6) continue
        const upper = rnd() < 0.5
        // bd <= laneDepth keeps both ranges non-empty (lo <= hi)
        const across = upper ? between(2, mid - reach - 2 - bd) : between(mid + reach + 2, thick - 2 - bd)
        const p = at(along, across)
        const block: Rect = horizontal ? { x: p.x, y: p.y, w: bl, h: bd } : { x: p.x, y: p.y, w: bd, h: bl }
        if (texts.some((tr) => rectsOverlap(tr, block))) continue // keep the numbers legible
        marks.push({ kind: 'block', ...block, tone: pickTone() })
      }
    }

  })
  return marks
}

function intersect(a: Rect, b: Rect): Rect | null {
  const x = Math.max(a.x, b.x)
  const y = Math.max(a.y, b.y)
  const r = Math.min(rectRight(a), rectRight(b))
  const btm = Math.min(rectBottom(a), rectBottom(b))
  return r > x && btm > y ? { x, y, w: r - x, h: btm - y } : null
}

/* ───────────── layout ───────────── */

export interface LabelLayoutOptions {
  size: LabelSizeId
  /** modules per side of the Haunt QR (from the encoder). Default 33 (version 4). */
  qrModules?: number
  density?: TextureDensity
  /** seeds the texture marks; use the creature id */
  seed?: string
}

export interface LabelLayout {
  size: LabelSize
  dpi: number
  density: TextureDensity
  bleedPx: number
  safe: Rect
  /** creature name + product name */
  header: Rect
  /** the creature cutout stage */
  cutout: Rect
  /** specimen serial, demo stamp, scan prompt */
  specimen: Rect
  qr: QrGeometry
  facts: Rect
  /** one row per fact slot (always MAX_LABEL_FACTS rows; unused rows stay empty) */
  factRows: Rect[]
  bands: TextureBand[]
  marks: TextureMark[]
  specimenCode: string
}

/** The text and object boxes (everything that must stay in the safe area and never overlap). */
export const contentBoxes = (l: LabelLayout): Rect[] => [l.header, l.cutout, l.specimen, l.qr.box, l.facts]

export function layoutLabel(opts: LabelLayoutOptions): LabelLayout {
  const size = LABEL_SIZES[opts.size]
  if (!size) throw new RangeError(`Unknown label size: ${String(opts.size)}`)
  const density = opts.density ?? 'standard'
  const seed = opts.seed ?? size.id
  const W = size.widthPx
  const H = size.heightPx
  const px = (mm: number) => Math.round(mmToPx(mm))

  const bleedPx = px(LABEL_BLEED_MM)
  const inset = px(LABEL_SAFE_MM)
  const safe: Rect = { x: inset, y: inset, w: W - 2 * inset, h: H - 2 * inset }
  const gap = px(2)
  const bandH = px(12)

  const bands: TextureBand[] = [
    { rect: { x: 0, y: 0, w: W, h: bandH }, orientation: 'horizontal' },
    { rect: { x: 0, y: H - bandH, w: W, h: bandH }, orientation: 'horizontal' },
  ]
  if (density === 'dense') {
    // side bands live entirely outside the safe area (marks only, no text)
    const sideW = inset - px(1)
    bands.push(
      { rect: { x: 0, y: bandH, w: sideW, h: H - 2 * bandH }, orientation: 'vertical' },
      { rect: { x: W - sideW, y: bandH, w: sideW, h: H - 2 * bandH }, orientation: 'vertical' },
    )
  }

  const x0 = safe.x
  const cw = safe.w
  const top = bandH + gap
  const bottom = H - bandH - gap
  const header: Rect = { x: x0, y: top, w: cw, h: px(15) }
  const factsH = px(30)
  const rowY = rectBottom(header) + gap
  const rowH = bottom - factsH - gap - rowY

  const qrModules = opts.qrModules ?? 33
  const { pxPerModule, boxPx, symbolMm } = qrPixelSize(qrModules)
  const rightW = Math.max(Math.round(cw * 0.36), boxPx)
  const cutout: Rect = { x: x0, y: rowY, w: cw - rightW - gap, h: rowH }
  const rightX = x0 + cw - rightW
  const qrBox: Rect = { x: x0 + cw - boxPx, y: rowY + rowH - boxPx, w: boxPx, h: boxPx }
  const specimen: Rect = { x: rightX, y: rowY, w: rightW, h: rowH - boxPx - gap }
  if (cutout.w < px(30) || specimen.h < px(15)) throw new RangeError(`QR with ${qrModules} modules does not fit a ${size.name} label`)

  const facts: Rect = { x: x0, y: bottom - factsH, w: cw, h: factsH }
  const rowGap = px(1)
  const fr = (factsH - rowGap * (MAX_LABEL_FACTS - 1)) / MAX_LABEL_FACTS
  const factRows = Array.from({ length: MAX_LABEL_FACTS }, (_, i) => ({ x: x0, y: facts.y + i * (fr + rowGap), w: cw, h: fr }))

  return {
    size,
    dpi: LABEL_DPI,
    density,
    bleedPx,
    safe,
    header,
    cutout,
    specimen,
    qr: { box: qrBox, moduleCount: qrModules, quietZoneModules: QR_QUIET_ZONE, pxPerModule, symbolMm },
    facts,
    factRows,
    bands,
    marks: textureMarks(bands, safe, seed, density),
    specimenCode: specimenCode(seed),
  }
}

/* ───────────── facts and text ───────────── */

export interface LabelFact {
  key: string
  value: string
  verified: boolean
}

/** Up to `max` facts with a key and a value: verified ones first, original order kept inside each group. */
export function selectLabelFacts(facts: readonly ProductFact[] | undefined, max = MAX_LABEL_FACTS): LabelFact[] {
  const usable = (facts ?? [])
    .map((f) => ({ key: f.key.trim(), value: f.value.trim(), verified: f.verified }))
    .filter((f) => f.key && f.value)
  return [...usable.filter((f) => f.verified), ...usable.filter((f) => !f.verified)].slice(0, Math.max(0, max))
}

export const ELLIPSIS = '…'

export interface WrappedText {
  lines: string[]
  /** some words did not fit; the last line ends with ELLIPSIS (or there are no lines when nothing fit) */
  truncated: boolean
}

/**
 * Greedy word wrap into at most `maxLines` lines of `maxWidth`. Never splits a word: a word that does not fit
 * ends the text with an ellipsis instead. `measure` is ctx.measureText(..).width in the renderer, or monoWidth.
 */
export function wrapWords(text: string, maxWidth: number, measure: (s: string) => number, maxLines: number): WrappedText {
  const words = text.split(/\s+/).filter(Boolean)
  const lines: string[] = []
  let i = 0
  while (i < words.length && lines.length < maxLines) {
    let line = words[i]
    if (measure(line) > maxWidth) break
    i++
    while (i < words.length && measure(`${line} ${words[i]}`) <= maxWidth) line = `${line} ${words[i++]}`
    lines.push(line)
  }
  if (i >= words.length) return { lines, truncated: false }
  // add the ellipsis to the last line, dropping whole words until it fits
  while (lines.length) {
    const last = lines[lines.length - 1]
    if (measure(last + ELLIPSIS) <= maxWidth) {
      lines[lines.length - 1] = last + ELLIPSIS
      return { lines, truncated: true }
    }
    const cut = last.lastIndexOf(' ')
    if (cut > 0) lines[lines.length - 1] = last.slice(0, cut)
    else lines.pop()
  }
  return { lines, truncated: true }
}

/* ───────────── quality advice ───────────── */

export interface LabelQualityAdvice {
  level: QualityLevel
  /** the engine calls this level "good" (QualityLevel threshold in quality.ts) */
  meetsThreshold: boolean
  message: string
  /** set when re-rendering with a denser texture band is worth trying */
  suggestDensity?: TextureDensity
}

/**
 * Honest copy for the compiled label's quality. The score is a heuristic (quality.ts), so even "good" says to
 * test a printed copy.
 */
export function labelQualityAdvice(q: { level: QualityLevel; score: number; featureCount?: number }, density: TextureDensity): LabelQualityAdvice {
  const pct = Math.round(Math.max(0, Math.min(1, q.score)) * 100)
  const feats = q.featureCount === undefined ? '' : `, ${q.featureCount} feature points`
  const base = `Tracking estimate ${q.level} (${pct}/100${feats}).`
  if (q.level === 'good') {
    return { level: q.level, meetsThreshold: true, message: `${base} This is an estimate: test a printed copy before the demo.` }
  }
  if (density === 'standard') {
    return {
      level: q.level,
      meetsThreshold: false,
      message: `${base} Below the engine's "good" threshold. Try the dense texture band.`,
      suggestDensity: 'dense',
    }
  }
  return {
    level: q.level,
    meetsThreshold: false,
    message: `${base} Below the engine's "good" threshold even with the dense texture band. Print it and test, or track a photo of the real packaging.`,
  }
}

/* ───────────── files ───────────── */

/** `madame-squeez-a6.png` style names. */
export function labelFileName(name: string, size: LabelSizeId, ext: 'png' | 'mind'): string {
  const slug =
    name
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48)
      .replace(/-+$/, '') || 'creature'
  return `${slug}-label-${size}.${ext}`
}

/* ───────────── PNG print resolution ───────────── */

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

let crcTable: Uint32Array | null = null
export function crc32(bytes: Uint8Array): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256)
    for (let n = 0; n < 256; n++) {
      let c = n
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
      crcTable[n] = c >>> 0
    }
  }
  let c = 0xffffffff
  for (let i = 0; i < bytes.length; i++) c = crcTable[(c ^ bytes[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

/**
 * Writes (or replaces) the PNG `pHYs` chunk so the file prints at its real size (canvas.toBlob writes none, and
 * most print dialogs then assume 72 or 96 dpi). Returns a new array; throws on a non-PNG.
 */
export function withPngDpi(png: Uint8Array, dpi = LABEL_DPI): Uint8Array {
  if (png.length < 33 || PNG_SIGNATURE.some((b, i) => png[i] !== b)) throw new TypeError('Not a PNG file')
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength)
  const ppm = Math.round(dpi / 0.0254)
  const chunk = new Uint8Array(21)
  const cv = new DataView(chunk.buffer)
  cv.setUint32(0, 9)
  chunk.set([0x70, 0x48, 0x59, 0x73], 4) // "pHYs"
  cv.setUint32(8, ppm)
  cv.setUint32(12, ppm)
  chunk[16] = 1 // unit: metre
  cv.setUint32(17, crc32(chunk.subarray(4, 17)))

  const parts: Uint8Array[] = [png.subarray(0, 8)]
  let off = 8
  let inserted = false
  while (off + 12 <= png.length) {
    const len = view.getUint32(off)
    const end = off + 12 + len
    if (end > png.length) throw new TypeError('Truncated PNG chunk')
    const type = String.fromCharCode(png[off + 4], png[off + 5], png[off + 6], png[off + 7])
    if (type !== 'pHYs') parts.push(png.subarray(off, end))
    if (type === 'IHDR' && !inserted) {
      parts.push(chunk)
      inserted = true
    }
    off = end
    if (type === 'IEND') break
  }
  if (!inserted) throw new TypeError('PNG has no IHDR chunk')
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let o = 0
  for (const p of parts) {
    out.set(p, o)
    o += p.length
  }
  return out
}

/** Reads the pHYs resolution back (dpi, rounded), or null when absent. */
export function readPngDpi(png: Uint8Array): number | null {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength)
  let off = 8
  while (off + 12 <= png.length) {
    const len = view.getUint32(off)
    const type = String.fromCharCode(png[off + 4], png[off + 5], png[off + 6], png[off + 7])
    if (type === 'pHYs' && png[off + 16] === 1) return Math.round(view.getUint32(off + 8) * 0.0254)
    if (type === 'IEND') break
    off += 12 + len
  }
  return null
}
