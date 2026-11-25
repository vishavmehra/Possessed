import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { resolveFixProduct } from './fixTarget'

describe('resolveFixProduct', () => {
  it('uses the engine productId when set, even with pooled evidence', () => {
    expect(resolveFixProduct({ productId: 'p1', evidence: { productIds: ['p1', 'p2'] } })).toEqual({ kind: 'one', productId: 'p1' })
  })
  it('uses the single evidence product when productId is null', () => {
    expect(resolveFixProduct({ productId: null, evidence: { productIds: ['p2'] } })).toEqual({ kind: 'one', productId: 'p2' })
  })
  it('treats a repeated single id as one product', () => {
    expect(resolveFixProduct({ productId: null, evidence: { productIds: ['p2', 'p2'] } })).toEqual({ kind: 'one', productId: 'p2' })
  })
  it('is cross-product when several products pooled and productId is null', () => {
    expect(resolveFixProduct({ productId: null, evidence: { productIds: ['p1', 'p2', 'p3'] } })).toEqual({ kind: 'many', count: 3 })
  })
  it('is none without any evidence product', () => {
    expect(resolveFixProduct({ productId: null, evidence: { productIds: [] } })).toEqual({ kind: 'none' })
  })

  it('never returns an id outside the evidence when productId is null and several ids exist', () => {
    fc.assert(
      fc.property(fc.uniqueArray(fc.string({ minLength: 1, maxLength: 6 }), { minLength: 2, maxLength: 8 }), (ids) => {
        const r = resolveFixProduct({ productId: null, evidence: { productIds: ids } })
        expect(r).toEqual({ kind: 'many', count: ids.length })
      }),
    )
  })
  it('a one result with null productId always names the sole evidence id', () => {
    fc.assert(
      fc.property(fc.array(fc.string({ minLength: 1, maxLength: 4 }), { maxLength: 6 }), (ids) => {
        const r = resolveFixProduct({ productId: null, evidence: { productIds: ids } })
        if (r.kind === 'one') {
          expect(new Set(ids).size).toBe(1)
          expect(ids).toContain(r.productId)
        }
      }),
    )
  })
})
