import { createRequire } from 'node:module'
import QRCode from 'qrcode'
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
  hauntPath,
  isValidCreatureId,
  parseHauntUrl,
  relativeLuminance,
  resolveQrColors,
} from './qr'

describe('buildHauntUrl / parseHauntUrl', () => {
  it('builds the short shopper path /h/<id> (docs/06 §8.3)', () => {
    expect(buildHauntUrl({ origin: 'https://possessed.example', creatureId: 'creat_ab12cd34ef56' })).toBe('https://possessed.example/h/creat_ab12cd34ef56')
  })
  it('the owner studio view is /haunt/<id>; the path alone decides the mode', () => {
    expect(buildHauntUrl({ origin: 'https://x.test', creatureId: 'c1', mode: 'owner' })).toBe('https://x.test/haunt/c1')
    expect(hauntPath('c1')).toBe('/h/c1')
    expect(hauntPath('c1', 'owner')).toBe('/haunt/c1')
    expect(() => hauntPath('a/b')).toThrow(HauntUrlError)
  })
  it('supports an opaque token', () => {
    const u = buildHauntUrl({ origin: 'https://x.test', creatureId: 'c1', mode: 'owner', token: 'AbCdEf12_-' })
    expect(parseHauntUrl(u)).toEqual({ creatureId: 'c1', mode: 'owner', token: 'AbCdEf12_-' })
    expect(parseHauntUrl(buildHauntUrl({ origin: 'https://x.test', creatureId: 'c1', token: 'AbCdEf12_-' }))).toEqual({ creatureId: 'c1', mode: 'shopper', token: 'AbCdEf12_-' })
  })
  it('drops any path/query/hash from the origin and rejects non-http(s)', () => {
    expect(buildHauntUrl({ origin: 'https://x.test/some/path?q=1#h', creatureId: 'c1' })).toBe('https://x.test/h/c1')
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
    for (const bad of ['https://x.test/', 'https://x.test/crypt', 'https://x.test/haunt/', 'https://x.test/h/', 'https://x.test/h/a/b', 'https://x.test/haunt/a/b', 'https://x.test/haunt/%E0%A4%A', 'https://x.test/haunt/a%20b']) {
      expect(parseHauntUrl(bad)).toBeNull()
    }
  })
  it('/h is always a shopper (a printed code can never open the owner view); /haunt is the owner unless legacy ?mode=shopper', () => {
    expect(parseHauntUrl('https://x.test/h/c1')?.mode).toBe('shopper')
    expect(parseHauntUrl('https://x.test/h/c1?mode=owner')?.mode).toBe('shopper')
    expect(parseHauntUrl('https://x.test/haunt/c1')?.mode).toBe('owner')
    expect(parseHauntUrl('https://x.test/haunt/c1?mode=shopper')?.mode).toBe('shopper') // codes printed before /h existed
    expect(parseHauntUrl('/h/c1')?.creatureId).toBe('c1')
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
    const q = await generateQr('https://possessed.example/h/c1')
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
    const text = 'https://possessed.example/h/creat_ab12cd34ef56'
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
    expect(q.url).toBe('https://possessed.example/h/creat_ab12cd34ef56')
    expect(q.text).toBe(q.url)
  })
})

/**
 * Print-grade checks on the PNG itself (not just the options we passed): decode the pixels and rebuild the module
 * grid. If the PNG reproduces `QRCode.create()`'s matrix exactly, with the quiet zone clear and the exact brand
 * colours, any standards-compliant reader decodes it. (pngjs is qrcode's own dependency; no decoder is installed.)
 */
describe('generated PNG (decoded pixels)', () => {
  type Png = { width: number; height: number; data: Uint8Array }
  const readPng = (dataUrl: string): Png => {
    const { PNG } = createRequire(import.meta.url)('pngjs') as { PNG: { sync: { read(b: Buffer): Png } } }
    return PNG.sync.read(Buffer.from(dataUrl.slice('data:image/png;base64,'.length), 'base64'))
  }
  const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))
  const px = (p: Png, x: number, y: number) => [...p.data.slice((y * p.width + x) * 4, (y * p.width + x) * 4 + 3)]

  it.each([
    ['https://possessed.example/h/creat_ab12cd34ef56', 'Q'],
    ['https://possessed.example/h/c1', 'H'],
  ] as const)('%s @ ECC %s: square, whole-module scale, 4-module clear quiet zone, matrix identical to the encoder', async (text, ecc) => {
    const q = await generateQr(text, { ecc })
    const png = readPng(q.pngDataUrl)
    const total = q.moduleCount + 2 * QR_QUIET_ZONE
    expect(png.width).toBe(png.height)
    expect(png.width % total).toBe(0) // every module is an exact whole number of pixels: no blurry edges
    const scale = png.width / total
    expect(scale).toBeGreaterThanOrEqual(8) // >= ~0.5 mm per module at 8 cm / 300 dpi
    const dark = hex(q.colors.dark)
    const light = hex(q.colors.light)
    // quiet zone: every pixel in the 4-module frame is the light colour
    for (let y = 0; y < png.height; y += 3)
      for (let x = 0; x < png.width; x += 3) {
        const inQuiet = x < QR_QUIET_ZONE * scale || y < QR_QUIET_ZONE * scale || x >= (total - QR_QUIET_ZONE) * scale || y >= (total - QR_QUIET_ZONE) * scale
        if (inQuiet) expect(px(png, x, y)).toEqual(light)
      }
    // module grid sampled at module centres == the encoder's matrix, in the exact brand colours
    const m = QRCode.create(text, { errorCorrectionLevel: ecc }).modules
    expect(m.size).toBe(q.moduleCount)
    for (let r = 0; r < m.size; r++)
      for (let c = 0; c < m.size; c++) {
        const got = px(png, Math.floor((c + QR_QUIET_ZONE + 0.5) * scale), Math.floor((r + QR_QUIET_ZONE + 0.5) * scale))
        expect(got, `module ${r},${c}`).toEqual(m.get(r, c) ? dark : light)
      }
    // the three finder patterns (7x7 rings) are present: their corners are dark
    for (const [r, c] of [[0, 0], [0, m.size - 7], [m.size - 7, 0]]) expect(m.get(r, c)).toBeTruthy()
  })

  it('a requested pngWidth is honoured as "at most", never fractional modules', async () => {
    const q = await generateQr('https://possessed.example/h/c1', { pngWidth: 500 })
    const png = readPng(q.pngDataUrl)
    expect(png.width).toBeLessThanOrEqual(500)
    expect(png.width % (q.moduleCount + 2 * QR_QUIET_ZONE)).toBe(0)
  })

  it('the /h/:id link is a smaller (easier to scan) code than the long /haunt link it replaced', async () => {
    const short = await generateQr(buildHauntUrl({ origin: 'https://possessed.example', creatureId: 'creat_ab12cd34ef56' }))
    const long = await generateQr('https://possessed.example/haunt/creat_ab12cd34ef56?mode=shopper')
    expect(short.moduleCount).toBeLessThanOrEqual(long.moduleCount)
  })
})
