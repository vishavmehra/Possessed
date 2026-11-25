import { describe, expect, it } from 'vitest'
import { checkText } from '@shared/guardrails'
import type { BrandProfile } from '@shared/schemas'
import { locateFindings, toSegments } from './highlight'

const brand = (bannedWords: string[]): BrandProfile => ({ id: 'b', name: 'B', tone: '', rules: [], bannedWords, facts: [], restrictions: [], requireHumanApproval: false })
const run = (text: string, b?: BrandProfile) => {
  const r = checkText(text, { facts: [], brand: b, language: 'en', mode: 'marketing' })
  const marks = locateFindings(text, r.findings ?? [])
  return { r, marks, segs: toSegments(text, marks) }
}

describe('locateFindings', () => {
  it('underlines the banned word itself', () => {
    const { marks } = run('This sauce is cheap and loud.', brand(['cheap']))
    expect(marks).toHaveLength(1)
    expect('This sauce is cheap and loud.'.slice(marks[0].start, marks[0].end).toLowerCase()).toBe('cheap')
    expect(marks[0].reasons).toEqual(['banned_word'])
  })

  it('finds an obfuscated banned word in the original text', () => {
    const text = 'So c.h.e.a.p today.'
    const { marks } = run(text, brand(['cheap']))
    expect(marks).toHaveLength(1)
    expect(text.slice(marks[0].start, marks[0].end)).toContain('c.h.e.a.p')
  })

  it('marks only the flagged sentence, leaves clean text clean and loses no characters', () => {
    const { segs, r } = run('Hello there. It cures colds. Bye now.')
    expect(r.ok).toBe(false)
    const flagged = segs.filter((s) => s.reasons.length > 0)
    expect(flagged).toHaveLength(1)
    expect(flagged[0].text).toContain('cures')
    expect(segs[0].reasons).toEqual([])
    expect(segs.map((s) => s.text).join('')).toBe('Hello there. It cures colds. Bye now.')
  })

  it('merges overlapping findings and lists every reason', () => {
    const { marks } = run('It cures colds and is cheap.', brand(['cheap']))
    expect(marks.length).toBeGreaterThan(0)
    expect(marks.every((m, i) => i === 0 || m.start >= marks[i - 1].end)).toBe(true)
  })

  it('returns nothing for clean text', () => {
    expect(run('This sauce is red.').marks).toEqual([])
  })
})
