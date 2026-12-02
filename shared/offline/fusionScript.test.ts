/**
 * The offline script for Fusion Birth and Launch Teaser: the newborn marker, the three casts (trio, duo, solo), every
 * hook x language, and the guardrails on every spoken line.
 */
import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { checkText } from '../guardrails'
import { HOOK_STYLES, LANGUAGES, ReelScript, ScriptRequest } from '../schemas'
import { fusionModeOf, newbornBrief, offlineScript, parseNewborn, TAGLINE_SPOKEN, TARGET_SECONDS } from './script'

const identity = (category: string, productName: string, facts: { key: string; value: string }[] = []) => ({
  category,
  productName,
  colors: ['#cc2200'],
  likelyUse: 'sauce',
  visualDescription: 'a bottle',
  productFacts: facts.map((f) => ({ ...f, source: 'visible_text', confidence: 0.9, verified: false })),
  confidence: 0.8,
  faceAnchor: { x: 0.5, y: 0.4, scale: 0.3, rotation: 0 },
  defaultPersonality: 'dramatic-diva',
})
const rouge = { name: 'Rouge', personality: 'dramatic-diva', identity: identity('ketchup bottle', 'Ketchup') }
const volt = { name: 'Volt', personality: 'hype-monster', identity: identity('energy drink', 'Volt Can') }
const lone = { name: 'Ketch-Up', personality: 'dramatic-diva', identity: identity('ketchup bottle + energy drink', 'Ketch-Up') }
const nb = { name: 'Ketch-Up', tagline: 'Ketchup with a jolt.', pitch: 'A sauce bottle that thinks it is a battery.' }

const fusion = (o: { creatures: unknown[]; brief?: string; hookStyle?: (typeof HOOK_STYLES)[number]; language?: (typeof LANGUAGES)[number] }) =>
  offlineScript(ScriptRequest.parse({ format: 'fusion_birth', hookStyle: o.hookStyle ?? 'joke', language: o.language ?? 'en', creatures: o.creatures, brief: o.brief }))

describe('the newborn marker', () => {
  it('round-trips name, tagline and pitch, and hands back the rest of the brief', () => {
    const { newborn, rest } = parseNewborn(`${newbornBrief(nb)}\nMake it loud`)
    expect(newborn).toEqual(nb)
    expect(rest).toBe('Make it loud')
  })

  it('survives a collapsed newline, quotes, braces and backslashes in the names (property)', () => {
    fc.assert(
      fc.property(fc.string({ minLength: 1, maxLength: 60 }), fc.string({ maxLength: 100 }), fc.string({ maxLength: 80 }), (name, tagline, tail) => {
        if (!name.trim()) return
        const marker = newbornBrief({ name, tagline })
        const parsed = parseNewborn(`${marker} ${tail}`)
        expect(parsed.newborn?.name).toBeTruthy()
        expect(parsed.rest).toBe(tail.trim())
      }),
      { numRuns: 200 },
    )
  })

  it('never grows past its budget, and drops the pitch and tagline before the name', () => {
    const big = newbornBrief({ name: '"'.repeat(60), tagline: '"'.repeat(100), pitch: '"'.repeat(140) })
    expect(big.length).toBeLessThanOrEqual(330)
    expect(parseNewborn(big).newborn?.name).toBeTruthy()
  })

  it('a brief that is only the owner text, or a broken marker, is not a newborn', () => {
    expect(parseNewborn('Make it loud')).toEqual({ newborn: null, rest: 'Make it loud' })
    expect(parseNewborn(undefined)).toEqual({ newborn: null, rest: '' })
    expect(parseNewborn('FUSION NEWBORN {"name":').newborn).toBeNull()
    expect(parseNewborn('FUSION NEWBORN {"name":""}').newborn).toBeNull()
    expect(parseNewborn('FUSION NEWBORN [1,2]').newborn).toBeNull()
  })

  it('the mode follows the creature count and the marker', () => {
    expect(fusionModeOf(2, nb)).toBe('trio')
    expect(fusionModeOf(2, null)).toBe('duo')
    expect(fusionModeOf(1, nb)).toBe('solo')
    expect(fusionModeOf(1, null)).toBe('solo')
  })
})

describe('Fusion Birth, both parents and the newborn (trio)', () => {
  const make = (hook: (typeof HOOK_STYLES)[number] = 'question', language: (typeof LANGUAGES)[number] = 'en') => fusion({ creatures: [rouge, volt], brief: newbornBrief(nb), hookStyle: hook, language })

  it('is the Frankenstein story: parents, lightning, the lever, the stitch, the newborn speaks, the end', () => {
    const s = make()
    expect(s.scenes.map((x) => x.speaker)).toEqual([0, 1, 0, 1, 2, 2])
    expect(s.scenes.map((x) => x.transition)).toEqual(['flash', 'cut', 'glitch', 'flash', 'stitch', 'smoke'])
    expect(s.scenes.every((x) => x.emotion && x.cameraDirection && x.visualDescription.length > 0)).toBe(true)
    expect(s.scenes[0]!.visualDescription).toMatch(/lightning/i)
    expect(s.scenes[3]!.visualDescription).toMatch(/lever/i)
    expect(s.scenes[4]!.visualDescription).toMatch(/seam/i)
    expect(s.title).toBe('The Birth of Ketch-Up')
    expect(s.scenes[4]!.onScreenText).toBe('Ketch-Up')
    expect(s.scenes[4]!.dialogue).toContain('Ketch-Up')
    expect(s.hashtags).toContain('#FusionBirth')
    expect(s.hashtags).toContain('#KetchUp')
    expect(s.targetDurationSeconds).toBe(TARGET_SECONDS.fusion_birth)
  })

  it('a short tagline is the newborn closing line; a long one stays on the pack', () => {
    expect(make().scenes[5]!.dialogue).toBe('Ketchup with a jolt.')
    const long = 'x'.repeat(TAGLINE_SPOKEN + 1)
    const s = fusion({ creatures: [rouge, volt], brief: newbornBrief({ name: 'Ketch-Up', tagline: long }) })
    expect(s.scenes[5]!.dialogue).not.toContain('xxxx')
    expect(s.scenes[5]!.dialogue).toMatch(/fictional/i)
  })

  it('names both parents, in all three hooks and three languages, with no placeholder left and no claim made', () => {
    for (const h of HOOK_STYLES) {
      for (const l of LANGUAGES) {
        const s = make(h, l)
        expect(ReelScript.safeParse(s).success).toBe(true)
        expect(s.scenes.length).toBe(6)
        expect(s.scenes.reduce((n, x) => n + x.durationSeconds, 0)).toBeCloseTo(s.targetDurationSeconds, 5)
        expect(s.scenes.every((x) => x.dialogue.length > 0 && !/[{}]/.test(x.dialogue))).toBe(true)
        for (const x of s.scenes) expect(checkText(x.dialogue, { facts: [], language: l, mode: 'marketing' }).ok, `${h} ${l}: ${x.dialogue}`).toBe(true)
        expect(checkText(s.caption, { facts: [], language: l, mode: 'marketing' }).ok).toBe(true)
      }
    }
    expect(make('joke').scenes[0]!.dialogue).toBe('Rouge and Volt walked into a lab. Only Ketch-Up walked out.')
    expect(make('question').scenes[0]!.dialogue).toMatch(/stitched/i)
    expect(make('shock').scenes[0]!.dialogue).toMatch(/lightning/i)
  })

  it('is deterministic, and a different newborn name gives a different script', () => {
    expect(make()).toEqual(make())
    const other = fusion({ creatures: [rouge, volt], brief: newbornBrief({ name: 'Zap-Chup' }) })
    expect(other.title).toBe('The Birth of Zap-Chup')
    expect(other).not.toEqual(make())
  })

  it('product facts on a parent are never spoken (a fusion is a concept)', () => {
    const withFact = { ...rouge, identity: identity('ketchup bottle', 'Ketchup', [{ key: 'weight', value: '500 g' }]) }
    const s = fusion({ creatures: [withFact, volt], brief: newbornBrief(nb) })
    expect(s.scenes.some((x) => /500|weight/i.test(x.dialogue))).toBe(false)
  })
})

describe('Fusion Birth when the parents have left the Crypt (solo)', () => {
  it('the newborn narrates its own origin, names the parent products from its category, and speaks every line', () => {
    for (const h of HOOK_STYLES) {
      for (const l of LANGUAGES) {
        const s = fusion({ creatures: [lone], brief: newbornBrief(nb), hookStyle: h, language: l })
        expect(ReelScript.safeParse(s).success).toBe(true)
        expect(s.scenes.every((x) => x.speaker === 0)).toBe(true)
        expect(s.scenes.every((x) => x.dialogue.length > 0 && !/[{}]/.test(x.dialogue))).toBe(true)
        expect(s.scenes[4]!.transition).toBe('stitch')
        for (const x of s.scenes) expect(checkText(x.dialogue, { facts: [], language: l, mode: 'marketing' }).ok, `${h} ${l}: ${x.dialogue}`).toBe(true)
      }
    }
    const en = fusion({ creatures: [lone], brief: newbornBrief(nb), hookStyle: 'joke' })
    expect(en.scenes[0]!.dialogue).toBe('Ketchup bottle and Energy drink walked into a lab. Only Ketch-Up walked out.')
    expect(en.scenes[1]!.dialogue).toMatch(/ketchup bottle/i)
    expect(en.scenes[2]!.dialogue).toMatch(/energy drink/i)
  })

  it('a category without a plus sign still reads: the second parent is "another product"', () => {
    const plain = { ...lone, identity: identity('sneaker', 'Sneaker') }
    const s = fusion({ creatures: [plain], brief: newbornBrief(nb) })
    expect(s.scenes[2]!.dialogue).toMatch(/another product/)
  })

  it('works without any marker too (the creature is its own newborn)', () => {
    const s = fusion({ creatures: [lone] })
    expect(s.title).toBe('The Birth of Ketch-Up')
  })
})

describe('Fusion Birth for callers that send two creatures and no marker (duo, as before)', () => {
  it('keeps speakers 0 and 1, gives the newborn lines to creature 0 and blends a name', () => {
    const s = fusion({ creatures: [rouge, volt] })
    expect(s.scenes.map((x) => x.speaker)).toEqual([0, 1, 0, 1, 0, 0])
    expect(s.title).toMatch(/^The Birth of \S+/)
    expect(s.scenes.every((x) => !/[{}]/.test(x.dialogue))).toBe(true)
  })
})

describe('Launch Teaser', () => {
  const teaser = (facts: { key: string; value: string }[], language: (typeof LANGUAGES)[number] = 'en') =>
    offlineScript(ScriptRequest.parse({ format: 'launch_teaser', hookStyle: 'shock', language, creatures: [{ ...rouge, identity: identity('ketchup bottle', 'Ketchup', facts) }] }))

  it('states a label fact only when there is one, and says the details are coming when there is not', () => {
    const withFact = teaser([{ key: 'size', value: '500 ml' }])
    expect(withFact.scenes[2]!.dialogue).toContain('size: 500 ml')
    for (const l of LANGUAGES) {
      const without = teaser([], l)
      expect(without.scenes[2]!.dialogue).toMatch(/secret|सीक्रेट/i)
      expect(without.scenes[2]!.dialogue).not.toMatch(/label/i)
    }
  })

  it('builds to the countdown, uses one speaker and fits the teaser length', () => {
    const s = teaser([])
    expect(s.scenes.map((x) => x.onScreenText).slice(0, 4)).toEqual(['COMING SOON', undefined, undefined, '3 · 2 · 1'])
    expect(s.scenes.every((x) => x.speaker === 0)).toBe(true)
    expect(s.targetDurationSeconds).toBe(TARGET_SECONDS.launch_teaser)
    expect(s.scenes.reduce((n, x) => n + x.durationSeconds, 0)).toBeCloseTo(TARGET_SECONDS.launch_teaser, 5)
    expect(s.scenes.some((x) => /\b(price|\$|₹|launch(es)? (on|in)|available)\b/i.test(x.dialogue))).toBe(false)
  })
})
