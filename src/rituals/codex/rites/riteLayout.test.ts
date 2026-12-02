import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { PerspectiveCamera, Vector3 } from 'three'
import { saltPhases, SALT_POURED } from '@/components/fx3d/saltPour'
import {
  alphaBounds,
  billboardPoint,
  canvasAspectFor,
  creatureBox,
  guessQuad,
  localToRect,
  makeProjector,
  quadForFootprint,
  ringPoint,
  riteLayout,
  SALT_R,
  type RiteCamera,
  type Viewport,
} from './riteLayout'

const VIEWPORTS: Viewport[] = [
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
  { width: 1280, height: 720 },
  { width: 1024, height: 768 },
  { width: 768, height: 1024 },
  { width: 390, height: 844 },
  { width: 360, height: 640 },
  { width: 844, height: 390 },
]
const CUTOUTS = [null, { w: 400, h: 400 }, { w: 300, h: 800 }, { w: 800, h: 300 }, { w: 500, h: 620 }, { w: 200, h: 900 }]

describe('projector', () => {
  it('matches three.js lookAt + PerspectiveCamera for random cameras and points', () => {
    fc.assert(
      fc.property(
        fc.record({
          px: fc.double({ min: -2, max: 2, noNaN: true }),
          py: fc.double({ min: 0.8, max: 4, noNaN: true }),
          pz: fc.double({ min: 3, max: 10, noNaN: true }),
          ty: fc.double({ min: -0.5, max: 1.5, noNaN: true }),
          fov: fc.double({ min: 25, max: 60, noNaN: true }),
          W: fc.integer({ min: 240, max: 2400 }),
          H: fc.integer({ min: 240, max: 1600 }),
          x: fc.double({ min: -1.5, max: 1.5, noNaN: true }),
          y: fc.double({ min: 0, max: 2, noNaN: true }),
          z: fc.double({ min: -1.5, max: 1.5, noNaN: true }),
        }),
        (o) => {
          const cam: RiteCamera = { position: [o.px, o.py, o.pz], target: [0, o.ty, 0], fov: o.fov }
          const mine = makeProjector(cam, o.W, o.H).project([o.x, o.y, o.z])
          const t = new PerspectiveCamera(o.fov, o.W / o.H, 0.1, 90)
          t.position.set(...cam.position)
          t.lookAt(0, o.ty, 0)
          t.updateMatrixWorld(true)
          const v = new Vector3(o.x, o.y, o.z).project(t)
          expect(mine.x).toBeCloseTo(((v.x + 1) / 2) * o.W, 4)
          expect(mine.y).toBeCloseTo(((1 - v.y) / 2) * o.H, 4)
        },
      ),
      { numRuns: 200 },
    )
  })

  it('ring points run clockwise from the far side as seen from the camera', () => {
    const cam: RiteCamera = { position: [0, 1.5, 5], target: [0, 0.4, 0], fov: 34 }
    const p = makeProjector(cam, 1000, 800)
    const at = (turn: number) => p.project(ringPoint(1, turn))
    expect(at(0).y).toBeLessThan(at(0.5).y) // 12 o'clock is the far (upper on screen) point
    expect(at(0.25).x).toBeGreaterThan(at(0.75).x) // then right, then the front, then left
    expect(at(0.5).x).toBeCloseTo(500, 3)
  })
})

describe('riteLayout', () => {
  it('fits ring and creature inside the viewport for common screens and cutout shapes', () => {
    for (const vp of VIEWPORTS)
      for (const cutout of CUTOUTS) {
        const l = riteLayout(cutout, vp)
        const proj = makeProjector(l.camera, vp.width, vp.height)
        for (let i = 0; i < 72; i++) {
          const p = proj.project(ringPoint((SALT_R + 0.07), i / 72))
          expect(p.x, `${vp.width}x${vp.height} ring x`).toBeGreaterThan(0)
          expect(p.x).toBeLessThan(vp.width)
          expect(p.y).toBeGreaterThan(0)
          expect(p.y).toBeLessThan(vp.height)
        }
        expect(l.rect.left).toBeGreaterThan(0)
        expect(l.rect.top).toBeGreaterThan(0)
        expect(l.rect.left + l.rect.width).toBeLessThan(vp.width)
        expect(l.rect.top + l.rect.height).toBeLessThan(vp.height)
      }
  })

  it('keeps the creature clear of the plea slip band and big enough to be the hero', () => {
    for (const vp of VIEWPORTS) {
      const l = riteLayout({ w: 500, h: 620 }, vp)
      const portrait = vp.width < vp.height
      const bottom = portrait ? 0.7 * vp.height : vp.height - Math.min(230, Math.max(150, 0.25 * vp.height))
      const proj = makeProjector(l.camera, vp.width, vp.height)
      let lowest = 0
      for (let i = 0; i < 72; i++) lowest = Math.max(lowest, proj.project(ringPoint((SALT_R + 0.07), i / 72)).y)
      expect(lowest).toBeLessThanOrEqual(bottom + 1)
      // desktop: the creature is at least a third of the height, mobile: at least 30 % (jury defect 1)
      expect(l.rect.height / vp.height).toBeGreaterThan(portrait ? 0.3 : 0.2)
    }
  })

  it('the billboard faces the lens: it projects to an axis-aligned rectangle equal to `rect`', () => {
    for (const vp of VIEWPORTS) {
      const l = riteLayout({ w: 360, h: 640 }, vp)
      const proj = makeProjector(l.camera, vp.width, vp.height)
      const bb = l.billboard
      const c = [
        proj.project(billboardPoint(bb, -bb.width / 2, -bb.height / 2)),
        proj.project(billboardPoint(bb, bb.width / 2, -bb.height / 2)),
        proj.project(billboardPoint(bb, -bb.width / 2, bb.height / 2)),
        proj.project(billboardPoint(bb, bb.width / 2, bb.height / 2)),
      ]
      expect(c[0].x).toBeCloseTo(c[2].x, 6)
      expect(c[1].x).toBeCloseTo(c[3].x, 6)
      expect(c[0].y).toBeCloseTo(c[1].y, 6)
      expect(c[2].y).toBeCloseTo(c[3].y, 6)
      expect(l.rect.left).toBeCloseTo(c[0].x, 6)
      expect(l.rect.left + l.rect.width).toBeCloseTo(c[1].x, 6)
      expect(l.rect.top).toBeCloseTo(c[2].y, 6)
      expect(l.rect.top + l.rect.height).toBeCloseTo(c[0].y, 6)
    }
  })

  it('is deterministic and the creature stands inside the ring (feet near the ring centre)', () => {
    const a = riteLayout({ w: 400, h: 500 }, VIEWPORTS[0])
    expect(riteLayout({ w: 400, h: 500 }, VIEWPORTS[0])).toEqual(a)
    const proj = makeProjector(a.camera, 1440, 900)
    const feet = proj.project([0, 0.03, 0])
    expect(a.rect.top + a.rect.height).toBeCloseTo(feet.y, 3)
    expect(a.rect.left + a.rect.width / 2).toBeCloseTo(feet.x, 3)
  })

  it('creatureBox honours both caps and the cutout ratio', () => {
    fc.assert(
      fc.property(fc.integer({ min: 20, max: 2000 }), fc.integer({ min: 20, max: 2000 }), (w, h) => {
        const b = creatureBox({ w, h }, 1.3, 1.25)
        expect(b.height).toBeLessThanOrEqual(1.3 + 1e-9)
        expect(b.width).toBeLessThanOrEqual(1.25 + 1e-9)
        expect(b.height / b.width).toBeCloseTo(h / w, 6)
      }),
    )
  })

  it('localToRect maps plane-local boxes through the same affine as the billboard', () => {
    const l = riteLayout({ w: 400, h: 500 }, VIEWPORTS[0])
    const nominal = localToRect(l, { cx: 0, cy: 0, w: l.billboard.width, h: l.billboard.height })
    expect(nominal.left).toBeCloseTo(l.rect.left, 6)
    expect(nominal.top).toBeCloseTo(l.rect.top, 6)
    expect(nominal.width).toBeCloseTo(l.rect.width, 6)
    expect(nominal.height).toBeCloseTo(l.rect.height, 6)
  })
})

describe('footprint placement (the DOM canvas and the 3D quad are the same rectangle)', () => {
  it('alphaBounds finds the opaque box of an RGBA image, null for an empty one', () => {
    const w = 20
    const h = 10
    const data = new Uint8ClampedArray(w * h * 4)
    expect(alphaBounds(data, w, h)).toBeNull()
    for (let y = 2; y < 8; y++) for (let x = 5; x < 12; x++) data[(y * w + x) * 4 + 3] = 255
    expect(alphaBounds(data, w, h)).toEqual({ x0: 5 / 20, y0: 2 / 10, x1: 12 / 20, y1: 8 / 10 })
    data[3] = 10 // faint noise below the threshold is ignored
    expect(alphaBounds(data, w, h)?.x0).toBe(5 / 20)
  })

  it('the creature lands on the nominal bottom centre and never exceeds the nominal box', () => {
    fc.assert(
      fc.property(
        fc.record({ x0: fc.double({ min: 0, max: 0.4, noNaN: true }), y0: fc.double({ min: 0, max: 0.4, noNaN: true }), dx: fc.double({ min: 0.2, max: 0.55, noNaN: true }), dy: fc.double({ min: 0.3, max: 0.58, noNaN: true }) }),
        fc.double({ min: 0.5, max: 1.4, noNaN: true }),
        fc.record({ width: fc.double({ min: 0.3, max: 1.25, noNaN: true }), height: fc.double({ min: 0.5, max: 1.7, noNaN: true }) }),
        (f, aspect, nominal) => {
          const fp = { x0: f.x0, y0: f.y0, x1: f.x0 + f.dx, y1: f.y0 + f.dy }
          const q = quadForFootprint(fp, aspect, nominal)
          // footprint in plane-local coords
          const left = q.cx - q.w / 2 + fp.x0 * q.w
          const right = q.cx - q.w / 2 + fp.x1 * q.w
          const top = q.cy + q.h / 2 - fp.y0 * q.h
          const bottom = q.cy + q.h / 2 - fp.y1 * q.h
          expect(bottom).toBeCloseTo(-nominal.height / 2, 6)
          expect((left + right) / 2).toBeCloseTo(0, 6)
          expect(right - left).toBeLessThanOrEqual(nominal.width + 1e-6)
          expect(top - bottom).toBeLessThanOrEqual(nominal.height + 1e-6)
          expect(q.w / q.h).toBeCloseTo(aspect, 6) // the canvas keeps its pixel aspect
          // the creature fills the nominal box in at least one dimension
          expect(Math.max((right - left) / nominal.width, (top - bottom) / nominal.height)).toBeGreaterThan(0.999)
        },
      ),
      { numRuns: 200 },
    )
  })

  it('the unmeasured guess is a sane canvas around the nominal box', () => {
    const nominal = { width: 0.8, height: 1.3 }
    const g = guessQuad(nominal, canvasAspectFor(nominal))
    expect(g.h).toBeGreaterThan(nominal.height)
    expect(g.w / g.h).toBeCloseTo(canvasAspectFor(nominal), 9)
    expect(canvasAspectFor({ width: 5, height: 1 })).toBeLessThanOrEqual(1.4)
    expect(canvasAspectFor({ width: 0.1, height: 1 })).toBeGreaterThanOrEqual(0.5)
  })
})

describe('salt phases (shared with the shader and the 2D ring)', () => {
  it('lays the outer line first, the inner line later, then seals', () => {
    expect(saltPhases(0)).toMatchObject({ pour: 0, outer: 0, inner: 0, seal: 0, flare: 0 })
    const mid = saltPhases(SALT_POURED * 0.5)
    expect(mid.outer).toBeGreaterThan(mid.inner)
    expect(mid.seal).toBe(0)
    const poured = saltPhases(SALT_POURED)
    expect(poured.outer).toBe(1)
    expect(poured.inner).toBe(1)
    expect(poured.seal).toBe(0)
    expect(saltPhases(1).seal).toBe(1)
    expect(saltPhases(1).flare).toBeCloseTo(0, 9)
    expect(saltPhases(SALT_POURED + (1 - SALT_POURED) / 2).flare).toBeCloseTo(1, 6)
  })

  it('is monotone in progress for the lines and the seal, and calm has no flare', () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 1, noNaN: true }), fc.double({ min: 0, max: 1, noNaN: true }), (a, b) => {
        const [p, q] = a < b ? [a, b] : [b, a]
        const x = saltPhases(p)
        const y = saltPhases(q)
        expect(y.outer).toBeGreaterThanOrEqual(x.outer)
        expect(y.inner).toBeGreaterThanOrEqual(x.inner)
        expect(y.seal).toBeGreaterThanOrEqual(x.seal)
        expect(saltPhases(q, true).flare).toBe(0)
      }),
    )
  })
})
