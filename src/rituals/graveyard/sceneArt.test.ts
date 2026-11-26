import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { TITLE_BOX, buildRidge, buildStars, buildTree } from './sceneArt'

const nums = (d: string) => (d.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number)

describe('sceneArt', () => {
  it('draws the same sky every time and keeps stars off the title', () => {
    const a = buildStars()
    expect(buildStars()).toEqual(a)
    expect(a).toHaveLength(46)
    for (const s of a) {
      expect(s.x >= TITLE_BOX.x || s.y >= TITLE_BOX.y).toBe(true)
      expect(s.x).toBeLessThanOrEqual(100)
      expect(s.y).toBeLessThanOrEqual(55)
    }
  })

  it('grows a deterministic tree whose paths stay finite and near its box', () => {
    const t = buildTree()
    expect(buildTree()).toEqual(t)
    expect(t.trunk.startsWith('M50 140')).toBe(true)
    for (const v of nums(t.trunk + t.twigs)) {
      expect(Number.isFinite(v)).toBe(true)
      expect(v).toBeGreaterThan(-60)
      expect(v).toBeLessThan(200)
    }
  })

  it('closes every ridge along the bottom of its box, for any seed', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 12 }), (seed) => {
        const d = buildRidge(seed)
        expect(d.startsWith('M0 100V')).toBe(true)
        expect(d.endsWith('V100Z')).toBe(true)
        expect(d).not.toMatch(/NaN|undefined|Infinity/)
      }),
    )
  })
})
