import { describe, expect, it } from 'vitest'
import { Creature, Product, ProductIdentity } from '@shared/schemas'
import { offlineSpirit } from '@shared/offline'
import { detectShelfProducts, type ShelfProductReady } from '@/engine/shelf'
import { createFakeShelfSegmenter, makeShelfScene } from '@/engine/shelf/fakes'
import { awakenInTurn, shelfRecords, type Awoken, type WakeState } from './awaken'

const fakeAwoken = (id: string) => ({ creature: { id }, product: { id }, mode: 'offline' }) as unknown as Awoken

describe('awakenInTurn', () => {
  it('wakes in order and one failure never stops the others', async () => {
    const order: string[] = []
    const seen: Array<[string, WakeState['status']]> = []
    const out = await awakenInTurn(
      ['a', 'b', 'c'],
      async (id, set) => {
        order.push(id)
        set({ status: 'naming' })
        if (id === 'b') throw new Error('the spirit refused')
        return fakeAwoken(id)
      },
      (id, s) => seen.push([id, s.status]),
    )
    expect(order).toEqual(['a', 'b', 'c'])
    expect(out.a.status).toBe('awake')
    expect(out.b).toEqual({ status: 'failed', message: 'the spirit refused' })
    expect(out.c.status).toBe('awake')
    expect(seen).toEqual([
      ['a', 'naming'],
      ['a', 'awake'],
      ['b', 'naming'],
      ['b', 'failed'],
      ['c', 'naming'],
      ['c', 'awake'],
    ])
  })

  it('stops at an abort and leaves the rest waiting', async () => {
    const ac = new AbortController()
    const out = await awakenInTurn(
      ['a', 'b', 'c'],
      async (id) => {
        if (id === 'b') {
          ac.abort()
          throw new Error('aborted')
        }
        return fakeAwoken(id)
      },
      () => {},
      ac.signal,
    )
    expect(out.a.status).toBe('awake')
    expect(out.b.status).toBe('waiting')
    expect(out.c.status).toBe('waiting')
  })
})

describe('shelfRecords', () => {
  it('turns every ready shelf product into schema-valid Product and Creature records', async () => {
    const scene = makeShelfScene(160, 100, [
      { x: 10, y: 20, w: 30, h: 70 },
      { x: 60, y: 30, w: 40, h: 60 },
      { x: 115, y: 15, w: 30, h: 75 },
    ])
    const det = await detectShelfProducts(scene.image, { mode: { kind: 'auto' } }, { segmenter: createFakeShelfSegmenter(scene) })
    const ready = det.products.filter((p): p is ShelfProductReady => p.status === 'ready')
    expect(ready.length).toBe(3)
    for (const [i, p] of ready.entries()) {
      const data = ProductIdentity.parse(offlineSpirit.identify({ colors: p.colors }))
      const { product, creature } = shelfRecords(p, { data, mode: 'offline', fallbackReason: 'test' }, {
        productId: `product_${i}`,
        creatureId: `creature_${i}`,
        now: new Date(0).toISOString(),
        cutout: { kind: 'blob', blobId: `c${i}` },
        mask: { kind: 'blob', blobId: `m${i}` },
        isDemo: true,
      })
      expect(Product.safeParse(product).success).toBe(true)
      expect(Creature.safeParse(creature).success).toBe(true)
      expect(creature.productId).toBe(product.id)
      expect(product.cutoutSize).toEqual({ w: p.cutout.width, h: p.cutout.height })
      expect(product.faceAnchor).toEqual(p.faceAnchor)
      expect(creature.appearance.accent).toBe(p.accent)
      expect(product.isDemo && creature.isDemo).toBe(true)
    }
  })

  it('seats no clones: repeated names get a numeral, a repeated OFFLINE personality moves to a free one', async () => {
    const scene = makeShelfScene(160, 100, [
      { x: 10, y: 20, w: 30, h: 70 },
      { x: 60, y: 30, w: 40, h: 60 },
      { x: 115, y: 15, w: 30, h: 75 },
    ])
    const det = await detectShelfProducts(scene.image, { mode: { kind: 'auto' } }, { segmenter: createFakeShelfSegmenter(scene) })
    const ready = det.products.filter((p): p is ShelfProductReady => p.status === 'ready')
    const same = ProductIdentity.parse(offlineSpirit.identify({ category: 'Everyday object', colors: ['#808080'] }))
    const seat = (mode: 'offline' | 'live') => {
      const names: string[] = []
      const personalities: Creature['personalityCardId'][] = []
      for (const [i, p] of ready.entries()) {
        const { creature } = shelfRecords(
          p,
          { data: same, mode },
          { productId: `p${i}`, creatureId: `c${i}`, now: new Date(0).toISOString(), cutout: { kind: 'blob', blobId: 'c' }, mask: { kind: 'blob', blobId: 'm' }, isDemo: false },
          { names, personalities },
        )
        names.push(creature.name)
        personalities.push(creature.personalityCardId)
      }
      return { names, personalities }
    }
    const offline = seat('offline')
    expect(new Set(offline.names.map((n) => n.toLowerCase())).size).toBe(3)
    expect(offline.names[1]).toMatch(/ II$/)
    expect(new Set(offline.personalities).size).toBe(3)
    // a live spirit's personality is its own call
    expect(new Set(seat('live').personalities).size).toBe(1)
  })
})
