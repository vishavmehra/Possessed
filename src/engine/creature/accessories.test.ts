/**
 * Accessory anchoring + secondary motion + sprite art bounds. The maths is pure, so every claim here is checked
 * without a browser: placements follow the face layout (rotation, scale) and the real silhouette (flat lid, dome,
 * narrow cap), motion stays bounded for any pose, and every painter stays inside its sprite rectangle.
 */
import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { ACCESSORY_IDS, PERSONALITY_LIST } from '@shared/personalities'
import { FACE_GEOMETRY, layoutFace, type FaceLayout } from '../rig/face'
import { deformPoint, type AlphaMask } from '../rig/mesh'
import {
  ACCESSORY_KINDS,
  CHAIN_HOOK,
  CHAIN_LENGTH,
  EYE_LINE_Y,
  MONOCLE_CENTER,
  PARTS_OF,
  SPRITE_RECTS,
  faceToRig,
  headFrame,
  isAccessoryKind,
  motionInput,
  normalizeAccessories,
  partMotion,
  partPoint,
  placeAccessories,
  placementsBounds,
  probeFromFace,
  probeFromMask,
  resolvePart,
  type MotionInput,
  type PartId,
  type SilhouetteProbe,
} from './accessories'
import { SPRITE_PX, paintPart, spriteSize, type SpriteCtx } from './accessorySprites'

/* ───────── synthetic silhouettes (alpha masks, top row first) ───────── */

const ASPECT = 0.8
const MW = 160
const MH = 200

function maskOf(inside: (u: number, v: number) => boolean): AlphaMask {
  const alpha = new Uint8Array(MW * MH)
  for (let r = 0; r < MH; r++) for (let c = 0; c < MW; c++) alpha[r * MW + c] = inside((c + 0.5) / MW, (r + 0.5) / MH) ? 255 : 0
  return { width: MW, height: MH, alpha }
}
/** flat lid: a rectangle */
const lidMask = () => maskOf((u, v) => u > 0.1 && u < 0.9 && v > 0.12 && v < 0.98)
/** dome: rectangle capped by a half ellipse */
const domeMask = () => maskOf((u, v) => (u > 0.1 && u < 0.9 && v > 0.4 && v < 0.98) || (v <= 0.4 && v > 0.04 && ((u - 0.5) / 0.4) ** 2 + ((v - 0.4) / 0.36) ** 2 < 1))
/** bottle: wide body, narrow cap on top */
const bottleMask = () => maskOf((u, v) => (u > 0.12 && u < 0.88 && v > 0.45 && v < 0.98) || (u > 0.4 && u < 0.6 && v > 0.08 && v <= 0.45))

const anchor = (x: number, y: number, scale: number, rotation = 0) => ({ x, y, scale, rotation })
const layoutOn = (_mask: AlphaMask, a: ReturnType<typeof anchor>): FaceLayout => layoutFace(a, ASPECT, null)

describe('accessory kinds', () => {
  it('draws exactly the shared accessory ids, and every curse accessory', () => {
    expect([...ACCESSORY_IDS].sort()).toEqual([...ACCESSORY_KINDS].sort())
    for (const p of PERSONALITY_LIST) for (const a of p.cursed.appearance.addAccessories) expect(isAccessoryKind(a), `${p.id} curse adds ${a}`).toBe(true)
  })

  it('normalises persisted ids: unknown dropped, duplicates merged, canonical order', () => {
    expect(normalizeAccessories(['monocle', 'tophat', 'crown', 'crown', 7, null, 'horns'])).toEqual(['horns', 'crown', 'monocle'])
    expect(normalizeAccessories([])).toEqual([])
    expect(normalizeAccessories(undefined)).toEqual([])
  })

  it('every kind has parts with a sprite rectangle that contains the anchor', () => {
    for (const k of ACCESSORY_KINDS) {
      expect(PARTS_OF[k].length).toBeGreaterThan(0)
      for (const part of PARTS_OF[k]) {
        const r = SPRITE_RECTS[part]
        expect(r.x0).toBeLessThan(0 + 1e-9)
        expect(r.x1).toBeGreaterThan(0 - 1e-9)
        expect(r.y1).toBeGreaterThan(0)
        expect(r.nx).toBeGreaterThan(0)
        expect(r.ny).toBeGreaterThan(0)
      }
    }
  })
})

describe('silhouette probe', () => {
  const probe = probeFromMask(lidMask(), ASPECT)
  it('reads top, bottom and row extent in rig space (x right, y up, image 1 tall)', () => {
    // rectangle: v from 0.12 to 0.98 → y from 0.88 down to 0.02; u 0.1..0.9 of the width 0.8
    expect(probe.topAt(0)).toBeCloseTo(0.88, 2)
    expect(probe.bottomAt(0)).toBeCloseTo(0.02, 2)
    const e = probe.extentAt(0.5)!
    expect(e.x0).toBeCloseTo((0.1 - 0.5) * ASPECT, 2)
    expect(e.x1).toBeCloseTo((0.9 - 0.5) * ASPECT, 2)
  })
  it('returns null outside the product', () => {
    expect(probe.topAt(0.39)).toBeNull() // right of the lid (x = 0.32 is the edge)
    expect(probe.topAt(-5)).toBeNull()
    expect(probe.extentAt(0.995)).toBeNull()
  })
  it('ignores a one-pixel speck above the head', () => {
    const m = lidMask()
    m.alpha[2 * MW + 80] = 255 // lone pixel near the very top
    expect(probeFromMask(m, ASPECT).topAt(0.0)).toBeCloseTo(0.88, 2)
  })
})

describe('face gear anchors to the face layout', () => {
  const mask = lidMask()
  const probe = probeFromMask(mask, ASPECT)

  it('sunglasses sit on the eye line, scaled and rotated with the face', () => {
    const layout = layoutOn(mask, anchor(0.5, 0.5, 0.4, 0.3))
    const [g] = placeAccessories(['sunglasses'], layout, probe)
    const at = faceToRig(layout, 0, EYE_LINE_Y)
    expect(g!.part).toBe('sunglasses')
    expect(g!.x).toBeCloseTo(at.x, 9)
    expect(g!.y).toBeCloseTo(at.y, 9)
    expect(g!.scale).toBeCloseTo(layout.size, 9)
    expect(g!.rot).toBeCloseTo(layout.rotation, 9)
  })

  it('the lens centres land exactly on the two eyes (sprite local ±0.235 = f-space eye x)', () => {
    const layout = layoutOn(mask, anchor(0.45, 0.55, 0.36, -0.2))
    const [g] = placeAccessories(['sunglasses'], layout, probe)
    for (const side of [-1, 1]) {
      const lens = partPoint(g!, side * FACE_GEOMETRY.eye.x, 0.002)
      const eye = faceToRig(layout, side * FACE_GEOMETRY.eye.x, FACE_GEOMETRY.eye.y)
      expect(lens.x).toBeCloseTo(eye.x, 9)
      expect(lens.y).toBeCloseTo(eye.y, 9)
    }
  })

  it('the monocle ring is centred on the viewer-right eye and its chain hangs from the ring hook', () => {
    const layout = layoutOn(mask, anchor(0.5, 0.55, 0.4, 0.1))
    const parts = placeAccessories(['monocle'], layout, probe)
    const ring = parts.find((p) => p.part === 'monocle')!
    const chain = parts.find((p) => p.part === 'chain')!
    const eye = faceToRig(layout, FACE_GEOMETRY.eye.x, FACE_GEOMETRY.eye.y)
    expect(Math.hypot(ring.x - eye.x, ring.y - eye.y)).toBeLessThan(layout.size * 0.01)
    const hook = faceToRig(layout, CHAIN_HOOK.x, CHAIN_HOOK.y)
    expect(chain.x).toBeCloseTo(hook.x, 9)
    expect(chain.y).toBeCloseTo(hook.y, 9)
    // the chain is drawn under the ring so the ring's outline covers the join
    expect(parts.indexOf(chain)).toBeLessThan(parts.indexOf(ring))
    expect(MONOCLE_CENTER.x).toBeGreaterThan(0)
  })

  it('a squat creature gets a shorter chain; a tall one the nominal length', () => {
    const tall = probeFromMask(maskOf((u, v) => u > 0.1 && u < 0.9 && v > 0.02 && v < 0.98), ASPECT)
    const squat = probeFromMask(maskOf((u, v) => u > 0.1 && u < 0.9 && v > 0.02 && v < 0.62), ASPECT)
    const layout = layoutOn(mask, anchor(0.5, 0.45, 0.4))
    const lengthOf = (p: SilhouetteProbe) => placeAccessories(['monocle'], layout, p).find((x) => x.part === 'chain')!.scale / layout.size
    expect(lengthOf(tall)).toBeCloseTo(1, 6)
    expect(lengthOf(squat)).toBeLessThan(lengthOf(tall))
    expect(lengthOf(squat)).toBeGreaterThanOrEqual(0.5)
    expect(CHAIN_LENGTH).toBeGreaterThan(0)
  })

  it('anchors follow the body deformation: the same point of the product, squashed or leaning', () => {
    // the layer feeds placement vertices through rig deformPoint; an anchor on the product therefore moves exactly like
    // the face centre does (identity at rest, monotone in height)
    const layout = layoutOn(mask, anchor(0.5, 0.5, 0.4))
    const [g] = placeAccessories(['sunglasses'], layout, probe)
    const rig = { pivot: { x: 0, y: 0.02 }, height: 0.96 } as never
    const rest = deformPoint(rig, {}, g!.x, g!.y)
    expect(rest.x).toBeCloseTo(g!.x, 9)
    expect(rest.y).toBeCloseTo(g!.y, 9)
    const stretched = deformPoint(rig, { squash: 1 }, g!.x, g!.y)
    expect(stretched.y).toBeGreaterThan(g!.y)
  })
})

describe('head gear sits on the real silhouette', () => {
  const layoutFor = (mask: AlphaMask) => layoutOn(mask, anchor(0.5, 0.55, 0.4))

  it('crown rests on a flat lid: centred, level, base at the top edge, above the face', () => {
    const mask = lidMask()
    const probe = probeFromMask(mask, ASPECT)
    const layout = layoutFor(mask)
    const [c] = placeAccessories(['crown'], layout, probe)
    expect(c!.part).toBe('crown')
    expect(c!.rot).toBeCloseTo(0, 6)
    expect(c!.x).toBeCloseTo(0, 1)
    const top = probe.topAt(0)!
    expect(c!.y).toBeLessThanOrEqual(top)
    expect(c!.y).toBeGreaterThan(top - 0.05 * c!.scale - 0.02)
    expect(c!.y).toBeGreaterThan(layout.cy + 0.4 * layout.size)
  })

  it('crown sinks onto a dome instead of balancing on its apex, and tilts with a slanted top', () => {
    const flat = placeAccessories(['crown'], layoutFor(lidMask()), probeFromMask(lidMask(), ASPECT))[0]!
    const dome = probeFromMask(domeMask(), ASPECT)
    const d = placeAccessories(['crown'], layoutFor(domeMask()), dome)[0]!
    const apex = dome.topAt(0)!
    expect(d.y).toBeLessThan(apex)
    expect(apex - d.y).toBeGreaterThan(flat.scale * CROWN_SINK_FLOOR)
    // a roof sloping up to the right tips the crown counter-clockwise (positive rotation)
    const slope = probeFromMask(maskOf((u, v) => u > 0.1 && u < 0.9 && v > 0.1 + (0.9 - u) * 0.12 && v < 0.98), ASPECT)
    const s = placeAccessories(['crown'], layoutFor(lidMask()), slope)[0]!
    expect(s.rot).toBeGreaterThan(0.02)
    expect(Math.abs(s.rot)).toBeLessThanOrEqual(0.35)
  })

  it('a crown on a pointed head settles down onto its shoulders instead of balancing on the tip', () => {
    const cone = maskOf((u, v) => v > 0.08 && v < 0.98 && Math.abs(u - 0.5) < (v - 0.08) * 0.9 + 0.01)
    const probe = probeFromMask(cone, ASPECT)
    const layout = layoutFor(cone)
    const [c] = placeAccessories(['crown'], layout, probe)
    const apex = probe.topAt(0)!
    expect(c!.y).toBeLessThan(apex - 0.1 * layout.size)
    // ...and at that height the head is about as wide as the crown
    const e = probe.extentAt(c!.y)!
    expect(e.x1 - e.x0).toBeGreaterThan(0.6 * c!.scale)
  })

  it('crown width follows the head width, never more than 1.3 face widths', () => {
    const layout = layoutFor(lidMask())
    const wide = placeAccessories(['crown'], layout, probeFromMask(lidMask(), ASPECT))[0]!
    const cap = placeAccessories(['crown'], layout, probeFromMask(bottleMask(), ASPECT))[0]!
    expect(wide.scale).toBeLessThanOrEqual(1.3 * layout.size + 1e-9)
    expect(cap.scale).toBeLessThan(wide.scale + 1e-9)
    expect(cap.scale).toBeGreaterThanOrEqual(0.65 * 0.84 * layout.size - 1e-9)
  })

  it('horns are mirror images on a symmetric head: opposite sides, same height, outward lean', () => {
    const mask = lidMask()
    const layout = layoutFor(mask)
    const horns = placeAccessories(['horns'], layout, probeFromMask(mask, ASPECT))
    const L = horns.find((h) => h.part === 'hornL')!
    const R = horns.find((h) => h.part === 'hornR')!
    expect(L.x).toBeLessThan(R.x)
    expect(L.x + R.x).toBeCloseTo(0, 2)
    expect(L.y).toBeCloseTo(R.y, 6)
    expect(L.rot).toBeCloseTo(-R.rot, 6)
    expect(R.rot).toBeLessThan(0) // right horn leans right (clockwise)
    expect(L.scale).toBeCloseTo(R.scale, 9)
  })

  it('horns on a narrow cap walk in to the nearest opaque column instead of floating in the air', () => {
    const mask = bottleMask()
    const probe = probeFromMask(mask, ASPECT)
    const layout = layoutFor(mask)
    const horns = placeAccessories(['horns'], layout, probe)
    for (const h of horns) {
      const top = probe.topAt(h.x)
      expect(top, `horn at x=${h.x}`).not.toBeNull()
      expect(Math.abs(h.y - (top as number))).toBeLessThan(0.05 * h.scale + 1e-6)
    }
  })

  it('crown + horns together: the crown shrinks and the horns spread so they do not collide', () => {
    const mask = lidMask()
    const probe = probeFromMask(mask, ASPECT)
    const layout = layoutFor(mask)
    const crownAlone = placeAccessories(['crown'], layout, probe)[0]!
    const both = placeAccessories(['crown', 'horns'], layout, probe)
    const crown = both.find((p) => p.part === 'crown')!
    const hornsAlone = placeAccessories(['horns'], layout, probe)
    const hornR = both.find((p) => p.part === 'hornR')!
    expect(crown.scale).toBeLessThan(crownAlone.scale)
    expect(hornR.x).toBeGreaterThan(hornsAlone.find((p) => p.part === 'hornR')!.x)
    // horns are drawn behind the crown
    expect(both.indexOf(both.find((p) => p.part === 'hornR')!)).toBeLessThan(both.indexOf(crown))
  })

  it('without a mask a stand-in head still places everything near the face (2D fallback)', () => {
    const layout = layoutOn(lidMask(), anchor(0.5, 0.5, 0.4))
    const parts = placeAccessories(['crown', 'horns'], layout, probeFromFace(layout))
    for (const p of parts) {
      expect(Number.isFinite(p.x + p.y + p.scale + p.rot)).toBe(true)
      expect(p.y).toBeGreaterThan(layout.cy)
    }
  })

  it('head frame never sits below the brow line, even for a degenerate mask', () => {
    const layout = layoutOn(lidMask(), anchor(0.5, 0.5, 0.4))
    const empty = probeFromMask({ width: 8, height: 8, alpha: new Uint8Array(64) }, ASPECT)
    expect(headFrame(layout, empty).topY).toBeGreaterThanOrEqual(layout.cy + 0.5 * layout.size)
  })
})

const CROWN_SINK_FLOOR = 0.01

describe('placement properties (random faces, any silhouette)', () => {
  const masks = [lidMask(), domeMask(), bottleMask()]
  it('is deterministic, finite, back-to-front sorted, and its bounds contain every anchor', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 2 }),
        fc.double({ min: 0.3, max: 0.7, noNaN: true }),
        fc.double({ min: 0.3, max: 0.7, noNaN: true }),
        fc.double({ min: 0.15, max: 0.6, noNaN: true }),
        fc.double({ min: -0.8, max: 0.8, noNaN: true }),
        fc.subarray([...ACCESSORY_KINDS]),
        (mi, x, y, scale, rot, kinds) => {
          const mask = masks[mi]!
          const probe = probeFromMask(mask, ASPECT)
          const layout = layoutOn(mask, anchor(x, y, scale, rot))
          const a = placeAccessories(kinds, layout, probe)
          const b = placeAccessories(kinds, layout, probe)
          expect(a).toEqual(b)
          expect(a.length).toBe(kinds.reduce((n, k) => n + PARTS_OF[k].length, 0))
          for (let i = 0; i < a.length; i++) {
            const p = a[i]!
            expect(Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.scale) && Number.isFinite(p.rot)).toBe(true)
            expect(p.scale).toBeGreaterThan(0)
            if (i > 0) expect(p.order).toBeGreaterThanOrEqual(a[i - 1]!.order)
          }
          const box = placementsBounds(a)
          if (a.length === 0) expect(box).toBeNull()
          else for (const p of a) expect(p.x >= box!.minX && p.x <= box!.maxX && p.y >= box!.minY && p.y <= box!.maxY).toBe(true)
        },
      ),
      { numRuns: 150 },
    )
  })
})

describe('secondary motion', () => {
  const input = fc.record({
    lean: fc.double({ min: -1, max: 1, noNaN: true }),
    wobble: fc.double({ min: -1, max: 1, noNaN: true }),
    breath: fc.double({ min: 0, max: 1, noNaN: true }),
    mouthOpen: fc.double({ min: 0, max: 1, noNaN: true }),
    browRaise: fc.double({ min: -1, max: 1, noNaN: true }),
    browAngle: fc.double({ min: -1, max: 1, noNaN: true }),
    surprise: fc.double({ min: 0, max: 1, noNaN: true }),
  })
  const parts: PartId[] = ['crown', 'hornL', 'hornR', 'sunglasses', 'monocle', 'chain']

  it('is bounded for every pose: shift <= 0.1 face widths, tilt <= 0.6 rad, scale in [0.95, 1.06]', () => {
    fc.assert(
      fc.property(input, fc.constantFrom(...parts), (m: MotionInput, part) => {
        const r = partMotion(part, m)
        expect(Math.abs(r.dx)).toBeLessThanOrEqual(0.1)
        expect(Math.abs(r.dy)).toBeLessThanOrEqual(0.1)
        expect(Math.abs(r.rot)).toBeLessThanOrEqual(0.6)
        expect(r.sc).toBeGreaterThanOrEqual(0.95)
        expect(r.sc).toBeLessThanOrEqual(1.06)
      }),
      { numRuns: 300 },
    )
  })

  it('is exactly neutral at rest (a still creature wears its accessories still)', () => {
    const idle = motionInput({ lean: 0, wobble: 0, breath: 0.4, mouthOpen: 0 }, null)
    for (const p of parts) {
      const r = partMotion(p, idle)
      expect(r.dx).toBe(0)
      expect(r.sc).toBe(1)
      expect(Math.abs(r.dy)).toBeLessThan(1e-9)
      expect(Math.abs(r.rot)).toBeLessThan(1e-9)
    }
  })

  it('reacts the right way: brows push the sunglasses up, the chain swings against the lean, anger flares the horns', () => {
    const base = motionInput({}, null)
    expect(partMotion('sunglasses', { ...base, browRaise: 1 }).dy).toBeGreaterThan(partMotion('sunglasses', { ...base, browRaise: 0 }).dy)
    expect(partMotion('sunglasses', { ...base, browRaise: -1 }).dy).toBeLessThan(0)
    expect(partMotion('chain', { ...base, lean: 1 }).rot).toBeLessThan(0)
    expect(partMotion('chain', { ...base, lean: -1 }).rot).toBeGreaterThan(0)
    expect(partMotion('monocle', { ...base, surprise: 1 }).dy).toBeLessThan(0)
    const angry = { ...base, browAngle: 1 }
    // horns tip outward: the left one counter-clockwise, the right one clockwise
    expect(partMotion('hornL', angry).rot).toBeGreaterThan(0)
    expect(partMotion('hornR', angry).rot).toBeLessThan(0)
  })

  it('sanitises hostile pose values (NaN and Infinity become neutral, out-of-range values clamp)', () => {
    const m = motionInput({ lean: NaN, wobble: Infinity, breath: -4, mouthOpen: 9 }, {
      brows: [
        { raise: 9, angle: -9, curve: 0 },
        { raise: 9, angle: -9, curve: 0 },
      ],
      eyes: [
        { open: 1, upper: 0, lower: 0, tilt: 0, scale: 1 },
        { open: 1, upper: 0, lower: 0, tilt: 0, scale: 7 },
      ],
    })
    expect(m).toEqual({ lean: 0, wobble: 0, breath: 0, mouthOpen: 1, browRaise: 1, browAngle: -1, surprise: 1 })
  })

  it('resolvePart rotates the face-frame shift with the face and keeps the scale multiplier', () => {
    const p = { kind: 'sunglasses' as const, part: 'sunglasses' as const, x: 1, y: 2, scale: 0.4, rot: 0.5, order: 4 }
    const r = resolvePart(p, { size: 0.5, rotation: Math.PI / 2 }, { dx: 0, dy: 0.1, rot: 0.2, sc: 1.05 })
    // "up in the face frame" for a face turned 90° CCW points to −x in rig space
    expect(r.x).toBeCloseTo(1 - 0.05, 9)
    expect(r.y).toBeCloseTo(2, 9)
    expect(r.rot).toBeCloseTo(0.7, 9)
    expect(r.scale).toBeCloseTo(0.42, 9)
  })
})

/* ───────── sprite art stays inside its rectangle ───────── */

interface Box {
  x0: number
  y0: number
  x1: number
  y1: number
}

/** A recording 2D context: tracks translate/scale and the bounding box of everything stroked or filled (stroke width included). */
function recordingCtx() {
  const stack: { tx: number; ty: number; sx: number; sy: number }[] = []
  let m = { tx: 0, ty: 0, sx: 1, sy: 1 }
  let path: Box | null = null
  const total: Box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }
  const props: Record<string, unknown> = { lineWidth: 1, globalAlpha: 1 }
  const addPt = (x: number, y: number) => {
    expect(Number.isFinite(x) && Number.isFinite(y), `non-finite path point (${x}, ${y})`).toBe(true)
    const X = m.tx + x * m.sx
    const Y = m.ty + y * m.sy
    path = path ?? { x0: X, y0: Y, x1: X, y1: Y }
    path.x0 = Math.min(path.x0, X)
    path.y0 = Math.min(path.y0, Y)
    path.x1 = Math.max(path.x1, X)
    path.y1 = Math.max(path.y1, Y)
  }
  const commit = (grow: number) => {
    if (!path) return
    total.x0 = Math.min(total.x0, path.x0 - grow)
    total.y0 = Math.min(total.y0, path.y0 - grow)
    total.x1 = Math.max(total.x1, path.x1 + grow)
    total.y1 = Math.max(total.y1, path.y1 + grow)
  }
  const gradient = () => ({ addColorStop: () => undefined })
  const impl: Record<string, (...a: number[]) => unknown> = {
    save: () => stack.push({ ...m }),
    restore: () => {
      m = stack.pop() ?? m
    },
    translate: (x, y) => {
      m = { ...m, tx: m.tx + x * m.sx, ty: m.ty + y * m.sy }
    },
    scale: (x, y) => {
      m = { ...m, sx: m.sx * x!, sy: m.sy * y! }
    },
    beginPath: () => {
      path = null
    },
    closePath: () => undefined,
    moveTo: (x, y) => addPt(x!, y!),
    lineTo: (x, y) => addPt(x!, y!),
    quadraticCurveTo: (a, b, x, y) => (addPt(a!, b!), addPt(x!, y!)),
    bezierCurveTo: (a, b, c, d, x, y) => (addPt(a!, b!), addPt(c!, d!), addPt(x!, y!)),
    arcTo: (a, b, x, y) => (addPt(a!, b!), addPt(x!, y!)),
    arc: (x, y, r) => (addPt(x! - r!, y! - r!), addPt(x! + r!, y! + r!)),
    ellipse: (x, y, rx, ry, rot) => {
      const r = Math.max(rx!, ry!)
      void rot
      addPt(x! - r, y! - r)
      addPt(x! + r, y! + r)
    },
    rect: (x, y, w, h) => (addPt(x!, y!), addPt(x! + w!, y! + h!)),
    fillRect: (x, y, w, h) => {
      path = null
      addPt(x!, y!)
      addPt(x! + w!, y! + h!)
      commit(0)
    },
    fill: () => commit(0),
    stroke: () => commit((Number(props.lineWidth) * Math.abs(m.sx)) / 2),
    clip: () => undefined,
    createLinearGradient: gradient,
    createRadialGradient: gradient,
  }
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (_t, k: string) => (k in impl ? impl[k] : props[k]),
    set: (_t, k: string, v) => {
      props[k] = v
      return true
    },
  }) as unknown as SpriteCtx
  return { ctx, total }
}

describe('sprite art', () => {
  const parts = Object.keys(SPRITE_RECTS) as PartId[]
  for (const part of parts)
    for (const cursed of [false, true])
      it(`${part} (${cursed ? 'cursed' : 'living'}) paints something, finite, inside its sprite rectangle`, () => {
        const { ctx, total } = recordingCtx()
        paintPart(ctx, part, cursed)
        const r = SPRITE_RECTS[part]
        expect(total.x1).toBeGreaterThan(total.x0) // it drew
        const eps = 1e-6
        expect(total.x0, `${part} left edge`).toBeGreaterThanOrEqual(r.x0 - eps)
        expect(total.x1, `${part} right edge`).toBeLessThanOrEqual(r.x1 + eps)
        expect(total.y0, `${part} bottom edge`).toBeGreaterThanOrEqual(r.y0 - eps)
        expect(total.y1, `${part} top edge`).toBeLessThanOrEqual(r.y1 + eps)
      })

  it('sprite canvases have sane sizes (both looks side by side must fit a 4096 texture)', () => {
    for (const part of parts) {
      const s = spriteSize(part)
      expect(s.w).toBeGreaterThan(64)
      expect(s.h).toBeGreaterThan(64)
      expect(s.w * 2).toBeLessThanOrEqual(4096)
      expect(s.h).toBeLessThanOrEqual(4096)
      expect(SPRITE_PX[part]).toBeGreaterThan(0)
    }
  })
})
