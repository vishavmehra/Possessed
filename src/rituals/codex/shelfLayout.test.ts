import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { isDropped, successorIds, tiltFor, TILT_MAX_DEG } from './shelfLayout'

describe('tiltFor', () => {
  it('is deterministic and within +-3deg', () => {
    fc.assert(
      fc.property(fc.string(), (id) => {
        const t = tiltFor(id)
        expect(t).toBe(tiltFor(id))
        expect(Math.abs(t)).toBeLessThanOrEqual(TILT_MAX_DEG)
      }),
    )
  })
  it('actually uses the wider range', () => {
    const ids = Array.from({ length: 400 }, (_, i) => `creature_${i}`)
    expect(Math.max(...ids.map(tiltFor))).toBeGreaterThan(2)
    expect(Math.min(...ids.map(tiltFor))).toBeLessThan(-2)
  })
})

describe('isDropped', () => {
  it('drops odd columns only', () => {
    expect([0, 1, 2, 3, 4, 5].map((i) => isDropped(i, 5))).toEqual([false, true, false, true, false, false])
    expect([0, 1, 2, 3].map((i) => isDropped(i, 2))).toEqual([false, true, false, true])
    expect(isDropped(1, 1)).toBe(false)
  })
})

describe('successorIds', () => {
  it('picks the next card, else the previous one', () => {
    expect(successorIds(['a', 'b', 'c'], ['a', 'c']).get('b')).toBe('c')
    expect(successorIds(['a', 'b', 'c'], ['a', 'b']).get('c')).toBe('b')
  })
  it('is null when the shelf ends up empty and absent when nothing left', () => {
    expect(successorIds(['a'], []).get('a')).toBeNull()
    expect(successorIds(['a', 'b'], ['a', 'b']).size).toBe(0)
  })
  it('always lands on a surviving card when any survive', () => {
    fc.assert(
      fc.property(fc.uniqueArray(fc.nat(50), { maxLength: 20 }), fc.array(fc.boolean(), { maxLength: 20 }), (nums, keep) => {
        const prev = nums.map(String)
        const next = prev.filter((_, i) => keep[i] ?? false)
        const map = successorIds(prev, next)
        for (const id of prev) {
          if (next.includes(id)) expect(map.has(id)).toBe(false)
          else {
            const s = map.get(id)
            if (next.length === 0) expect(s).toBeNull()
            else expect(next).toContain(s)
          }
        }
      }),
    )
  })
})
