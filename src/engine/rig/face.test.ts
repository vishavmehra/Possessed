/**
 * Face model invariants: viseme mapping consistent with the voice engine (docs/06 §5.3), every composed face stays in
 * its documented ranges, and the face layout always stays inside the product region (docs/06 §4.6).
 */
import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { VISEME_IDS, type CreaturePose } from '../contracts'
import { VISEME_OPENNESS } from '../voice/visemes'
import { EMOTIONS, EYE_STYLES, MOUTH_STYLES } from '@shared/schemas'
import {
  EXPRESSIONS,
  FACE_RANGES,
  FEATURE_CIRCLES,
  VISEME_SHAPES,
  composeFace,
  faceFromPose,
  gridFromOccupancy,
  insideGrid,
  layoutFace,
  maskGridFromAlpha,
  type FaceState,
  type MaskGrid,
} from './face'

const T = 60_000
function ok(cond: boolean, msg: () => string): void {
  if (!cond) throw new Error(msg())
}

const inRange = (v: number, r: readonly [number, number]) => Number.isFinite(v) && v >= r[0] - 1e-9 && v <= r[1] + 1e-9

function assertFace(f: FaceState): void {
  const R = FACE_RANGES
  for (const e of f.eyes) {
    ok(inRange(e.open, R.eye.open), () => `eye.open ${e.open}`)
    ok(inRange(e.upper, R.eye.upper), () => `eye.upper ${e.upper}`)
    ok(inRange(e.lower, R.eye.lower), () => `eye.lower ${e.lower}`)
    ok(inRange(e.tilt, R.eye.tilt), () => `eye.tilt ${e.tilt}`)
    ok(inRange(e.scale, R.eye.scale), () => `eye.scale ${e.scale}`)
  }
  for (const b of f.brows) {
    ok(inRange(b.raise, R.brow.raise), () => `brow.raise ${b.raise}`)
    ok(inRange(b.angle, R.brow.angle), () => `brow.angle ${b.angle}`)
    ok(inRange(b.curve, R.brow.curve), () => `brow.curve ${b.curve}`)
  }
  const m = f.mouth
  for (const k of ['open', 'width', 'smile', 'round', 'teeth', 'tongue', 'asym'] as const)
    ok(inRange(m[k], R.mouth[k]), () => `mouth.${k} ${m[k]}`)
  ok(inRange(f.pupil, R.pupil), () => `pupil ${f.pupil}`)
  ok(Math.hypot(f.gaze.x, f.gaze.y) <= 1 + 1e-9, () => `gaze outside unit disk`)
}

describe('viseme mapping', () => {
  it('covers all 9 viseme ids and mirrors the voice engine openness table', () => {
    for (const v of VISEME_IDS) {
      expect(VISEME_SHAPES[v]).toBeDefined()
      expect(VISEME_SHAPES[v].open).toBeCloseTo(VISEME_OPENNESS[v], 6)
    }
  })

  it('renders all 9 shapes as distinct mouths', () => {
    const keys = VISEME_IDS.map((v) => JSON.stringify(VISEME_SHAPES[v]))
    expect(new Set(keys).size).toBe(9)
  })
})

describe('composeFace', () => {
  const poseArb = fc.record({
    emotion: fc.constantFrom(...EMOTIONS),
    viseme: fc.constantFrom(...VISEME_IDS),
    mouthOpen: fc.double({ min: -0.5, max: 1.5, noNaN: true }),
    blink: fc.double({ min: -0.5, max: 1.5, noNaN: true }),
    awake: fc.double({ min: -0.5, max: 1.5, noNaN: true }),
    cursed: fc.boolean(),
    lx: fc.double({ min: -3, max: 3, noNaN: true }),
    ly: fc.double({ min: -3, max: 3, noNaN: true }),
    eye: fc.constantFrom(...EYE_STYLES),
    mouth: fc.constantFrom(...MOUTH_STYLES),
  })

  it('keeps every face channel inside its documented range for any pose / style', () => {
    fc.assert(
      fc.property(poseArb, (p) => {
        const pose: CreaturePose = {
          tMs: 0,
          emotion: p.emotion,
          viseme: p.viseme,
          mouthOpen: p.mouthOpen,
          lookAt: { x: p.lx, y: p.ly },
          blink: p.blink,
          squash: 0,
          lean: 0,
          breath: 0,
          awake: p.awake,
          cursed: p.cursed,
        }
        assertFace(faceFromPose(pose, p.eye, p.mouth))
      }),
      { numRuns: 400 },
    )
  }, T)

  it('closes the eyes when asleep or blinking, opens them when awake', () => {
    const base = { expr: EXPRESSIONS.idle, eyeStyle: 'round', mouthStyle: 'classic', cursed: 0, gaze: { x: 0, y: 0 } } as const
    expect(composeFace({ ...base, blink: 0, awake: 0 }).eyes[0].open).toBe(0)
    expect(composeFace({ ...base, blink: 1, awake: 1 }).eyes[1].open).toBe(0)
    expect(composeFace({ ...base, blink: 0, awake: 1 }).eyes[0].open).toBe(1)
  })

  it('every emotion produces a distinct face', () => {
    const faces = EMOTIONS.map((e) =>
      JSON.stringify(composeFace({ expr: EXPRESSIONS[e], eyeStyle: 'round', mouthStyle: 'classic', blink: 0, awake: 1, cursed: 0, gaze: { x: 0, y: 0 } })),
    )
    expect(new Set(faces).size).toBe(EMOTIONS.length)
  })
})

/* ───────── layout containment ───────── */

type Kind = 'ellipse' | 'rect' | 'bottle' | 'blobs' | 'thin' | 'full'
const gridArb = fc.record({
  w: fc.integer({ min: 12, max: 90 }),
  h: fc.integer({ min: 12, max: 90 }),
  kind: fc.constantFrom<Kind>('ellipse', 'rect', 'bottle', 'blobs', 'thin', 'full'),
  cx: fc.double({ min: 0.25, max: 0.75, noNaN: true }),
  cy: fc.double({ min: 0.25, max: 0.75, noNaN: true }),
  rx: fc.double({ min: 0.05, max: 0.5, noNaN: true }),
  ry: fc.double({ min: 0.05, max: 0.5, noNaN: true }),
  seed: fc.integer({ min: 0, max: 99999 }),
})

type ShapeSpec = { w: number; h: number; kind: Kind; cx: number; cy: number; rx: number; ry: number; seed: number }
const makeGrid = (s: ShapeSpec): MaskGrid => shape(s)
function shape(s: ShapeSpec): MaskGrid {
  const inside = new Uint8Array(s.w * s.h)
  const rnd = (k: number) => {
    const x = Math.sin((s.seed + 1) * 12.9898 + k * 78.233) * 43758.5453
    return x - Math.floor(x)
  }
  const blobs = [0, 1, 2].map((k) => ({ x: 0.2 + 0.6 * rnd(k), y: 0.2 + 0.6 * rnd(k + 10), r: 0.08 + 0.25 * rnd(k + 20) }))
  for (let y = 0; y < s.h; y++)
    for (let x = 0; x < s.w; x++) {
      const u = (x + 0.5) / s.w
      const v = (y + 0.5) / s.h
      const ex = (u - s.cx) / s.rx
      const ey = (v - s.cy) / s.ry
      let k: boolean
      if (s.kind === 'ellipse') k = ex * ex + ey * ey <= 1
      else if (s.kind === 'rect') k = Math.abs(ex) <= 1 && Math.abs(ey) <= 1
      else if (s.kind === 'bottle') k = (Math.abs(ex) <= 1 && ey >= -0.2 && ey <= 1) || (Math.abs(ex) <= 0.3 && ey >= -1 && ey < -0.2)
      else if (s.kind === 'blobs') k = blobs.some((b) => (u - b.x) ** 2 + (v - b.y) ** 2 <= b.r * b.r)
      else if (s.kind === 'thin') k = Math.abs(u - s.cx) < 0.04 && Math.abs(ey) <= 1
      else k = true
      inside[y * s.w + x] = k ? 1 : 0
    }
  return gridFromOccupancy(inside, s.w, s.h, s.w / s.h)
}

const anchorArb = fc.record({
  x: fc.double({ min: 0, max: 1, noNaN: true }),
  y: fc.double({ min: 0, max: 1, noNaN: true }),
  scale: fc.double({ min: 0.05, max: 1, noNaN: true }),
  rotation: fc.option(fc.double({ min: -Math.PI, max: Math.PI, noNaN: true }), { nil: undefined }),
})

/** points sampled over each feature circle: centre, 2 rings × 16 angles */
function samplePoints(circles: { x: number; y: number; r: number }[]): { x: number; y: number }[] {
  const pts: { x: number; y: number }[] = []
  for (const c of circles) {
    pts.push({ x: c.x, y: c.y })
    for (const f of [0.5, 1])
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2
        pts.push({ x: c.x + Math.cos(a) * c.r * f, y: c.y + Math.sin(a) * c.r * f })
      }
  }
  return pts
}

describe('layoutFace', () => {
  it('keeps every feature inside the product region whenever it reports fits', () => {
    fc.assert(
      fc.property(gridArb, anchorArb, (g, a) => {
        const grid = makeGrid(g)
        const L = layoutFace(a, grid.aspect, grid)
        ok(Number.isFinite(L.cx) && Number.isFinite(L.cy) && L.size > 0, () => 'non-finite layout')
        ok(L.circles.length === FEATURE_CIRCLES.length, () => 'circle count')
        if (!L.fits) return
        for (const p of samplePoints(L.circles)) ok(insideGrid(grid, p.x, p.y), () => `feature point (${p.x}, ${p.y}) outside product`)
      }),
      { numRuns: 400 },
    )
  }, T)

  it('fits whenever the product has room for a legible face', () => {
    fc.assert(
      fc.property(anchorArb, (a) => {
        // a big ellipse always has room
        const grid = makeGrid({ w: 64, h: 80, kind: 'ellipse', cx: 0.5, cy: 0.5, rx: 0.48, ry: 0.48, seed: 1 })
        expect(layoutFace(a, grid.aspect, grid).fits).toBe(true)
      }),
      { numRuns: 100 },
    )
  }, T)

  it('leaves a well-placed anchor untouched and is deterministic', () => {
    const grid = makeGrid({ w: 60, h: 120, kind: 'bottle', cx: 0.5, cy: 0.55, rx: 0.45, ry: 0.42, seed: 3 })
    const anchor = { x: 0.5, y: 0.62, scale: 0.42 }
    const L1 = layoutFace(anchor, grid.aspect, grid)
    const L2 = layoutFace(anchor, grid.aspect, grid)
    expect(L1).toEqual(L2)
    expect(L1.adjusted).toBe(false)
    expect(L1.anchor.x).toBeCloseTo(0.5, 9)
    expect(L1.anchor.y).toBeCloseTo(0.62, 9)
  })

  it('moves a face hanging off the product back inside', () => {
    const grid = makeGrid({ w: 60, h: 120, kind: 'bottle', cx: 0.5, cy: 0.55, rx: 0.45, ry: 0.42, seed: 3 })
    const L = layoutFace({ x: 0.95, y: 0.05, scale: 0.6 }, grid.aspect, grid)
    expect(L.adjusted).toBe(true)
    expect(L.fits).toBe(true)
    for (const p of samplePoints(L.circles)) expect(insideGrid(grid, p.x, p.y)).toBe(true)
  })

  it('builds a grid from an alpha mask with the right occupancy', () => {
    const W = 40
    const H = 80
    const alpha = new Uint8Array(W * H)
    for (let y = 20; y < 80; y++) for (let x = 5; x < 35; x++) alpha[y * W + x] = 255
    const g = maskGridFromAlpha({ width: W, height: H, alpha }, { maxDim: 40 })
    expect(g.w).toBe(20)
    expect(g.h).toBe(40)
    expect(insideGrid(g, 0, 0.3)).toBe(true) // centre column, lower body
    expect(insideGrid(g, 0, 0.95)).toBe(false) // top strip is empty
    // distances grow toward the interior
    expect(g.dist[30 * 20 + 10]!).toBeGreaterThan(g.dist[30 * 20 + 3]!)
  })
})
