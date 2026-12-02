import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import QRCode from 'qrcode'
import type { ProductFact } from '@shared/schemas'
import { summarizeWhispers, whisperFacts } from '@shared/whispers'
import { DEMO_CREATURES, DEMO_PRODUCTS } from '@/data/demoCrypt'
import { DEMO_WHISPERS } from '@/data/demoWhispers'
import {
  buildPitchLayout,
  checkPitchLayout,
  fitBlock,
  MAX_PITCH_GAPS,
  MIN_PITCH_FONT,
  MIN_PITCH_QR_SIDE,
  PAGE,
  pitchFileName,
  pitchInputFrom,
  pitchQrScale,
  type Measure,
  type PitchPackInput,
  type PitchText,
} from './pitchPack'

// monospace-ish fake: display is wider, wide glyphs (Devanagari, CJK, emoji) count double
const measure: Measure = (t, role, s) => Array.from(t).reduce((w, ch) => w + (ch.charCodeAt(0) > 0x2000 ? 1.1 : role === 'display' ? 0.78 : 0.6) * s, 0)

const fact = (key: string, value: string, verified: boolean, source: ProductFact['source'] = 'visible_text'): ProductFact => ({ key, value, source, verified, confidence: 0.9 })

const base = (over: Partial<PitchPackInput> = {}): PitchPackInput => ({
  creatureName: 'Madame Squeez',
  productName: 'Sauce Boss Hot Sauce',
  productCategory: 'condiment',
  isDemo: false,
  cursed: false,
  isFusion: false,
  personality: { name: 'Dramatic Diva', tagline: 'Every squeeze is a premiere.', voiceSummary: 'Fast · Bright · Female', catchphrase: 'Darling, I am the main course.' },
  facts: [fact('Volume', '250 ml', true), fact('Origin', 'Made in Pune', true), fact('Heat', 'Probably very hot', false, 'model_inference')],
  fusion: { name: 'Sauce Lamp', tagline: 'Glows when dinner is ready.', pitch: 'A bottle that lights the table.', features: ['Warm glow', 'Drip-free cap', 'USB-C'], targetBuyer: 'Night-owl cooks' },
  reelStill: true,
  haunt: { url: 'https://possessed.example/h/demo_creature_sauce-boss', modules: 29 },
  whispers: { questions: 42, anyDemo: false, gaps: [{ headline: '12 shoppers asked if it is vegan. Your facts do not say.', count: 12, kind: 'missing', isDemo: false }] },
  pressedOn: '2026-11-26',
  ...over,
})

const texts = (l: ReturnType<typeof buildPitchLayout>) => l.elements.filter((e): e is PitchText => e.kind === 'text')
const allText = (l: ReturnType<typeof buildPitchLayout>) => texts(l).map((t) => t.text).join('\n')

describe('pitch pack layout: examples', () => {
  it('a full page passes every check', () => {
    const input = base()
    const l = buildPitchLayout(input, measure)
    expect(l.width).toBe(PAGE.w)
    expect(l.height).toBe(PAGE.h)
    expect(checkPitchLayout(l, input)).toEqual([])
    expect(l.elements.filter((e) => e.kind === 'slot').map((e) => e.key).sort()).toEqual(['cutout', 'qr', 'reel'])
    expect(l.qr.side).toBeGreaterThanOrEqual(MIN_PITCH_QR_SIDE)
  })

  it('prints verified facts only and counts the unverified ones', () => {
    const l = buildPitchLayout(base(), measure)
    const t = allText(l)
    expect(t).toContain('250 ml')
    expect(t).toContain('Made in Pune')
    expect(t).not.toContain('Probably very hot')
    expect(t).toContain('1 unverified fact left off this page.')
    expect(l.facts).toEqual({ shown: 2, hiddenVerified: 0, unverified: 1 })
  })

  it('no verified facts gives an honest empty line', () => {
    const l = buildPitchLayout(base({ facts: [fact('Vegan', 'yes', false, 'model_inference')] }), measure)
    expect(allText(l)).toContain('No verified facts on file yet.')
    expect(allText(l)).not.toMatch(/\byes\b/)
  })

  it('fusion is stamped FICTIONAL PROPOSAL and never shows a price', () => {
    const l = buildPitchLayout(base(), measure)
    expect(l.elements.some((e) => e.kind === 'stamp' && e.text === 'FICTIONAL PROPOSAL')).toBe(true)
    const none = buildPitchLayout(base({ fusion: null }), measure)
    expect(none.elements.some((e) => e.kind === 'stamp' && e.tone === 'fiction')).toBe(false)
    expect(allText(none)).toContain('No fusion proposed yet.')
  })

  it('reel slot exists only with a real still; whispers then take the full width', () => {
    const l = buildPitchLayout(base({ reelStill: false }), measure)
    expect(l.elements.some((e) => e.kind === 'slot' && e.key === 'reel')).toBe(false)
    expect(l.sections.find((s) => s.id === 'whispers')!.rect.w).toBe(PAGE.w - PAGE.margin * 2)
  })

  it('labels demo pages and demo whispers', () => {
    const input = base({ isDemo: true, whispers: { questions: 5, anyDemo: true, gaps: [{ headline: 'Shoppers ask about spice.', count: 3, kind: 'missing', isDemo: true }] } })
    const l = buildPitchLayout(input, measure)
    expect(checkPitchLayout(l, input)).toEqual([])
    expect(l.demo).toEqual({ page: true, whispers: true })
    expect(l.elements.some((e) => e.kind === 'stamp' && e.section === 'header' && e.text === 'DEMO SPECIMEN')).toBe(true)
    expect(l.elements.some((e) => e.kind === 'stamp' && e.section === 'whispers' && e.text === 'DEMO DATA')).toBe(true)
    expect(texts(l).find((t) => t.key.startsWith('whispers.gap.0'))!.text.startsWith('DEMO · ')).toBe(true)
  })

  it('a long fusion buyer line is printed whole when the whispers leave room, and the subtitle never repeats the name', () => {
    const buyer = 'Pitched to households and snack lovers who like a loud condiment, and to adults who want a flavoured energy drink, not for children. Both halves are sold separately today.'
    const l = buildPitchLayout(base({ whispers: null, reelStill: false, fusion: { ...base().fusion!, targetBuyer: buyer } }), measure)
    const lines = texts(l).filter((t) => t.key.startsWith('fusion.buyer'))
    expect(lines.length).toBeGreaterThan(0)
    expect(lines.some((t) => t.truncated)).toBe(false)
    expect(lines.map((t) => t.text).join(' ').replace(/\s+/g, ' ')).toContain('SEPARATELY TODAY.')
    const sub = texts(buildPitchLayout(base({ productName: 'Everyday object', productCategory: 'everyday object' }), measure)).filter((t) => t.key.startsWith('product'))
    expect(sub.map((t) => t.text).join(' ')).toBe('EVERYDAY OBJECT')
  })

  it('whispers empty and no-gap states say so', () => {
    expect(allText(buildPitchLayout(base({ whispers: null }), measure))).toContain('No whispers yet.')
    expect(allText(buildPitchLayout(base({ whispers: { questions: 9, anyDemo: false, gaps: [] } }), measure))).toContain('No information gaps found')
  })

  it('demo crypt creature + demo whispers via the adapter', () => {
    const creature = DEMO_CREATURES[0]
    const product = DEMO_PRODUCTS.find((p) => p.id === creature.productId)!
    const insights = summarizeWhispers(DEMO_WHISPERS, whisperFacts(DEMO_PRODUCTS))
    const input = pitchInputFrom({ creature, product, insights, origin: 'https://possessed.example', now: '2026-11-26T10:00:00Z', qrModules: QRCode.create(`https://possessed.example/h/${creature.id}`, { errorCorrectionLevel: 'Q' }).modules.size })
    expect(input.isDemo).toBe(true)
    expect(input.haunt.url).toBe(`https://possessed.example/h/${creature.id}`)
    expect(input.pressedOn).toBe('2026-11-26')
    expect(input.reelStill).toBe(false)
    expect(input.whispers!.anyDemo).toBe(true)
    for (let i = 1; i < input.whispers!.gaps.length; i++) expect(input.whispers!.gaps[i - 1].count).toBeGreaterThanOrEqual(input.whispers!.gaps[i].count)
    const l = buildPitchLayout(input, measure)
    expect(checkPitchLayout(l, input)).toEqual([])
    expect(texts(l).filter((t) => t.key.startsWith('whispers.gap')).every((t) => t.key.endsWith('.1') || t.text.startsWith('DEMO · '))).toBe(true)
  })

  it('adapter rejects unsafe creature ids', () => {
    const creature = { ...DEMO_CREATURES[0], id: '../admin' }
    expect(() => pitchInputFrom({ creature, product: DEMO_PRODUCTS[0], origin: 'https://x.test', now: new Date(0) })).toThrow()
  })

  it('helpers', () => {
    expect(pitchFileName('Madame Squeez')).toBe('possessed-madame-squeez-pitch-pack.png')
    expect(pitchFileName('???')).toBe('possessed-creature-pitch-pack.png')
    expect(pitchQrScale(29, 246)).toEqual({ scale: 6, side: 222 })
    const f = fitBlock('a '.repeat(200), 100, measure, 'sans', 24, 18, 2)
    expect(f).toMatchObject({ size: 18, truncated: true })
    expect(f.lines).toHaveLength(2)
    expect(f.lines[1].endsWith('…')).toBe(true)
  })
})

/* ───────────────────────── properties ───────────────────────── */

const anyText = (max: number) =>
  fc.oneof(
    fc.string({ minLength: 1, maxLength: max }),
    fc.array(fc.constantFrom('Sauce', 'boss', 'अचार', 'मसाला', '🔥', 'WWWWWWWWWWWWWWWWWWWW', 'x', 'Supercalifragilistic'), { minLength: 1, maxLength: 40 }).map((w) => w.join(' ')),
  ).filter((s) => s.trim().length > 0)

const arbFact = fc.record({
  key: anyText(80),
  value: anyText(400),
  source: fc.constantFrom('user_provided', 'visible_text', 'verified_reference', 'model_inference') as fc.Arbitrary<ProductFact['source']>,
  confidence: fc.double({ min: 0, max: 1, noNaN: true }),
  verified: fc.boolean(),
})

const arbInput: fc.Arbitrary<PitchPackInput> = fc.record({
  creatureName: anyText(60),
  productName: anyText(80),
  productCategory: anyText(60),
  isDemo: fc.boolean(),
  cursed: fc.boolean(),
  isFusion: fc.boolean(),
  personality: fc.record({ name: anyText(40), tagline: anyText(160), voiceSummary: anyText(60), catchphrase: fc.option(anyText(140), { nil: undefined }) }),
  facts: fc.array(arbFact, { maxLength: 30 }),
  fusion: fc.option(fc.record({ name: anyText(60), tagline: anyText(120), pitch: anyText(240), features: fc.array(anyText(160), { minLength: 3, maxLength: 3 }), targetBuyer: anyText(200) }), { nil: null }),
  reelStill: fc.boolean(),
  haunt: fc.record({ url: fc.webUrl().map((u) => `${u}/h/x`), modules: fc.integer({ min: 21, max: 57 }) }),
  whispers: fc.option(
    fc.record({
      questions: fc.nat(5000),
      anyDemo: fc.boolean(),
      gaps: fc.array(fc.record({ headline: anyText(200), count: fc.nat(999), kind: fc.constantFrom('missing', 'unverified') as fc.Arbitrary<'missing' | 'unverified'>, isDemo: fc.boolean() }), { maxLength: 8 }),
    }),
    { nil: null },
  ),
  pressedOn: fc.constant('2026-11-26'),
})

describe('pitch pack layout: properties', () => {
  it('no overlap, everything in bounds, text fits and is >= the print minimum, labels present', () => {
    fc.assert(
      fc.property(arbInput, (input) => {
        const l = buildPitchLayout(input, measure)
        expect(checkPitchLayout(l, input)).toEqual([])
        const secW = new Map(l.sections.map((s) => [s.id, s.rect.w]))
        for (const t of texts(l)) {
          expect(t.size).toBeGreaterThanOrEqual(MIN_PITCH_FONT)
          expect(measure(t.text, t.role, t.size)).toBeLessThanOrEqual(secW.get(t.section)! + 0.5)
        }
      }),
      { numRuns: 300 },
    )
  })

  it('never prints an unverified fact value; shown + hidden = verified', () => {
    fc.assert(
      fc.property(arbInput, (input) => {
        const l = buildPitchLayout(input, measure)
        const verified = input.facts.filter((f) => f.verified)
        expect(l.facts.shown + l.facts.hiddenVerified).toBe(verified.length)
        expect(l.facts.unverified).toBe(input.facts.length - verified.length)
        const valueLines = texts(l).filter((t) => /^facts\.\d+\.value/.test(t.key))
        const idx = new Set(valueLines.map((t) => Number(t.key.split('.')[1])))
        // indices address the verified list, and only the first `shown` of them
        expect([...idx].every((i) => i < l.facts.shown)).toBe(true)
      }),
      { numRuns: 200 },
    )
  })

  it('demo labelling: demo page stamp iff demo; every demo gap line is prefixed', () => {
    fc.assert(
      fc.property(arbInput, (input) => {
        const l = buildPitchLayout(input, measure)
        expect(l.elements.some((e) => e.kind === 'stamp' && e.text === 'DEMO SPECIMEN')).toBe(input.isDemo)
        const gaps = input.whispers && input.whispers.questions > 0 ? input.whispers.gaps.slice(0, MAX_PITCH_GAPS) : []
        gaps.forEach((g, i) => {
          const first = texts(l).find((t) => t.key === `whispers.gap.${i}` || t.key === `whispers.gap.${i}.0`)
          if (first && (g.isDemo || input.whispers!.anyDemo)) expect(first.text.startsWith('DEMO')).toBe(true)
        })
        if (gaps.some((g) => g.isDemo)) expect(l.elements.some((e) => e.kind === 'stamp' && e.section === 'whispers' && e.tone === 'demo')).toBe(true)
        if (input.fusion) expect(l.elements.some((e) => e.kind === 'stamp' && e.text === 'FICTIONAL PROPOSAL')).toBe(true)
      }),
      { numRuns: 200 },
    )
  })

  it('is deterministic', () => {
    fc.assert(fc.property(arbInput, (input) => {
          expect(buildPitchLayout(input, measure)).toEqual(buildPitchLayout(input, measure))
        }), { numRuns: 50 })
  })
})
