import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { canonicalToken, contentTerms, foldDevanagari, foldDigits, normalizeText, stem, termSignature, tokenize } from './normalize'
import { detectLanguage, guessLanguage, parseLanguageTag } from './lang'

describe('normalizeText', () => {
  it('lower-cases, strips punctuation and collapses whitespace', () => {
    expect(normalizeText("  Is THIS   Vegan?!  ")).toBe('is this vegan')
    expect(normalizeText("Doesn't it contain nuts?")).toBe('doesnt it contain nuts')
  })

  it('splits digits from units and maps the rupee sign', () => {
    expect(normalizeText('500ml for ₹499')).toBe('500 ml for rupee 499')
  })

  it('folds Devanagari digits and spelling variants', () => {
    expect(foldDigits('९८७६ ०१२')).toBe('9876 012')
    expect(normalizeText('कीमत')).toBe(normalizeText('किमत'))
    expect(normalizeText('नहीं')).toBe(normalizeText('नही'))
    expect(foldDevanagari('हैं')).toBe(foldDevanagari('है'))
  })

  it('drops PII placeholders and zero-width characters', () => {
    expect(normalizeText('call [phone] now​')).toBe('call now')
  })

  it('is idempotent', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 80 }), (s) => {
        const n = normalizeText(s)
        expect(normalizeText(n)).toBe(n)
      }),
      { numRuns: 300 },
    )
  })
})

describe('Hinglish canonicalisation', () => {
  it('maps spelling variants to one token', () => {
    for (const v of ['nahin', 'nhi', 'nahii']) expect(canonicalToken(v)).toBe('nahi')
    for (const v of ['keemat', 'kimmat', 'qeemat']) expect(canonicalToken(v)).toBe('kimat')
    for (const v of ['kitne', 'kitni']) expect(canonicalToken(v)).toBe('kitna')
    expect(canonicalToken('colour')).toBe('color')
    expect(canonicalToken('ingridients')).toBe('ingredient')
    expect(canonicalToken('vegitarian')).toBe('vegetarian')
  })

  it('tokenises spelling variants identically', () => {
    expect(tokenize('Keemat kitni hai?')).toEqual(tokenize('kimat kitna hain'))
  })
})

describe('stem / contentTerms', () => {
  it('is consistent for plurals and verb forms', () => {
    expect(stem('ingredients')).toBe(stem('ingredient'))
    expect(stem('boxes')).toBe('box')
    expect(stem('sizes')).toBe(stem('size'))
    expect(stem('calories')).toBe(stem('calorie'))
    expect(stem('washed')).toBe('wash')
    expect(stem('glass')).toBe('glass')
    expect(stem('cheese')).toBe('cheese')
    expect(stem('या')).toBe('या')
  })

  it('removes stopwords in en / hinglish / hindi but keeps negations', () => {
    expect(contentTerms(tokenize('Is this product vegan or not?'))).toEqual(['vegan', 'not'])
    expect(contentTerms(tokenize('kya yeh vegan hai'))).toEqual(['vegan'])
    expect(contentTerms(tokenize('क्या यह शाकाहारी है'))).toEqual([foldDevanagari('शाकाहारी')])
    expect(contentTerms(tokenize('no sugar, 100 ml'))).toEqual(['no', 'sugar', 'ml'])
  })

  it('collapses reworded questions onto one signature', () => {
    const sig = (q: string) => termSignature(contentTerms(tokenize(q)))
    expect(sig('Is it vegan?')).toBe(sig('kya yeh vegan hai'))
    expect(sig('is this VEGAN')).toBe(sig('Vegan?'))
  })
})

describe('language guess', () => {
  const cases: Array<[string, 'en' | 'hi' | 'hinglish']> = [
    ['Is this vegan?', 'en'],
    ['How long does the scent last on skin', 'en'],
    ['Does it work on an induction stove?', 'en'],
    ['Kya yeh vegan hai?', 'hinglish'],
    ['isme sugar zyada hai kya', 'hinglish'],
    ['Kitne ka hai ye aur kab tak milega', 'hinglish'],
    ['क्या यह शाकाहारी है?', 'hi'],
    ['इसकी कीमत कितनी है', 'hi'],
    ['यह vegan है क्या', 'hinglish'],
    ['Can I use this in sabzi? kya taste accha hai', 'hinglish'],
  ]
  it.each(cases)('%s -> %s', (text, lang) => {
    expect(guessLanguage(text)).toBe(lang)
  })

  it('defaults to en with zero confidence when there is no letter', () => {
    expect(detectLanguage('12345 ???')).toMatchObject({ language: 'en', confidence: 0 })
    expect(detectLanguage('')).toMatchObject({ language: 'en', confidence: 0 })
  })

  it('parses stored language tags', () => {
    expect(parseLanguageTag('en-IN')).toBe('en')
    expect(parseLanguageTag('HI')).toBe('hi')
    expect(parseLanguageTag('hi-IN')).toBe('hi')
    expect(parseLanguageTag('Hinglish')).toBe('hinglish')
    expect(parseLanguageTag('fr')).toBeNull()
    expect(parseLanguageTag(undefined)).toBeNull()
  })
})
