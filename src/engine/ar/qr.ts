/**
 * Haunt QR (docs/06 §8.3): URL builder (shopper `/h/:id`) + print-grade QR generation (SVG and PNG data URL).
 *
 * Scanning rules we enforce: dark modules on a LIGHT background (never inverted), contrast >= 4.5:1,
 * 4-module quiet zone, error correction Q (H when a frame/logo is added). Brand colours are allowed only
 * when they pass; otherwise we fall back to Void-on-Bone and say so in `warnings`.
 *
 * NOTE (privacy, docs/16 §16): for a creature made on this device the id in the URL is the local database id, which
 * another phone cannot resolve. "Publish to the shelf" (worker/src/publish) gives the creature an opaque public id that
 * the owner can revoke; the seal then carries that id (`creatureId` below is whichever id the caller passes).
 * The optional `token` field is separate and unused by the shelf.
 */
import QRCode from 'qrcode'

/** Brand tokens (CLAUDE.md §5.3). */
export const BRAND = { void: '#0B0A10', crypt: '#17141F', ecto: '#B6FF3B', violet: '#8B5CF6', bone: '#F4EFE6' } as const

export type HauntMode = 'shopper' | 'owner'
export interface HauntUrlParts {
  creatureId: string
  mode: HauntMode
  token?: string
}

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/
const TOKEN_RE = /^[A-Za-z0-9_-]{8,128}$/

export class HauntUrlError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'HauntUrlError'
  }
}

export function isValidCreatureId(id: string): boolean {
  return ID_RE.test(id)
}

export interface BuildHauntUrlOptions {
  /** e.g. "https://possessed.example". Defaults to the current origin in the browser. */
  origin?: string
  creatureId: string
  mode?: HauntMode
  token?: string
}

/**
 * The path a mode opens (docs/06 §8.3, DESIGN_DIRECTION): shoppers scan `/h/<id>` (short = fewer QR modules, bare camera
 * page); the owner/studio view is `/haunt/<id>`. The path alone decides the mode, so a printed shopper code can
 * never open the owner view.
 */
export function hauntPath(creatureId: string, mode: HauntMode = 'shopper'): string {
  if (!isValidCreatureId(creatureId)) throw new HauntUrlError('Creature id may only contain letters, numbers, "_" and "-" (max 64).')
  return `/${mode === 'owner' ? 'haunt' : 'h'}/${creatureId}`
}

/** `<origin>/h/<creatureId>` for shoppers, `<origin>/haunt/<creatureId>` for the owner (+ `?t=<token>` once published). Throws HauntUrlError on bad input. */
export function buildHauntUrl(o: BuildHauntUrlOptions): string {
  if (!isValidCreatureId(o.creatureId)) throw new HauntUrlError('Creature id may only contain letters, numbers, "_" and "-" (max 64).')
  if (o.token !== undefined && !TOKEN_RE.test(o.token)) throw new HauntUrlError('Token may only contain letters, numbers, "_" and "-" (8-128).')
  const origin = o.origin ?? (typeof location !== 'undefined' ? location.origin : undefined)
  if (!origin) throw new HauntUrlError('An origin is required outside the browser.')
  let base: URL
  try {
    base = new URL(origin)
  } catch {
    throw new HauntUrlError('Origin must be an absolute URL such as https://example.com.')
  }
  if (base.protocol !== 'https:' && base.protocol !== 'http:') throw new HauntUrlError('Origin must be http(s).')
  const url = new URL(hauntPath(o.creatureId, o.mode), base.origin)
  if (o.token) url.searchParams.set('t', o.token)
  return url.toString()
}

/**
 * Inverse of buildHauntUrl. Returns null for anything that is not a well-formed Haunt link.
 * `/h/<id>` is always a shopper. `/haunt/<id>` is the owner unless it carries the legacy `?mode=shopper`
 * (codes printed before the short path existed keep working).
 */
export function parseHauntUrl(input: string, base = 'http://localhost'): HauntUrlParts | null {
  let url: URL
  try {
    url = new URL(input, base)
  } catch {
    return null
  }
  const m = /^\/(h|haunt)\/([^/]+)\/?$/.exec(url.pathname)
  if (!m) return null
  let id: string
  try {
    id = decodeURIComponent(m[2])
  } catch {
    return null
  }
  if (!isValidCreatureId(id)) return null
  const mode: HauntMode = m[1] === 'h' || url.searchParams.get('mode') === 'shopper' ? 'shopper' : 'owner'
  const token = url.searchParams.get('t') ?? undefined
  return { creatureId: id, mode, token: token && TOKEN_RE.test(token) ? token : undefined }
}

/* ───────────── colour / contrast ───────────── */

function parseHex(hex: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return null
  const n = parseInt(m[1], 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

/** WCAG relative luminance, 0..1. */
export function relativeLuminance(hex: string): number {
  const rgb = parseHex(hex)
  if (!rgb) return 0
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** WCAG contrast ratio, 1..21. Symmetric. */
export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a)
  const lb = relativeLuminance(b)
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}

export const MIN_QR_CONTRAST = 4.5

export interface QrColors {
  dark: string
  light: string
}

export const QR_PALETTES = {
  'void-on-bone': { dark: BRAND.void, light: BRAND.bone },
  'crypt-on-bone': { dark: BRAND.crypt, light: BRAND.bone },
  'void-on-ecto': { dark: BRAND.void, light: BRAND.ecto },
  // Ghost Violet on Bone is only ~3.7:1: it fails MIN_QR_CONTRAST on purpose, so it is not offered.
} as const satisfies Record<string, QrColors>
export type QrPaletteName = keyof typeof QR_PALETTES

export type QrWarning = 'contrast-too-low' | 'inverted-colors' | 'invalid-color'

/** Validates scan-safe colours; falls back to Void-on-Bone and reports why. Pure. */
export function resolveQrColors(colors?: Partial<QrColors>): { colors: QrColors; warnings: QrWarning[] } {
  const fallback = QR_PALETTES['void-on-bone']
  if (!colors || (colors.dark === undefined && colors.light === undefined)) return { colors: { ...fallback }, warnings: [] }
  const dark = colors.dark ?? fallback.dark
  const light = colors.light ?? fallback.light
  if (!parseHex(dark) || !parseHex(light)) return { colors: { ...fallback }, warnings: ['invalid-color'] }
  if (relativeLuminance(dark) >= relativeLuminance(light)) return { colors: { ...fallback }, warnings: ['inverted-colors'] }
  if (contrastRatio(dark, light) < MIN_QR_CONTRAST) return { colors: { ...fallback }, warnings: ['contrast-too-low'] }
  return { colors: { dark, light }, warnings: [] }
}

/* ───────────── generation ───────────── */

export type QrEcc = 'L' | 'M' | 'Q' | 'H'

export interface QrOptions {
  colors?: Partial<QrColors>
  /** default 'Q'; use 'H' when a logo/frame covers part of the code */
  ecc?: QrEcc
  /** PNG pixel width, an upper bound (default 1024: crisp at ~8 cm @ 300 dpi). Rounded DOWN to whole pixels per module. */
  pngWidth?: number
}

export interface QrResult {
  text: string
  svg: string
  pngDataUrl: string
  /** modules per side without the quiet zone */
  moduleCount: number
  quietZoneModules: number
  ecc: QrEcc
  colors: QrColors
  contrast: number
  warnings: QrWarning[]
}

export const QR_QUIET_ZONE = 4

export async function generateQr(text: string, opts: QrOptions = {}): Promise<QrResult> {
  if (!text || text.length > 1000) throw new HauntUrlError('QR text must be 1-1000 characters.')
  const { colors, warnings } = resolveQrColors(opts.colors)
  const ecc = opts.ecc ?? 'Q'
  const common = { errorCorrectionLevel: ecc, margin: QR_QUIET_ZONE, color: colors } as const
  const moduleCount = QRCode.create(text, { errorCorrectionLevel: ecc }).modules.size
  // WHOLE pixels per module. qrcode's `width` option would use a fractional scale (e.g. 22.76 px), giving modules of
  // uneven 22/23 px width: fine on screen, soft when printed. The PNG is therefore at most `pngWidth` wide.
  const scale = Math.max(2, Math.floor((opts.pngWidth ?? 1024) / (moduleCount + 2 * QR_QUIET_ZONE)))
  const [svg, pngDataUrl] = await Promise.all([
    QRCode.toString(text, { ...common, type: 'svg' }),
    QRCode.toDataURL(text, { ...common, scale }),
  ])
  return {
    text,
    svg,
    pngDataUrl,
    moduleCount,
    quietZoneModules: QR_QUIET_ZONE,
    ecc,
    colors,
    contrast: contrastRatio(colors.dark, colors.light),
    warnings,
  }
}

/** Convenience: build the Haunt URL and its QR in one go. */
export async function generateHauntQr(url: BuildHauntUrlOptions, opts?: QrOptions): Promise<QrResult & { url: string }> {
  const href = buildHauntUrl(url)
  return { ...(await generateQr(href, opts)), url: href }
}
