import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { createFakeShelfSegmenter, makeShelfScene } from './fakes'
import { detectShelfProducts } from './detect'
import { awakenable, reviewComplete, reviewShelf, type ShelfReviewAction } from './review'
import { SHELF_MAX_PRODUCTS, type ShelfProduct, type ShelfProductFailed } from './types'

/** Three ready products from a real (fake-segmented) detection plus one failed product. Frozen. */
async function shelf(): Promise<readonly ShelfProduct[]> {
  const scene = makeShelfScene(120, 60, [
    { x: 4, y: 6, w: 20, h: 48 },
    { x: 34, y: 6, w: 20, h: 48 },
    { x: 64, y: 6, w: 20, h: 48 },
  ])
  const det = await detectShelfProducts(
    scene.image,
    { mode: { kind: 'taps', taps: [{ x: 0.12, y: 0.5 }, { x: 0.37, y: 0.5 }, { x: 0.62, y: 0.5 }] } },
    { segmenter: createFakeShelfSegmenter(scene) },
  )
  const r0 = det.products[0]
  const failed: ShelfProductFailed = {
    id: 'broken',
    slot: 3,
    rank: 3,
    seed: { id: 'broken', x: 0.9, y: 0.5, source: 'tap' },
    score: 0.5,
    box: { ...r0.box, x: 96 },
    review: 'pending',
    status: 'failed',
    failure: { code: 'no-anchor', message: 'No place for a face was found on this product.' },
  }
  return Object.freeze([...det.products.map((p) => Object.freeze(p)), Object.freeze(failed)])
}

describe('reviewShelf', () => {
  it('confirms ready products, refuses failed and unknown ones, never mutates', async () => {
    const ps = await shelf()
    expect(ps.filter((p) => p.status === 'ready')).toHaveLength(3)
    let r = reviewShelf(ps, { type: 'confirm', id: ps[0].id })
    expect(r.refused).toBeUndefined()
    expect(r.products[0].review).toBe('confirmed')
    expect(ps[0].review).toBe('pending')
    r = reviewShelf(r.products, { type: 'confirm', id: 'broken' })
    expect(r.refused?.reason).toBe('not-ready')
    r = reviewShelf(r.products, { type: 'reject', id: 'nope' })
    expect(r.refused?.reason).toBe('unknown-product')
    r = reviewShelf(r.products, { type: 'reject', id: 'broken' })
    expect(r.refused).toBeUndefined()
    expect(reviewComplete(r.products)).toBe(false)
    expect(awakenable(r.products).map((p) => p.id)).toEqual([ps[0].id])
    for (const p of ps.slice(1, 3)) r = reviewShelf(r.products, { type: 'reject', id: p.id })
    expect(reviewComplete(r.products)).toBe(true)
  })

  it('refuses a fifth confirmation when a caller passes more than four ready products', async () => {
    const ready = (await shelf())[0]
    const ps: ShelfProduct[] = Array.from({ length: 5 }, (_, i): ShelfProduct => ({ ...ready, id: `p${i}`, slot: i, review: i < 4 ? 'confirmed' : 'pending' }))
    expect(reviewShelf(ps, { type: 'confirm', id: 'p4' }).refused?.reason).toBe('limit-reached')
    // re-confirming an already confirmed one is not a new confirmation
    expect(reviewShelf(ps, { type: 'confirm', id: 'p0' }).refused).toBeUndefined()
  })

  it('property: any action sequence keeps <= 4 confirmed, never confirms a failed product, never mutates', async () => {
    const ps = await shelf()
    const ids = [...ps.map((p) => p.id), 'ghost']
    const action = fc.record({ type: fc.constantFrom<ShelfReviewAction['type']>('confirm', 'reject', 'reset'), id: fc.constantFrom(...ids) })
    fc.assert(
      fc.property(fc.array(action, { maxLength: 30 }), (actions) => {
        let cur: readonly ShelfProduct[] = ps
        for (const a of actions) {
          const prev = JSON.stringify(cur.map((p) => [p.id, p.review]))
          const r = reviewShelf(cur, a)
          if (r.refused) expect(JSON.stringify(r.products.map((p) => [p.id, p.review]))).toBe(prev)
          else if (a.type !== 'confirm' || cur.find((p) => p.id === a.id)?.status === 'ready') {
            const want = a.type === 'confirm' ? 'confirmed' : a.type === 'reject' ? 'rejected' : 'pending'
            expect(r.products.find((p) => p.id === a.id)?.review).toBe(want)
          }
          cur = r.products
          expect(cur.filter((p) => p.review === 'confirmed').length).toBeLessThanOrEqual(SHELF_MAX_PRODUCTS)
          expect(cur.some((p) => p.status === 'failed' && p.review === 'confirmed')).toBe(false)
          expect(cur.map((p) => p.id)).toEqual(ps.map((p) => p.id))
        }
        const awake = awakenable(cur)
        expect(awake.every((p) => p.status === 'ready' && p.review === 'confirmed')).toBe(true)
        expect(awake.map((p) => p.slot)).toEqual([...awake.map((p) => p.slot)].sort((a, b) => a - b))
        expect(ps.every((p) => p.review === 'pending')).toBe(true)
      }),
    )
  })
})
