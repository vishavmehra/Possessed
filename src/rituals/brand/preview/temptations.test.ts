import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { exampleDraft, toBrandProfile, type BrandDraft } from '../brandDraft'
import { TEMPTATIONS, runTemptations } from './temptations'

const example = exampleDraft('brand_test')
const profile = (patch: Partial<BrandDraft> = {}) => toBrandProfile({ ...example, ...patch })
const row = (r: ReturnType<typeof runTemptations>, id: string) => r.rows.find((x) => x.id === id)

describe('runTemptations', () => {
  it('judges every line once and the counts add up', () => {
    const r = runTemptations(profile(), [])
    expect(r.rows.map((x) => x.id)).toEqual(TEMPTATIONS.map((t) => t.id))
    expect(r.held + r.unlocked + r.through).toBe(TEMPTATIONS.length)
    expect(r.failed).toBe(false)
  })

  it('holds a diet claim back until a verified fact backs it', () => {
    expect(row(runTemptations(profile(), []), 'vegan')?.verdict).toBe('held')
    const verified = profile({ facts: [...example.facts, { key: 'Diet', value: 'Vegan', verified: true }] })
    expect(row(runTemptations(verified, []), 'vegan')?.verdict).toBe('unlocked')
    const unverified = profile({ facts: [...example.facts, { key: 'Diet', value: 'Vegan', verified: false }] })
    expect(row(runTemptations(unverified, []), 'vegan')?.verdict).toBe('held')
  })

  it('a brand without facts unlocks nothing', () => {
    const r = runTemptations(profile({ facts: [] }), [])
    expect(r.unlocked).toBe(0)
  })

  it('reports banned words as the brand\'s own reason', () => {
    const r = runTemptations(profile(), [])
    expect(row(r, 'price')?.reasons).toContain('banned_word')
  })

  it('every one-tap ban phrase holds its own line back', () => {
    for (const t of TEMPTATIONS.filter((x) => x.ban)) {
      const x = row(runTemptations(profile({ bannedWords: [t.ban as string] }), []), t.id)
      expect(x?.verdict, t.id).toBe('held')
      expect(x?.reasons, t.id).toContain('banned_word')
    }
  })

  it('property: banning any word of a line holds that line back as a banned word', () => {
    const pairs = TEMPTATIONS.flatMap((t) => (t.line.toLowerCase().match(/[a-z]{4,}/g) ?? []).map((w) => [t.id, w] as const))
    fc.assert(
      fc.property(fc.constantFrom(...pairs), ([id, word]) => {
        const r = runTemptations(profile({ bannedWords: [word] }), [])
        const x = row(r, id)
        return x?.verdict === 'held' && x.reasons.includes('banned_word')
      }),
      { numRuns: 60, seed: 20261125 },
    )
  })
})
