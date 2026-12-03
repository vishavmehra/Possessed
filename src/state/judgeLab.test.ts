import { describe, expect, it } from 'vitest'
import { DEMO_CREATURES, DEMO_PRODUCTS } from '@/data/demoCrypt'
import { JudgePack, manifestOf } from './judgeLab'

/** a small, valid pack: two summoned creatures (copies of demo records with fresh ids), one fusion, a brand, a shelf record */
function pack() {
  const product = (i: number) => ({ ...DEMO_PRODUCTS[i]!, id: `prod_${i}`, isDemo: false, cutout: { kind: 'blob' as const, blobId: `blob_${i}` } })
  const creature = (i: number, extra = {}) => ({ ...DEMO_CREATURES[i]!, id: `creature_${i}`, productId: `prod_${i}`, isDemo: false, ...extra })
  return {
    v: 1,
    id: 'judge-lab-v1',
    builtAt: '2026-12-03T00:00:00.000Z',
    highlights: { talk: 'creature_0', fusion: 'creature_2', published: 'creature_0', brand: 'brand_1' },
    tables: {
      products: [product(0), product(1), product(2)],
      creatures: [creature(0), creature(1), creature(2, { isFusion: true, parentCreatureIds: ['creature_0', 'creature_1'] })],
      fusions: [],
      reels: [],
      brands: [{ id: 'brand_1', name: 'Hollowmere Goods', tone: 'Dry.', rules: [], bannedWords: ['cheap'], facts: [], restrictions: [], requireHumanApproval: false }],
      blobs: [{ id: 'blob_0', mime: 'image/png', createdAt: '2026-12-03T00:00:00.000Z', base64: 'iVBORw0KGgo=' }],
      settings: [
        { key: 'haunt.publish.creature_0', value: { id: 'AAAAAAAAAAAAAAAAAAAAAA', deleteToken: 'judge-lab-shared-copy-no-key', publishedAt: 'x', factKeys: [] } }, // secret-scan:ignore (a settings key, not a secret)
        { key: 'brandkit:brand_1', value: {} },
      ],
    },
  }
}

describe('Judge’s Lab pack', () => {
  it('accepts a real pack and lists every id it may add', () => {
    const p = JudgePack.parse(pack())
    const m = manifestOf(p, '2026-12-03T01:00:00.000Z')
    expect(m.counts).toEqual({ summoned: 2, fused: 1, reels: 0, brands: 1, published: 1 })
    expect(m.ids.creatures).toEqual(['creature_0', 'creature_1', 'creature_2'])
    expect(m.ids.settings).toEqual(['haunt.publish.creature_0', 'brandkit:brand_1'])
    expect(m.highlights.talk).toBe('creature_0')
  })

  it('refuses demo records, settings that name no pack record, and the manifest key itself', () => {
    const demo = pack()
    demo.tables.creatures[1] = { ...demo.tables.creatures[1]!, isDemo: true }
    expect(JudgePack.safeParse(demo).success).toBe(false)

    const shadow = pack()
    shadow.tables.products[0] = { ...shadow.tables.products[0]!, id: 'demo_sauce-boss' }
    expect(JudgePack.safeParse(shadow).success).toBe(false)

    for (const key of ['brand:active', 'crypt.createdCreatureCount', 'judge.lab']) {
      const p = pack()
      p.tables.settings.push({ key, value: 'x' as never })
      expect(JudgePack.safeParse(p).success, key).toBe(false)
    }
  })

  it('refuses a broken record or a non-image blob', () => {
    const p = pack()
    ;(p.tables.creatures[0] as { name: string }).name = ''
    expect(JudgePack.safeParse(p).success).toBe(false)
    const q = pack()
    ;(q.tables.blobs[0] as { mime: string }).mime = 'text/html'
    expect(JudgePack.safeParse(q).success).toBe(false)
    expect(JudgePack.safeParse({ ...pack(), v: 2 }).success).toBe(false)
  })
})
