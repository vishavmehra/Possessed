import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import {
  BRAND,
  HauntUrlError,
  MIN_QR_CONTRAST,
  QR_PALETTES,
  QR_QUIET_ZONE,
  buildHauntUrl,
  contrastRatio,
  generateHauntQr,
  generateQr,
  isValidCreatureId,
  parseHauntUrl,
  relativeLuminance,
  resolveQrColors,
} from './qr'

describe('buildHauntUrl / parseHauntUrl', () => {
  it('builds /haunt/<id>?mode=shopper', () => {
    expect(buildHauntUrl({ origin: 'https://possessed.example', creatureId: 'creat_ab12cd34ef56' })).toBe(
      'https://possessed.example/haunt/creat_ab12cd34ef56?mode=shopper',
    )
  })
  it('supports owner mode and an opaque token', () => {
    const u = buildHauntUrl({ origin: 'https://x.test', creatureId: 'c1', mode: 'owner', token: 'AbCdEf12_-' })
    expect(parseHauntUrl(u)).toEqual({ creatureId: 'c1', mode: 'owner', token: 'AbCdEf12_-' })
  })
  it('drops any path/query/hash from the origin and rejects non-http(s)', () => {
    expect(buildHauntUrl({ origin: 'https://x.test/some/path?q=1#h', creatureId: 'c1' })).toBe('https://x.test/haunt/c1?mode=shopper')
    expect(() => buildHauntUrl({ origin: 'javascript:alert(1)', creatureId: 'c1' })).toThrow(HauntUrlError)
    expect(() => buildHauntUrl({ origin: 'not a url', creatureId: 'c1' })).toThrow(HauntUrlError)
  })
  it('rejects ids that could break out of the path or query', () => {
    for (const bad of ['', 'a/b', 'a?b', 'a#b', '../x', 'a b', 'x'.repeat(65), 'é', '<script>']) {
      expect(isValidCreatureId(bad)).toBe(false)
      expect(() => buildHauntUrl({ origin: 'https://x.test', creatureId: bad })).toThrow(HauntUrlError)
    }
    expect(() => buildHauntUrl({ origin: 'https://x.test', creatureId: 'ok', token: 'short' })).toThrow(HauntUrlError)
  })
  it('parse returns null for anything that is not a haunt link', () => {
    for (const bad of ['https://x.test/', 'https://x.test/crypt', 'https://x.test/haunt/', 'https://x.test/haunt/a/b', 'https://x.test/haunt/%E0%A4%A', 'https://x.test/haunt/a%20b']) {
      expect(parseHauntUrl(bad)).toBeNull()
    }
  })
  it('mode defaults to shopper for unknown values', () => {
    expect(parseHauntUrl('https://x.test/haunt/c1?mode=admin')?.mode).toBe('shopper')
    expect(parseHauntUrl('/haunt/c1')?.creatureId).toBe('c1')
  })
  it('property: build then parse round-trips for every valid id', () => {
    fc.assert(
      fc.property(fc.stringMatching(/^[A-Za-z0-9_-]{1,64}$/), fc.constantFrom('shopper', 'owner'), (id, mode) => {
        const url = buildHauntUrl({ origin: 'https://possessed.example', creatureId: id, mode })
        expect(parseHauntUrl(url)).toEqual({ creatureId: id, mode, token: undefined })
      }),
    )
  })
})

describe('contrast', () => {
  it('black on white is 21:1, and the ratio is symmetric and >= 1', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5)
    expect(relativeLuminance('#ffffff')).toBeCloseTo(1, 6)
    fc.assert(
      fc.property(fc.stringMatching(/^#[0-9a-f]{6}$/), fc.stringMatching(/^#[0-9a-f]{6}$/), (a, b) => {
        expect(contrastRatio(a, b)).toBeCloseTo(contrastRatio(b, a), 9)
        expect(contrastRatio(a, b)).toBeGreaterThanOrEqual(1 - 1e-9)
      }),
    )
  })
  it('every offered brand palette is scan-safe (dark on light, >= 4.5:1)', () => {
    for (const [name, c] of Object.entries(QR_PALETTES)) {
      expect(relativeLuminance(c.dark), name).toBeLessThan(relativeLuminance(c.light))
      expect(contrastRatio(c.dark, c.light), name).toBeGreaterThanOrEqual(MIN_QR_CONTRAST)
      expect(resolveQrColors(c).warnings, name).toEqual([])
    }
  })
  it('Ghost Violet on Bone is NOT scan-safe and falls back with a warning', () => {
    const r = resolveQrColors({ dark: BRAND.violet, light: BRAND.bone })
    expect(r.warnings).toEqual(['contrast-too-low'])
    expect(r.colors).toEqual(QR_PALETTES['void-on-bone'])
  })
  it('inverted and invalid colours fall back', () => {
    expect(resolveQrColors({ dark: BRAND.bone, light: BRAND.void }).warnings).toEqual(['inverted-colors'])
    expect(resolveQrColors({ dark: 'red', light: BRAND.bone }).warnings).toEqual(['invalid-color'])
    expect(resolveQrColors().warnings).toEqual([])
  })
})

describe('generateQr', () => {
  it('produces an SVG with the quiet zone, the brand colours and a PNG data URL', async () => {
    const q = await generateQr('https://possessed.example/haunt/c1?mode=shopper')
    expect(q.svg.startsWith('<svg') || q.svg.includes('<svg')).toBe(true)
    expect(q.svg).toContain(`viewBox="0 0 ${q.moduleCount + 2 * QR_QUIET_ZONE} ${q.moduleCount + 2 * QR_QUIET_ZONE}"`)
    expect(q.svg.toLowerCase()).toContain(BRAND.void.toLowerCase())
    expect(q.svg.toLowerCase()).toContain(BRAND.bone.toLowerCase())
    expect(q.pngDataUrl.startsWith('data:image/png;base64,')).toBe(true)
    expect(q.ecc).toBe('Q')
    expect(q.contrast).toBeGreaterThanOrEqual(MIN_QR_CONTRAST)
    expect(q.warnings).toEqual([])
  })
  it('higher error correction needs at least as many modules for the same text', async () => {
    const text = 'https://possessed.example/haunt/creat_ab12cd34ef56?mode=shopper'
    const lo = await generateQr(text, { ecc: 'L' })
    const hi = await generateQr(text, { ecc: 'H' })
    expect(hi.moduleCount).toBeGreaterThanOrEqual(lo.moduleCount)
  })
  it('reports a colour fallback instead of printing an unscannable code', async () => {
    const q = await generateQr('https://x.test/haunt/c1', { colors: { dark: BRAND.violet, light: BRAND.bone } })
    expect(q.warnings).toEqual(['contrast-too-low'])
    expect(q.colors).toEqual(QR_PALETTES['void-on-bone'])
  })
  it('rejects empty or oversized text', async () => {
    await expect(generateQr('')).rejects.toThrow(HauntUrlError)
    await expect(generateQr('x'.repeat(1001))).rejects.toThrow(HauntUrlError)
  })
  it('generateHauntQr encodes the exact built URL', async () => {
    const q = await generateHauntQr({ origin: 'https://possessed.example', creatureId: 'creat_ab12cd34ef56' })
    expect(q.url).toBe('https://possessed.example/haunt/creat_ab12cd34ef56?mode=shopper')
    expect(q.text).toBe(q.url)
  })
})
