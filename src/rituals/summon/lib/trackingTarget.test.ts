import { describe, expect, it } from 'vitest'
import type { ImageRef, Product } from '@shared/schemas'
import { attachTrackingTarget, type TrackingDeps } from './trackingTarget'

const cutout: ImageRef = { kind: 'blob', blobId: 'blob_cut' }
const original: ImageRef = { kind: 'blob', blobId: 'blob_orig' }
const mind: ImageRef = { kind: 'blob', blobId: 'blob_mind' }
const product = { id: 'product_1', name: 'Mug', cutout, original } as unknown as Product

function harness(opts: { ensure?: TrackingDeps['ensure']; editDuring?: Partial<Product>; vanish?: boolean } = {}) {
  const store: Record<string, Product> = { [product.id]: { ...product } }
  const writes: Product[] = []
  const seen: unknown[] = []
  const deps: TrackingDeps = {
    ensure:
      opts.ensure ??
      (async (p) => {
        seen.push(p)
        if (opts.editDuring) store[product.id] = { ...store[product.id]!, ...opts.editDuring }
        if (opts.vanish) delete store[product.id]
        return { ref: mind, reused: false, compiled: { quality: { level: 'fair', warnings: [{ message: 'Few features.' }] } } }
      }),
    getProduct: (id) => store[id],
    upsert: async (p) => {
      writes.push(p)
      store[p.id] = p
    },
  }
  return { deps, store, writes, seen }
}

describe('attachTrackingTarget', () => {
  it('compiles from the stored product and writes the ref', async () => {
    const h = harness()
    const out = await attachTrackingTarget(product.id, h.deps)
    expect(out).toEqual({ status: 'attached', ref: mind, level: 'fair', warnings: ['Few features.'] })
    expect((h.seen[0] as Product).original).toEqual(original)
    expect(h.store[product.id]!.trackingTarget).toEqual(mind)
  })

  it('keeps edits made while the compile ran', async () => {
    const h = harness({ editDuring: { name: 'Renamed in Possess' } })
    await attachTrackingTarget(product.id, h.deps)
    expect(h.writes).toHaveLength(1)
    expect(h.writes[0]!.name).toBe('Renamed in Possess')
    expect(h.writes[0]!.trackingTarget).toEqual(mind)
  })

  it('skips when the product is gone, before or after the compile', async () => {
    expect(await attachTrackingTarget('product_missing', harness().deps)).toEqual({ status: 'skipped', reason: 'product-gone' })
    const h = harness({ vanish: true })
    expect(await attachTrackingTarget(product.id, h.deps)).toEqual({ status: 'skipped', reason: 'product-gone' })
    expect(h.writes).toHaveLength(0)
  })

  it('does not rewrite an existing target', async () => {
    const h = harness({ ensure: async () => ({ ref: mind, reused: true }) })
    h.store[product.id] = { ...product, trackingTarget: mind }
    expect(await attachTrackingTarget(product.id, h.deps)).toEqual({ status: 'reused' })
    expect(h.writes).toHaveLength(0)
  })

  it('reports a failed compile without throwing and writes nothing', async () => {
    const h = harness({
      ensure: async () => {
        throw new Error('engine-load-failed')
      },
    })
    expect(await attachTrackingTarget(product.id, h.deps)).toEqual({ status: 'failed', message: 'engine-load-failed' })
    expect(h.writes).toHaveLength(0)
  })
})
