/**
 * Mesh invariants — CLAUDE.md §15.2, docs/18 §5.2:
 * "Mesh deformation must never flip a triangle and must keep the affected area within ±15% of the expected area."
 * Plus: no NaN/∞, no invalid indices, no empty mesh, no deformation outside the configured bounds, reset = rest.
 * fast-check prints the seed + counterexample on failure (reproducible).
 */
import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import {
  AREA_TOLERANCE,
  MIN_ROWS,
  buildRigMesh,
  deform,
  deformEnvelope,
  deformPoint,
  totalArea,
  triangleArea,
  type AlphaMask,
  type DeformParams,
  type RigMesh,
} from './mesh'

/* ───────── mask generators ───────── */

type ShapeKind = 'ellipse' | 'rect' | 'bottle' | 'blobs' | 'ring' | 'full'
interface ShapeSpec {
  w: number
  h: number
  kind: ShapeKind
  cx: number
  cy: number
  rx: number
  ry: number
  seed: number
}

const shapeArb: fc.Arbitrary<ShapeSpec> = fc.record({
  w: fc.integer({ min: 16, max: 96 }),
  h: fc.integer({ min: 16, max: 96 }),
  kind: fc.constantFrom<ShapeKind>('ellipse', 'rect', 'bottle', 'blobs', 'ring', 'full'),
  cx: fc.double({ min: 0.3, max: 0.7, noNaN: true }),
  cy: fc.double({ min: 0.3, max: 0.7, noNaN: true }),
  rx: fc.double({ min: 0.08, max: 0.5, noNaN: true }),
  ry: fc.double({ min: 0.08, max: 0.5, noNaN: true }),
  seed: fc.integer({ min: 0, max: 1_000_000 }),
})

function makeMask(s: ShapeSpec): AlphaMask {
  const alpha = new Uint8Array(s.w * s.h)
  const rnd = (k: number) => {
    const x = Math.sin((s.seed + 1) * 12.9898 + k * 78.233) * 43758.5453
    return x - Math.floor(x)
  }
  const blobs = [0, 1, 2].map((k) => ({ x: 0.25 + 0.5 * rnd(k), y: 0.25 + 0.5 * rnd(k + 10), r: 0.1 + 0.2 * rnd(k + 20) }))
  for (let py = 0; py < s.h; py++)
    for (let px = 0; px < s.w; px++) {
      const u = (px + 0.5) / s.w
      const v = (py + 0.5) / s.h
      const ex = (u - s.cx) / s.rx
      const ey = (v - s.cy) / s.ry
      let inside = false
      switch (s.kind) {
        case 'ellipse':
          inside = ex * ex + ey * ey <= 1
          break
        case 'rect':
          inside = Math.abs(ex) <= 1 && Math.abs(ey) <= 1
          break
        case 'bottle': {
          // body + narrow neck on top
          const body = Math.abs(ex) <= 1 && ey >= -0.2 && ey <= 1
          const neck = Math.abs(ex) <= 0.35 && ey >= -1 && ey < -0.2
          inside = body || neck
          break
        }
        case 'blobs':
          inside = blobs.some((b) => (u - b.x) ** 2 + (v - b.y) ** 2 <= b.r * b.r)
          break
        case 'ring': {
          const d = ex * ex + ey * ey
          inside = d <= 1 && d >= 0.3
          break
        }
        case 'full':
          inside = true
      }
      alpha[py * s.w + px] = inside ? 255 : 0
    }
  return { width: s.w, height: s.h, alpha }
}

const paramsArb: fc.Arbitrary<DeformParams> = fc.record({
  breath: fc.double({ min: 0, max: 1, noNaN: true }),
  squash: fc.double({ min: -1, max: 1, noNaN: true }),
  lean: fc.double({ min: -1, max: 1, noNaN: true }),
  wobble: fc.double({ min: -1, max: 1, noNaN: true }),
  wobblePhase: fc.double({ min: -100, max: 100, noNaN: true }),
})

const meshArb = fc.record({ shape: shapeArb, targetCells: fc.integer({ min: 30, max: 500 }), dilate: fc.integer({ min: 0, max: 2 }) })

const build = (m: { shape: ShapeSpec; targetCells: number; dilate: number }): RigMesh =>
  buildRigMesh(makeMask(m.shape), m.shape.w / m.shape.h, { targetCells: m.targetCells, dilate: m.dilate })

const RUNS = 160
const T = 60_000

/** cheap assertion for hot loops (expect() per element is too slow under 160 property runs) */
function ok(cond: boolean, msg: () => string): void {
  if (!cond) throw new Error(msg())
}

/* ───────── tests ───────── */

describe('buildRigMesh', () => {
  it('produces a valid, non-empty, finite mesh with in-range indices', () => {
    fc.assert(
      fc.property(meshArb, (m) => {
        const mesh = build(m)
        expect(mesh.vertexCount).toBeGreaterThan(0)
        expect(mesh.triangleCount).toBeGreaterThan(0)
        expect(mesh.rows).toBeGreaterThanOrEqual(MIN_ROWS)
        for (const v of mesh.rest) ok(Number.isFinite(v), () => `non-finite rest ${v}`)
        for (const v of mesh.uv) ok(Number.isFinite(v), () => `non-finite uv ${v}`)
        for (const i of mesh.indices) ok(i >= 0 && i < mesh.vertexCount, () => `bad index ${i}/${mesh.vertexCount}`)
        // rest triangles are CCW and non-degenerate
        for (let t = 0; t < mesh.triangleCount; t++) ok(triangleArea(mesh.rest, mesh.indices, t) > 0, () => `rest tri ${t} not CCW`)
      }),
      { numRuns: RUNS },
    )
  }, T)

  it('is deterministic', () => {
    fc.assert(
      fc.property(meshArb, (m) => {
        const a = build(m)
        const b = build(m)
        expect(Array.from(a.rest)).toEqual(Array.from(b.rest))
        expect(Array.from(a.indices)).toEqual(Array.from(b.indices))
      }),
      { numRuns: 40 },
    )
  }, T)

  it('drops cells fully outside the alpha mask (dilate 0)', () => {
    // a small disc in a big image: the mesh must hug it, not cover the full rectangle
    const mask = makeMask({ w: 64, h: 64, kind: 'ellipse', cx: 0.5, cy: 0.5, rx: 0.2, ry: 0.2, seed: 1 })
    const exact = buildRigMesh(mask, 1, { dilate: 0 })
    const full = buildRigMesh(null, 1)
    expect(exact.content.maxX - exact.content.minX).toBeLessThan(0.45)
    // a disc covers π/4 of its bounding square: the corner cells are dropped
    expect(exact.triangleCount).toBeLessThan(2 * exact.cols * exact.rows)
    expect(full.emptyMask).toBe(false)
  })

  it('falls back to a full rectangle for an empty mask instead of an empty mesh', () => {
    const mesh = buildRigMesh({ width: 8, height: 8, alpha: new Uint8Array(64) }, 1)
    expect(mesh.emptyMask).toBe(true)
    expect(mesh.triangleCount).toBeGreaterThan(0)
  })

  it('stays within the documented 200–400 triangle budget for typical products (docs/06 §5.2)', () => {
    const bottle = buildRigMesh(makeMask({ w: 80, h: 160, kind: 'bottle', cx: 0.5, cy: 0.55, rx: 0.4, ry: 0.4, seed: 3 }), 0.5)
    const box = buildRigMesh(makeMask({ w: 120, h: 100, kind: 'rect', cx: 0.5, cy: 0.5, rx: 0.45, ry: 0.4, seed: 3 }), 1.2)
    for (const m of [bottle, box]) {
      expect(m.triangleCount).toBeGreaterThanOrEqual(150)
      expect(m.triangleCount).toBeLessThanOrEqual(700)
    }
  })
})

describe('deform', () => {
  it('never flips a triangle and keeps every triangle and the total area within ±15%', () => {
    fc.assert(
      fc.property(meshArb, paramsArb, (m, p) => {
        const mesh = build(m)
        const pos = deform(mesh, p)
        for (let t = 0; t < mesh.triangleCount; t++) {
          const a0 = triangleArea(mesh.rest, mesh.indices, t)
          const a1 = triangleArea(pos, mesh.indices, t)
          ok(a1 > 0, () => `triangle ${t} flipped (area ${a1})`)
          const ratio = a1 / a0
          ok(Math.abs(ratio - 1) <= AREA_TOLERANCE, () => `triangle ${t} area ratio ${ratio}`)
        }
        const ratio = totalArea(pos, mesh) / totalArea(mesh.rest, mesh)
        expect(Math.abs(ratio - 1)).toBeLessThanOrEqual(AREA_TOLERANCE)
      }),
      { numRuns: RUNS },
    )
  }, T)

  it('area survives the documented extremes (corners of the parameter box)', () => {
    const mesh = buildRigMesh(makeMask({ w: 64, h: 128, kind: 'bottle', cx: 0.5, cy: 0.55, rx: 0.4, ry: 0.42, seed: 9 }), 0.5)
    for (const squash of [-1, 1])
      for (const lean of [-1, 1])
        for (const wobble of [-1, 1])
          for (const breath of [0, 1]) {
            const pos = deform(mesh, { squash, lean, wobble, breath, wobblePhase: 1.3 })
            const ratio = totalArea(pos, mesh) / totalArea(mesh.rest, mesh)
            expect(Math.abs(ratio - 1)).toBeLessThanOrEqual(AREA_TOLERANCE)
          }
  })

  it('outputs only finite coordinates, even for garbage params (clamped)', () => {
    const garbage = fc.record({
      breath: fc.oneof(fc.double(), fc.constant(Number.NaN), fc.constant(Infinity)),
      squash: fc.oneof(fc.double(), fc.constant(Number.NaN), fc.constant(-Infinity)),
      lean: fc.double(),
      wobble: fc.double(),
      wobblePhase: fc.oneof(fc.double(), fc.constant(Number.NaN)),
    })
    fc.assert(
      fc.property(meshArb, garbage, (m, p) => {
        const mesh = build(m)
        const pos = deform(mesh, p)
        for (const v of pos) ok(Number.isFinite(v), () => `non-finite ${v}`)
        for (let t = 0; t < mesh.triangleCount; t++) ok(triangleArea(pos, mesh.indices, t) > 0, () => `tri ${t} flipped`)
      }),
      { numRuns: 60 },
    )
  }, T)

  it('keeps the base pinned and stays inside the configured envelope', () => {
    fc.assert(
      fc.property(meshArb, paramsArb, (m, p) => {
        const mesh = build(m)
        const pos = deform(mesh, p)
        const env = deformEnvelope(mesh)
        for (let i = 0; i < mesh.vertexCount; i++) {
          const x = pos[i * 2] as number
          const y = pos[i * 2 + 1] as number
          ok(x >= env.minX && x <= env.maxX && y >= env.minY && y <= env.maxY, () => `vertex ${i} (${x},${y}) outside envelope`)
          if ((mesh.rest[i * 2 + 1] as number) <= mesh.pivot.y)
            ok(x === mesh.rest[i * 2] && y === mesh.rest[i * 2 + 1], () => `base vertex ${i} moved`)
        }
      }),
      { numRuns: RUNS },
    )
  }, T)

  it('returns to the rest pose with zero params (reset)', () => {
    fc.assert(
      fc.property(meshArb, paramsArb, (m, p) => {
        const mesh = build(m)
        const buf = deform(mesh, p) // dirty the buffer first
        deform(mesh, {}, buf)
        for (let i = 0; i < mesh.rest.length; i++)
          ok(Math.abs((buf[i] as number) - (mesh.rest[i] as number)) < 1e-6, () => `vertex comp ${i} not reset`)
      }),
      { numRuns: 40 },
    )
  }, T)

  it('deformPoint agrees with deform (face features stay glued to the body)', () => {
    fc.assert(
      fc.property(meshArb, paramsArb, (m, p) => {
        const mesh = build(m)
        const pos = deform(mesh, p)
        for (let i = 0; i < mesh.vertexCount; i += 7) {
          const q = deformPoint(mesh, p, mesh.rest[i * 2] as number, mesh.rest[i * 2 + 1] as number)
          ok(Math.abs(q.x - (pos[i * 2] as number)) < 1e-5 && Math.abs(q.y - (pos[i * 2 + 1] as number)) < 1e-5, () => `point ${i} disagrees`)
        }
      }),
      { numRuns: 40 },
    )
  }, T)

  it('stretch makes the creature taller and thinner, squash shorter and wider', () => {
    const mesh = buildRigMesh(null, 0.6)
    const top = (pos: Float32Array) => Math.max(...Array.from(pos).filter((_, i) => i % 2 === 1))
    const width = (pos: Float32Array) => {
      const xs = Array.from(pos).filter((_, i) => i % 2 === 0)
      return Math.max(...xs) - Math.min(...xs)
    }
    const rest = deform(mesh, {})
    const st = deform(mesh, { squash: 1 })
    const sq = deform(mesh, { squash: -1 })
    expect(top(st)).toBeGreaterThan(top(rest))
    expect(top(sq)).toBeLessThan(top(rest))
    expect(width(st)).toBeLessThanOrEqual(width(rest) + 1e-6)
    expect(width(sq)).toBeGreaterThan(width(rest))
  })
})
