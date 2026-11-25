import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { isValidCreatureId } from '../../src/engine/ar/qr'
import {
  ACCENT_NAMES,
  ALLOW,
  ID_RE,
  PALETTE,
  SANDBOX,
  contrastRatio,
  frameUrl,
  inkFor,
  isAllowedOrigin,
  parseAccent,
  parseConfig,
  parseHex,
} from './config'

const SRC = 'https://possessed.example/widget/possessed-widget.js'
const HOST = 'https://shop.example'
const ok = (attrs: Parameters<typeof parseConfig>[0], src: string | null = SRC, host = HOST) => {
  const r = parseConfig(attrs, src, host)
  if (!r.ok) throw new Error(`expected ok, got: ${r.error}`)
  return r
}

describe('parseConfig', () => {
  it('builds a full config from a minimal tag', () => {
    const { config, warnings } = ok({ creature: 'demo_creature_sauce-boss' })
    expect(warnings).toEqual([])
    expect(config).toEqual({
      creatureId: 'demo_creature_sauce-boss',
      position: 'bottom-right',
      accent: PALETTE.ecto,
      ink: PALETTE.void,
      origin: 'https://possessed.example',
      still: false,
      frameUrl: 'https://possessed.example/h/demo_creature_sauce-boss',
    })
  })

  it('reads position, accent and motion', () => {
    const { config } = ok({ creature: 'a', position: ' Top-Left ', accent: '#ABC', motion: 'OFF' })
    expect(config.position).toBe('top-left')
    expect(config.accent).toBe('#aabbcc')
    expect(config.still).toBe(true)
  })

  it.each(['', '   ', 'has space', 'semi;colon', 'a/b', 'x'.repeat(65), '<script>', '../h'])('rejects creature id %j', (creature) => {
    const r = parseConfig({ creature }, SRC, HOST)
    expect(r.ok).toBe(false)
  })

  it('rejects a missing creature id', () => {
    expect(parseConfig({}, SRC, HOST).ok).toBe(false)
  })

  it('falls back with a warning for an unknown position or accent', () => {
    const r = ok({ creature: 'a', position: 'middle', accent: 'red;background:url(x)' })
    expect(r.config.position).toBe('bottom-right')
    expect(r.config.accent).toBe(PALETTE.ecto)
    expect(r.warnings).toHaveLength(2)
  })

  it('prefers data-origin over the script src and keeps only the origin', () => {
    const { config } = ok({ creature: 'a', origin: 'https://cdn.possessed.example/some/path?x=1' })
    expect(config.origin).toBe('https://cdn.possessed.example')
    expect(config.frameUrl).toBe('https://cdn.possessed.example/h/a')
  })

  it('needs a source for the origin', () => {
    expect(parseConfig({ creature: 'a' }, null, HOST).ok).toBe(false)
    expect(parseConfig({ creature: 'a', origin: 'not a url' }, null, HOST).ok).toBe(false)
  })

  it('refuses plain http except on loopback, and refuses other schemes', () => {
    expect(parseConfig({ creature: 'a' }, 'http://possessed.example/w.js', HOST).ok).toBe(false)
    expect(parseConfig({ creature: 'a', origin: 'javascript:alert(1)' }, SRC, HOST).ok).toBe(false)
    expect(parseConfig({ creature: 'a', origin: 'data:text/html,hi' }, SRC, HOST).ok).toBe(false)
    expect(ok({ creature: 'a' }, 'http://127.0.0.1:5173/w.js', 'http://127.0.0.1:5180').config.origin).toBe('http://127.0.0.1:5173')
    expect(ok({ creature: 'a' }, 'http://localhost:5173/w.js', 'http://localhost:8080').config.origin).toBe('http://localhost:5173')
  })

  it('refuses a Possessed origin equal to the host origin (sandbox would not hold)', () => {
    const r = parseConfig({ creature: 'a' }, 'https://shop.example/w.js', 'https://shop.example')
    expect(r.ok).toBe(false)
  })
})

describe('origin and frame URL', () => {
  it('isAllowedOrigin', () => {
    expect(isAllowedOrigin(new URL('https://x.example'))).toBe(true)
    expect(isAllowedOrigin(new URL('http://[::1]:3000'))).toBe(true)
    expect(isAllowedOrigin(new URL('http://localhost.evil.example'))).toBe(false)
    expect(isAllowedOrigin(new URL('ftp://x.example'))).toBe(false)
  })

  it('encodes the id and adds no host data', () => {
    expect(frameUrl('https://p.example', 'a b/c')).toBe('https://p.example/h/a%20b%2Fc')
  })

  it('property: every accepted config points at <origin>/h/<id> with no query or hash', () => {
    fc.assert(
      fc.property(fc.stringMatching(/^[A-Za-z0-9_-]{1,64}$/), (creature) => {
        const { config } = ok({ creature })
        const url = new URL(config.frameUrl)
        return url.origin === config.origin && url.pathname === `/h/${creature}` && url.search === '' && url.hash === ''
      }),
    )
  })
})

describe('sandbox', () => {
  it('grants exactly scripts, same-origin and forms', () => {
    expect(SANDBOX.split(' ').sort()).toEqual(['allow-forms', 'allow-same-origin', 'allow-scripts'])
    expect(SANDBOX).not.toMatch(/popups|top-navigation|modals|downloads|pointer-lock|presentation/)
    expect(ALLOW).toBe('camera; microphone; autoplay')
  })
})

describe('colours', () => {
  it('parseHex', () => {
    expect(parseHex('#FFF')).toBe('#ffffff')
    expect(parseHex(' #b6ff3b ')).toBe('#b6ff3b')
    expect(parseHex('b6ff3b')).toBeNull()
    expect(parseHex('#b6ff3')).toBeNull()
    expect(parseHex('#b6ff3bff')).toBeNull()
  })

  it('parseAccent maps palette names', () => {
    for (const name of ACCENT_NAMES) expect(parseAccent(name.toUpperCase())).toBe(PALETTE[name])
    expect(parseAccent('rebeccapurple')).toBeNull()
  })

  it('property: whatever the input, an accepted accent is a plain #rrggbb', () => {
    fc.assert(
      fc.property(fc.oneof(fc.string(), fc.stringMatching(/^#[0-9a-fA-F]{3,6}$/), fc.constantFrom(...ACCENT_NAMES)), (input) => {
        const a = parseAccent(input)
        return a === null || /^#[0-9a-f]{6}$/.test(a)
      }),
    )
  })

  it('contrastRatio matches known WCAG values', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5)
    expect(contrastRatio('#777777', '#777777')).toBeCloseTo(1, 5)
  })

  it('never puts bone on violet or blood (design law section 12)', () => {
    expect(inkFor(PALETTE.violet)).toBe(PALETTE.void)
    expect(inkFor(PALETTE.blood)).toBe(PALETTE.void)
    expect(inkFor(PALETTE.ecto)).toBe(PALETTE.void)
  })

  it('palette accents keep the face ink at AA contrast (4.5:1)', () => {
    for (const name of ACCENT_NAMES) {
      const accent = PALETTE[name]
      expect(contrastRatio(accent, inkFor(accent))).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('property: the chosen ink is never the worse of void and bone', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 0xffffff }), (n) => {
        const accent = `#${n.toString(16).padStart(6, '0')}`
        const ink = inkFor(accent)
        const other = ink === PALETTE.void ? PALETTE.bone : PALETTE.void
        return contrastRatio(accent, ink) >= contrastRatio(accent, other)
      }),
    )
  })
})

describe('parity with the app', () => {
  it('ID_RE agrees with isValidCreatureId in src/engine/ar/qr.ts', () => {
    fc.assert(fc.property(fc.oneof(fc.string({ maxLength: 70 }), fc.stringMatching(/^[A-Za-z0-9_-]{0,70}$/)), (id) => ID_RE.test(id) === isValidCreatureId(id)))
  })

  it('PALETTE matches src/styles/tokens.css', () => {
    const css = readFileSync(fileURLToPath(new URL('../../src/styles/tokens.css', import.meta.url)), 'utf8')
    for (const [name, hex] of Object.entries(PALETTE)) {
      const m = new RegExp(`--color-${name}:\\s*(#[0-9a-fA-F]{6})`).exec(css)
      expect(m?.[1].toLowerCase(), name).toBe(hex)
    }
  })
})
