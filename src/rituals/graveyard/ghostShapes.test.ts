import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { GRAVEYARD } from '@shared/graveyard'
import { ACCESSORY_KINDS, GHOST_VIEWBOX, PRODUCT_KINDS, accessoryFor, buildGhostArt, productKindOf, type GhostArt } from './ghostShapes'
import { APPARITION, STONE_BOX, STONE_TOPS, layoutSlots, risePath, stoneFor, stoneOutline } from './graveyardLayout'

const PATH_OK = /^M[MLHVQCTZ0-9\s.,-]+$/
const numbers = (d: string) => (d.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number)
const allPaths = (a: GhostArt) => [...a.body, ...a.lines, ...a.wisps, ...(a.accessory ? [...a.accessory.fill, ...a.accessory.solid, ...a.accessory.stroke] : [])]

describe('productKindOf', () => {
  it('maps each product type in the dataset to its own family', () => {
    const kinds = GRAVEYARD.map((g) => productKindOf(g.productType))
    expect(kinds).toEqual(['clock', 'toaster', 'packet', 'jar', 'cup', 'phone', 'nightlight', 'ship'])
    expect(new Set(kinds).size).toBe(8)
  })

  it('sends an unknown type to the generic body', () => {
    expect(productKindOf('quantum hairbrush')).toBe('generic')
    expect(productKindOf('')).toBe('generic')
  })
})

describe('buildGhostArt', () => {
  it.each(GRAVEYARD.map((g) => [g.id, g] as const))('%s: valid, bounded geometry with a face', (_id, g) => {
    const art = buildGhostArt(g)
    expect(art.body.length).toBeGreaterThan(0)
    expect(art.wisps.length).toBeGreaterThanOrEqual(3)
    expect(art.eyes).toHaveLength(2)
    for (const d of allPaths(art)) {
      expect(d).toMatch(PATH_OK)
      for (const v of numbers(d)) {
        expect(Number.isFinite(v)).toBe(true)
        expect(v).toBeGreaterThanOrEqual(-12)
        expect(v).toBeLessThanOrEqual(GHOST_VIEWBOX.h + 4)
      }
    }
    for (const e of art.eyes) {
      expect(e.x).toBeGreaterThan(0)
      expect(e.x).toBeLessThan(GHOST_VIEWBOX.w)
      expect(e.y).toBeGreaterThan(0)
      expect(e.y).toBeLessThan(GHOST_VIEWBOX.h)
    }
    expect(Math.abs(art.tilt)).toBeLessThanOrEqual(4)
  })

  it('is deterministic and different graves raise different ghosts', () => {
    const a = GRAVEYARD.map((g) => JSON.stringify(buildGhostArt(g)))
    const b = GRAVEYARD.map((g) => JSON.stringify(buildGhostArt(g)))
    expect(a).toEqual(b)
    expect(new Set(a).size).toBe(GRAVEYARD.length)
  })

  it('gives personalities with a prop their accessory, and only those', () => {
    for (const g of GRAVEYARD) {
      const art = buildGhostArt(g)
      expect(art.accessory?.kind ?? null).toBe(accessoryFor(g.personality))
    }
    expect(new Set(GRAVEYARD.map((g) => accessoryFor(g.personality)))).toEqual(new Set(ACCESSORY_KINDS))
  })

  it('never fails on an arbitrary product: finite numbers, valid paths, a face', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 40 }), fc.string({ minLength: 1, maxLength: 30 }), fc.constantFrom(...GRAVEYARD.map((g) => g.personality)), (productType, id, personality) => {
        const art = buildGhostArt({ id, productType, personality })
        expect(PRODUCT_KINDS).toContain(art.kind)
        expect(art.eyes).toHaveLength(2)
        for (const d of allPaths(art)) {
          expect(d).toMatch(PATH_OK)
          expect(d).not.toMatch(/NaN|Infinity|undefined/)
        }
      }),
    )
  })

  it('varies the generic body with the id', () => {
    const shapes = new Set(['a', 'b', 'c', 'd', 'e', 'f'].map((id) => buildGhostArt({ id, productType: 'mystery', personality: 'hype-monster' }).body.join('|')))
    expect(shapes.size).toBeGreaterThan(1)
  })
})

describe('graveyardLayout', () => {
  it('places every grave once, left to right, alternating rows, inside the stage', () => {
    const slots = layoutSlots(8)
    expect(slots).toHaveLength(8)
    expect(slots.map((s) => s.x)).toEqual([...slots.map((s) => s.x)].sort((p, q) => p - q))
    slots.forEach((s, i) => {
      expect(s.index).toBe(i)
      expect(s.x).toBeGreaterThan(0)
      expect(s.x).toBeLessThan(100)
      if (i > 0) expect(s.row).not.toBe(slots[i - 1]!.row)
    })
  })

  it('rises from the grave to the moon spot, and straight up when the field is not shown', () => {
    const s = layoutSlots(8)[3]!
    const wide = risePath(s, false)
    expect(wide.dx).toBeCloseTo(s.x - APPARITION.x, 5)
    expect(risePath(s, true).dx).toBe(0)
  })

  it('gives a stable, valid stone per grave id', () => {
    for (const g of GRAVEYARD) {
      const a = stoneFor(g.id, 3)
      expect(stoneFor(g.id, 3)).toEqual(a)
      expect(STONE_TOPS).toContain(a.top)
      expect(Math.abs(a.lean)).toBeLessThanOrEqual(2.1)
      for (const v of numbers(a.crack)) expect(v).toBeLessThanOrEqual(STONE_BOX.h)
    }
    expect(stoneFor('anything', 0).top).toBe('arch')
    for (const t of STONE_TOPS) expect(stoneOutline(t)).toMatch(PATH_OK)
  })
})
