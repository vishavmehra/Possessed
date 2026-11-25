import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { buildRigMesh, type AlphaMask } from './mesh'
import { CREATURE_RIG_PRESETS, meshOutline, rigMeshForCreature } from './meshOutline'

function ellipseMask(w: number, h: number, rx: number, ry: number): AlphaMask {
  const alpha = new Uint8Array(w * h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const dx = (x + 0.5 - w / 2) / (rx * w)
      const dy = (y + 0.5 - h / 2) / (ry * h)
      alpha[y * w + x] = dx * dx + dy * dy <= 1 ? 255 : 0
    }
  return { width: w, height: h, alpha }
}

const maskArb = fc
  .record({
    w: fc.integer({ min: 8, max: 64 }),
    h: fc.integer({ min: 8, max: 64 }),
    rx: fc.double({ min: 0.1, max: 0.5, noNaN: true }),
    ry: fc.double({ min: 0.1, max: 0.5, noNaN: true }),
    cells: fc.integer({ min: 20, max: 400 }),
    dilate: fc.integer({ min: 0, max: 2 }),
  })
  .map((s) => ({ ...s, mask: ellipseMask(s.w, s.h, s.rx, s.ry) }))

describe('meshOutline', () => {
  it('reports exactly the rig triangle and vertex counts (high preset, as CreatureView builds it)', () => {
    const mask = ellipseMask(160, 256, 0.4, 0.45)
    const rig = buildRigMesh(mask, 160 / 256, { targetCells: 240, dilate: 1 })
    const o = meshOutline(rig)
    expect(o.triangleCount).toBe(rig.triangleCount)
    expect(o.triangles.length).toBe(rig.triangleCount * 3)
    expect(o.vertexCount).toBe(rig.vertexCount)
    expect(Array.from(o.triangles)).toEqual(Array.from(rig.indices))
  })

  it('accepts anything carrying a rig (a CreatureView)', () => {
    const rig = buildRigMesh(ellipseMask(40, 60, 0.4, 0.4), 40 / 60)
    expect(meshOutline({ rig })).toEqual(meshOutline(rig))
  })

  it('points are the rig UVs (normalised cutout coords, y down)', () => {
    const rig = buildRigMesh(ellipseMask(50, 30, 0.3, 0.4), 50 / 30)
    const o = meshOutline(rig)
    for (let i = 0; i < rig.uv.length; i++) expect(o.points[i]).toBeCloseTo(rig.uv[i] as number, 5)
  })

  it('rigMeshForCreature matches the CreatureView presets', () => {
    const mask = ellipseMask(100, 160, 0.4, 0.45)
    for (const q of ['high', 'low'] as const) {
      const p = CREATURE_RIG_PRESETS[q]
      const a = rigMeshForCreature(mask, 0.625, q)
      const b = buildRigMesh(mask, 0.625, { targetCells: p.targetCells, dilate: p.dilate })
      expect(a.triangleCount).toBe(b.triangleCount)
      expect(Array.from(a.indices)).toEqual(Array.from(b.indices))
    }
  })

  it('property: counts match, edges are valid, unique and come from triangles; Euler holds for edge counts', () => {
    fc.assert(
      fc.property(maskArb, ({ mask, w, h, cells, dilate }) => {
        const rig = buildRigMesh(mask, w / h, { targetCells: cells, dilate })
        const o = meshOutline(rig)
        expect(o.triangleCount).toBe(rig.triangleCount)
        expect(o.vertexCount).toBe(rig.vertexCount)
        expect(o.edges.length).toBe(o.edgeCount * 2)
        // every triangle edge is used once (boundary) or twice (interior): 3T = 2E - B
        expect(3 * o.triangleCount).toBe(2 * o.edgeCount - o.boundaryEdgeCount)
        const triEdges = new Set<string>()
        for (let t = 0; t < o.triangleCount; t++)
          for (let k = 0; k < 3; k++) {
            const a = o.triangles[t * 3 + k] as number
            const b = o.triangles[t * 3 + ((k + 1) % 3)] as number
            triEdges.add(a < b ? `${a}-${b}` : `${b}-${a}`)
          }
        const seen = new Set<string>()
        for (let i = 0; i < o.edgeCount; i++) {
          const a = o.edges[i * 2] as number
          const b = o.edges[i * 2 + 1] as number
          expect(a).toBeLessThan(b)
          expect(b).toBeLessThan(o.vertexCount)
          seen.add(`${a}-${b}`)
        }
        expect(seen.size).toBe(o.edgeCount)
        expect(seen).toEqual(triEdges)
        // the boundary is a subset of the edges and closed: every boundary vertex has even boundary degree
        const deg = new Map<number, number>()
        for (let i = 0; i < o.boundaryEdges.length; i++) deg.set(o.boundaryEdges[i] as number, (deg.get(o.boundaryEdges[i] as number) ?? 0) + 1)
        for (const d of deg.values()) expect(d % 2).toBe(0)
        for (let i = 0; i < o.points.length; i++) expect(Number.isFinite(o.points[i])).toBe(true)
      }),
      { numRuns: 60 },
    )
  })

  it('property: deterministic', () => {
    fc.assert(
      fc.property(maskArb, ({ mask, w, h, cells }) => {
        const a = meshOutline(buildRigMesh(mask, w / h, { targetCells: cells }))
        const b = meshOutline(buildRigMesh(mask, w / h, { targetCells: cells }))
        expect(a).toEqual(b)
      }),
      { numRuns: 25 },
    )
  })
})
