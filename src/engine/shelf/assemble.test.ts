import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { processMask, type ProcessResult } from '@/engine/vision/process'
import { makeShelfScene } from './fakes'
import { maskStats } from './score'
import { assembleProduct, failedProduct, orderShelf } from './assemble'
import type { ShelfCandidate, ShelfProduct } from './types'

const scene = makeShelfScene(96, 64, [{ x: 10, y: 8, w: 20, h: 48 }])

function candidate(): ShelfCandidate {
  const mask = scene.truth[0]
  const stats = maskStats(mask)
  if (!stats.bbox) throw new Error('empty')
  return { seed: { id: 'g0-0', x: 0.2, y: 0.5, source: 'grid' }, mask, stats: { ...stats, bbox: stats.bbox }, score: 0.9, breakdown: { solidity: 1, edgeFactor: 1, sizeFactor: 1, confidence: 0.9 } }
}

const processed = (): ProcessResult => processMask({ image: scene.image, rawMask: scene.truth[0], prompts: [{ x: 0.2, y: 0.5, kind: 'add' }] })

describe('assembleProduct', () => {
  it('builds a ready product with a schema-valid anchor and normalised polygon', () => {
    const p = assembleProduct(candidate(), 0, processed())
    expect(p.status).toBe('ready')
    if (p.status !== 'ready') return
    expect(p.review).toBe('pending')
    expect(p.box).toEqual({ x: 10, y: 8, w: 20, h: 48 })
    expect(p.polygon.length).toBeGreaterThanOrEqual(3)
    expect(p.faceAnchor.scale).toBeGreaterThanOrEqual(0.05)
    expect(p.cutoutMask.width).toBe(p.cutout.width)
  })

  it('turns each kind of unusable output into a labelled failure', () => {
    const r = processed()
    expect(assembleProduct(candidate(), 0, { ...r, validation: { ok: false, areaFraction: 0, problem: 'empty', message: 'nope' } })).toMatchObject({
      status: 'failed',
      failure: { code: 'bad-mask', message: 'nope' },
    })
    expect(assembleProduct(candidate(), 0, { ...r, cutout: undefined })).toMatchObject({ failure: { code: 'process-failed' } })
    expect(assembleProduct(candidate(), 0, { ...r, anchor: undefined })).toMatchObject({ failure: { code: 'no-anchor' } })
    if (!r.anchor) throw new Error('anchor expected')
    expect(assembleProduct(candidate(), 0, { ...r, anchor: { ...r.anchor, scale: 7 } })).toMatchObject({ failure: { code: 'no-anchor' } })
    expect(assembleProduct(candidate(), 0, { ...r, polygon: [{ x: 0, y: 0 }] })).toMatchObject({ failure: { code: 'bad-polygon' } })
    expect(assembleProduct(candidate(), 0, { ...r, polygon: [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 0, y: 1 }] })).toMatchObject({ failure: { code: 'bad-polygon' } })
  })
})

describe('orderShelf', () => {
  const productArb = fc
    .array(fc.record({ x: fc.integer({ min: 0, max: 500 }), y: fc.integer({ min: 0, max: 500 }), w: fc.integer({ min: 1, max: 100 }), h: fc.integer({ min: 1, max: 100 }) }), { maxLength: 6 })
    .map((boxes) =>
      boxes.map((box, i): ShelfProduct => ({ ...failedProduct(candidate(), i, 'process-failed', 'x'), id: `p${i}`, box })),
    )

  it('property: slots 0..n-1 in left-to-right order, a permutation of the input, input untouched', () => {
    fc.assert(
      fc.property(productArb, (ps) => {
        const before = JSON.stringify(ps)
        const out = orderShelf(ps)
        expect(JSON.stringify(ps)).toBe(before)
        expect(out.map((p) => p.slot)).toEqual(out.map((_, i) => i))
        expect(out.map((p) => p.id).sort()).toEqual(ps.map((p) => p.id).sort())
        const cx = out.map((p) => p.box.x + p.box.w / 2)
        for (let i = 1; i < cx.length; i++) expect(cx[i]).toBeGreaterThanOrEqual(cx[i - 1])
        expect(orderShelf([...ps].reverse()).map((p) => p.id)).toEqual(out.map((p) => p.id))
      }),
    )
  })
})
