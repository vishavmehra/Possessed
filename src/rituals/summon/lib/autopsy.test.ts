import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import type { Creature, Product } from '@shared/schemas'
import { buildAutopsy, layerAtScrub, meshOutline, rigMeshForCreature, type AutopsyLayer } from '@/engine/autopsy'
import type { AlphaMask } from '@/engine/rig/mesh'
import { anchorBox, autopsyCopy, availableStops, clampBox, edgePath, layerCaption, polygonPoints, scrubStops, scrubT, STOP_ORDER } from './autopsy'

function ellipse(w: number, h: number): AlphaMask {
  const alpha = new Uint8Array(w * h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const dx = (x + 0.5 - w / 2) / (0.4 * w)
      const dy = (y + 0.5 - h / 2) / (0.4 * h)
      alpha[y * w + x] = dx * dx + dy * dy <= 1 ? 255 : 0
    }
  return { width: w, height: h, alpha }
}

const anchor = { x: 0.5, y: 0.4, scale: 0.4 }
const product = (over: Partial<Product> = {}): Product => ({
  id: 'p1',
  name: 'Jar',
  category: 'jar',
  cutout: { kind: 'url', url: 'blob:cutout' },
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
})
const creature = (over: Partial<Creature> = {}): Creature => ({
  id: 'c1',
  productId: 'p1',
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
})

const full = () =>
  buildAutopsy({
    product: product({ original: { kind: 'url', url: 'blob:photo' }, mask: { kind: 'url', url: 'blob:mask' } }),
    creature: creature(),
    alphaMask: ellipse(40, 64),
    polygon: [
      { x: 0.1, y: 0.1 },
      { x: 0.9, y: 0.1 },
      { x: 0.5, y: 0.9 },
    ],
  })

const strings = (v: unknown): string[] =>
  typeof v === 'string' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(strings) : []

describe('autopsy copy', () => {
  it('has no em dashes and no "undefined"', () => {
    for (const s of strings(autopsyCopy)) {
      expect(s).not.toMatch(/\u2014/)
      expect(s).not.toMatch(/undefined/)
    }
  })

  it('words every available layer, never with an em dash, and keeps the photo line honest about saving', () => {
    const model = full()
    for (const keepOriginal of [true, false]) {
      for (const stop of availableStops(model)) {
        const layer = stop.layer as Extract<AutopsyLayer, { status: 'available' }>
        const c = layerCaption(layer, { keepOriginal, anchorStatus: 'adjusted' })
        for (const s of [c.name, c.tag, c.line, c.alt, c.valueText]) {
          expect(s.length).toBeGreaterThan(0)
          expect(s).not.toMatch(/\u2014|undefined|NaN/)
        }
        if (stop.id === 'photo') expect(c.line.includes('not saved')).toBe(!keepOriginal)
      }
    }
  })

  it('states the mesh triangle count and its provenance in the text equivalent', () => {
    const model = full()
    const wire = availableStops(model).find((s) => s.id === 'wireframe')!.layer as Extract<AutopsyLayer, { status: 'available'; id: 'wireframe' }>
    const c = layerCaption(wire, { keepOriginal: false, anchorStatus: 'suggested' })
    expect(c.alt).toContain(`${wire.data.outline.triangleCount} triangles`)
    expect(c.alt).toContain('rebuilt from the cutout alpha')
  })
})

describe('scrub stops', () => {
  it('lists all six stops, creature first and photo last, missing ones included', () => {
    const model = buildAutopsy({ product: product(), creature: creature(), alphaMask: null })
    const stops = scrubStops(model)
    expect(stops.map((s) => s.id)).toEqual([...STOP_ORDER])
    expect(stops[0]!.id).toBe('creature')
    expect(stops[5]!.id).toBe('photo')
    expect(stops.find((s) => s.id === 'photo')!.available).toBe(false)
    expect(availableStops(model).map((s) => s.id)).toEqual(['creature', 'anchor'])
  })

  it('property: slider index i lands on the same layer as the engine layerAtScrub', () => {
    fc.assert(
      fc.property(fc.boolean(), fc.boolean(), fc.boolean(), fc.boolean(), (photo, mask, alpha, poly) => {
        const model = buildAutopsy({
          product: product({ ...(photo ? { original: { kind: 'url', url: 'blob:p' } } : {}), ...(mask ? { mask: { kind: 'url', url: 'blob:m' } } : {}) }),
          creature: creature(),
          alphaMask: alpha ? ellipse(24, 40) : null,
          polygon: poly
            ? [
                { x: 0.1, y: 0.1 },
                { x: 0.9, y: 0.2 },
                { x: 0.4, y: 0.9 },
              ]
            : null,
        })
        const stops = availableStops(model)
        stops.forEach((s, i) => expect(layerAtScrub(model, scrubT(i, stops.length))?.id).toBe(s.id))
      }),
    )
  })
})

describe('draw helpers', () => {
  it('edgePath emits one segment per edge, using the rig points', () => {
    const outline = meshOutline(rigMeshForCreature(ellipse(64, 96), 100 / 160, 'high'))
    const d = edgePath(outline.points, outline.edges)
    expect((d.match(/M/g) ?? []).length).toBe(outline.edgeCount)
    expect((d.match(/L/g) ?? []).length).toBe(outline.edgeCount)
    const rim = edgePath(outline.points, outline.boundaryEdges)
    expect((rim.match(/M/g) ?? []).length).toBe(outline.boundaryEdgeCount)
    expect(d).not.toMatch(/NaN|undefined/)
  })

  it('polygonPoints keeps the ring order and count', () => {
    const ring = [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 0.5, y: 1 },
    ]
    expect(polygonPoints(ring)).toBe('0,0 1,0 0.5,1')
  })

  it('property: the face box is centred on the anchor', () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 1, noNaN: true }), fc.double({ min: 0, max: 1, noNaN: true }), fc.double({ min: 0.05, max: 1, noNaN: true }), (x, y, scale) => {
        const b = anchorBox({ x, y, scale })
        expect(b.left + b.width / 2).toBeCloseTo(x * 100, 6)
        expect(b.top + b.height / 2).toBeCloseTo(y * 100, 6)
        expect(b.rotateDeg).toBe(0)
      }),
    )
  })

  it('property: the crop box always stays inside the photo and is never empty', () => {
    const n = fc.double({ min: -500, max: 5000, noNaN: true })
    fc.assert(
      fc.property(n, n, fc.double({ min: 1, max: 5000, noNaN: true }), fc.double({ min: 1, max: 5000, noNaN: true }), fc.integer({ min: 1, max: 3000 }), fc.integer({ min: 1, max: 3000 }), (x, y, w, h, iw, ih) => {
        const c = clampBox({ x, y, w, h }, { w: iw, h: ih })
        expect(c.x).toBeGreaterThanOrEqual(0)
        expect(c.y).toBeGreaterThanOrEqual(0)
        expect(c.w).toBeGreaterThanOrEqual(1)
        expect(c.h).toBeGreaterThanOrEqual(1)
        expect(c.x + c.w).toBeLessThanOrEqual(iw)
        expect(c.y + c.h).toBeLessThanOrEqual(ih)
      }),
    )
  })
})
