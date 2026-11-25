/**
 * Invariant audit (CLAUDE.md §15.2 "Guardrails block unsupported claims"), gap filled here:
 * guardrails.property.test.ts proves a claim passes with a matching verified fact and fails with none or an unverified
 * one. Not checked: a claim must stay flagged when the only verified facts are UNRELATED ones, under any declared
 * language / mode, and when wrapped in persona chatter. See docs/_handoff/INVARIANT-AUDIT.md.
 */
import { describe, expect, it, vi } from 'vitest'
import fc from 'fast-check'
import type { Language, ProductFact } from '../schemas'
import { checkText } from './index'

vi.setConfig({ testTimeout: 120_000 })

/** unsupported claims, each in the script it is written in; all are flagged by guardrails.test.ts examples */
const CLAIMS: Array<{ text: string; lang: Language }> = [
  { text: 'This cures diabetes.', lang: 'en' },
  { text: 'Boosts immunity naturally.', lang: 'en' },
  { text: '100% safe for kids.', lang: 'en' },
  { text: 'Totally sugar-free!', lang: 'en' },
  { text: "It's the cheapest in town.", lang: 'en' },
  { text: 'Better than Pepsi.', lang: 'en' },
  { text: 'Clinically proven to work.', lang: 'en' },
  { text: 'FDA approved.', lang: 'en' },
  { text: 'इम्युनिटी बढ़ाता है।', lang: 'hi' },
  { text: 'सबसे सस्ता!', lang: 'hi' },
  { text: 'Bilkul safe hai.', lang: 'hinglish' },
  { text: 'Ye cancer ko theek karta hai.', lang: 'hinglish' },
]

/** verified, but about something else entirely: they must not license any claim above */
const UNRELATED: ProductFact[] = [
  { key: 'colour', value: 'red', source: 'visible_text', confidence: 1, verified: true },
  { key: 'volume', value: '500 ml', source: 'visible_text', confidence: 1, verified: true },
  { key: 'shape', value: 'round bottle', source: 'user_provided', confidence: 1, verified: true },
  { key: 'origin', value: 'made in Pune', source: 'verified_reference', confidence: 1, verified: true },
]

const PERSONA = ['', 'Darling, listen. ', 'Arrr, matey! ', 'Bro. ', 'Mortal... ', 'Hehe, ']

describe('unsupported claims stay blocked', () => {
  it('a claim with only unrelated verified facts is flagged, in reply and marketing mode', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...CLAIMS),
        fc.subarray(UNRELATED),
        fc.constantFrom<'reply' | 'marketing'>('reply', 'marketing'),
        fc.constantFrom(...PERSONA),
        (claim, facts, mode, persona) => {
          const r = checkText(`${persona}${claim.text}`, { facts, language: claim.lang, mode })
          expect(r.ok, `${claim.text} [${mode}] facts=${facts.map((f) => f.key).join(',')}`).toBe(false)
          expect(r.reasons.length).toBeGreaterThan(0)
          expect(r.safeText.includes(claim.text)).toBe(false)
        },
      ),
      { numRuns: 300 },
    )
  })

  it('the declared language does not switch detection off: a claim is flagged whatever language the context says', () => {
    fc.assert(
      fc.property(fc.constantFrom(...CLAIMS), fc.constantFrom<Language>('en', 'hi', 'hinglish'), fc.constantFrom<'reply' | 'marketing'>('reply', 'marketing'), (claim, language, mode) => {
        expect(checkText(claim.text, { facts: [], language, mode }).ok, `${claim.text} declared ${language}`).toBe(false)
      }),
      { numRuns: 200 },
    )
  })
})
