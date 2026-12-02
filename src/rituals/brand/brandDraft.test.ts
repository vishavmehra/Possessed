import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { BrandProfile } from '@shared/schemas'
import { checkText, requiresHumanApproval } from '@shared/guardrails'
import { getPolicy } from '@shared/guardrails/brand'
import { buildSystemPrompt, SAMPLE_PROMPT_CONTEXT } from '@shared/personalityPrompts'
import { getPersonality } from '@shared/personalities'
import {
  LIMITS,
  MODEL_REACH,
  PHRASE_PREFIX,
  approvedPhraseProblem,
  ctaOptions,
  defaultKit,
  draftFromStored,
  emptyDraft,
  exampleDraft,
  isDirty,
  isEnforced,
  normalise,
  parseKit,
  toBrandProfile,
  toKit,
  toReelBrand,
  validateDraft,
  type BrandDraft,
} from './brandDraft'

const word = fc.stringMatching(/^[a-z]{3,10}$/)
const phrase = fc.stringMatching(/^[A-Za-z][A-Za-z ]{2,20}[A-Za-z]$/).filter((p) => approvedPhraseProblem(p) === null)

const draftArb: fc.Arbitrary<BrandDraft> = fc.record({
  id: fc.constant('brand_x'),
  name: fc.stringMatching(/^[A-Za-z][A-Za-z ]{1,30}$/),
  language: fc.constantFrom('en', 'hi', 'hinglish' as const),
  tone: fc.stringMatching(/^[A-Za-z ,.]{0,80}$/),
  rules: fc.array(fc.stringMatching(/^[A-Za-z][A-Za-z ,]{2,60}$/), { maxLength: 8 }),
  approvedPhrases: fc.array(phrase, { maxLength: 4 }),
  bannedWords: fc.array(word, { maxLength: 8 }),
  restrictions: fc.array(fc.stringMatching(/^[A-Za-z][A-Za-z ]{2,60}$/), { maxLength: 4 }),
  facts: fc.array(
    fc.record({ key: fc.stringMatching(/^[A-Za-z][A-Za-z ]{1,20}$/), value: fc.stringMatching(/^[A-Za-z0-9][A-Za-z0-9 ]{1,40}$/), verified: fc.boolean() }),
    { maxLength: 5 },
  ),
  tagline: fc.stringMatching(/^[A-Za-z ]{0,40}$/),
  cta: fc.stringMatching(/^[A-Za-z ]{0,20}$/),
  ctaTemplates: fc.array(fc.stringMatching(/^[A-Za-z][A-Za-z ]{2,30}$/), { maxLength: 8 }),
  primary: fc.constantFrom('#b6ff3b', '#FF2E63', '#101010'),
  secondary: fc.constantFrom('#8b5cf6', '#FF7A1A'),
  logo: fc.constant(null),
  requireHumanApproval: fc.boolean(),
}) as fc.Arbitrary<BrandDraft>

describe('toBrandProfile / draftFromStored', () => {
  it('any valid draft yields a schema-valid profile and round-trips', () => {
    fc.assert(
      fc.property(draftArb, (raw) => {
        const d = normalise(raw)
        const profile = toBrandProfile(d)
        expect(BrandProfile.safeParse(profile).success).toBe(true)
        const back = draftFromStored(profile, toKit(d, undefined))
        expect(normalise(back)).toEqual({ ...d, facts: d.facts.filter((f) => f.key && f.value) })
        if (d.approvedPhrases.length) {
          expect(profile.rules[0].startsWith(PHRASE_PREFIX)).toBe(true)
          expect(profile.rules[0].length).toBeLessThanOrEqual(LIMITS.rule)
        }
      }),
      { numRuns: 120 },
    )
  })

  it('folds approved phrases into exactly one derived first rule and parses them back', () => {
    const d = { ...emptyDraft('b1'), name: 'Acme', rules: ['Be brief.'], approvedPhrases: ['Fresh from the vat', 'Made loud'] }
    const p = toBrandProfile(d)
    expect(p.rules).toEqual([`${PHRASE_PREFIX}Fresh from the vat; Made loud`, 'Be brief.'])
    const back = draftFromStored(p)
    expect(back.approvedPhrases).toEqual(['Fresh from the vat', 'Made loud'])
    expect(back.rules).toEqual(['Be brief.'])
  })

  it('maps facts to user_provided with verified preserved', () => {
    const d = { ...emptyDraft('b1'), name: 'Acme', facts: [{ key: 'Diet', value: 'Vegan', verified: true }, { key: 'Colour', value: 'Red', verified: false }] }
    const p = toBrandProfile(d)
    expect(p.facts.map((f) => [f.key, f.verified, f.source])).toEqual([['Diet', true, 'user_provided'], ['Colour', false, 'user_provided']])
  })
})

describe('approvedPhraseProblem', () => {
  it('rejects phrases the guardrail would parse as a ban, accepts clean ones', () => {
    expect(approvedPhraseProblem('No added nonsense')).toMatch(/reads like a ban/)
    expect(approvedPhraseProblem('Never boring')).toMatch(/reads like a ban/)
    expect(approvedPhraseProblem('Fresh from the vat')).toBeNull()
    expect(approvedPhraseProblem('')).not.toBeNull()
    expect(approvedPhraseProblem('a; b')).toMatch(/semicolon/)
    expect(approvedPhraseProblem('x'.repeat(41))).toMatch(/40/)
    expect(approvedPhraseProblem('Fresh', ['fresh'])).toMatch(/Already/)
  })

  it('a derived rule built from accepted phrases never produces a restriction', () => {
    fc.assert(
      fc.property(fc.array(phrase, { minLength: 1, maxLength: 4 }), (ps) => {
        const d = { ...emptyDraft('b'), name: 'A', approvedPhrases: ps }
        expect(getPolicy(toBrandProfile(d)).restricted).toBeNull()
      }),
      { numRuns: 60 },
    )
  })
})

describe('normalise', () => {
  it('drops blanks, dedupes case-insensitively, respects caps and is idempotent', () => {
    const d = { ...emptyDraft('b'), name: '  Acme   Co ', bannedWords: ['Cheap', 'cheap', ' ', 'free'], rules: ['A', 'a', 'B'], facts: [{ key: ' ', value: '', verified: true }] }
    const n = normalise(d)
    expect(n.name).toBe('Acme Co')
    expect(n.bannedWords).toEqual(['Cheap', 'free'])
    expect(n.rules).toEqual(['A', 'B'])
    expect(n.facts).toEqual([])
    expect(normalise(n)).toEqual(n)
    const many = { ...emptyDraft('b'), bannedWords: Array.from({ length: 150 }, (_, i) => `w${i}`), rules: Array.from({ length: 45 }, (_, i) => `r${i}`) }
    expect(normalise(many).bannedWords).toHaveLength(LIMITS.bannedWords)
    expect(normalise(many).rules).toHaveLength(LIMITS.rules)
  })

  it('keeps one rule slot for the derived phrase rule', () => {
    const d = { ...emptyDraft('b'), name: 'A', approvedPhrases: ['Hello there'], rules: Array.from({ length: 30 }, (_, i) => `rule ${i}`) }
    expect(toBrandProfile(d).rules).toHaveLength(30)
    expect(validateDraft(d).some((p) => p.fieldId === 'brand-rule-add')).toBe(true)
  })
})

describe('validateDraft', () => {
  it('requires a name and valid hex colours, and half-filled facts', () => {
    const d = { ...emptyDraft('b'), primary: '#zzz', facts: [{ key: 'Diet', value: '', verified: false }, { key: '', value: 'Red', verified: false }] }
    const ids = validateDraft(d).map((p) => p.fieldId)
    expect(ids).toEqual(expect.arrayContaining(['brand-name', 'brand-primary-hex', 'fact-value-0', 'fact-key-1']))
  })

  it('passes the example and a minimal draft', () => {
    expect(validateDraft(exampleDraft('b'))).toEqual([])
    expect(validateDraft({ ...emptyDraft('b'), name: 'Acme' })).toEqual([])
  })
})

describe('isDirty', () => {
  it('ignores whitespace-only edits and sees real ones', () => {
    const base = exampleDraft('b')
    expect(isDirty({ ...base, name: ' Sauce  Boss ' }, base)).toBe(false)
    expect(isDirty({ ...base, tagline: 'x' }, base)).toBe(true)
    expect(isDirty({ ...base, logo: { blob: new Blob(['a'], { type: 'image/png' }) } }, base)).toBe(true)
  })
})

describe('toReelBrand / kit', () => {
  it('mirrors the fields the reel draws: name, tagline, CTA and both colours', () => {
    const d = { ...exampleDraft('b') }
    const kit = toKit(d, undefined)
    expect(toReelBrand(toBrandProfile(d), kit)).toEqual({ name: 'Sauce Boss', tagline: d.tagline, cta: d.cta, accent: d.primary, secondary: d.secondary })
    expect(toReelBrand(toBrandProfile({ ...d, tagline: '', cta: '' }), toKit({ ...d, tagline: '', cta: '' }, undefined))).toMatchObject({ tagline: undefined, cta: undefined })
  })

  it('an invalid stored kit parses to defaults and says so', () => {
    expect(parseKit({ v: 2 })).toMatchObject({ invalid: true, kit: { v: 1, language: 'en' } })
    expect(parseKit(undefined).invalid).toBe(false)
    expect(parseKit(defaultKit()).invalid).toBe(false)
  })

  it('CTA templates (F54): kits saved before templates still parse, and the options list the default first, deduped', () => {
    const { ctaTemplates: _drop, ...old } = defaultKit()
    void _drop
    expect(parseKit({ ...old, cta: 'Meet the sauce' })).toMatchObject({ invalid: false, kit: { cta: 'Meet the sauce', ctaTemplates: [] } })
    const kit = toKit({ ...exampleDraft('b'), ctaTemplates: ['Scan the bottle', 'scan the bottle', 'Meet the sauce', 'Squeeze the drama'] }, undefined)
    expect(kit.ctaTemplates).toEqual(['Scan the bottle', 'Meet the sauce', 'Squeeze the drama'])
    expect(ctaOptions(kit)).toEqual(['Meet the sauce', 'Scan the bottle', 'Squeeze the drama'])
    expect(ctaOptions({ cta: '', ctaTemplates: [] })).toEqual([])
    expect(ctaOptions(undefined)).toEqual([])
    expect(toKit({ ...exampleDraft('b'), ctaTemplates: Array.from({ length: 9 }, (_, i) => `Call ${i}`) }, undefined).ctaTemplates).toHaveLength(LIMITS.ctaTemplates)
  })
})

describe('guardrail semantics the screen relies on', () => {
  const facts = [{ key: 'Diet', value: 'Vegan', source: 'user_provided' as const, confidence: 1, verified: true }]
  it('a banned word and its obfuscation are flagged against the unsaved draft', () => {
    const brand = toBrandProfile({ ...emptyDraft('b'), name: 'A', bannedWords: ['cheap'] })
    expect(checkText('This is cheap.', { facts: [], brand, language: 'en', mode: 'marketing' }).reasons).toContain('banned_word')
    expect(checkText('This is c.h.e.a.p.', { facts: [], brand, language: 'en', mode: 'marketing' }).reasons).toContain('banned_word')
  })

  it('a verified brand fact lets a claim pass, the same fact unverified does not', () => {
    const base = { ...emptyDraft('b'), name: 'A' }
    const ok = toBrandProfile({ ...base, facts: [{ key: 'Diet', value: 'Vegan', verified: true }] })
    const bad = toBrandProfile({ ...base, facts: [{ key: 'Diet', value: 'Vegan', verified: false }] })
    expect(checkText('It is vegan.', { facts: [], brand: ok, language: 'en', mode: 'reply' }).ok).toBe(true)
    const r = checkText('It is vegan.', { facts: [], brand: bad, language: 'en', mode: 'reply' })
    expect(r.ok).toBe(false)
    expect(r.reasons).toContain('nutrition_claim')
    expect(facts).toHaveLength(1)
  })

  it('isEnforced separates parsed rules from free text', () => {
    expect(isEnforced('Never mention competitors', 'restrictions')).toBe(true)
    expect(isEnforced('Never say "discount" or "bargain".', 'rules')).toBe(true)
    expect(isEnforced('Be friendly about weather', 'restrictions')).toBe(false)
    expect(isEnforced('Keep replies short.', 'rules')).toBe(false)
  })

  it('approval applies to reels and cards, never to live replies', () => {
    const on = toBrandProfile({ ...emptyDraft('b'), name: 'A', requireHumanApproval: true })
    expect(requiresHumanApproval(on, 'reel')).toBe(true)
    expect(requiresHumanApproval(on, 'card')).toBe(true)
    expect(requiresHumanApproval(on, 'reply')).toBe(false)
  })
})

describe('MODEL_REACH drift guard', () => {
  it('buildSystemPrompt reads exactly the rows the screen says it reads (conversation path)', () => {
    const brand = BrandProfile.parse({
      id: 'b',
      name: 'Acme',
      tone: 'calm',
      rules: Array.from({ length: 30 }, (_, i) => `rulemarker${i}x`),
      bannedWords: Array.from({ length: 30 }, (_, i) => `bannedmarker${i}x`),
      restrictions: Array.from({ length: 20 }, (_, i) => `restrictmarker${i}x`),
      facts: [],
      requireHumanApproval: false,
    })
    const p = getPersonality('dramatic-diva')
    const prompt = buildSystemPrompt(p, p.sliders, 'en', { ...SAMPLE_PROMPT_CONTEXT, brand })
    const count = (re: RegExp) => (prompt.match(re) ?? []).length
    expect(count(/rulemarker\d+x/g)).toBe(MODEL_REACH.conversation.rules)
    expect(count(/bannedmarker\d+x/g)).toBe(MODEL_REACH.conversation.banned)
    expect(count(/restrictmarker\d+x/g)).toBe(MODEL_REACH.conversation.restrictions)
  })
})

describe('the example brand tells its own story', () => {
  const run = (text: string, verified: boolean) => {
    const d = { ...exampleDraft('b'), facts: [{ key: 'Diet', value: 'Vegan', verified }] }
    return checkText(text, { facts: [], brand: toBrandProfile(d), language: 'en', mode: 'reply' })
  }
  it('a verified Vegan fact unlocks "It is vegan." and the unverified one does not', () => {
    expect(run('It is vegan.', true).ok).toBe(true)
    expect(run('It is vegan.', false).ok).toBe(false)
  })
  it('still blocks the claims it restricts', () => {
    expect(run('It cures colds.', true).ok).toBe(false)
    expect(run('This is cheap.', true).reasons).toContain('banned_word')
  })
  it('uses brand colours that are plain hex data, not danger tokens', () => {
    const d = exampleDraft('b')
    expect(d.primary).toMatch(/^#[0-9a-f]{6}$/i)
    expect(d.secondary).toMatch(/^#[0-9a-f]{6}$/i)
  })
})
