import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { MAX_PROMPTS, addTap, resetTaps, undoTap } from './prompts'
import { toIdentifyRequest } from './identify'
import type { Prompt } from './types'

const mode = fc.constantFrom<Prompt['kind']>('add', 'remove')
const tap = fc.record({ x: fc.double({ min: -2, max: 3, noNaN: true }), y: fc.double({ min: -2, max: 3, noNaN: true }), mode })

describe('refinement taps', () => {
  it('the first tap is always add, even when asked to remove', () => {
    expect(addTap([], 0.5, 0.5, 'remove')[0].kind).toBe('add')
  })

  it('property: coordinates stay in 0..1, never start with a remove, never exceed the cap', () => {
    fc.assert(
      fc.property(fc.array(tap, { maxLength: 40 }), (taps) => {
        let ps: Prompt[] = resetTaps()
        for (const t of taps) ps = addTap(ps, t.x, t.y, t.mode)
        expect(ps.length).toBeLessThanOrEqual(MAX_PROMPTS)
        if (ps.length) expect(ps[0].kind).toBe('add')
        for (const p of ps) {
          expect(p.x).toBeGreaterThanOrEqual(0)
          expect(p.x).toBeLessThanOrEqual(1)
          expect(p.y).toBeGreaterThanOrEqual(0)
          expect(p.y).toBeLessThanOrEqual(1)
        }
      }),
    )
  })

  it('undo removes only the last tap and keeps the input untouched', () => {
    const a = addTap(addTap([], 0.4, 0.4), 0.6, 0.6, 'remove')
    const b = undoTap(a)
    expect(b).toEqual([{ x: 0.4, y: 0.4, kind: 'add' }])
    expect(a).toHaveLength(2)
    expect(undoTap([])).toEqual([])
  })
})

describe('toIdentifyRequest', () => {
  const crop = { base64: 'A'.repeat(64), mimeType: 'image/jpeg' as const, width: 400, height: 512, bytes: 48 }

  it('builds a schema-valid request from the crop and palette only', () => {
    const r = toIdentifyRequest({ identifyCrop: crop, colors: ['#D62828', '#F4EFE6'] }, { hint: '  ketchup bottle ' })
    expect(r).toEqual({ imageBase64: crop.base64, mimeType: 'image/jpeg', colors: ['#D62828', '#F4EFE6'], hint: 'ketchup bottle' })
    expect(Object.keys(r).sort()).toEqual(['colors', 'hint', 'imageBase64', 'mimeType'])
  })

  it('rejects an empty crop instead of sending garbage', () => {
    expect(() => toIdentifyRequest({ identifyCrop: { ...crop, base64: '' }, colors: [] })).toThrow()
  })
})
