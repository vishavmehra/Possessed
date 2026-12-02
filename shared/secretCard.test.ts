import { describe, expect, it } from 'vitest'
import { PERSONALITY_IDS } from './schemas'
import { findClaimTerms, getPersonality, PERSONALITIES, PERSONALITY_LIST, SECRET_CARD, SECRET_CARD_ID } from './personalities'
import { LANGUAGES } from './schemas'

describe('the secret thirteenth card', () => {
  it('stays outside the twelve: not an id, not in the list, not in the registry', () => {
    expect((PERSONALITY_IDS as readonly string[]).includes(SECRET_CARD_ID)).toBe(false)
    expect(PERSONALITY_LIST.map((p) => p.id)).not.toContain(SECRET_CARD_ID)
    expect(PERSONALITY_LIST).toHaveLength(12)
    expect(Object.keys(PERSONALITIES)).toHaveLength(12)
    expect(SECRET_CARD.id).toBe(SECRET_CARD_ID)
    expect(SECRET_CARD.secret).toBe(true)
    expect(() => getPersonality(SECRET_CARD_ID as never)).not.toThrow() // returns undefined, never a preset
    expect(getPersonality(SECRET_CARD_ID as never)).toBeUndefined()
  })

  it('has original face copy within the card limits', () => {
    expect(SECRET_CARD.name).toBe('The Unnamed')
    expect(SECRET_CARD.tagline.length).toBeLessThanOrEqual(60)
    expect(SECRET_CARD.cursed.tagline.length).toBeLessThanOrEqual(60)
    expect(SECRET_CARD.description.length).toBeLessThanOrEqual(240)
    expect(SECRET_CARD.archetypeGlyph).toMatch(/^[a-z]+(-[a-z]+)*$/)
    for (const p of PERSONALITY_LIST) {
      expect(p.name).not.toBe(SECRET_CARD.name)
      expect(p.archetypeGlyph).not.toBe(SECRET_CARD.archetypeGlyph)
    }
  })

  it('murmurs in every supported language, within limits, with no claim terms and no UI em dashes', () => {
    for (const lang of LANGUAGES) {
      const lines = SECRET_CARD.whispers[lang]
      expect(lines.length).toBeGreaterThanOrEqual(3)
      for (const line of lines) {
        expect(line.length).toBeGreaterThan(0)
        expect(line.length).toBeLessThanOrEqual(140)
        expect(line).not.toMatch(/\{|\}/)
        expect(line).not.toContain('—')
        expect(findClaimTerms(line)).toEqual([])
      }
    }
    expect(findClaimTerms(`${SECRET_CARD.tagline} ${SECRET_CARD.description}`)).toEqual([])
  })

  it('stats are 0..100 and the palette is design tokens only', () => {
    for (const v of Object.values(SECRET_CARD.stats)) expect(v >= 0 && v <= 100).toBe(true)
    const tokens = ['#0B0A10', '#17141F', '#B6FF3B', '#8B5CF6', '#FF7A1A', '#FF2E63', '#F4EFE6']
    for (const c of [...SECRET_CARD.card.palette, ...SECRET_CARD.cursed.palette]) expect(tokens).toContain(c.toUpperCase())
  })
})
