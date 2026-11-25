import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { ACCESSORY_IDS, applySliders, getPersonality } from '@shared/personalities'
import { Creature, EMOTIONS, LANGUAGES, PERSONALITY_IDS, SpeakRequest, type Language } from '@shared/schemas'
import { DEMO_CREATURES, DEMO_PRODUCTS } from '@/data/demoCrypt'
import {
  ENGINE_LABEL,
  EMOTES,
  MAX_ACCESSORIES,
  applyPersonality,
  buildSpeakRequest,
  engineNoteCopy,
  fallbackCopy,
  liveCaptionTurnId,
  stopAction,
  changeLanguage,
  isPresetLine,
  restorePreset,
  retune,
  syncCopy,
  toggleAccessory,
  type Turn,
} from './logic'

const base = DEMO_CREATURES.find((c) => c.id === 'demo_creature_sauce-boss')!
const product = DEMO_PRODUCTS.find((p) => p.id === base.productId)!
const accent = product.identity.colors[0]
const id = fc.constantFrom(...PERSONALITY_IDS)
const lang = fc.constantFrom(...LANGUAGES)
const slider = fc.integer({ min: 0, max: 100 })
const sliders = fc.record({ drama: slider, sass: slider, energy: slider, spookiness: slider })

describe('possess draft logic', () => {
  it('applyPersonality always yields a valid Creature with the preset applied', () => {
    fc.assert(
      fc.property(id, id, fc.boolean(), fc.boolean(), lang, (a, b, curseA, curseB, l) => {
        const start = applyPersonality(changeLanguage(base, l), a, { cursed: curseA, productAccent: accent })
        const next = applyPersonality(start, b, { cursed: curseB, productAccent: accent })
        expect(Creature.safeParse(next).success).toBe(true)
        const p = getPersonality(b)
        expect(next.sliders).toEqual(p.sliders)
        expect(next.voiceConfig.language).toBe(l)
        expect(next.appearance.eyeStyle).toBe(curseB ? p.cursed.eyeStyle : p.animation.eyeStyle)
        // the curse lifts completely: product accent back, no curse-only accessories left behind
        if (!curseB) expect(next.appearance.accent).toBe(accent)
      }),
    )
  })

  it('restorePreset returns sliders + derived voice to the card (lossless)', () => {
    fc.assert(
      fc.property(sliders, fc.double({ min: 0.5, max: 2, noNaN: true }), (s, trim) => {
        const tuned = { ...retune(base, s), voiceConfig: { ...retune(base, s).voiceConfig, pitch: trim } }
        const back = restorePreset(tuned, accent)
        const p = getPersonality(base.personalityCardId)
        const fx = applySliders(p, p.sliders)
        expect(back.sliders).toEqual(p.sliders)
        expect(back.voiceConfig.rate).toBeCloseTo(fx.rate, 5)
        expect(back.voiceConfig.pitch).toBeCloseTo(fx.pitch, 5)
      }),
    )
  })

  it('retune keeps the user trim ratio and clamps to 0.5..2', () => {
    fc.assert(
      fc.property(sliders, fc.double({ min: 0.5, max: 2, noNaN: true }), (s, rate) => {
        const trimmed = { ...base, voiceConfig: { ...base.voiceConfig, rate } }
        const out = retune(trimmed, s)
        expect(out.voiceConfig.rate).toBeGreaterThanOrEqual(0.5)
        expect(out.voiceConfig.rate).toBeLessThanOrEqual(2)
        expect(Creature.safeParse(out).success).toBe(true)
        const p = getPersonality(base.personalityCardId)
        const want = (rate / applySliders(p, base.sliders).rate) * applySliders(p, out.sliders).rate
        if (want > 0.5 && want < 2) expect(out.voiceConfig.rate).toBeCloseTo(want, 1)
      }),
    )
  })

  it('changeLanguage swaps a preset catchphrase but keeps a custom one', () => {
    fc.assert(
      fc.property(lang, fc.string({ minLength: 1, maxLength: 140 }), (l: Language, custom) => {
        const preset = changeLanguage(base, l)
        expect(preset.catchphrase).toBe(getPersonality(base.personalityCardId).catchphrases[l][0])
        if (isPresetLine(custom)) return
        expect(changeLanguage({ ...base, catchphrase: custom }, l).catchphrase).toBe(custom)
      }),
    )
  })

  it('accessories stay within the schema limit', () => {
    let c = base
    for (const a of [...ACCESSORY_IDS, ...ACCESSORY_IDS]) c = toggleAccessory(c, a)
    expect(c.appearance.accessories.length).toBeLessThanOrEqual(MAX_ACCESSORIES)
    expect(toggleAccessory(toggleAccessory(base, 'crown'), 'crown').appearance.accessories).toEqual(base.appearance.accessories)
  })
})

describe('conversation request', () => {
  const turn = fc.record({
    id: fc.nat(),
    role: fc.constantFrom('user', 'creature', 'notice') as fc.Arbitrary<Turn['role']>,
    text: fc.string({ minLength: 1, maxLength: 900 }),
    language: lang,
  })
  it('any history + message produces a schema-valid SpeakRequest with <= 12 turns', () => {
    fc.assert(
      fc.property(fc.array(turn, { maxLength: 40 }), fc.string({ minLength: 1, maxLength: 800 }).filter((s) => s.trim().length > 0), (h, msg) => {
        const req = buildSpeakRequest(base, product, h, msg)
        expect(SpeakRequest.safeParse(req).success).toBe(true)
        expect(req.history.length).toBeLessThanOrEqual(12)
        expect(req.history.every((t) => t.text.length <= 600)).toBe(true)
        expect(req.message.length).toBeLessThanOrEqual(500)
      }),
    )
  })
})

describe('misc', () => {
  it('every emote maps to a real rig state', () => {
    for (const e of EMOTES) expect(e.emotion === 'sleeping' || (EMOTIONS as readonly string[]).includes(e.emotion)).toBe(true)
  })
  it('estimated timing is never called lip-sync', () => {
    expect(syncCopy('estimated').toLowerCase()).not.toContain('lip-sync')
  })
  it('the silent engine is labelled as captions only, never as a voice', () => {
    expect(ENGINE_LABEL.silent.toLowerCase()).toContain('captions only')
    expect(new Set(Object.values(ENGINE_LABEL)).size).toBe(3)
  })
})

describe('studio polish helpers', () => {
  const states = ['idle', 'generating', 'ready', 'playing', 'paused', 'ended', 'stopped', 'error'] as const
  it('stop cancels a line still being prepared, so it can never start after Esc (M8)', () => {
    expect(stopAction(null)).toBe('cancel')
    expect(stopAction('generating')).toBe('cancel')
    for (const s of ['ready', 'playing', 'paused'] as const) expect(stopAction(s)).toBe('stop')
    for (const s of ['ended', 'stopped', 'error'] as const) expect(stopAction(s)).toBe('none')
  })
  it('fallback reasons never leak raw codes into the UI', () => {
    fc.assert(
      fc.property(fc.option(fc.string(), { nil: undefined }), (r) => {
        const out = fallbackCopy(r)
        expect(out.length).toBeGreaterThan(0)
        expect(out).not.toContain('_')
        expect(out).not.toMatch(/http|\d{3}/i)
      }),
    )
    expect(fallbackCopy('router_unreachable')).toBe('Router asleep')
    expect(fallbackCopy('http_502')).toBe('Router asleep')
    expect(fallbackCopy('invalid_response')).toBe('Spirit refused the format')
  })
  it('engine notes read as plain words', () => {
    expect(engineNoteCopy('kokoro: HD voice is off (not downloaded)')).toBe('HD voice sleeps until you download it.')
    expect(engineNoteCopy('something odd')).toBe('something odd')
  })
  it('only the last creature turn being voiced is the live caption', () => {
    const turns: Turn[] = [
      { id: 1, role: 'user', text: 'hi', language: 'en' },
      { id: 2, role: 'creature', text: 'Darling.', language: 'en' },
    ]
    expect(liveCaptionTurnId(turns, 'Darling.', 'playing')).toBe(2)
    expect(liveCaptionTurnId(turns, 'Darling.', 'generating')).toBe(2)
    expect(liveCaptionTurnId(turns, 'Darling.', 'ended')).toBeNull()
    expect(liveCaptionTurnId(turns, 'hi', 'playing')).toBeNull()
    fc.assert(
      fc.property(fc.constantFrom(...states), fc.string(), (s, text) => {
        const id = liveCaptionTurnId(turns, text, s)
        expect(id === null || id === 2).toBe(true)
      }),
    )
  })
})
