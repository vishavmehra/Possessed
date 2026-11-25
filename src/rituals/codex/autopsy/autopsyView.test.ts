import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { buildAutopsy, layerAtScrub, type AutopsyModel } from '@/engine/autopsy'
import type { AlphaMask } from '@/engine/rig/mesh'
import { DEMO_CREATURES, DEMO_PRODUCTS } from '@/data/demoCrypt'
import { anchorBox, clampStop, describeLayer, edgesPath, peelLayers, polygonPoints, scrubRuler, scrubStops, scrubT, scrubValueText, sourceLine } from './autopsyView'

const product = DEMO_PRODUCTS[0]!
const creature = DEMO_CREATURES.find((c) => c.productId === product.id)!

/** an opaque ellipse in a 64 x 96 alpha mask */
function ellipse(w = 64, h = 96): AlphaMask {
  const alpha = new Uint8Array(w * h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const dx = (x + 0.5 - w / 2) / (w * 0.4)
      const dy = (y + 0.5 - h / 2) / (h * 0.45)
      alpha[y * w + x] = dx * dx + dy * dy <= 1 ? 255 : 0
    }
  return { width: w, height: h, alpha }
}

const withAlpha: AutopsyModel = buildAutopsy({ product, creature, alphaMask: ellipse() })
const bare: AutopsyModel = buildAutopsy({ product, creature })

describe('autopsy view model', () => {
  it('peels from the living creature to the photo and keeps missing layers visible', () => {
    expect(peelLayers(withAlpha).map((l) => l.id)).toEqual(['creature', 'anchor', 'wireframe', 'polygon', 'mask', 'photo'])
    // demo products store no original photo: it stays in the ruler as missing, never drawn
    const photo = peelLayers(withAlpha).find((l) => l.id === 'photo')!
    expect(photo.status).toBe('missing')
    expect(scrubStops(withAlpha).map((l) => l.id)).toEqual(['creature', 'anchor', 'wireframe', 'polygon', 'mask'])
    expect(scrubStops(bare).map((l) => l.id)).toEqual(['creature', 'anchor'])
  })

  it('the ruler lists every layer, indexes available ones like the stops, and explains missing ones', () => {
    for (const model of [withAlpha, bare]) {
      const ruler = scrubRuler(model)
      const stops = scrubStops(model)
      expect(ruler.map((r) => r.id)).toEqual(['creature', 'anchor', 'wireframe', 'polygon', 'mask', 'photo'])
      expect(ruler.filter((r) => r.index !== null).map((r) => r.id)).toEqual(stops.map((s) => s.id))
      ruler.forEach((r) => {
        if (r.index === null) expect(r.reason).toBeTruthy()
        else expect(stops[r.index]?.id).toBe(r.id)
      })
    }
    expect(scrubRuler(withAlpha).map((r) => r.label)).toEqual(['Alive', 'Anchor', 'Mesh', 'Outline', 'Mask', 'Photo'])
    expect(scrubRuler(bare).find((r) => r.id === 'photo')?.index).toBeNull()
  })

  it('slider index and the engine scrub agree on every stop', () => {
    for (const model of [withAlpha, bare]) {
      const stops = scrubStops(model)
      stops.forEach((s, i) => expect(layerAtScrub(model, scrubT(i, stops.length))?.id).toBe(s.id))
    }
  })

  it('clampStop always lands on a valid index', () => {
    fc.assert(
      fc.property(fc.double({ noNaN: false }), fc.integer({ min: 1, max: 6 }), (v, n) => {
        const i = clampStop(v, n)
        return Number.isInteger(i) && i >= 0 && i < n
      }),
    )
  })

  it('draws only real geometry', () => {
    const stops = scrubStops(withAlpha)
    const wire = stops.find((l) => l.id === 'wireframe')
    const poly = stops.find((l) => l.id === 'polygon')
    if (wire?.id !== 'wireframe' || poly?.id !== 'polygon') throw new Error('layers missing')
    const o = wire.data.outline
    const d = edgesPath(o, o.edges, 100, 150)
    expect(d.match(/M/g)?.length).toBe(o.edgeCount)
    expect(polygonPoints(poly.data.points, 100, 150).split(' ')).toHaveLength(poly.data.points.length)
    expect(describeLayer(wire, creature.name)).toContain(`${o.triangleCount} triangles`)
    expect(sourceLine(wire)).toMatch(/^Derived: rig mesh rebuilt/)
  })

  it('anchor box follows the stored anchor', () => {
    const b = anchorBox({ x: 0.5, y: 0.25, scale: 0.4, rotation: Math.PI / 2 }, 200, 400)
    expect(b).toEqual({ cx: 100, cy: 100, w: 80, h: 80, deg: 90 })
    expect(anchorBox({ x: 0.5, y: 0.5, scale: 0.5, height: 0.1 }, 200, 400).h).toBe(40)
  })

  it('value text names the layer and its provenance, with no em dash', () => {
    const stops = scrubStops(withAlpha)
    const t = scrubValueText(stops[2], 2, stops.length)
    expect(t).toBe(`Mesh wireframe, derived. Layer 3 of ${stops.length}.`)
    for (const s of stops) expect(describeLayer(s, creature.name)).not.toContain('\u2014')
  })
})
