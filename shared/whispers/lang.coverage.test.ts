/**
 * Branch coverage for shared/whispers/lang.ts beyond normalize.test.ts.
 */
import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { detectLanguage, guessLanguage, parseLanguageTag } from './lang'

describe('parseLanguageTag', () => {
  it.each([
    ['hi_en', 'hinglish'],
    ['hi-Latn', 'hinglish'],
    ['HI-EN', 'hinglish'],
    [' hinglish ', 'hinglish'],
    ['hi_IN', 'hi'],
    ['en_GB', 'en'],
    ['EN', 'en'],
  ] as const)('%s -> %s', (tag, lang) => {
    expect(parseLanguageTag(tag)).toBe(lang)
  })

  it('empty, null and unknown tags return null', () => {
    expect(parseLanguageTag('')).toBeNull()
    expect(parseLanguageTag(null)).toBeNull()
    expect(parseLanguageTag('   ')).toBeNull()
    expect(parseLanguageTag('eng')).toBeNull()
    expect(parseLanguageTag('hindi')).toBeNull()
  })
})

describe('detectLanguage branches', () => {
  it('all-Devanagari is hi with wordRatio confidence', () => {
    const g = detectLanguage('यह कितने का है')
    expect(g.language).toBe('hi')
    expect(g.confidence).toBe(1)
    expect(g.devanagariRatio).toBe(1)
  })

  it('mixed scripts below 80% Devanagari words are hinglish', () => {
    const g = detectLanguage('यह vegan hai kya')
    expect(g.language).toBe('hinglish')
    expect(g.confidence).toBeGreaterThan(0.5)
    expect(g.confidence).toBeLessThanOrEqual(1)
  })

  it('one strong marker in a short sentence is enough (score >= 0.2)', () => {
    expect(guessLanguage('price kya')).toBe('hinglish')
  })

  it('one strong marker in a long English sentence stays en', () => {
    expect(guessLanguage('I really want to know whether this delicious sauce is spicy hai')).toBe('en')
  })

  it('weak particles alone never make hinglish', () => {
    expect(guessLanguage('to do or me ok')).toBe('en')
  })

  it('property: confidence in [0,1], ratio in [0,1], language always one of the three', () => {
    fc.assert(
      fc.property(fc.string({ unit: fc.constantFrom('a', 'k', 'y', ' ', 'h', 'i', 'है', 'क्या', 'yeh', 'kya', '?', '1'), maxLength: 30 }), (s) => {
        const g = detectLanguage(s)
        expect(['en', 'hi', 'hinglish']).toContain(g.language)
        expect(g.confidence).toBeGreaterThanOrEqual(0)
        expect(g.confidence).toBeLessThanOrEqual(1)
        expect(g.devanagariRatio).toBeGreaterThanOrEqual(0)
        expect(g.devanagariRatio).toBeLessThanOrEqual(1)
      }),
      { numRuns: 300 },
    )
  })
})
