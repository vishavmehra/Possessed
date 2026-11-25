import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { contrastRatio, midnightPalette, palette, type PaletteName } from './tokens'

// tokens.ts mirrors tokens.css for Three.js/canvas. If they drift, 3D scenes and DOM disagree (worst in Midnight Mode).
const css = readFileSync(new URL('./tokens.css', import.meta.url), 'utf8')
const block = (start: string) => css.slice(css.indexOf(start), css.indexOf('}', css.indexOf(start)))
const colours = (src: string) => Object.fromEntries([...src.matchAll(/--color-([a-z]+):\s*(#[0-9a-f]{6})/gi)].map((m) => [m[1], m[2].toLowerCase()]))

const themes = { default: palette, midnight: midnightPalette } as const

describe('design tokens', () => {
  it('tokens.css default palette == tokens.ts palette', () => {
    const fromCss = colours(block('@theme {'))
    for (const [k, v] of Object.entries(palette)) expect(fromCss[k], k).toBe(v)
  })

  it('tokens.css Midnight block == midnightPalette (every override present, nothing extra)', () => {
    const fromCss = colours(block(":root[data-theme='midnight']"))
    for (const [k, v] of Object.entries(fromCss)) expect(midnightPalette[k as PaletteName], k).toBe(v)
    for (const k of Object.keys(midnightPalette) as PaletteName[]) {
      if ((midnightPalette[k] as string) !== palette[k]) expect(fromCss[k], `midnight override missing for ${k}`).toBe(midnightPalette[k])
    }
  })

  // DESIGN_DIRECTION §12 contrast floor, in BOTH themes.
  for (const [name, p] of Object.entries(themes)) {
    it(`${name}: text roles pass AA on canvas and panels`, () => {
      for (const fg of ['bone', 'ash', 'dust'] as const) {
        for (const bg of ['void', 'crypt'] as const) expect(contrastRatio(p[fg], p[bg]), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5)
      }
    })
    it(`${name}: void text on every accent fill passes AA`, () => {
      for (const bg of ['ecto', 'violet', 'candy', 'blood'] as const) expect(contrastRatio(p.void, p[bg]), `void on ${bg}`).toBeGreaterThanOrEqual(4.5)
    })
    it(`${name}: accents read as text/lines on the canvas (>= 3:1)`, () => {
      for (const fg of ['ecto', 'violet', 'candy', 'blood'] as const) expect(contrastRatio(p[fg], p.void), `${fg} on void`).toBeGreaterThanOrEqual(3)
    })
  }
})
