import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import type { ProductFact } from '@shared/schemas'
import { QR_QUIET_ZONE } from './qr'
import {
  ELLIPSIS,
  LABEL_SIZES,
  LABEL_SIZE_IDS,
  MAX_LABEL_FACTS,
  MIN_QR_SYMBOL_MM,
  contentBoxes,
  crc32,
  isValidModuleCount,
  labelFileName,
  labelQualityAdvice,
  layoutLabel,
  markBounds,
  mmToPx,
  monoWidth,
  qrPixelSize,
  readPngDpi,
  rectContains,
  rectsOverlap,
  selectLabelFacts,
  specimenCode,
  withPngDpi,
  wrapWords,
  type LabelSizeId,
  type TextureDensity,
} from './labelKit'

const sizeArb = fc.constantFrom<LabelSizeId>(...LABEL_SIZE_IDS)
const densityArb = fc.constantFrom<TextureDensity>('standard', 'dense')
/** every QR version 1..40 */
const modulesArb = fc.integer({ min: 1, max: 40 }).map((v) => 17 + 4 * v)
const seedArb = fc.string({ minLength: 0, maxLength: 40 })

describe('label sizes', () => {
  it('match the acceptance pixel sizes at 300 dpi', () => {
    expect(LABEL_SIZES.a6).toMatchObject({ widthPx: 1240, heightPx: 1748 })
    expect(LABEL_SIZES['us-4x6']).toMatchObject({ widthPx: 1200, heightPx: 1800 })
    for (const id of LABEL_SIZE_IDS) {
      const s = LABEL_SIZES[id]
      expect(Math.abs(mmToPx(s.widthMm) - s.widthPx)).toBeLessThan(1)
      expect(Math.abs(mmToPx(s.heightMm) - s.heightPx)).toBeLessThan(1)
    }
  })
})

describe('qrPixelSize', () => {
  it('uses whole pixels per module and a symbol of at least 22 mm', () => {
    fc.assert(
      fc.property(modulesArb, (n) => {
        const q = qrPixelSize(n)
        expect(Number.isInteger(q.pxPerModule)).toBe(true)
        expect(q.boxPx).toBe(q.pxPerModule * (n + 2 * QR_QUIET_ZONE))
        expect(q.symbolMm).toBeGreaterThanOrEqual(MIN_QR_SYMBOL_MM)
        // smallest such module size: one pixel less would be under 22 mm
        if (q.pxPerModule > 1) expect((q.pxPerModule - 1) * n).toBeLessThan(mmToPx(MIN_QR_SYMBOL_MM))
      }),
    )
  })
  it('rejects counts that are not a QR version', () => {
    expect(isValidModuleCount(33)).toBe(true)
    for (const bad of [0, 20, 22, 34, 181, 33.5]) expect(() => qrPixelSize(bad)).toThrow(RangeError)
  })
})

describe('layoutLabel', () => {
  it('A6 example: 33-module QR is 8 px per module, 328 px box, 22.35 mm symbol', () => {
    const l = layoutLabel({ size: 'a6', qrModules: 33, seed: 'demo_creature_sauce-boss' })
    expect(l.qr.pxPerModule).toBe(8)
    expect(l.qr.box.w).toBe(328)
    expect(l.qr.symbolMm).toBeCloseTo(22.35, 2)
    expect(l.bleedPx).toBe(35)
    expect(l.safe).toEqual({ x: 59, y: 59, w: 1122, h: 1630 })
    expect(l.factRows).toHaveLength(MAX_LABEL_FACTS)
    expect(l.specimenCode).toMatch(/^SPC-\d{4}-[0-9A-Z]{2}$/)
  })

  it('property: boxes in the safe area, no overlaps, marks in their bands, text never in the bleed', () => {
    fc.assert(
      fc.property(sizeArb, densityArb, modulesArb, seedArb, (size, density, qrModules, seed) => {
        const l = layoutLabel({ size, density, qrModules, seed })
        const canvas = { x: 0, y: 0, w: l.size.widthPx, h: l.size.heightPx }
        // the safe area is inside the trim and clear of the bleed band
        expect(l.safe.x).toBeGreaterThan(l.bleedPx)
        expect(l.safe.y).toBeGreaterThan(l.bleedPx)
        expect(rectContains(canvas, l.safe)).toBe(true)

        const boxes = contentBoxes(l)
        for (const b of boxes) {
          expect(b.w).toBeGreaterThan(0)
          expect(b.h).toBeGreaterThan(0)
          expect(rectContains(l.safe, b)).toBe(true)
          for (const band of l.bands) expect(rectsOverlap(b, band.rect)).toBe(false)
        }
        for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) expect(rectsOverlap(boxes[i], boxes[j])).toBe(false)
        for (const row of l.factRows) expect(rectContains(l.facts, row)).toBe(true)

        expect(l.qr.box.w).toBe(l.qr.box.h)
        expect(l.qr.box.w).toBe(l.qr.pxPerModule * (qrModules + 2 * QR_QUIET_ZONE))
        expect(l.qr.symbolMm).toBeGreaterThanOrEqual(MIN_QR_SYMBOL_MM)

        expect(l.marks.length).toBeGreaterThan(0)
        // plain booleans in the hot loop (hundreds of marks per layout); the failing mark is reported on failure
        const bad = l.marks.find((m) => {
          const mb = markBounds(m)
          if (!l.bands.some((band) => rectContains(band.rect, mb))) return true
          if (boxes.some((b) => rectsOverlap(mb, b))) return true
          return m.kind === 'text' && (!rectContains(l.safe, mb) || monoWidth(m.text, m.fontPx) > m.w)
        })
        expect(bad).toBeUndefined()
        const textRects = l.marks.filter((m) => m.kind === 'text').map(markBounds)
        expect(l.marks.some((m) => m.kind === 'block' && textRects.some((t) => rectsOverlap(t, markBounds(m))))).toBe(false)
      }),
      { numRuns: 200 },
    )
  }, 30_000)

  it('is deterministic for a seed, and the dense band has more marks plus side bands', () => {
    fc.assert(
      fc.property(sizeArb, seedArb, (size, seed) => {
        expect(layoutLabel({ size, seed })).toEqual(layoutLabel({ size, seed }))
        const std = layoutLabel({ size, seed, density: 'standard' })
        const dense = layoutLabel({ size, seed, density: 'dense' })
        expect(dense.bands.length).toBe(std.bands.length + 2)
        expect(dense.marks.length).toBeGreaterThan(std.marks.length)
      }),
      { numRuns: 60 },
    )
  })

  it('different seeds give different texture (non-repeating art per creature)', () => {
    const a = layoutLabel({ size: 'a6', seed: 'demo_creature_sauce-boss' })
    const b = layoutLabel({ size: 'a6', seed: 'demo_creature_zap-can' })
    expect(a.marks).not.toEqual(b.marks)
    expect(specimenCode('x')).toBe(specimenCode('x'))
  })

  it('rejects an unknown size', () => {
    expect(() => layoutLabel({ size: 'a4' as LabelSizeId })).toThrow(RangeError)
  })
})

describe('selectLabelFacts', () => {
  const f = (key: string, value: string, verified: boolean): ProductFact => ({ key, value, verified, source: verified ? 'user_provided' : 'model_inference', confidence: 0.8 })

  it('puts verified facts first, keeps order, caps at three, drops empty ones', () => {
    const out = selectLabelFacts([f('A', '1', false), f('B', '2', true), f(' ', 'x', true), f('C', '3', true), f('D', '4', true), f('E', '5', false)])
    expect(out).toEqual([
      { key: 'B', value: '2', verified: true },
      { key: 'C', value: '3', verified: true },
      { key: 'D', value: '4', verified: true },
    ])
    expect(selectLabelFacts([f('A', '1', false)])).toEqual([{ key: 'A', value: '1', verified: false }])
    expect(selectLabelFacts(undefined)).toEqual([])
  })

  it('property: result is a verified-first subset of at most three', () => {
    const factArb = fc.record({ key: fc.string({ maxLength: 6 }), value: fc.string({ maxLength: 6 }), verified: fc.boolean() }).map((x) => f(x.key, x.value, x.verified))
    fc.assert(
      fc.property(fc.array(factArb, { maxLength: 10 }), (facts) => {
        const out = selectLabelFacts(facts)
        expect(out.length).toBeLessThanOrEqual(MAX_LABEL_FACTS)
        const firstUnverified = out.findIndex((x) => !x.verified)
        if (firstUnverified >= 0) expect(out.slice(firstUnverified).every((x) => !x.verified)).toBe(true)
        for (const x of out) expect(facts.some((y) => y.key.trim() === x.key && y.value.trim() === x.value && y.verified === x.verified)).toBe(true)
      }),
    )
  })
})

describe('wrapWords', () => {
  const mono = (s: string) => monoWidth(s, 10) // 6 px per char

  it('wraps on spaces and ends a truncated text with an ellipsis', () => {
    // "refrigerated" (72 px) is wider than the line: it is dropped whole, never split
    expect(wrapWords('Keep refrigerated after opening', 60, mono, 3)).toEqual({ lines: [`Keep${ELLIPSIS}`], truncated: true })
    expect(wrapWords('Refrigerated', 60, mono, 3)).toEqual({ lines: [], truncated: true })
  })

  it('example: fits two lines', () => {
    expect(wrapWords('Squeeze gently. Cry dramatically.', 120, mono, 2)).toEqual({ lines: ['Squeeze gently. Cry', 'dramatically.'], truncated: false })
    expect(wrapWords('Squeeze gently. Cry dramatically.', 120, mono, 1)).toEqual({ lines: [`Squeeze gently. Cry${ELLIPSIS}`], truncated: true })
    expect(wrapWords('', 120, mono, 2)).toEqual({ lines: [], truncated: false })
  })

  it('property: never splits a word, respects width and line count, loses nothing when not truncated', () => {
    const word = fc.string({ minLength: 1, maxLength: 14, unit: fc.constantFrom('a', 'b', 'c', 'x', '.', '1') })
    fc.assert(
      fc.property(fc.array(word, { maxLength: 20 }), fc.integer({ min: 6, max: 200 }), fc.integer({ min: 1, max: 4 }), (words, maxWidth, maxLines) => {
        const text = words.join(' ')
        const r = wrapWords(text, maxWidth, mono, maxLines)
        expect(r.lines.length).toBeLessThanOrEqual(maxLines)
        for (const line of r.lines) expect(mono(line)).toBeLessThanOrEqual(maxWidth)
        const out = r.lines.join(' ').replace(ELLIPSIS, '').split(' ').filter(Boolean)
        // output words are exactly a prefix of the input words: no word was split or altered
        expect(out).toEqual(words.slice(0, out.length))
        if (!r.truncated) expect(out).toEqual(words)
        else if (r.lines.length) expect(r.lines[r.lines.length - 1].endsWith(ELLIPSIS)).toBe(true)
        expect(r.lines.slice(0, -1).some((l) => l.includes(ELLIPSIS))).toBe(false)
      }),
      { numRuns: 400 },
    )
  })
})

describe('labelQualityAdvice', () => {
  it('good meets the threshold but still asks for a printed test', () => {
    const a = labelQualityAdvice({ level: 'good', score: 0.82, featureCount: 498 }, 'standard')
    expect(a.meetsThreshold).toBe(true)
    expect(a.suggestDensity).toBeUndefined()
    expect(a.message).toContain('82/100, 498 feature points')
    expect(a.message).toContain('test a printed copy')
  })
  it('below good suggests the dense band once, then says so honestly', () => {
    expect(labelQualityAdvice({ level: 'fair', score: 0.5 }, 'standard')).toMatchObject({ meetsThreshold: false, suggestDensity: 'dense' })
    const dense = labelQualityAdvice({ level: 'poor', score: 0.2 }, 'dense')
    expect(dense.suggestDensity).toBeUndefined()
    expect(dense.message).toContain('even with the dense texture band')
  })
  it('copy has no em dashes', () => {
    for (const level of ['good', 'fair', 'poor'] as const) for (const d of ['standard', 'dense'] as const) expect(labelQualityAdvice({ level, score: 0.5 }, d).message).not.toContain('\u2014')
  })
})

describe('labelFileName', () => {
  it('slugs the name', () => {
    expect(labelFileName('Madame Squeez', 'a6', 'png')).toBe('madame-squeez-label-a6.png')
    expect(labelFileName('Baroness Von Spritz!', 'us-4x6', 'mind')).toBe('baroness-von-spritz-label-us-4x6.mind')
    expect(labelFileName('   ', 'a6', 'png')).toBe('creature-label-a6.png')
    expect(labelFileName('Crème Brûlée', 'a6', 'png')).toBe('creme-brulee-label-a6.png')
  })
})

describe('PNG pHYs', () => {
  const chunk = (type: string, data: number[]) => {
    const body = new Uint8Array([...type].map((c) => c.charCodeAt(0)).concat(data))
    const out = new Uint8Array(12 + data.length)
    const v = new DataView(out.buffer)
    v.setUint32(0, data.length)
    out.set(body, 4)
    v.setUint32(8 + data.length, crc32(body))
    return [...out]
  }
  const png = new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ...chunk('IHDR', [0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0]),
    ...chunk('IDAT', [1, 2, 3]),
    ...chunk('IEND', []),
  ])

  it('crc32 matches the reference values', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926)
    expect(crc32(new TextEncoder().encode('IEND'))).toBe(0xae426082)
  })

  it('adds a 300 dpi pHYs chunk right after IHDR, with a valid CRC, idempotently', () => {
    expect(readPngDpi(png)).toBeNull()
    const out = withPngDpi(png)
    expect(out.length).toBe(png.length + 21)
    expect(readPngDpi(out)).toBe(300)
    expect(String.fromCharCode(...out.subarray(37, 41))).toBe('pHYs')
    const v = new DataView(out.buffer)
    expect(v.getUint32(41)).toBe(11811)
    expect(v.getUint32(50)).toBe(crc32(out.subarray(37, 50)))
    expect(withPngDpi(out)).toEqual(out)
    expect(readPngDpi(withPngDpi(out, 600))).toBe(600)
    // the rest of the file is untouched
    expect([...out.subarray(54)]).toEqual([...png.subarray(33)])
  })

  it('rejects non-PNG bytes', () => {
    expect(() => withPngDpi(new Uint8Array(40))).toThrow(TypeError)
  })
})
