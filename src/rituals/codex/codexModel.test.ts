import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import type { Creature, Product } from '@shared/schemas'
import { applyFilter, applySort, bornFromParents, buildRows, countFilters, FILTERS, parseFilter, parseSort, RECENT_MS, SORTS } from './codexModel'

const NOW = Date.parse('2026-11-25T12:00:00Z')
const iso = (msAgo: number) => new Date(NOW - msAgo).toISOString()

function creature(id: string, o: Partial<Creature> = {}): Creature {
  return {
    id,
    productId: `p_${id}`,
    name: id,
    personalityCardId: 'dramatic-diva',
    sliders: { drama: 50, sass: 50, energy: 50, spookiness: 50 },
    voiceConfig: { engine: 'silent', rate: 1, pitch: 1, language: 'en' },
    appearance: { eyeStyle: 'round', mouthStyle: 'classic', accessories: [], accent: '#B6FF3B' },
    isFusion: false,
    parentCreatureIds: [],
    cursedVariant: false,
    isDemo: false,
    createdAt: iso(1000),
    updatedAt: iso(1000),
    ...o,
  }
}
const product = (id: string, brandId?: string) => ({ id, brandId }) as unknown as Product

const arbCreature = fc.record({
  id: fc.string({ minLength: 1, maxLength: 8 }),
  isFusion: fc.boolean(),
  cursedVariant: fc.boolean(),
  ago: fc.integer({ min: 0, max: 30 * 864e5 }),
  drama: fc.integer({ min: 0, max: 100 }),
  name: fc.string({ maxLength: 6 }),
  brand: fc.boolean(),
  archived: fc.boolean(),
})

describe('codexModel', () => {
  it('archived creatures appear only under Archived; every other tab is a subset of All', () => {
    fc.assert(
      fc.property(fc.uniqueArray(arbCreature, { selector: (c) => c.id, maxLength: 25 }), (specs) => {
        const cs = specs.map((s) => creature(s.id, { isFusion: s.isFusion, cursedVariant: s.cursedVariant, createdAt: iso(s.ago), name: s.name || s.id }))
        const products = Object.fromEntries(specs.map((s) => [`p_${s.id}`, product(`p_${s.id}`, s.brand ? 'b1' : undefined)]))
        const archived = Object.fromEntries(specs.filter((s) => s.archived).map((s) => [s.id, 'x']))
        const rows = buildRows(cs, products, archived)
        const all = new Set(applyFilter(rows, 'all', NOW).map((r) => r.creature.id))
        for (const f of FILTERS) {
          const got = applyFilter(rows, f.id, NOW)
          for (const r of got) {
            if (f.id === 'archived') expect(r.archived).toBe(true)
            else expect(all.has(r.creature.id) && !r.archived).toBe(true)
          }
        }
        const counts = countFilters(rows, NOW)
        expect(counts.all + counts.archived).toBe(rows.length)
        expect(counts.original + counts.fused).toBe(counts.all)
      }),
    )
  })

  it('Recent is a 7 day window from the injected clock', () => {
    const rows = buildRows([creature('a', { createdAt: iso(RECENT_MS - 1) }), creature('b', { createdAt: iso(RECENT_MS + 1) })], {}, {})
    expect(applyFilter(rows, 'recent', NOW).map((r) => r.creature.id)).toEqual(['a'])
  })

  it('sorts are total, deterministic and independent of input order', () => {
    fc.assert(
      fc.property(fc.uniqueArray(arbCreature, { selector: (c) => c.id, maxLength: 20 }), fc.constantFrom(...SORTS.map((s) => s.id)), (specs, s) => {
        const rows = buildRows(specs.map((x) => creature(x.id, { createdAt: iso(x.ago % 3), name: x.name || 'same', sliders: { drama: x.drama % 3, sass: 1, energy: 1, spookiness: 1 } })), {}, {})
        const a = applySort(rows, s).map((r) => r.creature.id)
        const b = applySort([...rows].reverse(), s).map((r) => r.creature.id)
        expect(a).toEqual(b)
      }),
    )
  })

  it('bornFromParents names the parents of a fusion with no fusion log row, and only then', () => {
    const names: Record<string, string> = { a: 'Alpha', b: 'Beta' }
    const nameOf = (id: string) => names[id] ?? null
    const fused = creature('f', { isFusion: true, parentCreatureIds: ['a', 'gone', 'b'] })
    expect(bornFromParents(fused, [], nameOf)).toEqual([
      { id: 'a', name: 'Alpha' },
      { id: 'gone', name: null },
      { id: 'b', name: 'Beta' },
    ])
    // the log already tells the story
    expect(bornFromParents(fused, [{ resultingCreatureId: 'f' }], nameOf)).toBeNull()
    // a row about some other result does not count
    expect(bornFromParents(fused, [{ resultingCreatureId: 'z' }], nameOf)).not.toBeNull()
    // originals and parentless fusions have nothing to show
    expect(bornFromParents(creature('o'), [], nameOf)).toBeNull()
    expect(bornFromParents(creature('p', { isFusion: true }), [], nameOf)).toBeNull()
  })

  it('unknown URL params fall back to defaults', () => {
    expect(parseFilter('nope')).toBe('all')
    expect(parseFilter('fused')).toBe('fused')
    expect(parseSort(null)).toBe('newest')
    expect(parseSort('name')).toBe('name')
  })
})
