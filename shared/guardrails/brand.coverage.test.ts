/**
 * Direct coverage for shared/guardrails/brand.ts: PhraseMatcher branches, restriction parsing and the policy cache.
 */
import { describe, expect, it } from 'vitest'
import type { BrandProfile } from '../schemas'
import { EMPTY_POLICY, PhraseMatcher, getPolicy } from './brand'
import { makeViews } from './text'

const brand = (over: Partial<BrandProfile> = {}): BrandProfile => ({
  id: 'b1',
  name: 'Test Brand',
  tone: '',
  rules: [],
  bannedWords: [],
  facts: [],
  restrictions: [],
  requireHumanApproval: false,
  ...over,
})

describe('PhraseMatcher', () => {
  it('blank terms are skipped and an empty matcher finds nothing', () => {
    const m = new PhraseMatcher(['', '   '])
    expect(m.size).toBe(0)
    expect(m.find(makeViews('anything at all'))).toBeNull()
  })

  it('Latin terms are boundary-aware and accept common suffixes', () => {
    const m = new PhraseMatcher(['cheap'])
    expect(m.find(makeViews('So cheaply made'))).toBe('cheaply')
    expect(m.find(makeViews('Cheapest ever'))).toBe('cheapest')
    expect(m.find(makeViews('cheapskate'))).toBeNull()
  })

  it('a trailing-e term also matches its -ing form ("compare" -> "comparing")', () => {
    expect(new PhraseMatcher(['compare']).find(makeViews('Stop comparing us'))).toBe('comparing')
  })

  it('symbol terms use raw substring matching', () => {
    const m = new PhraseMatcher(['50%'])
    expect(m.size).toBe(1)
    expect(m.find(makeViews('now 50% off'))).toBe('50%')
  })

  it('Devanagari terms use substring matching', () => {
    expect(new PhraseMatcher(['सस्ता']).find(makeViews('यह बहुत सस्ता है'))).toBe('सस्ता')
  })

  it('obfuscated text is caught through the views', () => {
    const m = new PhraseMatcher(['cheap'])
    expect(m.find(makeViews('c.h.e.a.p'))).toBe('cheap')
    expect(m.find(makeViews('ch3ap'))).toBe('cheap')
  })
})

describe('getPolicy', () => {
  it('undefined brand and a brand with only blank lists return EMPTY_POLICY', () => {
    expect(getPolicy(undefined)).toBe(EMPTY_POLICY)
    expect(getPolicy(brand({ bannedWords: ['  '], restrictions: [''], rules: [' '] }))).toBe(EMPTY_POLICY)
  })

  it('returns the cached policy for an equal brand profile', () => {
    const a = getPolicy(brand({ bannedWords: ['spooky-cache-a'] }))
    const b = getPolicy(brand({ id: 'other', bannedWords: ['spooky-cache-a'] }))
    expect(b).toBe(a)
  })

  it('evicts the oldest entry once 24 policies are cached', () => {
    const first = getPolicy(brand({ bannedWords: ['evict-0'] }))
    for (let i = 1; i <= 24; i++) getPolicy(brand({ bannedWords: [`evict-${i}`] }))
    const again = getPolicy(brand({ bannedWords: ['evict-0'] }))
    expect(again).not.toBe(first)
    expect(again.key).toBe(first.key)
  })

  it('quoted phrases in a restriction are enforced even without a negative cue', () => {
    const p = getPolicy(brand({ restrictions: ['Our tagline is "spirit sauce"'] }))
    expect(p.restricted?.find(makeViews('Try the spirit sauce today'))).toBe('spirit sauce')
  })

  it('quoted phrases in a rule need a negative cue', () => {
    expect(getPolicy(brand({ rules: ['Always say "boo crew"'] })).restricted).toBeNull()
    const p = getPolicy(brand({ rules: ['Never say "boo crew"'] }))
    expect(p.restricted?.find(makeViews('hey boo crew'))).toBe('boo crew')
  })

  it('"never mention X, Y or Z" lists become restricted phrases with fillers stripped', () => {
    const p = getPolicy(brand({ rules: ['Never mention the moon, ghost peppers or bats.'] }))
    const r = p.restricted
    expect(r).not.toBeNull()
    expect(r?.find(makeViews('a ghost pepper'))).toBeNull() // phrase is "ghost peppers"
    expect(r?.find(makeViews('we love ghost peppers'))).toBe('ghost peppers')
    expect(r?.find(makeViews('bats fly'))).toBe('bats')
  })

  it('topic keywords make a claim family strict', () => {
    const p = getPolicy(brand({ restrictions: ['No price talk', 'Do not compare with rivals', 'avoid health topics'] }))
    expect([...p.strict].sort()).toEqual(['competitor', 'health', 'medical', 'price'])
  })

  it('qualified restrictions ("only if verified") do not make the topic strict', () => {
    const p = getPolicy(brand({ restrictions: ['Mention health benefits only if verified by a lab'] }))
    expect(p.strict.has('health')).toBe(false)
  })

  it('banned words alone produce a banned matcher and no restricted matcher', () => {
    const p = getPolicy(brand({ bannedWords: ['haunted-cheap'] }))
    expect(p.banned).not.toBeNull()
    expect(p.restricted).toBeNull()
    expect(p.strict.size).toBe(0)
  })
})
