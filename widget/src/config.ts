/**
 * Pure configuration for the Possessed website widget (F57). No DOM access: everything here is unit-tested in node.
 * Only validated values leave this module: ids match ID_RE, colours are lowercase #rrggbb, positions are an enum.
 */

/** Mirrors isValidCreatureId in src/engine/ar/qr.ts (parity is asserted in config.test.ts). */
export const ID_RE = /^[A-Za-z0-9_-]{1,64}$/

/** Mirrors src/styles/tokens.css (parity is asserted in config.test.ts). The app's CSS variables do not exist on host pages. */
export const PALETTE = {
  void: '#0b0a10',
  crypt: '#17141f',
  slab: '#2b2638',
  ash: '#a79f94',
  bone: '#f4efe6',
  ink: '#050408',
  ecto: '#b6ff3b',
  violet: '#8b5cf6',
  candy: '#ff7a1a',
  blood: '#ff2e63',
} as const

export const ACCENT_NAMES = ['ecto', 'violet', 'candy', 'blood', 'bone'] as const
export const POSITIONS = ['bottom-right', 'bottom-left', 'top-right', 'top-left'] as const
export type Position = (typeof POSITIONS)[number]

/** Strict sandbox: see .kiro/specs/website-widget/design.md "Sandbox decision" for why each flag is needed. */
export const SANDBOX = 'allow-scripts allow-same-origin allow-forms'
export const ALLOW = 'camera; microphone; autoplay'

export interface WidgetConfig {
  creatureId: string
  position: Position
  accent: string
  /** void or bone, whichever contrasts more with the accent */
  ink: string
  origin: string
  still: boolean
  frameUrl: string
}

export type ParseResult = { ok: true; config: WidgetConfig; warnings: string[] } | { ok: false; error: string }

/** The data-* attributes the widget reads (dataset keys). */
export interface WidgetAttrs {
  creature?: string
  position?: string
  accent?: string
  origin?: string
  motion?: string
}

/** '#abc' or '#aabbcc' (any case, surrounding whitespace ignored) to lowercase '#aabbcc', else null. */
export function parseHex(value: string): string | null {
  const v = value.trim().toLowerCase()
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(v)
  if (short) return `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`
  return /^#[0-9a-f]{6}$/.test(v) ? v : null
}

/** Palette name or hex colour to '#rrggbb', else null. */
export function parseAccent(value: string): string | null {
  const name = value.trim().toLowerCase()
  if ((ACCENT_NAMES as readonly string[]).includes(name)) return PALETTE[name as (typeof ACCENT_NAMES)[number]]
  return parseHex(value)
}

function luminance(hex: string): number {
  const ch = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2]
}

/** WCAG 2 contrast ratio of two '#rrggbb' colours (1..21). */
export function contrastRatio(a: string, b: string): number {
  const la = luminance(a)
  const lb = luminance(b)
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}

/** Text/icon colour for an accent face: void or bone, whichever has the higher contrast. */
export function inkFor(accent: string): string {
  return contrastRatio(accent, PALETTE.void) >= contrastRatio(accent, PALETTE.bone) ? PALETTE.void : PALETTE.bone
}

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]'])

/** https anywhere; http only on loopback hosts (development). */
export function isAllowedOrigin(url: URL): boolean {
  if (url.protocol === 'https:') return true
  return url.protocol === 'http:' && LOOPBACK.has(url.hostname)
}

/** The shopper page for a creature. The id is validated by the caller and encoded anyway. */
export function frameUrl(origin: string, creatureId: string): string {
  return `${origin}/h/${encodeURIComponent(creatureId)}`
}

function safeUrl(value: string): URL | null {
  try {
    return new URL(value)
  } catch {
    return null
  }
}

/**
 * Validate the script's data attributes.
 * @param attrs      the script element's dataset
 * @param scriptSrc  the script element's absolute src (null for inline scripts)
 * @param hostOrigin the host page origin (location.origin)
 */
export function parseConfig(attrs: WidgetAttrs, scriptSrc: string | null, hostOrigin: string): ParseResult {
  const warnings: string[] = []
  const creatureId = (attrs.creature ?? '').trim()
  if (!ID_RE.test(creatureId)) {
    return { ok: false, error: 'data-creature is missing or invalid (letters, numbers, "_" and "-", max 64).' }
  }

  const originSource = attrs.origin?.trim() || scriptSrc
  const originUrl = originSource ? safeUrl(originSource) : null
  if (!originUrl) return { ok: false, error: 'Cannot tell where Possessed lives: set data-origin or load the script from a URL.' }
  if (!isAllowedOrigin(originUrl)) return { ok: false, error: `Origin ${originUrl.origin} must use https (http is allowed for localhost only).` }
  const origin = originUrl.origin
  if (origin === hostOrigin) {
    return { ok: false, error: 'Possessed must be served from a different origin than this page, or the iframe sandbox would not hold.' }
  }

  let position: Position = 'bottom-right'
  if (attrs.position !== undefined) {
    const p = attrs.position.trim().toLowerCase()
    if ((POSITIONS as readonly string[]).includes(p)) position = p as Position
    else warnings.push(`Unknown data-position "${attrs.position}", using bottom-right.`)
  }

  let accent: string = PALETTE.ecto
  if (attrs.accent !== undefined) {
    const a = parseAccent(attrs.accent)
    if (a) accent = a
    else warnings.push(`Unknown data-accent "${attrs.accent}", using ecto.`)
  }

  const still = (attrs.motion ?? '').trim().toLowerCase() === 'off'
  return {
    ok: true,
    warnings,
    config: { creatureId, position, accent, ink: inkFor(accent), origin, still, frameUrl: frameUrl(origin, creatureId) },
  }
}
