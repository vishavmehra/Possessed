/**
 * Creature accessories (crown, horns, sunglasses, monocle): WHERE they sit and HOW they move. Pure + DOM-free, so the
 * anchoring maths is unit- and property-tested (accessories.test.ts). Drawing lives in accessorySprites.ts (canvas art),
 * rendering in accessoryLayer.ts (WebGL, deformed with the body) and the 2D reel fallback in reel/stubCreature.ts.
 *
 * Every accessory is built from PARTS. A part is a sprite quad with an anchor point, a uniform scale and a rotation,
 * all in RIG SPACE (see rig/mesh.ts: full image 1 unit tall, x right, y up).
 *  - face gear (sunglasses, monocle, chain) hangs off the face layout in f-space (unit = face width, rotates with the face);
 *  - head gear (crown, horns) sits on the product's real silhouette: the highest opaque pixels above the face, read from
 *    the same alpha mask the rig is built from, so a crown rests on a dome, a bottle cap or a flat lid instead of floating.
 *
 * Secondary motion (crown bobs when it talks, sunglasses ride up on raised brows, the monocle jumps when the eyes
 * widen, the chain swings against the lean) is a pure function of the pose channels, so the picture stays a pure
 * function of the pose (contracts.ts) and reduced motion is honoured for free: the animator already damps those channels.
 */
import { FACE_GEOMETRY, type FaceLayout, type FaceState } from '../rig/face'
import { clamp, clamp01 } from '../rig/math'
import type { AlphaMask } from '../rig/mesh'

/* ───────────────────────── kinds ───────────────────────── */

/** Back-to-front draw order. The ids match shared/personalities ACCESSORY_IDS (asserted in accessories.test.ts). */
export const ACCESSORY_KINDS = ['horns', 'crown', 'sunglasses', 'monocle'] as const
export type AccessoryKind = (typeof ACCESSORY_KINDS)[number]

export const isAccessoryKind = (v: unknown): v is AccessoryKind => typeof v === 'string' && (ACCESSORY_KINDS as readonly string[]).includes(v)

/** Persisted ids → the kinds we can draw: unknown ids ignored, duplicates dropped, canonical (back-to-front) order. */
export function normalizeAccessories(ids: readonly unknown[] | null | undefined): AccessoryKind[] {
  if (!ids) return []
  const set = new Set(ids.filter(isAccessoryKind))
  return ACCESSORY_KINDS.filter((k) => set.has(k))
}

/* ───────────────────────── parts + sprites ───────────────────────── */

export type PartId = 'crown' | 'hornL' | 'hornR' | 'sunglasses' | 'monocle' | 'chain'

export const PARTS_OF: Readonly<Record<AccessoryKind, readonly PartId[]>> = Object.freeze({
  horns: ['hornL', 'hornR'],
  crown: ['crown'],
  sunglasses: ['sunglasses'],
  monocle: ['monocle', 'chain'],
})

/**
 * Sprite geometry in the part's LOCAL units (origin = the anchor, x right, y up). The art is painted into exactly this
 * rectangle; `nx × ny` is the mesh subdivision (every vertex is deformed with the body).
 * Local unit: crown = crown width, horn = horn base-to-tip height, sunglasses / monocle / chain = face width.
 */
export interface SpriteRect {
  x0: number
  y0: number
  x1: number
  y1: number
  nx: number
  ny: number
}

export const SPRITE_RECTS: Readonly<Record<PartId, SpriteRect>> = Object.freeze({
  crown: { x0: -0.62, y0: -0.4, x1: 0.62, y1: 0.86, nx: 8, ny: 8 },
  hornL: { x0: -0.78, y0: -0.2, x1: 0.44, y1: 1.2, nx: 6, ny: 8 },
  hornR: { x0: -0.44, y0: -0.2, x1: 0.78, y1: 1.2, nx: 6, ny: 8 },
  sunglasses: { x0: -0.6, y0: -0.28, x1: 0.6, y1: 0.28, nx: 10, ny: 4 },
  monocle: { x0: -0.31, y0: -0.31, x1: 0.31, y1: 0.31, nx: 4, ny: 4 },
  chain: { x0: -0.22, y0: -1.0, x1: 0.22, y1: 0.06, nx: 3, ny: 10 },
})

/* ───────────────────────── face-space anchors ───────────────────────── */

/** Where the eye line sits in f-space (the sunglasses are centred on it). */
export const EYE_LINE_Y = FACE_GEOMETRY.eye.y - 0.002
/** The monocle sits on the viewer's right eye. */
export const MONOCLE_CENTER = Object.freeze({ x: FACE_GEOMETRY.eye.x, y: EYE_LINE_Y })
/** Where the chain is hooked onto the monocle ring (ring radius 0.19, 52 degrees below the horizontal), f-space. */
export const CHAIN_HOOK = Object.freeze({ x: MONOCLE_CENTER.x + 0.19 * Math.cos(-0.9076), y: MONOCLE_CENTER.y + 0.19 * Math.sin(-0.9076) })
/** Nominal chain length in face widths (the sprite is drawn this long). */
export const CHAIN_LENGTH = 0.9

/** f-space → rig space for a face layout (centre, uniform scale `size`, CCW rotation). */
export function faceToRig(layout: Pick<FaceLayout, 'cx' | 'cy' | 'size' | 'rotation'>, fx: number, fy: number): { x: number; y: number } {
  const c = Math.cos(layout.rotation)
  const s = Math.sin(layout.rotation)
  return { x: layout.cx + (fx * c - fy * s) * layout.size, y: layout.cy + (fx * s + fy * c) * layout.size }
}

/* ───────────────────────── silhouette probe ───────────────────────── */

/** Questions about the product silhouette, in rig space. Each returns null when there is nothing opaque there. */
export interface SilhouetteProbe {
  /** y (rig) of the highest opaque pixel in the column at rig x */
  topAt(x: number): number | null
  /** y (rig) of the lowest opaque pixel in the column at rig x */
  bottomAt(x: number): number | null
  /** horizontal extent (rig x) of the opaque pixels in the row at rig y */
  extentAt(y: number): { x0: number; x1: number } | null
}

const OPAQUE = 128

/** Probe over the alpha mask the rig is built from. `aspect` = cutout width / height. A pixel counts when it AND the one
 * below (above, for bottomAt) are opaque, so a stray anti-aliasing speck never becomes the "top of the head". */
export function probeFromMask(mask: AlphaMask, aspect: number, threshold = OPAQUE): SilhouetteProbe {
  const { width: W, height: H, alpha } = mask
  const colOf = (x: number) => Math.floor((x / aspect + 0.5) * W)
  const solid = (c: number, r: number) => r >= 0 && r < H && (alpha[r * W + c] as number) >= threshold
  return {
    topAt(x) {
      const c = colOf(x)
      if (!(c >= 0 && c < W)) return null
      for (let r = 0; r < H; r++) if (solid(c, r) && (solid(c, r + 1) || r === H - 1)) return 1 - r / H
      return null
    },
    bottomAt(x) {
      const c = colOf(x)
      if (!(c >= 0 && c < W)) return null
      for (let r = H - 1; r >= 0; r--) if (solid(c, r) && (solid(c, r - 1) || r === 0)) return 1 - (r + 1) / H
      return null
    },
    extentAt(y) {
      const r = Math.floor((1 - y) * H)
      if (!(r >= 0 && r < H)) return null
      let lo = -1
      let hi = -1
      for (let c = 0; c < W; c++)
        if (solid(c, r)) {
          if (lo < 0) lo = c
          hi = c
        }
      if (lo < 0) return null
      return { x0: (lo / W - 0.5) * aspect, x1: ((hi + 1) / W - 0.5) * aspect }
    },
  }
}

/** Stand-in when no mask exists (2D fallback before the image is readable): an elliptical head around the face. */
export function probeFromFace(layout: Pick<FaceLayout, 'cx' | 'cy' | 'size'>): SilhouetteProbe {
  const rx = 0.66 * layout.size
  const ry = 0.72 * layout.size
  const half = (y: number) => {
    const t = (y - layout.cy) / ry
    return Math.abs(t) <= 1 ? rx * Math.sqrt(1 - t * t) : 0
  }
  return {
    topAt: (x) => {
      const t = (x - layout.cx) / rx
      return Math.abs(t) <= 1 ? layout.cy + ry * Math.sqrt(1 - t * t) : null
    },
    bottomAt: (x) => {
      const t = (x - layout.cx) / rx
      return Math.abs(t) <= 1 ? layout.cy - ry * Math.sqrt(1 - t * t) : null
    },
    extentAt: (y) => (half(y) > 0 ? { x0: layout.cx - half(y), x1: layout.cx + half(y) } : null),
  }
}

/* ───────────────────────── head frame ───────────────────────── */

export interface HeadFrame {
  /** highest silhouette point above the face band (rig y) */
  topY: number
  /** x (rig) of the head-top centre */
  cx: number
  /** usable width of the head top (rig units), clamped to 0.65 .. 1.3 face widths */
  span: number
}

/** a hat never grows past this many face widths (a small face on a big product still gets a proportionate hat) */
const HEAD_SPAN_MAX = 1.3
const HEAD_SPAN_MIN = 0.65
const BAND = [-0.5, -0.375, -0.25, -0.125, 0, 0.125, 0.25, 0.375, 0.5]

/** Where the top of the head is, from the silhouette alone (rotation-free: the product's own outline decides). */
export function headFrame(layout: Pick<FaceLayout, 'cx' | 'cy' | 'size'>, probe: SilhouetteProbe): HeadFrame {
  const fs = layout.size
  let topY = -Infinity
  for (const k of BAND) {
    const y = probe.topAt(layout.cx + k * fs)
    if (y !== null && y > topY) topY = y
  }
  // no opaque pixel above the face at all (a degenerate mask): rest the head on the brow line
  if (!Number.isFinite(topY)) topY = layout.cy + 0.62 * fs
  // the face must stay under the hat even if the mask says otherwise
  topY = Math.max(topY, layout.cy + 0.5 * fs)
  const row = probe.extentAt(topY - 0.12 * fs)
  const shoulder = probe.extentAt(topY - 0.4 * fs)
  let cx = layout.cx
  let width = fs
  if (row) {
    width = row.x1 - row.x0
    cx = clamp((row.x0 + row.x1) / 2, layout.cx - 0.35 * fs, layout.cx + 0.35 * fs)
  }
  // a pointed head (a nozzle, a cone) is judged by its shoulders too, or its hat would be a speck
  if (shoulder) width = Math.max(width, 0.7 * (shoulder.x1 - shoulder.x0))
  return { topY, cx, span: clamp(width * 0.92, HEAD_SPAN_MIN * fs, HEAD_SPAN_MAX * fs) }
}

/** Highest silhouette point near x; when the column at x is empty, walk toward `toward` until one is found. */
function topNear(probe: SilhouetteProbe, x: number, toward: number, step: number): { x: number; y: number } | null {
  const n = Math.max(1, Math.ceil(Math.abs(toward - x) / step))
  for (let i = 0; i <= n; i++) {
    const px = x + ((toward - x) * i) / n
    const y = probe.topAt(px)
    if (y !== null) return { x: px, y }
  }
  return null
}

/* ───────────────────────── placement ───────────────────────── */

export interface PartPlacement {
  kind: AccessoryKind
  part: PartId
  /** anchor (rig space) = the sprite's local origin and the pivot of its rotation */
  x: number
  y: number
  /** rig units per sprite unit */
  scale: number
  /** CCW radians (rig space) */
  rot: number
  /** back-to-front, 0 = furthest back */
  order: number
}

export const CROWN_ASPECT = 1 // crown local unit = crown width
const CROWN_SINK = 0.04

/**
 * Rest placement of every part of `kinds` for a face layout and a silhouette probe. Deterministic: the same inputs give
 * the same placements (this is the "anchoring" contract the tests pin down).
 */
export function placeAccessories(kinds: readonly AccessoryKind[], layout: FaceLayout, probe: SilhouetteProbe): PartPlacement[] {
  const want = new Set(kinds)
  const out: PartPlacement[] = []
  const fs = layout.size
  const push = (kind: AccessoryKind, part: PartId, x: number, y: number, scale: number, rot: number) =>
    out.push({ kind, part, x, y, scale, rot, order: ACCESSORY_KINDS.indexOf(kind) * 2 + (part === 'chain' ? -1 : 0) })

  if (want.has('horns') || want.has('crown')) {
    const head = headFrame(layout, probe)
    const both = want.has('horns') && want.has('crown')

    if (want.has('horns')) {
      const reach = (both ? 0.47 : 0.42) * head.span
      const scale = 0.42 * head.span
      for (const side of [-1, 1] as const) {
        const want_x = head.cx + side * reach
        const base = topNear(probe, want_x, head.cx, 0.04 * fs) ?? { x: head.cx, y: head.topY }
        // lean with the local slope of the head (steeper top = steeper horn), then splay a little outward
        const d = 0.08 * fs
        const a = probe.topAt(base.x - d)
        const b = probe.topAt(base.x + d)
        const slope = a !== null && b !== null ? clamp(Math.atan2(b - a, 2 * d), -0.4, 0.4) : 0
        push('horns', side < 0 ? 'hornL' : 'hornR', base.x, base.y - 0.03 * scale, scale, slope * 0.7 - side * 0.12)
      }
    }

    if (want.has('crown')) {
      const width = head.span * (both ? 0.52 : 0.84)
      const h = width * CROWN_ASPECT * 0.7
      const tl = probe.topAt(head.cx - width / 2)
      const tr = probe.topAt(head.cx + width / 2)
      let mid = probe.topAt(head.cx) ?? head.topY
      // a crown on a cone settles down until the head is as wide as the crown (it sits on the shoulders, not the tip)
      for (let d = 0; d <= 0.5 * fs; d += 0.03 * fs) {
        const e = probe.extentAt(head.topY - d)
        if (e && e.x1 - e.x0 >= 0.85 * width) {
          mid = Math.min(mid, head.topY - d)
          break
        }
      }
      let rot = 0
      let sink = 0
      if (tl !== null && tr !== null) {
        rot = clamp(Math.atan2(tr - tl, width), -0.35, 0.35)
        // a domed head: the crown settles down onto the curve instead of balancing on its apex
        sink = clamp((mid - (tl + tr) / 2) * 0.65, 0, 0.45 * h)
      }
      push('crown', 'crown', head.cx, mid - sink - CROWN_SINK * width, width, rot)
    }
  }

  if (want.has('sunglasses')) {
    const p = faceToRig(layout, 0, EYE_LINE_Y)
    push('sunglasses', 'sunglasses', p.x, p.y, fs, layout.rotation)
  }

  if (want.has('monocle')) {
    const ring = faceToRig(layout, MONOCLE_CENTER.x, MONOCLE_CENTER.y)
    push('monocle', 'monocle', ring.x, ring.y, fs, layout.rotation)
    const hook = faceToRig(layout, CHAIN_HOOK.x, CHAIN_HOOK.y)
    // the chain may hang only as far as the product goes: a squat creature gets a shorter chain
    const floor = probe.bottomAt(hook.x)
    const room = floor === null ? CHAIN_LENGTH * fs : hook.y - floor
    const k = clamp((room * 0.85) / (CHAIN_LENGTH * fs), 0.5, 1)
    push('monocle', 'chain', hook.x, hook.y, fs * k, layout.rotation)
  }
  return out.sort((a, b) => a.order - b.order)
}

/* ───────────────────────── secondary motion ───────────────────────── */

export interface MotionInput {
  /** -1..1 body lean */
  lean: number
  /** -1..1 jelly wave amplitude */
  wobble: number
  /** 0..1 inhale */
  breath: number
  /** 0..1 jaw opening (speech) */
  mouthOpen: number
  /** mean brow raise, -1..1 */
  browRaise: number
  /** mean brow angle, -1 worried .. +1 angry */
  browAngle: number
  /** 0..1 how far the eyes have widened (shock) */
  surprise: number
}

export const IDLE_MOTION: Readonly<MotionInput> = Object.freeze({ lean: 0, wobble: 0, breath: 0.4, mouthOpen: 0, browRaise: 0, browAngle: 0, surprise: 0 })

const fin = (v: unknown, lo: number, hi: number, fallback = 0) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : fallback)

/** Pose channels → the inputs above (the same face the shader draws, so brows and accessories always agree). */
export function motionInput(
  pose: { lean?: number; wobble?: number; breath?: number; mouthOpen?: number },
  face: Pick<FaceState, 'brows' | 'eyes'> | null | undefined,
): MotionInput {
  const brows = face?.brows
  const eyeR = face?.eyes?.[1]
  return {
    lean: fin(pose.lean, -1, 1),
    wobble: fin(pose.wobble, -1, 1),
    breath: fin(pose.breath, 0, 1, 0.4),
    mouthOpen: fin(pose.mouthOpen, 0, 1),
    browRaise: brows ? fin((brows[0].raise + brows[1].raise) / 2, -1, 1) : 0,
    browAngle: brows ? fin((brows[0].angle + brows[1].angle) / 2, -1, 1) : 0,
    surprise: eyeR ? clamp01((fin(eyeR.scale, 0.5, 1.5, 1) - 1) / (FACE_GEOMETRY.maxEyeScale - 1)) : 0,
  }
}

export interface PartMotion {
  /** shift in face widths, in the face's own frame (x right, y up) */
  dx: number
  dy: number
  /** extra rotation about the part's anchor, radians */
  rot: number
  /** multiplier on the part scale */
  sc: number
}

/** The monocle ring and its hook move together: the chain is hung on whatever the ring does. */
function monocleLift(m: MotionInput): PartMotion {
  return { dx: 0, dy: -0.05 * m.surprise + 0.012 * Math.max(0, m.browRaise), rot: -0.04 * m.lean, sc: 1 + 0.05 * m.surprise }
}

/** Bounded (see tests): |dx|,|dy| <= 0.1 face widths, |rot| <= 0.6 rad, sc in [0.95, 1.06]. */
export function partMotion(part: PartId, input: MotionInput): PartMotion {
  const m = { ...IDLE_MOTION, ...input }
  switch (part) {
    case 'crown':
      // rides the head: lifts when it talks and when the brows go up, rocks against the lean
      return { dx: 0, dy: 0.016 * m.mouthOpen + 0.02 * Math.max(0, m.browRaise), rot: clamp(-0.12 * m.lean - 0.05 * m.wobble, -0.2, 0.2), sc: 1 }
    case 'hornL':
    case 'hornR': {
      // anger flares the horns outward, worry folds them in; surprise lifts them a hair
      const side = part === 'hornL' ? 1 : -1 // CCW rotation tips a horn toward +x for the left one
      return { dx: 0, dy: 0.012 * Math.max(0, m.browRaise), rot: clamp(side * 0.08 * m.browAngle, -0.1, 0.1), sc: 1 }
    }
    case 'sunglasses':
      // pushed up by raised brows, slides down the nose when the brows drop
      return { dx: 0, dy: m.browRaise > 0 ? 0.045 * m.browRaise : 0.03 * m.browRaise, rot: clamp(-0.05 * m.lean, -0.06, 0.06), sc: 1 }
    case 'monocle':
      return monocleLift(m)
    case 'chain': {
      const lift = monocleLift(m)
      // a pendulum in the body frame: it swings against the lean and the jelly wave, and breathes a little
      const swing = clamp(-0.55 * m.lean + 0.25 * m.wobble + 0.06 * (0.4 - m.breath) - 0.1 * m.mouthOpen, -0.6, 0.6)
      return { dx: lift.dx, dy: lift.dy, rot: swing, sc: lift.sc }
    }
  }
}

/** A placement plus its motion, as the numbers the mesh needs (rig space). */
export function resolvePart(p: PartPlacement, layout: Pick<FaceLayout, 'size' | 'rotation'>, motion: PartMotion): { x: number; y: number; scale: number; rot: number } {
  const c = Math.cos(layout.rotation)
  const s = Math.sin(layout.rotation)
  const dx = motion.dx * layout.size
  const dy = motion.dy * layout.size
  return { x: p.x + dx * c - dy * s, y: p.y + dx * s + dy * c, scale: p.scale * motion.sc, rot: p.rot + motion.rot }
}

/** Sprite-local point → rig space for a resolved part. */
export function partPoint(r: { x: number; y: number; scale: number; rot: number }, lx: number, ly: number): { x: number; y: number } {
  const c = Math.cos(r.rot)
  const s = Math.sin(r.rot)
  return { x: r.x + (lx * c - ly * s) * r.scale, y: r.y + (lx * s + ly * c) * r.scale }
}

/** Rest-pose rig-space bounding box of all parts (sprite rectangles), for camera framing. */
export function placementsBounds(placements: readonly PartPlacement[]): { minX: number; minY: number; maxX: number; maxY: number } | null {
  if (placements.length === 0) return null
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const p of placements) {
    const r = SPRITE_RECTS[p.part]
    for (const [lx, ly] of [
      [r.x0, r.y0],
      [r.x1, r.y0],
      [r.x1, r.y1],
      [r.x0, r.y1],
    ] as const) {
      const q = partPoint(p, lx, ly)
      minX = Math.min(minX, q.x)
      maxX = Math.max(maxX, q.x)
      minY = Math.min(minY, q.y)
      maxY = Math.max(maxY, q.y)
    }
  }
  return { minX, minY, maxX, maxY }
}
