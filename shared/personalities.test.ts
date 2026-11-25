import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { CreatureAppearance, EYE_STYLES, LANGUAGES, MOUTH_STYLES, PERSONALITY_IDS, VoiceConfig } from './schemas'
import type { PersonalityId, Sliders } from './schemas'
import {
  ACCESSORY_IDS,
  CLAIM_TERMS_DEVANAGARI,
  CLAIM_TERMS_EN,
  CURSED_UNLOCK_COUNT,
  EMPTY_CATEGORY_PERSONALITY,
  KOKORO_HINDI_UPSTREAM_VOICES,
  KOKORO_JS_SUPPORTS_HINDI,
  KOKORO_JS_VOICES,
  PERSONALITIES,
  PERSONALITY_LIST,
  applyCursedAnimation,
  applyCursedAppearance,
  applyCursedVoice,
  applySliders,
  buildVoiceConfig,
  cursedLockedReason,
  cursedUnlockProgress,
  describeIdle,
  describeVoice,
  getCardView,
  isCursedUnlocked,
  defaultPersonalityForCategory,
  findClaimTerms,
  getPersonality,
  normalizeCategory,
  pickSampleLine,
  renderLine,
  resolveKokoroVoice,
} from './personalities'

const HEX = /^#[0-9a-fA-F]{6}$/
const DEVANAGARI = /[ऀ-ॿ]/
const TOKEN = /\{(?:name|product|fact)\}/g
const HAS_TOKEN = /\{(?:name|product|fact)\}/
const sliderArb: fc.Arbitrary<Sliders> = fc.record({
  drama: fc.double({ min: 0, max: 100, noNaN: true }),
  sass: fc.double({ min: 0, max: 100, noNaN: true }),
  energy: fc.double({ min: 0, max: 100, noNaN: true }),
  spookiness: fc.double({ min: 0, max: 100, noNaN: true }),
})
const presetArb = fc.constantFrom(...PERSONALITY_LIST)
const langArb = fc.constantFrom(...LANGUAGES)

/** every persona-authored string, for the claim scan */
function allText(p: (typeof PERSONALITY_LIST)[number]): string[] {
  return [
    p.name, p.tagline, p.description, p.writingStyle, ...p.promptRules,
    p.cursed.name, p.cursed.tagline, p.cursed.behavior, p.cursed.dialogueStyle, p.voice.direction,
    ...Object.values(p.cursed.catchphrase), ...Object.values(p.exorcismPlea),
    ...LANGUAGES.flatMap((l) => [...p.catchphrases[l], ...p.sampleLines[l]]),
  ]
}

describe('deck structure', () => {
  it('has exactly the 12 canonical personalities in canonical order', () => {
    expect(PERSONALITY_LIST).toHaveLength(12)
    expect(PERSONALITY_LIST.map((p) => p.id)).toEqual([...PERSONALITY_IDS])
    expect(Object.keys(PERSONALITIES).sort()).toEqual([...PERSONALITY_IDS].sort())
    for (const id of PERSONALITY_IDS) expect(getPersonality(id)).toBe(PERSONALITIES[id])
  })

  it('has unique ids, names, glyphs, palettes and card looks', () => {
    const uniq = (xs: string[]) => new Set(xs).size === xs.length
    expect(uniq(PERSONALITY_LIST.map((p) => p.id))).toBe(true)
    expect(uniq(PERSONALITY_LIST.map((p) => p.name))).toBe(true)
    expect(uniq(PERSONALITY_LIST.map((p) => p.archetypeGlyph))).toBe(true)
    expect(uniq(PERSONALITY_LIST.map((p) => p.card.palette.join('|')))).toBe(true)
    expect(uniq(PERSONALITY_LIST.map((p) => `${p.card.foil}/${p.card.pattern}`))).toBe(true)
    expect(uniq(PERSONALITY_LIST.map((p) => p.cursed.name))).toBe(true)
    expect(uniq(PERSONALITY_LIST.map((p) => p.cursed.palette.join('|')))).toBe(true)
  })

  it('glyphs are kebab-case sigil names (no emoji)', () => {
    for (const p of PERSONALITY_LIST) expect(p.archetypeGlyph).toMatch(/^[a-z]+(-[a-z]+)*$/)
  })

  it('names/taglines/descriptions respect their limits and match the id', () => {
    for (const p of PERSONALITY_LIST) {
      expect(p.name.length).toBeGreaterThan(2)
      expect(p.name.toLowerCase().replace(/\s+/g, '-')).toBe(p.id)
      expect(p.tagline.length).toBeGreaterThan(5)
      expect(p.tagline.length).toBeLessThanOrEqual(60)
      expect(p.description.length).toBeGreaterThan(40)
      expect(p.description.length).toBeLessThanOrEqual(240)
      expect(p.cursed.tagline.length).toBeLessThanOrEqual(60)
      expect(p.writingStyle.length).toBeGreaterThan(30)
      expect(p.promptRules.length).toBeGreaterThanOrEqual(3)
    }
  })

  it('card palettes and cursed palettes are valid hex; cursed differs from normal', () => {
    for (const p of PERSONALITY_LIST) {
      expect(p.card.palette).toHaveLength(3)
      expect(p.cursed.palette).toHaveLength(3)
      for (const c of [...p.card.palette, ...p.cursed.palette]) expect(c).toMatch(HEX)
      expect(p.cursed.palette.join('|')).not.toBe(p.card.palette.join('|'))
    }
  })

  it('has a spread of rarities and every foil/pattern in use', () => {
    const rarities = new Set(PERSONALITY_LIST.map((p) => p.rarity))
    expect(rarities).toEqual(new Set(['common', 'rare', 'mythic']))
    expect(new Set(PERSONALITY_LIST.map((p) => p.card.foil)).size).toBe(6)
    expect(new Set(PERSONALITY_LIST.map((p) => p.card.pattern)).size).toBe(6)
  })

  it('slider defaults and stats are within 0..100 and stats mirror the doc names', () => {
    for (const p of PERSONALITY_LIST) {
      for (const v of Object.values(p.sliders)) {
        expect(v).toBeGreaterThanOrEqual(0)
        expect(v).toBeLessThanOrEqual(100)
      }
      expect(Object.keys(p.stats).sort()).toEqual(['drama', 'energy', 'sass', 'spookiness'])
      for (const v of Object.values(p.stats)) {
        expect(v).toBeGreaterThanOrEqual(0)
        expect(v).toBeLessThanOrEqual(100)
      }
      expect(p.stats).toEqual({ drama: p.sliders.drama, sass: p.sliders.sass, energy: p.sliders.energy, spookiness: p.sliders.spookiness })
    }
  })

  it('personalities feel different: slider profiles are pairwise distinct', () => {
    const keys = PERSONALITY_LIST.map((p) => Object.values(p.sliders).join(','))
    expect(new Set(keys).size).toBe(12)
  })

  it('CURSED_UNLOCK_COUNT is 10', () => {
    expect(CURSED_UNLOCK_COUNT).toBe(10)
  })
})

describe('lines', () => {
  it('has >=3 catchphrases per language (<=140 chars, token-free)', () => {
    for (const p of PERSONALITY_LIST) {
      for (const l of LANGUAGES) {
        expect(p.catchphrases[l].length).toBeGreaterThanOrEqual(3)
        for (const c of p.catchphrases[l]) {
          expect(c.trim()).toBe(c)
          expect(c.length).toBeGreaterThan(3)
          expect(c.length).toBeLessThanOrEqual(140)
          expect(c).not.toMatch(/[{}]/)
        }
        expect(new Set(p.catchphrases[l]).size).toBe(p.catchphrases[l].length)
      }
      for (const l of LANGUAGES) {
        expect(p.cursed.catchphrase[l].length).toBeGreaterThan(3)
        expect(p.cursed.catchphrase[l].length).toBeLessThanOrEqual(140)
      }
    }
  })

  it('has >=6 sample lines per language with only known tokens, usable without a fact', () => {
    for (const p of PERSONALITY_LIST) {
      for (const l of LANGUAGES) {
        const lines = p.sampleLines[l]
        expect(lines.length).toBeGreaterThanOrEqual(6)
        expect(new Set(lines).size).toBe(lines.length)
        for (const line of lines) {
          expect(line.length).toBeGreaterThan(8)
          expect(line.length).toBeLessThanOrEqual(220)
          // no stray braces once the three known tokens are removed
          expect(line.replace(TOKEN, '')).not.toMatch(/[{}]/)
        }
        // offline replies must work with no verified fact, and the prompt needs >=3 token-free examples
        expect(lines.filter((x) => !x.includes('{fact}')).length).toBeGreaterThanOrEqual(5)
        expect(lines.filter((x) => !HAS_TOKEN.test(x)).length).toBeGreaterThanOrEqual(3)
        expect(lines.some((x) => x.includes('{fact}'))).toBe(true)
      }
    }
  })

  it('uses the right script per language (Devanagari for hi, Roman for en/hinglish)', () => {
    for (const p of PERSONALITY_LIST) {
      const hi = [...p.catchphrases.hi, ...p.sampleLines.hi, p.cursed.catchphrase.hi]
      for (const s of hi) {
        expect(s).toMatch(DEVANAGARI)
        expect(s.replace(TOKEN, '')).not.toMatch(/[A-Za-z]/)
      }
      const roman = [
        ...p.catchphrases.en, ...p.sampleLines.en, p.cursed.catchphrase.en,
        ...p.catchphrases.hinglish, ...p.sampleLines.hinglish, p.cursed.catchphrase.hinglish,
      ]
      for (const s of roman) expect(s).not.toMatch(DEVANAGARI)
    }
  })

  it('renders tokens and never leaks {fact} without a fact', () => {
    const vars = { name: 'Ketch', product: 'ketchup bottle', fact: 'Holds 500 ml.' }
    expect(renderLine('Hi {name}, a {product}. {fact}.', vars)).toBe('Hi Ketch, a ketchup bottle. Holds 500 ml.')
    fc.assert(
      fc.property(presetArb, langArb, fc.integer({ min: -1000, max: 1000 }), (p, l, seed) => {
        const noFact = pickSampleLine(p, l, { name: 'N', product: 'P' }, seed)
        expect(noFact).not.toMatch(/\{(?:name|product|fact)\}/)
        const withFact = pickSampleLine(p, l, { name: 'N', product: 'P', fact: 'It is red.' }, seed)
        expect(withFact).not.toMatch(/\{(?:name|product|fact)\}/)
        // deterministic
        expect(pickSampleLine(p, l, { name: 'N', product: 'P' }, seed)).toBe(noFact)
      }),
    )
  })
})

describe('claim guard (no medical / nutritional / health / safety / performance / price / competitor claims)', () => {
  it('no persona-authored string contains a claim term', () => {
    for (const p of PERSONALITY_LIST) {
      for (const s of allText(p)) expect(findClaimTerms(s), `${p.id}: "${s}"`).toEqual([])
    }
  })

  it('the scanner itself catches claims in all three scripts and passes innocent text', () => {
    const bad = [
      'This is completely safe for everyone.',
      'It cures headaches.',
      'Clinically proven results.',
      '100% organic and vegan',
      'The cheapest in town',
      'Better than Brand X',
      'We guarantee it',
      "It's the #1 seller",
      'Packed with protein',
      'यह पूरी तरह सुरक्षित है',
      'इसकी कीमत बहुत कम है',
      'Yeh bohot sasta hai',
      'Iski sehat wali value hai',
    ]
    for (const s of bad) expect(findClaimTerms(s).length, s).toBeGreaterThan(0)
    const good = ['Darling, this is a tragedy in three acts.', 'I am a ketchup bottle.', 'Secure the premises', 'मैं एक मग हूँ।', 'Arre yaar, kya baat hai']
    for (const s of good) expect(findClaimTerms(s), s).toEqual([])
    expect(CLAIM_TERMS_EN.length).toBeGreaterThan(20)
    expect(CLAIM_TERMS_DEVANAGARI.length).toBeGreaterThan(10)
  })
})

describe('voice', () => {
  it('voice multipliers are sane and inside the VoiceConfig schema range', () => {
    for (const p of PERSONALITY_LIST) {
      expect(p.voice.rate).toBeGreaterThanOrEqual(0.7)
      expect(p.voice.rate).toBeLessThanOrEqual(1.3)
      expect(p.voice.pitch).toBeGreaterThanOrEqual(0.7)
      expect(p.voice.pitch).toBeLessThanOrEqual(1.3)
      expect(['female', 'male', 'any']).toContain(p.voice.webSpeech.preferGender)
    }
  })

  it('uses only real kokoro-js voices and gives each persona its own', () => {
    expect(KOKORO_JS_VOICES).toHaveLength(28)
    for (const p of PERSONALITY_LIST) {
      expect(KOKORO_JS_VOICES as readonly string[]).toContain(p.voice.kokoroVoice)
      expect(KOKORO_HINDI_UPSTREAM_VOICES as readonly string[]).toContain(p.voice.kokoroVoiceHi)
    }
    expect(new Set(PERSONALITY_LIST.map((p) => p.voice.kokoroVoice)).size).toBe(12)
  })

  it('voice gender is consistent between the Kokoro id and the Web Speech preference', () => {
    for (const p of PERSONALITY_LIST) {
      const g = p.voice.webSpeech.preferGender
      if (g === 'any') continue
      expect(p.voice.kokoroVoice[1]).toBe(g === 'female' ? 'f' : 'm')
      expect(p.voice.kokoroVoiceHi[1]).toBe(g === 'female' ? 'f' : 'm')
    }
  })

  it('Hindi is not routed to kokoro-js while it cannot synthesise it', () => {
    expect(KOKORO_JS_SUPPORTS_HINDI).toBe(false)
    for (const p of PERSONALITY_LIST) {
      expect(resolveKokoroVoice(p, 'hi')).toBeNull()
      expect(resolveKokoroVoice(p, 'en')).toBe(p.voice.kokoroVoice)
      expect(resolveKokoroVoice(p, 'hinglish')).toBe(p.voice.kokoroVoice)
    }
  })
})

describe('applySliders / buildVoiceConfig', () => {
  it('is lossless at the preset defaults ("restore preset")', () => {
    for (const p of PERSONALITY_LIST) {
      const fx = applySliders(p, p.sliders)
      expect(fx.rate).toBeCloseTo(p.voice.rate, 10)
      expect(fx.pitch).toBeCloseTo(p.voice.pitch, 10)
      expect(fx.blinkScale).toBeCloseTo(1, 10)
      expect(fx.energyScale).toBeCloseTo(1, 10)
    }
  })

  it('property: any sliders keep rate/pitch in schema range and scales in documented range', () => {
    fc.assert(
      fc.property(presetArb, sliderArb, (p, s) => {
        const fx = applySliders(p, s)
        expect(fx.rate).toBeGreaterThanOrEqual(0.5)
        expect(fx.rate).toBeLessThanOrEqual(2)
        expect(fx.pitch).toBeGreaterThanOrEqual(0.5)
        expect(fx.pitch).toBeLessThanOrEqual(2)
        expect(fx.blinkScale).toBeGreaterThanOrEqual(0.5)
        expect(fx.blinkScale).toBeLessThanOrEqual(2)
        expect(fx.energyScale).toBeGreaterThanOrEqual(0.4)
        expect(fx.energyScale).toBeLessThanOrEqual(2)
        for (const v of Object.values(fx)) expect(Number.isFinite(v)).toBe(true)
      }),
      { numRuns: 300 },
    )
  })

  it('property: every preset x language x engine yields a VoiceConfig that validates', () => {
    fc.assert(
      fc.property(presetArb, sliderArb, langArb, fc.constantFrom(...(['kokoro', 'webspeech', 'silent'] as const)), (p, s, l, engine) => {
        const cfg = buildVoiceConfig(p, s, l, engine)
        expect(VoiceConfig.safeParse(cfg).success).toBe(true)
        if (engine === 'kokoro' && l !== 'hi') {
          expect(cfg.engine).toBe('kokoro')
          expect(cfg.engineVoice).toBe(p.voice.kokoroVoice)
        }
        if (engine === 'kokoro' && l === 'hi') {
          expect(cfg.engine).toBe('webspeech')
          expect(cfg.engineVoice).toBeUndefined()
        }
        expect(cfg.language).toBe(l)
      }),
      { numRuns: 300 },
    )
  })

  it('property: monotonic — more energy never slows speech; more spookiness never raises pitch', () => {
    fc.assert(
      fc.property(presetArb, sliderArb, fc.double({ min: 0, max: 100, noNaN: true }), fc.double({ min: 0, max: 100, noNaN: true }), (p, s, a, b) => {
        const [lo, hi] = a <= b ? [a, b] : [b, a]
        expect(applySliders(p, { ...s, energy: hi }).rate).toBeGreaterThanOrEqual(applySliders(p, { ...s, energy: lo }).rate)
        expect(applySliders(p, { ...s, spookiness: hi }).pitch).toBeLessThanOrEqual(applySliders(p, { ...s, spookiness: lo }).pitch)
        expect(applySliders(p, { ...s, energy: hi }).energyScale).toBeGreaterThanOrEqual(applySliders(p, { ...s, energy: lo }).energyScale)
      }),
    )
  })

  it('is robust to out-of-range and non-finite sliders', () => {
    const p = PERSONALITIES['hype-monster']
    const fx = applySliders(p, { drama: Number.NaN, sass: -50, energy: 1e9, spookiness: Number.POSITIVE_INFINITY })
    for (const v of Object.values(fx)) expect(Number.isFinite(v)).toBe(true)
    expect(VoiceConfig.safeParse(buildVoiceConfig(p, { drama: Number.NaN, sass: -50, energy: 1e9, spookiness: Infinity }, 'en')).success).toBe(true)
  })
})

describe('animation parameters', () => {
  it('are within documented ranges with valid eye/mouth styles', () => {
    for (const p of PERSONALITY_LIST) {
      const a = p.animation
      expect(a.blinkIntervalMs[0]).toBeGreaterThanOrEqual(500)
      expect(a.blinkIntervalMs[0]).toBeLessThan(a.blinkIntervalMs[1])
      expect(a.blinkIntervalMs[1]).toBeLessThanOrEqual(12000)
      expect(a.breathRateHz).toBeGreaterThan(0.05)
      expect(a.breathRateHz).toBeLessThanOrEqual(1.2)
      expect(a.breathAmp).toBeGreaterThanOrEqual(0.005)
      expect(a.breathAmp).toBeLessThanOrEqual(0.04)
      expect(a.idleSway).toBeGreaterThanOrEqual(0)
      expect(a.idleSway).toBeLessThanOrEqual(1)
      expect(a.squashResponse).toBeGreaterThanOrEqual(0.2)
      expect(a.squashResponse).toBeLessThanOrEqual(1.6)
      expect(a.gazeSpeed).toBeGreaterThan(0)
      expect(a.gazeSpeed).toBeLessThanOrEqual(1)
      expect(EYE_STYLES as readonly string[]).toContain(a.eyeStyle)
      expect(MOUTH_STYLES as readonly string[]).toContain(a.mouthStyle)
      expect(EYE_STYLES as readonly string[]).toContain(p.cursed.eyeStyle)
      expect(MOUTH_STYLES as readonly string[]).toContain(p.cursed.mouthStyle)
      const v = p.cursed.voiceShift
      expect(v.pitchMul).toBeGreaterThan(0.5)
      expect(v.pitchMul).toBeLessThanOrEqual(1.1)
      expect(v.rateMul).toBeGreaterThan(0.5)
      expect(v.rateMul).toBeLessThanOrEqual(1.2)
      expect(v.reverb).toBeGreaterThanOrEqual(0)
      expect(v.reverb).toBeLessThanOrEqual(1)
    }
  })

  it('eye+mouth combinations are unique so faces read differently', () => {
    const keys = PERSONALITY_LIST.map((p) => `${p.animation.eyeStyle}/${p.animation.mouthStyle}`)
    expect(new Set(keys).size).toBe(12)
  })

  it('motion follows energy: slow personas blink less often and move less than hyped ones', () => {
    const slow = PERSONALITIES['sleepy-grandpa'].animation
    const fast = PERSONALITIES['hype-monster'].animation
    expect(slow.blinkIntervalMs[0]).toBeGreaterThan(fast.blinkIntervalMs[1])
    expect(slow.squashResponse).toBeLessThan(fast.squashResponse)
    expect(slow.gazeSpeed).toBeLessThan(fast.gazeSpeed)
  })
})

describe('defaultPersonalityForCategory', () => {
  const table: Array<[string, PersonalityId]> = [
    ['ketchup bottle', 'dramatic-diva'],
    ['coffee mug', 'sleepy-grandpa'],
    ['energy drink', 'hype-monster'],
    ['sneaker', 'gym-bro'],
    ['perfume', 'royal-snob'],
    ['pressure cooker', 'bollywood-hero'],
    ['old phone', 'conspiracy-uncle'],
    ['plant pot', 'cosmic-oracle'],
    ['snack packet', 'savage-critic'],
    ['lamp', 'shy-ghost'],
  ]

  it('honours the CLAUDE.md §3.2 defaults table', () => {
    for (const [cat, id] of table) expect(defaultPersonalityForCategory(cat), cat).toBe(id)
  })

  it('handles case, punctuation, plurals and extra words', () => {
    expect(defaultPersonalityForCategory('  Ketchup Bottle!! ')).toBe('dramatic-diva')
    expect(defaultPersonalityForCategory('Sneakers')).toBe('gym-bro')
    expect(defaultPersonalityForCategory('red plastic squeeze bottle of ketchup')).toBe('dramatic-diva')
    expect(defaultPersonalityForCategory('Vintage telephones')).toBe('conspiracy-uncle')
    expect(defaultPersonalityForCategory('chips')).toBe('savage-critic')
    expect(defaultPersonalityForCategory('desk lamp')).toBe('shy-ghost')
  })

  it('understands synonyms', () => {
    const syn: Array<[string, PersonalityId]> = [
      ['tomato sauce', 'dramatic-diva'],
      ['teacup', 'sleepy-grandpa'],
      ['soda can', 'hype-monster'],
      ['running shoes', 'gym-bro'],
      ['perfume bottle', 'royal-snob'],
      ['cologne', 'royal-snob'],
      ['cooker', 'bollywood-hero'],
      ['mobile phone', 'conspiracy-uncle'],
      ['flower pot', 'cosmic-oracle'],
      ['succulent', 'cosmic-oracle'],
      ['biscuit', 'savage-critic'],
      ['lantern', 'shy-ghost'],
      ['stapler', 'nervous-intern'],
      ['compass', 'grumpy-pirate'],
    ]
    for (const [cat, id] of syn) expect(defaultPersonalityForCategory(cat), cat).toBe(id)
  })

  it('longest phrase wins over shorter keywords', () => {
    expect(defaultPersonalityForCategory('plant pot')).toBe('cosmic-oracle')
    expect(defaultPersonalityForCategory('water bottle')).toBe('gym-bro') // beats pirate "bottle"
    expect(defaultPersonalityForCategory('smart watch')).toBe('conspiracy-uncle') // beats snob "watch"
    expect(defaultPersonalityForCategory('tea bag')).toBe('sleepy-grandpa') // beats intern "bag"
    expect(defaultPersonalityForCategory('pen drive')).toBe('conspiracy-uncle') // beats intern "pen"
  })

  it('falls back deterministically: empty -> intern, unknown -> stable hash over the deck', () => {
    expect(defaultPersonalityForCategory('')).toBe(EMPTY_CATEGORY_PERSONALITY)
    expect(defaultPersonalityForCategory('   ')).toBe(EMPTY_CATEGORY_PERSONALITY)
    expect(defaultPersonalityForCategory('!!!')).toBe(EMPTY_CATEGORY_PERSONALITY)
    const a = defaultPersonalityForCategory('quantum widget')
    expect(defaultPersonalityForCategory('quantum widget')).toBe(a)
    expect(defaultPersonalityForCategory('  Quantum   Widget ')).toBe(a)
    expect(PERSONALITY_IDS).toContain(a)
  })

  it('property: always returns a valid id, never throws', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 120 }), (s) => {
        expect(PERSONALITY_IDS as readonly string[]).toContain(defaultPersonalityForCategory(s))
      }),
      { numRuns: 300 },
    )
    fc.assert(
      fc.property(fc.string({ unit: 'binary', maxLength: 60 }), (s) => {
        expect(PERSONALITY_IDS as readonly string[]).toContain(defaultPersonalityForCategory(s))
      }),
    )
  })

  it('keywords are lowercase, non-empty and belong to exactly one personality', () => {
    const owner = new Map<string, PersonalityId>()
    for (const p of PERSONALITY_LIST) {
      expect(p.defaultForCategories.length).toBeGreaterThanOrEqual(5)
      for (const raw of p.defaultForCategories) {
        expect(raw).toBe(raw.toLowerCase())
        const kw = normalizeCategory(raw)
        expect(kw.length).toBeGreaterThan(0)
        expect(owner.get(kw), `keyword "${raw}" claimed by ${owner.get(kw)} and ${p.id}`).toBeUndefined()
        owner.set(kw, p.id)
      }
    }
  })

  it('every keyword maps back to its own personality', () => {
    for (const p of PERSONALITY_LIST) {
      for (const kw of p.defaultForCategories) expect(defaultPersonalityForCategory(kw), `${kw} -> ${p.id}`).toBe(p.id)
    }
  })
})

describe('Cursed variants (F12)', () => {
  it('unlocks exactly at ten created creatures', () => {
    expect(CURSED_UNLOCK_COUNT).toBe(10)
    expect(isCursedUnlocked(0)).toBe(false)
    expect(isCursedUnlocked(9)).toBe(false)
    expect(isCursedUnlocked(9.99)).toBe(false)
    expect(isCursedUnlocked(10)).toBe(true)
    expect(isCursedUnlocked(11)).toBe(true)
    expect(isCursedUnlocked(Number.NaN)).toBe(false)
    expect(isCursedUnlocked(-3)).toBe(false)
    expect(isCursedUnlocked(Number.POSITIVE_INFINITY)).toBe(false) // not a real count
  })

  it('property: monotonic and matches the threshold; progress is clamped', () => {
    fc.assert(
      fc.property(fc.integer({ min: -5, max: 500 }), fc.integer({ min: 0, max: 50 }), (n, extra) => {
        expect(isCursedUnlocked(n)).toBe(n >= 10)
        if (isCursedUnlocked(n)) expect(isCursedUnlocked(n + extra)).toBe(true)
        const pr = cursedUnlockProgress(n)
        expect(pr.have).toBeGreaterThanOrEqual(0)
        expect(pr.have).toBeLessThanOrEqual(10)
        expect(pr.need).toBe(10)
        expect(pr.unlocked).toBe(isCursedUnlocked(n))
      }),
    )
    expect(cursedUnlockProgress(Number.NaN)).toEqual({ have: 0, need: 10, unlocked: false })
  })

  it('every card has complete Cursed data (look, glow, voice mods, dialogue style)', () => {
    for (const p of PERSONALITY_LIST) {
      const c = p.cursed
      expect(c.eyeGlow.color).toMatch(HEX)
      expect(c.eyeGlow.intensity).toBeGreaterThan(0)
      expect(c.eyeGlow.intensity).toBeLessThanOrEqual(1)
      expect(c.eyeGlow.pulseHz).toBeGreaterThan(0)
      expect(c.eyeGlow.pulseHz).toBeLessThanOrEqual(3)
      expect(c.appearance.accent).toMatch(HEX)
      for (const a of c.appearance.addAccessories) expect(ACCESSORY_IDS as readonly string[]).toContain(a)
      expect(c.appearance.addAccessories.length).toBeLessThanOrEqual(2)
      expect(c.dialogueStyle.length).toBeGreaterThan(20)
      expect(c.dialogueStyle.length).toBeLessThanOrEqual(120)
      expect(c.behavior.length).toBeGreaterThan(30)
    }
    expect(new Set(PERSONALITY_LIST.map((p) => p.cursed.dialogueStyle)).size).toBe(12)
  })

  it('applyCursedAppearance / applyCursedVoice are deterministic and schema-valid', () => {
    fc.assert(
      fc.property(
        presetArb,
        fc.record({
          eyeStyle: fc.constantFrom(...EYE_STYLES),
          mouthStyle: fc.constantFrom(...MOUTH_STYLES),
          accessories: fc.uniqueArray(fc.constantFrom(...ACCESSORY_IDS), { maxLength: 4 }),
          accent: fc.constantFrom('#B6FF3B', '#8B5CF6', '#FF7A1A'),
        }),
        sliderArb,
        langArb,
        (p, ap, s, l) => {
          const a1 = applyCursedAppearance(p, ap)
          expect(CreatureAppearance.safeParse(a1).success).toBe(true)
          expect(applyCursedAppearance(p, ap)).toEqual(a1)
          expect(a1.eyeStyle).toBe(p.cursed.eyeStyle)
          expect(a1.accent).toBe(p.cursed.appearance.accent)
          for (const x of ap.accessories) expect(a1.accessories).toContain(x) // user's accessories survive
          const v = applyCursedVoice(p, buildVoiceConfig(p, s, l, 'webspeech'))
          expect(VoiceConfig.safeParse(v.voiceConfig).success).toBe(true)
          expect(v.reverb).toBe(p.cursed.voiceShift.reverb)
          expect(v.voiceConfig.language).toBe(l)
        },
      ),
    )
  })
})

describe('Exorcism pleas (F43)', () => {
  it('every card has an original in-character plea in en / hi / hinglish', () => {
    for (const p of PERSONALITY_LIST) {
      for (const l of LANGUAGES) {
        const t = p.exorcismPlea[l]
        expect(t.length, `${p.id}/${l}`).toBeGreaterThan(30)
        expect(t.length).toBeLessThanOrEqual(200)
        expect(t).not.toMatch(/[{}]/)
      }
      expect(p.exorcismPlea.hi).toMatch(DEVANAGARI)
      expect(p.exorcismPlea.hi).not.toMatch(/[A-Za-z]/)
      expect(p.exorcismPlea.en).not.toMatch(DEVANAGARI)
      expect(p.exorcismPlea.hinglish).not.toMatch(DEVANAGARI)
    }
    expect(new Set(PERSONALITY_LIST.map((p) => p.exorcismPlea.en)).size).toBe(12)
  })
})

describe('HoloCard view', () => {
  it('exposes every field a HoloCard shows, in each language, normal and cursed', () => {
    for (const p of PERSONALITY_LIST) {
      for (const l of LANGUAGES) {
        for (const cursed of [false, true]) {
          const v = getCardView(p.id, l, cursed)
          expect(v.id).toBe(p.id)
          expect(v.name).toBe(cursed ? p.cursed.name : p.name)
          expect(v.tagline.length).toBeGreaterThan(5)
          expect(v.description).toBe(p.description)
          expect(['common', 'rare', 'mythic']).toContain(v.rarity)
          expect(v.stats.map((s) => s.key)).toEqual(['drama', 'sass', 'energy', 'spookiness'])
          for (const s of v.stats) {
            expect(s.label.length).toBeGreaterThan(2)
            expect(s.value).toBe(p.stats[s.key])
          }
          expect(EYE_STYLES as readonly string[]).toContain(v.eyeStyle)
          expect(MOUTH_STYLES as readonly string[]).toContain(v.mouthStyle)
          expect(v.catchphrase).toBe(cursed ? p.cursed.catchphrase[l] : p.catchphrases[l][0])
          expect(v.voiceSummary).toMatch(/^(Slow|Steady|Fast) · (Deep|Mid|Bright) · (Female|Male|Neutral)$/)
          expect(v.voiceDirection).toBe(p.voice.direction)
          expect(v.palette).toHaveLength(3)
          expect(v.cursed).toBe(cursed)
          expect(v.eyeGlow !== undefined).toBe(cursed)
        }
      }
    }
    expect(getCardView('gym-bro').cursed).toBe(false) // defaults: en, not cursed
    expect(getCardView('gym-bro', 'en', true).rarity).toBe('mythic')
  })

  it('voice summary reflects pace/pitch/gender (and the Cursed shift)', () => {
    expect(describeVoice(PERSONALITIES['sleepy-grandpa'])).toBe('Slow · Deep · Male')
    expect(describeVoice(PERSONALITIES['hype-monster'])).toBe('Fast · Bright · Male')
    expect(describeVoice(PERSONALITIES['cosmic-oracle'])).toBe('Slow · Mid · Neutral')
    expect(getCardView('shy-ghost', 'en', true).voiceSummary).not.toBe(getCardView('shy-ghost', 'en', false).voiceSummary)
  })
})

describe('Cursed animation (F12: appearance, eyes, voice, animation, colour, dialogue)', () => {
  it('every card shifts its idle animation in range, distinctly, and Cursed motion differs from normal', () => {
    const seen = new Set<string>()
    for (const p of PERSONALITY_LIST) {
      const k = p.cursed.animationShift
      for (const m of [k.blinkIntervalMul, k.breathRateMul, k.idleSwayMul, k.squashResponseMul, k.gazeSpeedMul]) {
        expect(m, p.id).toBeGreaterThanOrEqual(0.5)
        expect(m, p.id).toBeLessThanOrEqual(2)
      }
      expect(k.jitterAdd).toBeGreaterThanOrEqual(0)
      expect(k.jitterAdd).toBeLessThanOrEqual(0.5)
      expect(k.glitchHz).toBeGreaterThan(0)
      expect(k.glitchHz).toBeLessThanOrEqual(3)
      seen.add(JSON.stringify(k))
      expect(applyCursedAnimation(p)).not.toEqual(p.animation)
    }
    expect(seen.size).toBe(12)
  })

  it('property: applyCursedAnimation is deterministic, finite, ordered, within the rig ranges and uses the Cursed face', () => {
    fc.assert(
      fc.property(presetArb, presetArb, (p, other) => {
        for (const base of [p.animation, other.animation]) {
          const a = applyCursedAnimation(p, base)
          expect(applyCursedAnimation(p, base)).toEqual(a)
          expect(a.blinkIntervalMs[0]).toBeGreaterThanOrEqual(400)
          expect(a.blinkIntervalMs[0]).toBeLessThan(a.blinkIntervalMs[1])
          expect(a.blinkIntervalMs[1]).toBeLessThanOrEqual(30000)
          expect(a.breathRateHz).toBeGreaterThanOrEqual(0.05)
          expect(a.breathRateHz).toBeLessThanOrEqual(1.5)
          expect(a.breathAmp).toBe(base.breathAmp)
          for (const v of [a.idleSway, a.gazeSpeed]) expect(v >= 0 && v <= 1).toBe(true)
          expect(a.squashResponse >= 0 && a.squashResponse <= 2).toBe(true)
          expect(a.eyeStyle).toBe(p.cursed.eyeStyle)
          expect(a.mouthStyle).toBe(p.cursed.mouthStyle)
        }
      }),
    )
  })

  it('cursedLockedReason reads like the "3 / 10" progress and never over-counts', () => {
    expect(cursedLockedReason(3)).toBe('Unlocks after 10 creatures (3 / 10)')
    expect(cursedLockedReason(0)).toBe('Unlocks after 10 creatures (0 / 10)')
    expect(cursedLockedReason(Number.NaN)).toBe('Unlocks after 10 creatures (0 / 10)')
    expect(cursedLockedReason(40)).toBe('Unlocks after 10 creatures (10 / 10)')
  })
})

describe('HoloCard view: HoloCard props, back-of-card text, a11y label', () => {
  it('maps straight onto <HoloCard>: number, holoRarity, accent, foil, ariaLabel', () => {
    PERSONALITY_LIST.forEach((p, i) => {
      for (const cursed of [false, true]) {
        const v = getCardView(p.id, 'en', cursed)
        expect(v.number).toBe(i + 1)
        expect(v.holoRarity).toBe(cursed ? 'cursed' : p.rarity)
        expect(v.accent).toBe(v.palette[0])
        expect(v.accent).toMatch(HEX)
        expect(v.foil).toBe(cursed ? 'blood' : p.card.foil)
        expect(v.ariaLabel).toContain(v.name)
        expect(v.ariaLabel).toContain(v.tagline)
        for (const s of v.stats) expect(v.ariaLabel).toContain(`${s.label} ${s.value}`)
        expect(v.writingStyle).toBe(cursed ? p.cursed.dialogueStyle : p.writingStyle)
        expect(v.idleSummary).toMatch(/^(Slow|Steady|Quick) breath · (Still|Gentle sway|Big sway) · (Stiff|Elastic|Springy)$/)
        // Cursed face on a Cursed view; normal face otherwise
        expect(v.eyeStyle).toBe(cursed ? p.cursed.eyeStyle : p.animation.eyeStyle)
        expect(v.mouthStyle).toBe(cursed ? p.cursed.mouthStyle : p.animation.mouthStyle)
      }
    })
  })

  it('idle summary words follow the numbers', () => {
    expect(describeIdle(PERSONALITIES['cosmic-oracle'])).toBe('Slow breath · Gentle sway · Stiff')
    expect(describeIdle(PERSONALITIES['hype-monster'])).toBe('Quick breath · Big sway · Springy')
    expect(describeIdle(PERSONALITIES['sleepy-grandpa'])).toBe('Slow breath · Still · Stiff')
  })
})
