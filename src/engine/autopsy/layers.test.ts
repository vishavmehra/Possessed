import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import type { Creature, Product } from '../../../shared/schemas'
import { buildRigMesh, type AlphaMask } from '../rig/mesh'
import { rigMeshForCreature } from '../rig/meshOutline'
import { AUTOPSY_ORDER, buildAutopsy, layerAtScrub, type AutopsyLayer, type AutopsyLayerId } from './layers'

function ellipseMask(w: number, h: number, r = 0.4): AlphaMask {
  const alpha = new Uint8Array(w * h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const dx = (x + 0.5 - w / 2) / (r * w)
      const dy = (y + 0.5 - h / 2) / (r * h)
      alpha[y * w + x] = dx * dx + dy * dy <= 1 ? 255 : 0
    }
  return { width: w, height: h, alpha }
}

const anchor = { x: 0.5, y: 0.4, scale: 0.4 }
function product(over: Partial<Product> = {}): Product {
  return {
    id: 'prod_1',
    name: 'Test Jar',
    category: 'jar',
    cutout: { kind: 'url', url: '/assets/demo/jar.png' },
    cutoutSize: { w: 100, h: 160 },
    identity: {
      category: 'jar',
      colors: ['#112233'],
      likelyUse: 'holding things',
      visualDescription: 'a round jar',
      productFacts: [],
      confidence: 0.5,
      faceAnchor: anchor,
      defaultPersonality: 'shy-ghost',
    },
    facts: [],
    faceAnchor: anchor,
    isDemo: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...over,
  }
}
function creature(over: Partial<Creature> = {}): Creature {
  return {
    id: 'cre_1',
    productId: 'prod_1',
    name: 'Jarvis',
    personalityCardId: 'shy-ghost',
    sliders: { drama: 50, sass: 50, energy: 50, spookiness: 50 },
    voiceConfig: { engine: 'silent', rate: 1, pitch: 1, language: 'en' },
    appearance: { eyeStyle: 'round', mouthStyle: 'classic', accessories: [], accent: '#8b5cf6' },
    isFusion: false,
    parentCreatureIds: [],
    cursedVariant: false,
    isDemo: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...over,
  }
}

const layer = (layers: AutopsyLayer[], id: AutopsyLayerId) => {
  const l = layers.find((x) => x.id === id)
  if (!l) throw new Error(`no layer ${id}`)
  return l
}

describe('buildAutopsy', () => {
  it('a fully stored summon yields six layers, each taken from its record field', () => {
    const p = product({ original: { kind: 'blob', blobId: 'b_orig' }, mask: { kind: 'blob', blobId: 'b_mask' } })
    const alpha = ellipseMask(100, 160)
    const rig = rigMeshForCreature(alpha, 100 / 160)
    const polygon = [{ x: 0.2, y: 0.2 }, { x: 0.8, y: 0.2 }, { x: 0.5, y: 0.9 }]
    const m = buildAutopsy({ product: p, creature: creature(), alphaMask: alpha, rig, polygon })
    expect(m.layers.map((l) => l.id)).toEqual([...AUTOPSY_ORDER])
    expect(m.missing).toEqual([])
    const photo = layer(m.layers, 'photo')
    expect(photo.status === 'available' && photo.provenance === 'stored' && photo.data).toEqual({ image: p.original })
    const mask = layer(m.layers, 'mask')
    expect(mask.status === 'available' && mask.data).toEqual({ image: p.mask })
    const poly = layer(m.layers, 'polygon')
    expect(poly.status === 'available' && poly.provenance === 'pipeline' && poly.data).toEqual({ points: polygon })
    const anch = layer(m.layers, 'anchor')
    expect(anch.status === 'available' && anch.data).toEqual({ anchor: p.faceAnchor })
    const cre = layer(m.layers, 'creature')
    expect(cre.status === 'available' && cre.id === 'creature' && cre.data.creatureId).toBe('cre_1')
  })

  it('wireframe triangle count matches the live rig mesh exactly', () => {
    const rig = buildRigMesh(ellipseMask(80, 120), 80 / 120, { targetCells: 240, dilate: 1 })
    const m = buildAutopsy({ product: product(), creature: creature(), rig })
    const w = layer(m.layers, 'wireframe')
    expect(w.status).toBe('available')
    if (w.status !== 'available' || w.id !== 'wireframe') return
    expect(w.provenance).toBe('live')
    expect(w.data.outline.triangleCount).toBe(rig.triangleCount)
    expect(Array.from(w.data.outline.triangles)).toEqual(Array.from(rig.indices))
  })

  it('a rebuilt wireframe matches what CreatureView would build from the same alpha', () => {
    const alpha = ellipseMask(100, 160)
    const m = buildAutopsy({ product: product(), alphaMask: alpha, quality: 'low' })
    const w = layer(m.layers, 'wireframe')
    if (w.status !== 'available' || w.id !== 'wireframe') throw new Error('wireframe missing')
    expect(w.provenance).toBe('derived')
    const expected = buildRigMesh(alpha, 100 / 160, { targetCells: 120, dilate: 1 })
    expect(w.data.outline.triangleCount).toBe(expected.triangleCount)
  })

  it('demo creature with only a cutout: photo missing, mask and polygon derived from the cutout alpha, DEMO flagged', () => {
    const alpha = ellipseMask(64, 96)
    const m = buildAutopsy({ product: product({ isDemo: true }), creature: creature({ isDemo: true }), alphaMask: alpha })
    expect(m.isDemo).toBe(true)
    expect(m.missing).toEqual(['photo'])
    const photo = layer(m.layers, 'photo')
    expect(photo.status === 'missing' && photo.reason).toMatch(/not stored/)
    const mask = layer(m.layers, 'mask')
    expect(mask.status === 'available' && mask.provenance).toBe('derived')
    expect(mask.status === 'available' && mask.data).toEqual({ alpha })
    const poly = layer(m.layers, 'polygon')
    if (poly.status !== 'available' || poly.id !== 'polygon') throw new Error('polygon missing')
    expect(poly.provenance).toBe('derived')
    expect(poly.data.points.length).toBeGreaterThanOrEqual(3)
    // the traced ring sits on the ellipse (radius 0.4 of each axis around the centre), within a pixel
    for (const pt of poly.data.points) {
      const r = Math.hypot((pt.x - 0.5) / 0.4, (pt.y - 0.5) / 0.4)
      expect(r).toBeGreaterThan(0.85)
      expect(r).toBeLessThan(1.05)
    }
  })

  it('reports gaps instead of drawing anything when data is absent', () => {
    const m = buildAutopsy({ product: product() })
    expect(m.missing).toEqual(['photo', 'mask', 'polygon', 'wireframe', 'creature'])
    expect(m.available).toEqual(['anchor'])
    for (const l of m.layers) if (l.status === 'missing') expect(l.reason.length).toBeGreaterThan(0)
  })

  it('no product: everything is missing', () => {
    const m = buildAutopsy({ product: null })
    expect(m.available).toEqual([])
    expect(layerAtScrub(m, 0.5)).toBeNull()
  })

  it('empty cutout alpha and empty-mask rig are reported missing, never a fake rectangle', () => {
    const empty: AlphaMask = { width: 10, height: 10, alpha: new Uint8Array(100) }
    const rig = buildRigMesh(empty, 1)
    expect(rig.emptyMask).toBe(true)
    const m = buildAutopsy({ product: product(), alphaMask: empty, rig })
    expect(m.missing).toContain('mask')
    expect(m.missing).toContain('polygon')
    expect(m.missing).toContain('wireframe')
  })

  it('invalid pipeline polygon is not used; a creature of another product is rejected', () => {
    const m = buildAutopsy({ product: product(), creature: creature({ productId: 'other' }), polygon: [{ x: 2, y: 0 }] })
    expect(m.missing).toContain('polygon')
    const c = layer(m.layers, 'creature')
    expect(c.status === 'missing' && c.reason).toMatch(/different product/)
  })

  it('property: every available layer carries data, every missing one a reason; order and partition are fixed', () => {
    const arb = fc.record({
      hasProduct: fc.boolean(),
      original: fc.boolean(),
      storedMask: fc.boolean(),
      alpha: fc.constantFrom('none', 'empty', 'shape'),
      rig: fc.boolean(),
      polygon: fc.constantFrom('none', 'valid', 'invalid'),
      creature: fc.constantFrom('none', 'match', 'other'),
      demo: fc.boolean(),
    })
    fc.assert(
      fc.property(arb, (s) => {
        const p = s.hasProduct
          ? product({
              isDemo: s.demo,
              ...(s.original ? { original: { kind: 'blob' as const, blobId: 'o' } } : {}),
              ...(s.storedMask ? { mask: { kind: 'blob' as const, blobId: 'm' } } : {}),
            })
          : null
        const alpha = s.alpha === 'none' ? null : s.alpha === 'empty' ? { width: 8, height: 8, alpha: new Uint8Array(64) } : ellipseMask(32, 48)
        const rig = s.rig && alpha ? buildRigMesh(alpha, 32 / 48) : null
        const polygon = s.polygon === 'none' ? null : s.polygon === 'valid' ? [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0.5, y: 1 }] : [{ x: 0.5, y: 0.5 }]
        const c = s.creature === 'none' ? null : creature({ productId: s.creature === 'match' ? 'prod_1' : 'zzz' })
        const m = buildAutopsy({ product: p, creature: c, alphaMask: alpha, rig, polygon })
        expect(m.layers.map((l) => l.id)).toEqual([...AUTOPSY_ORDER])
        expect([...m.available, ...m.missing].sort()).toEqual([...AUTOPSY_ORDER].sort())
        for (const l of m.layers) {
          if (l.status === 'available') {
            expect(l.data).toBeTruthy()
            expect(l.source.length).toBeGreaterThan(0)
          } else expect(l.reason.length).toBeGreaterThan(0)
        }
        // data only from inputs: no product means no photo/mask/anchor; no stored original means no photo
        if (!p || !s.original) expect(m.missing).toContain('photo')
        if (!p) expect(m.missing).toContain('anchor')
        if (!s.storedMask && s.alpha !== 'shape') expect(m.missing).toContain('mask')
        if (s.polygon !== 'valid' && s.alpha !== 'shape') expect(m.missing).toContain('polygon')
        const w = layer(m.layers, 'wireframe')
        if (w.status === 'available' && w.id === 'wireframe' && rig) expect(w.data.outline.triangleCount).toBe(rig.triangleCount)
        expect(m.isDemo).toBe(!!p && s.demo)
      }),
      { numRuns: 120 },
    )
  })
})

describe('layerAtScrub', () => {
  it('0 shows the living creature, 1 the original photo', () => {
    const p = product({ original: { kind: 'blob', blobId: 'o' } })
    const m = buildAutopsy({ product: p, creature: creature(), alphaMask: ellipseMask(40, 60) })
    expect(layerAtScrub(m, 0)?.id).toBe('creature')
    expect(layerAtScrub(m, 1)?.id).toBe('photo')
  })

  it('property: always an available layer, monotone through the stops, NaN safe', () => {
    const m = buildAutopsy({ product: product(), creature: creature(), alphaMask: ellipseMask(40, 60) })
    const rank = (id: AutopsyLayerId) => AUTOPSY_ORDER.indexOf(id)
    fc.assert(
      fc.property(fc.double({ noNaN: false }), fc.double({ min: 0, max: 1, noNaN: true }), fc.double({ min: 0, max: 1, noNaN: true }), (any, a, b) => {
        const l = layerAtScrub(m, any)
        expect(l?.status).toBe('available')
        const [lo, hi] = a <= b ? [a, b] : [b, a]
        const la = layerAtScrub(m, lo)
        const lb = layerAtScrub(m, hi)
        if (!la || !lb) throw new Error('null stop')
        expect(rank(lb.id)).toBeLessThanOrEqual(rank(la.id))
      }),
    )
  })
})
