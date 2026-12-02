import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { contrastRatio } from './tokens'

/*
 * WCAG contrast for the text/background pairs the UI actually draws, with every colour read from tokens.css (the
 * Midnight overrides layered on top of the default @theme), so a token edit that breaks a pairing fails here.
 * tokens.test.ts already guards the base roles; this file covers the surfaces and accents the components combine.
 *
 *   BODY  (>= 4.5:1): small text. Utility class pairs seen across src: text-bone/ash/dust on bg-void/crypt/tomb/slab,
 *         text-ecto/candy/blood/violet on the canvas, text-void on every accent fill.
 *   LARGE (>= 3:1)  : large or bold display text, glyph icons, focus rings, UI component edges.
 * A pair that is only LARGE-safe (dust on tomb, violet on crypt, bone on violet) must never carry small text.
 */

const css = readFileSync(new URL('./tokens.css', import.meta.url), 'utf8')
const block = (start: string) => css.slice(css.indexOf(start), css.indexOf('\n}', css.indexOf(start)))
const decls = (src: string) => new Map([...src.matchAll(/--color-([a-z-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()] as const))

const base = decls(block('@theme {'))
const themes = { default: base, midnight: new Map([...base, ...decls(block(":root[data-theme='midnight']"))]) }

/** `--color-fg-muted: var(--color-ash)` resolves through aliases to a hex. */
function hex(theme: Map<string, string>, name: string, seen = new Set<string>()): string {
  const v = theme.get(name)
  if (!v || seen.has(name)) throw new Error(`token --color-${name} is missing or circular`)
  const alias = /^var\(--color-([a-z-]+)\)$/.exec(v)
  if (alias) return hex(theme, alias[1], seen.add(name))
  if (!/^#[0-9a-f]{6}$/i.test(v)) throw new Error(`--color-${name} is not a #rrggbb colour: ${v}`)
  return v.toLowerCase()
}

/** `text-void/70` over a fill: the colour the eye sees, so the ratio is computed on the composited text. */
function over(fg: string, bg: string, alpha: number): string {
  const ch = (h: string, i: number) => Number.parseInt(h.slice(1 + i * 2, 3 + i * 2), 16)
  const mix = [0, 1, 2].map((i) => Math.round(ch(fg, i) * alpha + ch(bg, i) * (1 - alpha)))
  return `#${mix.map((n) => n.toString(16).padStart(2, '0')).join('')}`
}

type Pair = readonly [fg: string, bg: string]

const BODY: Pair[] = [
  // text on the dark surfaces
  ...(['void', 'crypt', 'tomb', 'slab'] as const).flatMap((bg) => [['bone', bg], ['ash', bg]] as Pair[]),
  ['dust', 'void'],
  ['dust', 'crypt'],
  // semantic aliases the shared components use
  ['fg', 'canvas'],
  ['fg', 'surface'],
  ['fg-muted', 'canvas'],
  ['fg-muted', 'surface'],
  ['fg-subtle', 'canvas'],
  ['fg-subtle', 'surface'],
  // accent text on the canvas and panels
  ['ecto', 'void'],
  ['ecto', 'crypt'],
  ['candy', 'void'],
  ['candy', 'crypt'],
  ['candy', 'tomb'],
  ['blood', 'void'],
  ['blood', 'crypt'],
  ['violet', 'void'],
  // dark text on every accent fill and on paper
  ['void', 'ecto'],
  ['void', 'violet'],
  ['void', 'candy'],
  ['void', 'blood'],
  ['void', 'bone'],
  ['primary-foreground', 'primary'],
]

const LARGE: Pair[] = [
  ['dust', 'tomb'], // tertiary labels on raised surfaces: large/bold or non-essential only
  ['dust', 'slab'],
  ['violet', 'crypt'], // selection accent as heading or icon, not as small copy
  ['violet', 'tomb'],
  ['bone', 'violet'], // bone lettering on a violet sticker
  ['focus', 'void'],
  ['focus', 'crypt'],
  ['focus', 'tomb'],
  ['focus', 'slab'],
  ['bone', 'rune'],
]

/** Translucent text at the faintest opacity the UI uses: `text-void/60` on bone paper, `text-bone/50` on the canvas and panels. */
const TINTED: readonly [fg: string, bg: string, alpha: number][] = [
  ['void', 'bone', 0.6],
  ['bone', 'void', 0.5],
  ['bone', 'crypt', 0.5],
]

for (const [name, theme] of Object.entries(themes)) {
  describe(`${name} theme contrast`, () => {
    it('every BODY pair reaches 4.5:1', () => {
      for (const [fg, bg] of BODY) expect(contrastRatio(hex(theme, fg), hex(theme, bg)), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5)
    })

    it('every LARGE/UI pair reaches 3:1', () => {
      for (const [fg, bg] of LARGE) expect(contrastRatio(hex(theme, fg), hex(theme, bg)), `${fg} on ${bg}`).toBeGreaterThanOrEqual(3)
    })

    it('translucent text still reaches 4.5:1 once composited on its fill', () => {
      for (const [fg, bg, a] of TINTED) {
        const fill = hex(theme, bg)
        expect(contrastRatio(over(hex(theme, fg), fill, a), fill), `${fg}/${a * 100} on ${bg}`).toBeGreaterThanOrEqual(4.5)
      }
    })
  })
}
