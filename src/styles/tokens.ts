/**
 * Palette values for places CSS variables cannot reach (Three.js materials, canvas 2D, shaders, video
 * frames). Mirrors tokens.css. For theme-aware values at runtime use readToken('--color-ecto').
 */
export const palette = {
  void: '#0b0a10',
  crypt: '#17141f',
  ecto: '#b6ff3b',
  violet: '#8b5cf6',
  candy: '#ff7a1a',
  blood: '#ff2e63',
  bone: '#f4efe6',
  ink: '#050408',
  tomb: '#211d2c',
  slab: '#2b2638',
  rune: '#3d3654',
  ash: '#a79f94',
  dust: '#8a8378',
} as const

/** Midnight Mode overrides (<html data-theme="midnight">). Keys not listed keep the default value. */
export const midnightPalette = {
  ...palette,
  void: '#0d0507',
  crypt: '#1b0a0f',
  ink: '#040102',
  tomb: '#2a0f17',
  slab: '#3a1520',
  rune: '#5a1f30',
  ash: '#b9a09c',
  dust: '#9c807c',
  bone: '#f7e6e0',
  ecto: '#ff3b4f',
  violet: '#e0457b',
  candy: '#ff8a3d',
  blood: '#ff1f4b',
} as const

export type PaletteName = keyof typeof palette

/** Hex string → 0xRRGGBB number for THREE.Color / materials. */
export const hexToNumber = (hex: string) => Number.parseInt(hex.replace('#', ''), 16)

/** The palette for the current theme without touching the DOM style engine. */
export function currentPalette(): Record<PaletteName, string> {
  if (typeof document === 'undefined') return palette
  return document.documentElement.dataset.theme === 'midnight' ? midnightPalette : palette
}

/** Read any CSS custom property from <html> (theme-aware). Returns '' outside the browser. */
export function readToken(name: `--${string}`): string {
  if (typeof document === 'undefined') return ''
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim()
}

/** Ritual identity accents (docs/02 §11): primary + secondary per ritual. Environment/FX only;
 *  the primary BUTTON stays ectoplasm on every screen. */
export const ritualAccent = {
  summon: { primary: 'violet', secondary: 'ecto' },
  possess: { primary: 'ecto', secondary: 'blood' },
  stitch: { primary: 'violet', secondary: 'candy' },
  unleash: { primary: 'blood', secondary: 'ecto' },
  haunt: { primary: 'ecto', secondary: 'violet' },
} as const satisfies Record<string, { primary: PaletteName; secondary: PaletteName }>

/** WCAG relative-luminance contrast ratio between two hex colours. */
export function contrastRatio(a: string, b: string): number {
  const lum = (hex: string) => {
    const n = hexToNumber(hex)
    const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
      const c = v / 255
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2]
  }
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}
