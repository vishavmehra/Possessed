import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { copy, spiritReasonText } from './copy'

const strings = (v: unknown): string[] =>
  typeof v === 'string' ? [v] : typeof v === 'function' ? [String((v as (a: string) => string)('x'))] : v && typeof v === 'object' ? Object.values(v).flatMap(strings) : []

describe('summon copy', () => {
  it('has no em dashes and no "undefined" anywhere', () => {
    for (const s of strings(copy)) {
      expect(s).not.toMatch(/\u2014/)
      expect(s).not.toMatch(/undefined/)
    }
  })

  it('never shows a raw HTTP status to the user', () => {
    fc.assert(
      fc.property(fc.integer({ min: 100, max: 599 }), (code) => {
        const text = spiritReasonText(`http_${code}`)
        expect(text).not.toMatch(/http|\d{3}/i)
        if (code >= 500) expect(text).toBe('The Spirit Router is not reachable right now.')
      }),
    )
  })
})
