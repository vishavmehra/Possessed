/**
 * Haunted Calling Card (F48): pure helpers (sizes, URL, file name, text fitting, manifest checks).
 * The canvas renderer lives in renderCallingCard.ts so these stay testable without a DOM.
 */
import { isValidCreatureId } from '@/engine/ar/qr'
import { hashString } from '@shared/personalities'

export const CARD_SIZES = {
  feed: { w: 1080, h: 1350, label: 'Feed 4:5' },
  story: { w: 1080, h: 1920, label: 'Story 9:16' },
} as const
export type CardSize = keyof typeof CARD_SIZES

export const CARD_STEPS = ['Loading fonts', 'Drawing the creature', 'Stamping the QR', 'Pressing the PNG'] as const

export interface CallingCardResult {
  blob: Blob
  width: number
  height: number
  url: string
  manifest: TextBox[]
  /** true when WebGL was unavailable and the plain cutout was drawn */
  flatArt: boolean
  fontsReady: boolean
  qr: { modules: number; scale: number; side: number; x: number; y: number; contrast: number; ecc: 'Q' }
}

/** Smallest text allowed on a 1080-wide card (readable on a phone feed). */
export const MIN_CARD_FONT = 22
/** QR side in px must be at least this (scannable from a phone screen). */
export const MIN_QR_SIDE = 260
export const QR_QUIET = 4

/** The short shopper path the Haunt route serves (`/h/:creatureId`). Throws on an unsafe id. */
export function buildCardUrl(origin: string, creatureId: string): string {
  if (!isValidCreatureId(creatureId)) throw new Error('This creature id cannot be put in a QR code.')
  const base = new URL(origin)
  if (base.protocol !== 'https:' && base.protocol !== 'http:') throw new Error('Origin must be http(s).')
  return new URL(`/h/${creatureId}`, base.origin).href
}

/** localhost / loopback links cannot open on a phone. */
export function isLoopbackOrigin(origin: string): boolean {
  try {
    const h = new URL(origin).hostname
    return h === 'localhost' || h.endsWith('.localhost') || /^127\./.test(h) || h === '[::1]' || h === '0.0.0.0'
  } catch {
    return true
  }
}

/** "2026-11-18" from an ISO timestamp (falls back to the raw string). */
export const filedOn = (iso: string) => (/^\d{4}-\d{2}-\d{2}/.test(iso) ? iso.slice(0, 10) : iso)

export function cardFileName(name: string): string {
  const slug = name
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '')
  return `possessed-${slug || 'creature'}-calling-card.png`
}

/** Integer module scale so the QR (with its 4-module quiet zone) is >= MIN_QR_SIDE and close to `target`. */
export function qrScale(modules: number, target = 300): { scale: number; side: number } {
  const n = modules + QR_QUIET * 2
  const scale = Math.max(Math.ceil(MIN_QR_SIDE / n), Math.floor(target / n), 1)
  return { scale, side: scale * n }
}

export type Measure = (text: string, size: number) => number

const graphemes = (s: string): string[] => {
  const Seg = (Intl as unknown as { Segmenter?: new (l?: string, o?: { granularity: string }) => { segment(s: string): Iterable<{ segment: string }> } }).Segmenter
  return Seg ? Array.from(new Seg(undefined, { granularity: 'grapheme' }).segment(s), (x) => x.segment) : Array.from(s)
}

/** Greedy word wrap; a single word wider than the line is broken between graphemes (never mid-cluster). */
export function wrapText(text: string, size: number, maxW: number, measure: Measure): string[] {
  const lines: string[] = []
  let line = ''
  for (const word of text.trim().split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word
    if (measure(next, size) <= maxW) {
      line = next
      continue
    }
    if (line) lines.push(line)
    line = ''
    if (measure(word, size) <= maxW) {
      line = word
      continue
    }
    for (const g of graphemes(word)) {
      if (line && measure(line + g, size) > maxW) {
        lines.push(line)
        line = ''
      }
      line += g
    }
  }
  if (line) lines.push(line)
  return lines
}

/**
 * Shrink-to-fit on one line first (maxSize down to minSize), then wrap into up to `maxLines` lines at the
 * largest size that fits. Never truncates: past maxLines at minSize it returns every line (caller checks).
 */
export function fitText(text: string, maxW: number, measure: Measure, maxSize: number, minSize: number, maxLines = 2): { size: number; lines: string[] } {
  const clean = text.trim().replace(/\s+/g, ' ')
  for (let s = maxSize; s >= minSize; s -= 2) if (measure(clean, s) <= maxW) return { size: s, lines: [clean] }
  for (let s = maxSize; s >= minSize; s -= 2) {
    const lines = wrapText(clean, s, maxW, measure)
    if (lines.length <= maxLines) return { size: s, lines }
  }
  return { size: minSize, lines: wrapText(clean, minSize, maxW, measure) }
}

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

/** Font size of the specimen tag text (on the 1080 wide card; never below MIN_CARD_FONT). */
export const TAG_FONT_SIZE = 22

/** The short specimen number printed on the tied tag: stable per creature id ("SPEC 3F2A9"). */
export const specimenTag = (creatureId: string): string => `SPEC ${hashString(creatureId).toString(16).padStart(8, '0').slice(0, 5).toUpperCase()}`

/**
 * Box of the paper tag tied inside the bottom-left corner of the art well (before its small tilt).
 * `textW` is the measured width of the tag text; `textX/textY` is where the text is drawn (left, top).
 */
export function tagLayout(well: Rect, textW: number): Rect & { textX: number; textY: number } {
  const h = TAG_FONT_SIZE + 24
  const w = Math.ceil(textW) + 14 + 40 // right padding + string-hole zone on the left
  const x = well.x + 44
  const y = well.y + well.h - 30 - h
  return { x, y, w, h, textX: x + 40, textY: y + 12 }
}

/**
 * The art well shows a window onto an over-tall creature frame (`overscan` times the well's height). This returns how
 * far (px, >= 0) the frame is moved up inside the well so the face (`faceY`, 0..1 from the top of the product) lands
 * near 55% of the well, never leaving it, and the creature never floats above the well's bottom edge.
 */
export function artShift(faceY: number, visibleH: number, overscan: number): number {
  const y = Math.min(1, Math.max(0, Number.isFinite(faceY) ? faceY : 0.5))
  const want = y * overscan * visibleH - 0.55 * visibleH
  return Math.min(Math.max(0, want), Math.max(0, overscan - 1) * visibleH)
}

export interface TextBox {
  key: string
  text: string
  x: number
  y: number
  w: number
  h: number
  size: number
  font: string
}

/** Problems with a rendered card: boxes outside the canvas or text below the minimum size. Empty = ok. */
export function checkManifest(boxes: readonly TextBox[], w: number, h: number): string[] {
  const out: string[] = []
  for (const b of boxes) {
    if (b.size < MIN_CARD_FONT) out.push(`${b.key}: ${b.size}px is below ${MIN_CARD_FONT}px`)
    if (b.x < 0 || b.y < 0 || b.x + b.w > w + 0.5 || b.y + b.h > h + 0.5) out.push(`${b.key}: outside the card`)
  }
  return out
}
