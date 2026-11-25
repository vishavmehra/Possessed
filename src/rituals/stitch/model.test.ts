import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { BEAT_LINES, COPY, EMPTY_SLOTS, clearSlot, failureCopy, hasDash, placeInSlot, safePriceBand, spiritBadge, swapSlots, type Slots, type SlotId, type SourceStatus } from './model'

const PRODUCT: Record<string, string> = { a: 'p1', b: 'p2', c: 'p3', twin: 'p1', gone: 'p4' }
const STATUS: Record<string, SourceStatus> = { a: 'ready', b: 'ready', c: 'checking', twin: 'ready', gone: 'missing' }
const ctx = { productOf: (id: string) => PRODUCT[id], status: (id: string) => STATUS[id] }

describe('slots', () => {
  it('places, refuses the same soul or product twice, refuses missing cutouts and unknown ids', () => {
    const s1 = placeInSlot(EMPTY_SLOTS, 'A', 'a', ctx)
    expect(s1).toEqual({ slots: { A: 'a', B: null } })
    expect(placeInSlot(s1.slots, 'B', 'a', ctx)).toEqual({ slots: s1.slots, refusal: 'same' })
    expect(placeInSlot(s1.slots, 'B', 'twin', ctx)).toEqual({ slots: s1.slots, refusal: 'same' })
    expect(placeInSlot(s1.slots, 'B', 'gone', ctx).refusal).toBe('missing')
    expect(placeInSlot(s1.slots, 'B', 'nope', ctx).refusal).toBe('unknown')
    expect(placeInSlot(s1.slots, 'B', 'b', { ...ctx, busy: true }).refusal).toBe('busy')
    // replacing the same slot with the same product is fine (it is not on the OTHER slot)
    expect(placeInSlot(s1.slots, 'A', 'twin', ctx).slots).toEqual({ A: 'twin', B: null })
  })

  it('never ends with the same creature or product on both slots (any sequence of place/swap/clear)', () => {
    const op = fc.oneof(
      fc.record({ t: fc.constant('place' as const), slot: fc.constantFrom<SlotId>('A', 'B'), id: fc.constantFrom('a', 'b', 'c', 'twin', 'gone', 'nope') }),
      fc.record({ t: fc.constant('swap' as const) }),
      fc.record({ t: fc.constant('clear' as const), slot: fc.constantFrom<SlotId>('A', 'B') }),
    )
    fc.assert(
      fc.property(fc.array(op, { maxLength: 30 }), (ops) => {
        let s: Slots = EMPTY_SLOTS
        for (const o of ops) {
          if (o.t === 'place') s = placeInSlot(s, o.slot, o.id, ctx).slots
          else if (o.t === 'swap') s = swapSlots(s)
          else s = clearSlot(s, o.slot)
          if (s.A && s.B) expect(PRODUCT[s.A]).not.toBe(PRODUCT[s.B])
          for (const id of [s.A, s.B]) if (id) expect(STATUS[id]).not.toBe('missing')
        }
      }),
    )
  })
})

describe('result copy', () => {
  it('never shows a number or currency as a price band', () => {
    expect(safePriceBand('Mid-range (concept estimate)')).toBe('Mid-range (concept estimate)')
    for (const bad of ['$4.99', 'Rs 199', 'under 500', '€ premium', 'about 3 dollars', 'INR tier']) expect(safePriceBand(bad)).toBe(COPY.priceUnsafe)
  })

  it('labels every spirit mode, offline with its note', () => {
    expect(spiritBadge({ mode: 'live' }).label).toBe('Live spirit')
    expect(spiritBadge({ mode: 'cache' }).label).toBe('Cached spirit')
    expect(spiritBadge({ mode: 'offline' })).toMatchObject({ label: 'Offline spirit', note: COPY.offlineNote })
  })

  it('has no em or en dashes in any UI string', () => {
    const codes = ['concept_failed', 'compose_failed', 'invalid_result', 'missing_asset', 'mismatch', 'same_creature', 'persist_failed'] as const
    const all = [...Object.values(COPY), ...Object.values(BEAT_LINES), ...codes.flatMap((c) => Object.values(failureCopy(c)))]
    for (const s of all) expect(hasDash(s), s).toBe(false)
  })
})
