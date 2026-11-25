import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import QRCode from 'qrcode'
import { PERSONALITY_LIST } from '@shared/personalities'
import { LANGUAGES } from '@shared/schemas'
import { artShift, buildCardUrl, cardFileName, checkManifest, fitText, isLoopbackOrigin, MIN_CARD_FONT, MIN_QR_SIDE, qrScale, QR_QUIET, specimenTag, TAG_FONT_SIZE, tagLayout, wrapText, type Measure } from './callingCard'
import { BURN_SPAN, burnAt } from './dissolve'
import { pleaFor } from './exorciseSession'

// monospace-ish fake: wide glyphs (Devanagari, CJK) count double
const measure: Measure = (t, s) => Array.from(t).reduce((w, ch) => w + (ch.charCodeAt(0) > 0x2000 ? 1.1 : 0.62) * s, 0)

describe('calling card helpers', () => {
  it('builds the short shopper path and rejects unsafe ids', () => {
    expect(buildCardUrl('http://127.0.0.1:5173', 'demo_creature_sauce-boss')).toBe('http://127.0.0.1:5173/h/demo_creature_sauce-boss')
    expect(() => buildCardUrl('https://x.test', '../admin')).toThrow()
    expect(() => buildCardUrl('https://x.test', 'a b')).toThrow()
    expect(isLoopbackOrigin('http://localhost:5173')).toBe(true)
    expect(isLoopbackOrigin('http://127.0.0.1:5173')).toBe(true)
    expect(isLoopbackOrigin('https://possessed.example')).toBe(false)
  })

  it('file names are slug safe', () => {
    expect(cardFileName('Madame Squeez')).toBe('possessed-madame-squeez-calling-card.png')
    expect(cardFileName('राज सीटी')).toBe('possessed-creature-calling-card.png')
    fc.assert(
      fc.property(fc.string(), (s) => {
        expect(cardFileName(s)).toMatch(/^possessed-[a-z0-9-]+-calling-card\.png$/)
      }),
    )
  })

  it('QR scale is an integer and the code is at least 260 px with its quiet zone', () => {
    for (let n = 21; n <= 57; n += 4) {
      const { scale, side } = qrScale(n)
      expect(Number.isInteger(scale)).toBe(true)
      expect(side).toBe(scale * (n + QR_QUIET * 2))
      expect(side).toBeGreaterThanOrEqual(MIN_QR_SIDE)
    }
    const url = buildCardUrl('http://127.0.0.1:5173', 'demo_creature_gravehopper-sneaker')
    expect(QRCode.create(url, { errorCorrectionLevel: 'Q' }).modules.size).toBeLessThanOrEqual(41)
  })

  it('fitText never exceeds the width (any script) and never truncates', () => {
    fc.assert(
      fc.property(fc.string({ minLength: 1, maxLength: 60, unit: fc.constantFrom('a', 'W', ' ', 'क', 'ि', 'Ü', '-') }), (s) => {
        if (!s.trim()) return
        const fit = fitText(s, 400, measure, 84, 40, 3)
        for (const l of fit.lines) expect(measure(l, fit.size)).toBeLessThanOrEqual(400 + 1e-6)
        expect(fit.lines.join('').replace(/\s/g, '')).toBe(s.replace(/\s/g, ''))
        expect(fit.size).toBeGreaterThanOrEqual(40)
      }),
    )
    expect(fitText('Madame Squeez', 900, measure, 84, 40).lines).toEqual(['Madame Squeez'])
    expect(wrapText('aaaa bbbb', 10, 30, measure)).toEqual(['aaaa', 'bbbb'])
  })

  it('manifest check flags small text and boxes outside the card', () => {
    expect(checkManifest([{ key: 'a', text: 'x', x: 10, y: 10, w: 10, h: 10, size: 22, font: '' }], 100, 100)).toEqual([])
    expect(checkManifest([{ key: 'a', text: 'x', x: 95, y: 10, w: 10, h: 10, size: 20, font: '' }], 100, 100)).toHaveLength(2)
  })

  it('specimen tag text is stable, short and per creature', () => {
    expect(specimenTag('demo_creature_sauce-boss')).toMatch(/^SPEC [0-9A-F]{5}$/)
    expect(specimenTag('demo_creature_sauce-boss')).toBe(specimenTag('demo_creature_sauce-boss'))
    expect(specimenTag('demo_creature_sauce-boss')).not.toBe(specimenTag('demo_creature_gravehopper-sneaker'))
  })

  it('the tied tag stays inside the art well, is readable and passes the manifest check on both sizes', () => {
    fc.assert(
      fc.property(
        fc.record({ x: fc.integer({ min: 0, max: 200 }), y: fc.integer({ min: 100, max: 400 }), w: fc.integer({ min: 500, max: 1000 }), h: fc.integer({ min: 160, max: 900 }) }),
        fc.integer({ min: 80, max: 220 }),
        (well, textW) => {
          const t = tagLayout(well, textW)
          expect(t.x).toBeGreaterThanOrEqual(well.x)
          expect(t.x + t.w).toBeLessThanOrEqual(well.x + well.w)
          expect(t.y).toBeGreaterThanOrEqual(well.y)
          expect(t.y + t.h).toBeLessThanOrEqual(well.y + well.h)
          const box = { key: 'tag.specimen', text: specimenTag('x'), x: t.textX, y: t.textY, w: textW, h: TAG_FONT_SIZE * 1.2, size: TAG_FONT_SIZE, font: '' }
          expect(box.x + box.w).toBeLessThanOrEqual(t.x + t.w)
          expect(box.y + box.h).toBeLessThanOrEqual(t.y + t.h)
          expect(checkManifest([box], 1080, 1920)).toEqual([])
        },
      ),
    )
    expect(TAG_FONT_SIZE).toBeGreaterThanOrEqual(MIN_CARD_FONT)
  })

  it('artShift keeps the face inside the well and never leaves a gap at the well bottom', () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 1, noNaN: true }), fc.integer({ min: 160, max: 900 }), fc.double({ min: 1, max: 2.5, noNaN: true }), (faceY, vh, os) => {
        const shift = artShift(faceY, vh, os)
        expect(shift).toBeGreaterThanOrEqual(0)
        expect(shift).toBeLessThanOrEqual((os - 1) * vh + 1e-9)
        const faceInWell = faceY * os * vh - shift
        expect(faceInWell).toBeGreaterThanOrEqual(-1e-9)
        expect(faceInWell).toBeLessThanOrEqual(vh + 1e-9)
      }),
    )
    expect(artShift(0.2, 400, 1.7)).toBe(0)
    expect(artShift(Number.NaN, 400, 1.7)).toBeGreaterThanOrEqual(0)
  })
})

describe('2D burn edge', () => {
  it('is clamped to 0..1, monotonic and reaches 1 at BURN_SPAN', () => {
    expect(burnAt(-1)).toBe(0)
    expect(burnAt(0)).toBe(0)
    expect(burnAt(BURN_SPAN)).toBe(1)
    expect(burnAt(2)).toBe(1)
    fc.assert(
      fc.property(fc.double({ min: 0, max: 1, noNaN: true }), fc.double({ min: 0, max: 1, noNaN: true }), (a, b) => {
        expect(burnAt(Math.min(a, b))).toBeLessThanOrEqual(burnAt(Math.max(a, b)))
      }),
    )
  })
})

describe('exorcism pleas', () => {
  it('every preset pleads in every language', () => {
    for (const p of PERSONALITY_LIST)
      for (const language of LANGUAGES) {
        const c = { personalityCardId: p.id, voiceConfig: { language } } as Parameters<typeof pleaFor>[0]
        expect(pleaFor(c)).toBe(p.exorcismPlea[language])
        expect(pleaFor(c).length).toBeGreaterThan(0)
      }
  })
})
