import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import type { Creature, Product } from '@shared/schemas'
import {
  auraStrength,
  awakeCount,
  isRealMove,
  pushWake,
  recentWakes,
  tagTilt,
  buildSpecimens,
  clampPage,
  countsOf,
  filterSpecimens,
  markBumped,
  pageCount,
  pageSlice,
  readBumped,
  shelfCols,
  wakePan,
  wakePitchSemitones,
} from './cryptModel'

const mk = (id: string, isDemo: boolean, createdAt: string, productId = `p_${id}`) => ({ id, productId, isDemo, createdAt }) as unknown as Creature
const prod = (id: string) => ({ id }) as unknown as Product

const arbCreatures = fc.uniqueArray(
  fc.record({
    id: fc.string({ minLength: 1, maxLength: 6 }),
    isDemo: fc.boolean(),
    t: fc.integer({ min: 0, max: 9999 }),
    orphan: fc.boolean(),
  }),
  { selector: (r) => r.id, maxLength: 40 },
)

describe('cryptModel', () => {
  it('buildSpecimens keeps every id once, own before demo, hides orphans', () => {
    fc.assert(
      fc.property(arbCreatures, (rows) => {
        const creatures = rows.map((r) => mk(r.id, r.isDemo, String(r.t).padStart(4, '0')))
        const products = Object.fromEntries(rows.filter((r) => !r.orphan).map((r) => [`p_${r.id}`, prod(`p_${r.id}`)]))
        const { list, hidden } = buildSpecimens(creatures, products)
        expect(list.length + hidden).toBe(rows.length)
        expect(hidden).toBe(rows.filter((r) => r.orphan).length)
        expect(new Set(list.map((s) => s.creature.id)).size).toBe(list.length)
        const firstDemo = list.findIndex((s) => s.creature.isDemo)
        if (firstDemo >= 0) expect(list.slice(firstDemo).every((s) => s.creature.isDemo)).toBe(true)
        const own = list.filter((s) => !s.creature.isDemo).map((s) => s.creature.createdAt)
        expect(own).toEqual([...own].sort().reverse())
        const demo = list.filter((s) => s.creature.isDemo).map((s) => s.creature.createdAt)
        expect(demo).toEqual([...demo].sort())
        const c = countsOf(list)
        expect(filterSpecimens(list, 'yours').length + filterSpecimens(list, 'demo').length).toBe(c.all)
        expect(c.yours + c.demo).toBe(c.all)
      }),
    )
  })

  it('pageSlice over all pages covers every item exactly once; clampPage stays in range', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 60 }), fc.integer({ min: 2, max: 6 }), fc.integer({ min: -5, max: 50 }), (total, cols, p) => {
        const items = Array.from({ length: total }, (_, i) => i)
        const size = cols * 2
        const seen = Array.from({ length: pageCount(total, size) }, (_, i) => pageSlice(items, i, size)).flat()
        expect(seen).toEqual(items)
        const c = clampPage(p, total, size)
        expect(c).toBeGreaterThanOrEqual(0)
        expect(c).toBeLessThan(pageCount(total, size))
      }),
    )
  })

  it('shelfCols is 2..6 and monotone in width', () => {
    fc.assert(
      fc.property(fc.double({ min: -100, max: 5000, noNaN: true }), fc.double({ min: 0, max: 500, noNaN: true }), (w, d) => {
        const a = shelfCols(w)
        expect(a).toBeGreaterThanOrEqual(2)
        expect(a).toBeLessThanOrEqual(6)
        expect(shelfCols(w + d)).toBeGreaterThanOrEqual(a)
      }),
    )
    expect(shelfCols(Number.NaN)).toBe(2)
  })

  it('wake pitch is deterministic and bounded; pan is bounded', () => {
    fc.assert(
      fc.property(fc.string(), fc.integer({ min: 0, max: 100 }), fc.integer({ min: 1, max: 6 }), (id, i, cols) => {
        const s = wakePitchSemitones(id)
        expect(s).toBe(wakePitchSemitones(id))
        expect(Math.abs(s)).toBeLessThanOrEqual(4)
        expect(Math.abs(wakePan(i, cols))).toBeLessThanOrEqual(0.6)
      }),
    )
  })

  it('tag tilt is deterministic and bounded; awakeCount only counts shown specimens', () => {
    fc.assert(
      fc.property(fc.string(), (id) => {
        const t = tagTilt(id)
        expect(t).toBe(tagTilt(id))
        expect(Number.isInteger(t)).toBe(true)
        expect(Math.abs(t)).toBeLessThanOrEqual(3)
      }),
    )
    fc.assert(
      fc.property(fc.uniqueArray(fc.string({ minLength: 1, maxLength: 4 }), { maxLength: 20 }), fc.array(fc.string({ maxLength: 4 })), (ids, awakeIds) => {
        const list = ids.map((id) => ({ creature: mk(id, true, '0000'), product: prod(`p_${id}`) }))
        const awake = new Set(awakeIds)
        const n = awakeCount(list, awake)
        expect(n).toBe(ids.filter((id) => awake.has(id)).length)
        expect(n).toBeLessThanOrEqual(list.length)
      }),
    )
  })

  it('aura strength is deterministic and bounded 12..24', () => {
    fc.assert(
      fc.property(fc.string(), (id) => {
        const a = auraStrength(id)
        expect(a).toBe(auraStrength(id))
        expect(a).toBeGreaterThanOrEqual(12)
        expect(a).toBeLessThanOrEqual(24)
      }),
    )
  })

  it('pushWake keeps ids unique with the newest last; recentWakes keeps at most `keep` newest', () => {
    fc.assert(
      fc.property(fc.array(fc.string({ maxLength: 3 }), { maxLength: 30 }), fc.integer({ min: 0, max: 4 }), (ids, keep) => {
        let order: string[] = []
        for (const id of ids) {
          order = pushWake(order, id)
          expect(order[order.length - 1]).toBe(id)
        }
        expect(new Set(order).size).toBe(order.length)
        expect(new Set(order)).toEqual(new Set(ids))
        const recent = recentWakes(order, keep)
        expect(recent.size).toBe(Math.min(keep, order.length))
        for (const id of recent) expect(order.slice(-keep).includes(id)).toBe(true)
      }),
    )
  })

  it('isRealMove ignores the first report and sub-threshold jitter', () => {
    expect(isRealMove(null, 10, 10)).toBe(false)
    expect(isRealMove({ x: 10, y: 10 }, 10, 10)).toBe(false)
    expect(isRealMove({ x: 10, y: 10 }, 11, 11)).toBe(false)
    expect(isRealMove({ x: 10, y: 10 }, 14, 10)).toBe(true)
    fc.assert(
      fc.property(fc.double({ min: -1e4, max: 1e4, noNaN: true }), fc.double({ min: -1e4, max: 1e4, noNaN: true }), (x, y) => {
        expect(isRealMove({ x, y }, x, y)).toBe(false)
      }),
    )
  })

  it('bumped set survives garbage, missing and throwing storage; marks once', () => {
    const mem = new Map<string, string>()
    const storage = {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => void mem.set(k, v),
    }
    expect(markBumped(storage, 'a')).toBe(true)
    expect(markBumped(storage, 'a')).toBe(false)
    expect([...readBumped(storage)]).toEqual(['a'])
    mem.set('possessed.crypt.bumped', '{not json')
    expect(readBumped(storage).size).toBe(0)
    mem.set('possessed.crypt.bumped', '[1,"b",null]')
    expect([...readBumped(storage)]).toEqual(['b'])
    expect(readBumped(undefined).size).toBe(0)
    const throwing = {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
    }
    expect(readBumped(throwing).size).toBe(0)
    expect(markBumped(throwing, 'x')).toBe(true)
  })
})
