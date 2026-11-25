import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { pickSpotlight } from './spotlight'

const seatsArb = fc
  .uniqueArray(fc.string({ minLength: 1, maxLength: 6 }), { maxLength: 4 })
  .chain((ids) => fc.tuple(...ids.map((id) => fc.boolean().map((speaking) => ({ id, speaking })))).map((rows) => rows as { id: string; speaking: boolean }[]))
const lastArb = fc.option(fc.string({ minLength: 1, maxLength: 6 }), { nil: null })

describe('pickSpotlight', () => {
  it('is null only when nobody is seated, otherwise always a seated id', () => {
    fc.assert(
      fc.property(seatsArb, lastArb, (seats, last) => {
        const id = pickSpotlight(seats, last)
        if (seats.length === 0) expect(id).toBeNull()
        else expect(seats.map((s) => s.id)).toContain(id)
      }),
    )
  })

  it('the speaking seat wins over the last speaker', () => {
    fc.assert(
      fc.property(seatsArb, lastArb, (seats, last) => {
        const speaker = seats.find((s) => s.speaking)
        if (speaker) expect(pickSpotlight(seats, last)).toBe(speaker.id)
      }),
    )
  })

  it('with nobody speaking, keeps the last speaker if still seated, else the first seat', () => {
    fc.assert(
      fc.property(seatsArb, lastArb, (seats, last) => {
        const quiet = seats.map((s) => ({ ...s, speaking: false }))
        const id = pickSpotlight(quiet, last)
        if (quiet.length === 0) return
        expect(id).toBe(last !== null && quiet.some((s) => s.id === last) ? last : quiet[0]!.id)
      }),
    )
  })

  it('is deterministic', () => {
    fc.assert(fc.property(seatsArb, lastArb, (seats, last) => pickSpotlight(seats, last) === pickSpotlight(seats, last)))
  })

  it('examples: a thinking-only table keeps the previous speaker', () => {
    const seats = [
      { id: 'a', speaking: false },
      { id: 'b', speaking: false },
    ]
    expect(pickSpotlight(seats, 'b')).toBe('b')
    expect(pickSpotlight(seats, 'gone')).toBe('a')
    expect(pickSpotlight(seats, null)).toBe('a')
    expect(pickSpotlight([], 'a')).toBeNull()
  })
})
