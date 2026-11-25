import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { CreatureAppearance, EYE_STYLES, LANGUAGES, MOUTH_STYLES, PERSONALITY_IDS, Sliders, VoiceConfig } from './schemas'
import { PERSONALITIES } from './personalities'
import { blendCreatureConfig, isMiddleZone } from './personalityBlend'
import type { BlendableCreature } from './personalityBlend'

const hex = fc.constantFrom('#b6ff3b', '#8b5cf6', '#ff7a1a', '#ff2e63', '#f4efe6', '#0b0a10', '#123456')
const pct = fc.double({ min: 0, max: 100, noNaN: true })

const creature: fc.Arbitrary<BlendableCreature> = fc.record({
  personalityCardId: fc.constantFrom(...PERSONALITY_IDS),
  sliders: fc.record({ drama: pct, sass: pct, energy: pct, spookiness: pct }),
  voiceConfig: fc.record(
    {
      engine: fc.constantFrom(...(['webspeech', 'kokoro', 'silent'] as const)),
      engineVoice: fc.constantFrom('af_bella', 'am_puck', 'bm_fable'),
      rate: fc.double({ min: 0.5, max: 2, noNaN: true }),
      pitch: fc.double({ min: 0.5, max: 2, noNaN: true }),
      language: fc.constantFrom(...LANGUAGES),
    },
    { requiredKeys: ['engine', 'rate', 'pitch', 'language'] },
  ),
  appearance: fc.record({
    eyeStyle: fc.constantFrom(...EYE_STYLES),
    mouthStyle: fc.constantFrom(...MOUTH_STYLES),
    accessories: fc.uniqueArray(fc.constantFrom('crown', 'monocle', 'sunglasses', 'horns'), { maxLength: 4 }),
    accent: hex,
  }),
  catchphrase: fc.option(fc.string({ minLength: 1, maxLength: 140 }), { nil: undefined }),
  cursedVariant: fc.boolean(),
})
const weight = fc.double({ min: 0, max: 1, noNaN: true })

const between = (x: number, a: number, b: number) => x >= Math.min(a, b) - 1e-9 && x <= Math.max(a, b) + 1e-9

describe('blendCreatureConfig (F21)', () => {
  it('property: deterministic', () => {
    fc.assert(
      fc.property(creature, creature, weight, (a, b, w) => {
        expect(blendCreatureConfig(a, b, w)).toEqual(blendCreatureConfig(a, b, w))
        expect(blendCreatureConfig(a, b)).toEqual(blendCreatureConfig(a, b, 0.5))
      }),
    )
  })

  it('property: output always validates against shared/schemas.ts', () => {
    fc.assert(
      fc.property(creature, creature, fc.oneof(weight, fc.constantFrom(0, 1, 0.5, 1 / 3, 2 / 3, -4, 7, Number.NaN)), (a, b, w) => {
        const r = blendCreatureConfig(a, b, w)
        expect(Sliders.safeParse(r.sliders).success).toBe(true)
        expect(VoiceConfig.safeParse(r.voiceConfig).success).toBe(true)
        expect(CreatureAppearance.safeParse(r.appearance).success).toBe(true)
        expect(PERSONALITY_IDS).toContain(r.personalityCardId)
        if (r.catchphrase !== undefined) expect(r.catchphrase.length).toBeLessThanOrEqual(140)
        expect(typeof r.writingStyle).toBe('string')
        expect(r.writingStyle.length).toBeGreaterThan(20)
        expect(r.writingStyle.length).toBeLessThanOrEqual(700)
        expect(r.animation.eyeStyle).toBe(r.appearance.eyeStyle)
        expect(r.animation.mouthStyle).toBe(r.appearance.mouthStyle)
        expect(r.animation.blinkIntervalMs[0]).toBeLessThan(r.animation.blinkIntervalMs[1])
        for (const v of [...Object.values(r.sliders), r.voiceConfig.rate, r.voiceConfig.pitch, ...r.animation.blinkIntervalMs]) {
          expect(Number.isFinite(v)).toBe(true)
        }
      }),
      { numRuns: 300 },
    )
  })

  it('property: a === a gives a (every field, any weight)', () => {
    fc.assert(
      fc.property(creature, weight, (a, w) => {
        const r = blendCreatureConfig(a, structuredClone(a), w)
        expect(r.personalityCardId).toBe(a.personalityCardId)
        expect(r.sliders).toEqual(a.sliders)
        expect(r.voiceConfig).toEqual(a.voiceConfig)
        expect(r.appearance).toEqual(a.appearance)
        expect(r.catchphrase).toBe(a.catchphrase)
        expect(r.cursedVariant).toBe(a.cursedVariant)
        expect(r.writingStyle).toBe(PERSONALITIES[a.personalityCardId].writingStyle)
        const an = PERSONALITIES[a.personalityCardId].animation
        expect(r.animation).toEqual({ ...an, eyeStyle: a.appearance.eyeStyle, mouthStyle: a.appearance.mouthStyle })
      }),
    )
  })

  it('weight bounds: 0 is exactly A, 1 is exactly B (out-of-range weights clamp)', () => {
    fc.assert(
      fc.property(creature, creature, (a, b) => {
        for (const [w, src] of [[0, a], [1, b], [-5, a], [99, b]] as const) {
          const r = blendCreatureConfig(a, b, w)
          expect(r.personalityCardId).toBe(src.personalityCardId)
          expect(r.sliders).toEqual(src.sliders)
          expect(r.voiceConfig).toEqual(src.voiceConfig)
          expect(r.appearance).toEqual(src.appearance)
          expect(r.catchphrase).toBe(src.catchphrase)
          expect(r.cursedVariant).toBe(src.cursedVariant)
        }
      }),
    )
  })

  it('property: every blended number lies between the two parents', () => {
    fc.assert(
      fc.property(creature, creature, weight, (a, b, w) => {
        const r = blendCreatureConfig(a, b, w)
        for (const k of ['drama', 'sass', 'energy', 'spookiness'] as const) expect(between(r.sliders[k], a.sliders[k], b.sliders[k])).toBe(true)
        expect(between(r.voiceConfig.rate, a.voiceConfig.rate, b.voiceConfig.rate)).toBe(true)
        expect(between(r.voiceConfig.pitch, a.voiceConfig.pitch, b.voiceConfig.pitch)).toBe(true)
        const pa = PERSONALITIES[a.personalityCardId].animation
        const pb = PERSONALITIES[b.personalityCardId].animation
        expect(between(r.animation.breathRateHz, pa.breathRateHz, pb.breathRateHz)).toBe(true)
        expect(between(r.animation.gazeSpeed, pa.gazeSpeed, pb.gazeSpeed)).toBe(true)
        expect(between(r.animation.blinkIntervalMs[0], pa.blinkIntervalMs[0], pb.blinkIntervalMs[0])).toBe(true)
      }),
    )
  })

  it('property: sliders/rate/pitch move monotonically from A toward B as weight grows', () => {
    fc.assert(
      fc.property(creature, creature, weight, weight, (a, b, w1, w2) => {
        const [lo, hi] = w1 <= w2 ? [w1, w2] : [w2, w1]
        const r1 = blendCreatureConfig(a, b, lo)
        const r2 = blendCreatureConfig(a, b, hi)
        const dir = Math.sign(b.sliders.energy - a.sliders.energy)
        expect(dir * (r2.sliders.energy - r1.sliders.energy)).toBeGreaterThanOrEqual(-1e-9)
        const dr = Math.sign(b.voiceConfig.rate - a.voiceConfig.rate)
        expect(dr * (r2.voiceConfig.rate - r1.voiceConfig.rate)).toBeGreaterThanOrEqual(-1e-9)
      }),
    )
  })

  it('discrete fields come from a parent; the resulting card follows the dominant parent', () => {
    fc.assert(
      fc.property(creature, creature, weight, (a, b, w) => {
        const r = blendCreatureConfig(a, b, w)
        const dom = r.dominant === 'a' ? a : b
        expect(r.personalityCardId).toBe(dom.personalityCardId)
        expect([a.appearance.eyeStyle, b.appearance.eyeStyle]).toContain(r.appearance.eyeStyle)
        expect([a.appearance.mouthStyle, b.appearance.mouthStyle]).toContain(r.appearance.mouthStyle)
        expect(r.voiceConfig.engine).toBe(dom.voiceConfig.engine)
        expect(r.voiceConfig.language).toBe(dom.voiceConfig.language)
        expect(r.voiceConfig.engineVoice).toBe(dom.voiceConfig.engineVoice)
        if (w < 0.5) expect(r.dominant).toBe('a')
        if (w > 0.5) expect(r.dominant).toBe('b')
      }),
    )
  })

  it('the middle zone crosses the face (eyes A, mouth B), merges accessories and mentions both writing styles', () => {
    const base = (id: (typeof PERSONALITY_IDS)[number], eye: (typeof EYE_STYLES)[number], mouth: (typeof MOUTH_STYLES)[number], acc: string[]): BlendableCreature => ({
      personalityCardId: id,
      sliders: { drama: 10, sass: 20, energy: 30, spookiness: 40 },
      voiceConfig: { engine: 'webspeech', rate: 1, pitch: 1, language: 'en' },
      appearance: { eyeStyle: eye, mouthStyle: mouth, accessories: acc, accent: '#112233' },
    })
    const a = base('dramatic-diva', 'sparkle', 'pout', ['crown'])
    const b = base('hype-monster', 'wide', 'fangs', ['horns', 'monocle'])
    const mid = blendCreatureConfig(a, b, 0.5)
    expect(isMiddleZone(0.5)).toBe(true)
    expect(mid.appearance.eyeStyle).toBe('sparkle')
    expect(mid.appearance.mouthStyle).toBe('fangs')
    expect(new Set(mid.appearance.accessories)).toEqual(new Set(['crown', 'horns', 'monocle']))
    expect(mid.writingStyle).toContain('Crossed with')
    expect([PERSONALITIES['dramatic-diva'].name, PERSONALITIES['hype-monster'].name].some((n) => mid.writingStyle.includes(n))).toBe(true)

    const near = blendCreatureConfig(a, b, 0.1)
    expect(isMiddleZone(0.1)).toBe(false)
    expect(near.appearance).toEqual(a.appearance)
    expect(near.writingStyle).toBe(PERSONALITIES['dramatic-diva'].writingStyle)
    expect(near.personalityCardId).toBe('dramatic-diva')
    expect(blendCreatureConfig(a, b, 0.9).personalityCardId).toBe('hype-monster')
  })

  it('accent is a real hex mix and accessories never exceed four', () => {
    const mk = (accent: string, acc: string[]): BlendableCreature => ({
      personalityCardId: 'gym-bro',
      sliders: { drama: 0, sass: 0, energy: 0, spookiness: 0 },
      voiceConfig: { engine: 'silent', rate: 1, pitch: 1, language: 'en' },
      appearance: { eyeStyle: 'round', mouthStyle: 'grin', accessories: acc, accent },
    })
    const r = blendCreatureConfig(mk('#000000', ['crown', 'monocle', 'horns']), mk('#FFFFFF', ['sunglasses', 'horns', 'x1']), 0.5)
    expect(r.appearance.accent).toBe('#808080')
    expect(r.appearance.accessories.length).toBeLessThanOrEqual(4)
    expect(CreatureAppearance.safeParse(r.appearance).success).toBe(true)
  })

  it('property: swapping the parents at weight 0.5 picks the same dominant creature and (almost) the same numbers', () => {
    fc.assert(
      fc.property(creature, creature, (a, b) => {
        const ab = blendCreatureConfig(a, b, 0.5)
        const ba = blendCreatureConfig(b, a, 0.5)
        expect(ab.personalityCardId).toBe(ba.personalityCardId)
        expect(ab.voiceConfig.engine).toBe(ba.voiceConfig.engine)
        expect(ab.voiceConfig.language).toBe(ba.voiceConfig.language)
        expect(ab.sliders.drama).toBeCloseTo(ba.sliders.drama, 6)
        expect(ab.voiceConfig.rate).toBeCloseTo(ba.voiceConfig.rate, 6)
      }),
    )
  })

  it('catchphrase: dominant parent wins; the middle zone falls back to the other parent; none stays undefined', () => {
    const mk = (catchphrase?: string): BlendableCreature => ({
      personalityCardId: 'shy-ghost',
      sliders: { drama: 1, sass: 1, energy: 1, spookiness: 1 },
      voiceConfig: { engine: 'silent', rate: 1, pitch: 1, language: 'en' },
      appearance: { eyeStyle: 'hollow', mouthStyle: 'ghostly', accessories: [], accent: '#8b5cf6' },
      ...(catchphrase ? { catchphrase } : {}),
    })
    expect(blendCreatureConfig(mk('A!'), mk('B!'), 0.1).catchphrase).toBe('A!')
    expect(blendCreatureConfig(mk('A!'), mk('B!'), 0.9).catchphrase).toBe('B!')
    expect(blendCreatureConfig(mk(), mk('B!'), 0.5).catchphrase).toBe('B!') // mid zone fallback
    expect(blendCreatureConfig(mk(), mk('B!'), 0.1).catchphrase).toBeUndefined() // outside: dominant only
    expect(blendCreatureConfig(mk(), mk(), 0.5).catchphrase).toBeUndefined()
  })

  it('the AI-chosen card (FusionConcept.personalityCardId) can override the resulting card', () => {
    fc.assert(
      fc.property(creature, creature, weight, fc.constantFrom(...PERSONALITY_IDS), (a, b, w, card) => {
        const r = blendCreatureConfig(a, b, w, { personalityCardId: card })
        expect(r.personalityCardId).toBe(card)
        expect(r.writingStyle.startsWith(PERSONALITIES[card].writingStyle)).toBe(true)
      }),
    )
  })
})
