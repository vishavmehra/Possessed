import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { PALETTE, POSITIONS, inkFor, parseAccent } from './config'
import { EDGE_PX, Z_INDEX, buildCss, corner } from './styles'

const css = (position: (typeof POSITIONS)[number] = 'bottom-right', accent: string = PALETTE.ecto) =>
  buildCss({ position, accent, ink: inkFor(accent) })

describe('buildCss', () => {
  it('resets host styles with important declarations', () => {
    expect(css()).toMatch(/^:host\{all:initial!important;position:fixed!important;/)
  })

  it.each(POSITIONS)('anchors the host to the %s corner', (position) => {
    const { v, h } = corner(position)
    const host = css(position).split('\n')[0]
    expect(host).toContain(`${v}:${EDGE_PX}px!important`)
    expect(host).toContain(`${h}:${EDGE_PX}px!important`)
    const other = { v: v === 'top' ? 'bottom' : 'top', h: h === 'left' ? 'right' : 'left' }
    expect(host).not.toContain(`;${other.v}:`)
    expect(host).not.toContain(`;${other.h}:`)
  })

  it('stays under the z-index ceiling', () => {
    expect(Z_INDEX).toBeLessThan(2147483000)
    expect(css()).toContain(`z-index:${Z_INDEX}!important`)
  })

  it('switches off every animation for reduced motion and data-motion="off"', () => {
    const out = css()
    expect(out).toContain('@media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}')
    expect(out).toContain('.still *,.still{animation:none!important;transition:none!important}')
  })

  it('keyframes rest on their end frame', () => {
    const out = css()
    expect(out).toContain('@keyframes breathe{0%,100%{transform:scale(1)}')
    expect(out).toContain('@keyframes blink{0%,92%,100%{transform:scaleY(1)}')
    expect(out).toMatch(/@keyframes rise\{from\{[^}]*\}to\{opacity:1;transform:none\}\}/)
  })

  it('property: only validated #rrggbb colours reach the stylesheet', () => {
    fc.assert(
      fc.property(fc.string(), fc.constantFrom(...POSITIONS), (input, position) => {
        const accent = parseAccent(input) ?? PALETTE.ecto
        const out = css(position, accent)
        const colours = out.match(/#[0-9a-fA-F]+/g) ?? []
        return colours.every((c) => /^#[0-9a-f]{6}$/.test(c)) && !out.includes('url(') && !out.includes('@import')
      }),
    )
  })

  it('has a visible focus ring and a 44px close target', () => {
    const out = css()
    expect(out).toContain(':focus-visible{outline:3px solid')
    expect(out).toMatch(/\.close\{[^}]*width:44px;height:44px/)
  })
})
