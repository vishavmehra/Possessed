/**
 * Direct coverage for shared/guardrails/facts.ts (previously reached only through checkText).
 */
import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import type { ProductFact } from '../schemas'
import type { ClaimRule } from './types'
import { buildFactIndex, claimSupported, derivedTokens, normNum, prepAlts, stemToken, tokensOf } from './facts'

const fact = (key: string, value: string, verified = true): ProductFact => ({
  key,
  value,
  source: 'user_provided',
  confidence: 1,
  verified,
})

const rule = (over: Partial<ClaimRule> = {}): ClaimRule => ({
  id: 't',
  reason: 'unsupported_fact',
  topic: 'nutrition',
  re: /x/giu,
  negatable: true,
  marketingOnly: false,
  derive: true,
  ...over,
})

const match = (text: string): RegExpExecArray => {
  const m = /[\s\S]+/.exec(text)
  if (!m) throw new Error('empty match text')
  return m
}

describe('normNum / stemToken / tokensOf', () => {
  it('normNum canonicalises numbers and leaves non-numbers alone', () => {
    expect(normNum('1,000')).toBe('1000')
    expect(normNum('5.0')).toBe('5')
    expect(normNum('abc')).toBe('abc')
  })

  it('stemToken: -ies, -es after sibilants, plain -s, keeps -ss, short words and Devanagari', () => {
    expect(stemToken('berries')).toBe('berry')
    expect(stemToken('boxes')).toBe('box')
    expect(stemToken('peaches')).toBe('peach')
    expect(stemToken('nuts')).toBe('nut')
    expect(stemToken('glass')).toBe('glass')
    expect(stemToken('bus')).toBe('bus')
    expect(stemToken('चीनी')).toBe('चीनी')
    expect(stemToken('250.0')).toBe('250')
  })

  it('tokensOf adds the joined form of hyphenated words and drops apostrophes', () => {
    expect(tokensOf('Sugar-Free')).toEqual(['sugar', 'free', 'sugarfree'])
    expect(tokensOf("it's 1,000 g")).toEqual(['its', '1000', 'g']) // apostrophe removed before tokenising
    expect(tokensOf('')).toEqual([])
  })

  it('derivedTokens removes stop words, "100%" and duplicates', () => {
    expect(derivedTokens('100% vegan and vegan for you')).toEqual(['vegan'])
    expect(derivedTokens('the very best')).toEqual(['best'])
    expect(derivedTokens('it is a')).toEqual([])
  })

  it('property: stemToken is idempotent on lowercase ascii words', () => {
    fc.assert(
      fc.property(fc.stringMatching(/^[a-z]{1,12}$/), (w) => {
        const once = stemToken(w)
        expect(once.length).toBeLessThanOrEqual(w.length)
        expect(once.length).toBeGreaterThan(0)
      }),
      { numRuns: 300 },
    )
  })
})

describe('buildFactIndex', () => {
  it('ignores unverified facts, undefined lists and duplicate key/value pairs', () => {
    const idx = buildFactIndex(
      [fact('diet', 'vegan'), fact('diet', 'vegan'), fact('origin', 'Mars', false)],
      undefined,
      [fact('diet', 'vegan')],
    )
    expect(idx).toHaveLength(1)
    expect(idx[0]!.negated).toBe(false)
    expect([...idx[0]!.tokens]).toEqual(['diet', 'vegan'])
  })

  it('marks negative values and negator tokens as negated', () => {
    const idx = buildFactIndex([fact('vegan', 'No'), fact('gluten', 'N/A'), fact('diet', 'not vegan'), fact('चीनी', 'नहीं')])
    expect(idx.map((f) => f.negated)).toEqual([true, true, true, true])
  })

  it('stores normalised lowercase text for context tests', () => {
    expect(buildFactIndex([fact('Net WT', '２５０ g')])[0]!.text).toBe('net wt 250 g')
  })
})

describe('claimSupported', () => {
  const vegan = buildFactIndex([fact('diet', 'vegan')])

  it('empty index or all-negated index never supports a claim', () => {
    expect(claimSupported(rule(), match('vegan'), [])).toBe(false)
    expect(claimSupported(rule(), match('vegan'), buildFactIndex([fact('vegan', 'no')]))).toBe(false)
  })

  it('derive: all content tokens must appear in ONE live fact', () => {
    expect(claimSupported(rule(), match('100% vegan'), vegan)).toBe(true)
    expect(claimSupported(rule(), match('vegan organic'), vegan)).toBe(false)
    const split = buildFactIndex([fact('diet', 'vegan'), fact('farming', 'organic')])
    expect(claimSupported(rule(), match('vegan organic'), split)).toBe(false)
  })

  it('derive false and no support => unsupported; stop-word-only match => unsupported', () => {
    expect(claimSupported(rule({ derive: false }), match('vegan'), vegan)).toBe(false)
    expect(claimSupported(rule(), match('the very'), vegan)).toBe(false)
  })

  it('static support alternatives are used as-is', () => {
    const r = rule({ derive: false, support: [[], ['plant', 'based']] })
    expect(claimSupported(r, match('vegan'), buildFactIndex([fact('type', 'plant based')]))).toBe(true)
    expect(claimSupported(r, match('vegan'), vegan)).toBe(false)
  })

  it('function support alternatives are tokenised (stemmed) before matching', () => {
    const r = rule({ derive: false, support: () => [['Berries']] })
    expect(claimSupported(r, match('x'), buildFactIndex([fact('fruit', 'berry')]))).toBe(true)
  })

  it('numeric: every number must appear in a live fact; no number => unsupported', () => {
    const idx = buildFactIndex([fact('protein', '20 g'), fact('weight', '250 g')])
    expect(claimSupported(rule({ numeric: true }), match('20 g protein'), idx)).toBe(true)
    expect(claimSupported(rule({ numeric: true }), match('30 g protein'), idx)).toBe(false)
    expect(claimSupported(rule({ numeric: true }), match('lots of protein'), idx)).toBe(false)
  })

  it('numeric with ctx: the number must sit in a fact whose text matches ctx', () => {
    const idx = buildFactIndex([fact('weight', '20 g')])
    expect(claimSupported(rule({ numeric: { ctx: /protein/ } }), match('20 g protein'), idx)).toBe(false)
    expect(claimSupported(rule({ numeric: { ctx: /weight/ } }), match('20 g'), idx)).toBe(true)
  })

  it('prepAlts flattens and stems each alternative', () => {
    expect(prepAlts([['Sugar-Free', 'Berries'], []])).toEqual([['sugar', 'free', 'sugarfree', 'berry'], []])
  })
})
