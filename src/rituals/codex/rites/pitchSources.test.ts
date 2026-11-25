import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import type { Fusion, Whisper } from '@shared/schemas'
import { DEMO_CREATURES, DEMO_PRODUCTS } from '@/data/demoCrypt'
import { DEMO_WHISPERS } from '@/data/demoWhispers'
import { gatherPitchSources, pickFusion, pickReelThumbId, whispersForProduct, type PitchReelRow, type PitchStore } from './pitchSources'
import { pitchPrintHtml } from './pitchPrint'

const fusion = (id: string, a: string, b: string, result: string) => ({ id, creatureAId: a, creatureBId: b, resultingCreatureId: result }) as unknown as Fusion
const reel = (id: string, creatureIds: string[], createdAt: string, thumbnailBlobId?: string): PitchReelRow => ({ id, creatureIds, createdAt, thumbnailBlobId })
const whisper = (id: string, productId: string, isDemo = false): Whisper => ({ id, productId, question: `Q ${id}`, language: 'en', isDemo, createdAt: '2026-11-01T00:00:00Z' })

const creature = DEMO_CREATURES[0]
const product = DEMO_PRODUCTS.find((p) => p.id === creature.productId)!

function store(o: Partial<{ fusions: Fusion[]; reels: PitchReelRow[]; blobs: Record<string, Blob>; whispers: Whisper[]; demo: Whisper[]; demoReads: { n: number } }>): PitchStore {
  return {
    fusions: async () => o.fusions ?? [],
    reels: async () => o.reels ?? [],
    blob: async (id) => o.blobs?.[id] ?? null,
    whispers: async () => o.whispers ?? [],
    demoWhispers: async () => {
      if (o.demoReads) o.demoReads.n++
      return o.demo ?? []
    },
  }
}

describe('pickFusion', () => {
  it('finds the creature as A, B or result, and nothing else', () => {
    const fs = [fusion('f1', 'x', 'y', 'z'), fusion('f2', 'c', 'd', 'e')]
    expect(pickFusion(fs, 'c')?.id).toBe('f2')
    expect(pickFusion(fs, 'd')?.id).toBe('f2')
    expect(pickFusion(fs, 'e')?.id).toBe('f2')
    expect(pickFusion(fs, 'x')?.id).toBe('f1')
    expect(pickFusion(fs, 'nobody')).toBeNull()
  })
  it('returns the first row in stored order when several match', () => {
    expect(pickFusion([fusion('f1', 'c', 'y', 'z'), fusion('f2', 'c', 'd', 'e')], 'c')?.id).toBe('f1')
  })
})

describe('pickReelThumbId', () => {
  it('takes the newest reel that has this creature and a thumbnail', () => {
    const reels = [
      reel('r1', ['c'], '2026-11-01T00:00:00Z', 'b1'),
      reel('r2', ['c'], '2026-11-03T00:00:00Z', 'b2'),
      reel('r3', ['c'], '2026-11-05T00:00:00Z'), // newest but no thumbnail
      reel('r4', ['other'], '2026-11-06T00:00:00Z', 'b4'),
    ]
    expect(pickReelThumbId(reels, 'c')).toBe('b2')
    expect(pickReelThumbId(reels, 'nobody')).toBeNull()
  })
  it('is independent of input order (property)', () => {
    const arb = fc.array(
      fc.record({ id: fc.string({ minLength: 1, maxLength: 4 }), c: fc.boolean(), day: fc.integer({ min: 1, max: 28 }), thumb: fc.option(fc.string({ minLength: 1, maxLength: 4 }), { nil: undefined }) }),
      { maxLength: 12 },
    )
    fc.assert(
      fc.property(arb, (rows) => {
        const mk = (r: (typeof rows)[number]) => reel(r.id, r.c ? ['c'] : ['z'], `2026-11-${String(r.day).padStart(2, '0')}T00:00:00Z`, r.thumb)
        const forward = rows.map(mk)
        // stable only when (createdAt, id) are unique; duplicates with different thumbs are ambiguous by construction
        const keys = new Set(forward.map((r) => `${r.createdAt}|${r.id}`))
        fc.pre(keys.size === forward.length)
        expect(pickReelThumbId(forward, 'c')).toBe(pickReelThumbId([...forward].reverse(), 'c'))
      }),
    )
  })
})

describe('whispersForProduct', () => {
  it('keeps only this product and removes duplicate ids', () => {
    const own = [whisper('a', 'p1'), whisper('b', 'p2'), whisper('a', 'p1')]
    expect(whispersForProduct(own, [], { id: 'p1' } as typeof product, false).map((w) => w.id)).toEqual(['a'])
  })
  it('adds the demo seed only when asked', () => {
    const demo = [whisper('d', 'p1', true)]
    const p = { id: 'p1' } as typeof product
    expect(whispersForProduct([], demo, p, false)).toHaveLength(0)
    expect(whispersForProduct([], demo, p, true)).toHaveLength(1)
  })
})

describe('gatherPitchSources', () => {
  it('a demo creature reads the demo seed and builds real insights', async () => {
    const reads = { n: 0 }
    const g = await gatherPitchSources(creature, product, store({ demo: DEMO_WHISPERS, demoReads: reads }))
    expect(reads.n).toBe(1)
    expect(g.fusion).toBeNull()
    expect(g.reelStill).toBeNull()
    expect(g.insights.byProduct.find((p) => p.productId === product.id)).toBeTruthy()
  })
  it('an own creature never reads the demo seed', async () => {
    const reads = { n: 0 }
    const own = { ...creature, isDemo: false }
    const ownProduct = { ...product, isDemo: false }
    const g = await gatherPitchSources(own, ownProduct, store({ demo: DEMO_WHISPERS, demoReads: reads }))
    expect(reads.n).toBe(0)
    expect(g.insights.byProduct.find((p) => p.productId === product.id)).toBeUndefined()
  })
  it('resolves the reel still through the blob store and tolerates a missing blob', async () => {
    const blob = new Blob(['x'], { type: 'image/png' })
    const reels = [reel('r', [creature.id], '2026-11-01T00:00:00Z', 'b1')]
    expect((await gatherPitchSources(creature, product, store({ reels, blobs: { b1: blob } }))).reelStill).toBe(blob)
    expect((await gatherPitchSources(creature, product, store({ reels }))).reelStill).toBeNull()
  })
  it('a failing store read degrades to empty inputs instead of throwing', async () => {
    const boom = async () => {
      throw new Error('idb')
    }
    const g = await gatherPitchSources(creature, product, { fusions: boom, reels: boom, blob: boom, whispers: boom, demoWhispers: boom })
    expect(g.fusion).toBeNull()
    expect(g.reelStill).toBeNull()
  })
})

describe('pitchPrintHtml', () => {
  it('prints one A4 page with the image at full width', () => {
    const html = pitchPrintHtml('blob:http://x/1', 'Pitch pack')
    expect(html).toContain('@page{size:A4;margin:0}')
    expect(html).toContain('width:100%')
    expect(html).toContain('<img src="blob:http://x/1"')
  })
  it('escapes attribute text', () => {
    const html = pitchPrintHtml('a"><script>x</script>', 'a"b<c')
    expect(html).not.toContain('<script>')
    expect(html).toContain('&quot;')
  })
})
