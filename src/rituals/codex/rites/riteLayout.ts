/**
 * Geometry of the Exorcism rite, pure and three.js free. ONE camera drives everything the viewer sees:
 *   - the 3D stage (LabStage camera, SaltCircle on the floor, CutoutDissolve on a billboard),
 *   - the 2D stand-in (the salt ring drawn from the same projection, the living creature pinned over the billboard).
 * Because both layers read this projection, the hand-over between them is a no-op for the eye: same ring, same
 * creature rectangle, no jump. The projector is the same maths as three's lookAt + PerspectiveCamera (tested against it).
 *
 * World: y up, the ring lies on y = SALT_Y around the origin, the creature stands at the origin on y = FOOT.
 * The camera looks down at the ring from the front (+z). The creature plane is tilted back by the camera pitch so it
 * faces the lens exactly: it then projects to an axis-aligned rectangle (no keystone), which is what the DOM needs.
 */
import { SALT_CROSS } from '@/components/fx3d/saltPour'

export type V3 = [number, number, number]
export interface RiteCamera {
  position: V3
  target: V3
  fov: number
}
export interface Viewport {
  width: number
  height: number
}
export interface Rect {
  left: number
  top: number
  width: number
  height: number
}

/** SaltCircle radius in world units; the salt lines sit at SALT_OUTER / SALT_INNER of it. */
export const SALT_R = 1.05
/** ring height above the floor, creature feet height */
export const SALT_Y = 0.012
export const FOOT = 0.03

const TAU = Math.PI * 2
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const norm = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1
  return [a[0] / l, a[1] / l, a[2] / l]
}

export interface Projector {
  /** world point to px (y down) plus the distance along the view axis and the px per world unit at that depth */
  project(p: V3): { x: number; y: number; depth: number; scale: number }
  /** camera pitch below the horizon, radians */
  pitch: number
  right: V3
  up: V3
  forward: V3
}

/** Same as three: camera at `position`, `lookAt(target)` with up = +y, vertical `fov` in degrees, aspect = W / H. */
export function makeProjector(cam: RiteCamera, W: number, H: number): Projector {
  const forward = norm(sub(cam.target, cam.position))
  const right = norm(cross(forward, [0, 1, 0]))
  const up = cross(right, forward)
  const tanH = Math.tan((cam.fov * Math.PI) / 360)
  const aspect = W / H
  return {
    pitch: Math.asin(Math.min(1, Math.max(-1, -forward[1]))),
    right,
    up,
    forward,
    project(p) {
      const d = sub(p, cam.position)
      const depth = dot(d, forward)
      const scale = H / 2 / (depth * tanH)
      const nx = dot(d, right) / (depth * tanH * aspect)
      const ny = dot(d, up) / (depth * tanH)
      return { x: ((nx + 1) / 2) * W, y: ((1 - ny) / 2) * H, depth, scale }
    },
  }
}

/** A point on a floor circle: 12 o'clock is the far side (-z) and the angle runs clockwise as seen from the camera. */
export function ringPoint(radius: number, turn: number, y = SALT_Y): V3 {
  return [radius * Math.sin(turn * TAU), y, -radius * Math.cos(turn * TAU)]
}

/**
 * The creature billboard: it stands on the ring centre (feet at y = FOOT) and is tilted back about its feet by
 * `pitch` so it faces the camera.
 */
export interface Billboard {
  width: number
  height: number
  pitch: number
}

/** Plane-local (a right, b up from the plane centre) to world. */
export function billboardPoint(bb: Billboard, a: number, b: number): V3 {
  const along = b + bb.height / 2 // distance up the plane from the feet
  return [a, FOOT + along * Math.cos(bb.pitch), -along * Math.sin(bb.pitch)]
}

export interface Box {
  x0: number
  y0: number
  x1: number
  y1: number
}
const emptyBox = (): Box => ({ x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity })
const grow = (b: Box, x: number, y: number) => {
  b.x0 = Math.min(b.x0, x)
  b.y0 = Math.min(b.y0, y)
  b.x1 = Math.max(b.x1, x)
  b.y1 = Math.max(b.y1, y)
}

interface Spec {
  fov: number
  /** camera elevation above the floor as seen from the ring centre, radians */
  elev: number
  /** the creature fits inside a hMax x wMax box (world units) */
  hMax: number
  wMax: number
  /** free screen region for ring + creature (px) */
  region: Box
}

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x))

function specFor(vp: Viewport): Spec {
  const { width: W, height: H } = vp
  if (W / H < 1) {
    // portrait: the ring spans the width, the creature may stand taller than the ring is wide; the plea slip and the
    // Skip button own the bottom 30 %
    return { fov: 40, elev: (28 * Math.PI) / 180, hMax: 1.8, wMax: 1.55, region: { x0: 0.04 * W, x1: 0.96 * W, y0: 0.05 * H, y1: 0.7 * H } }
  }
  // landscape: the plea slip owns the bottom band (about 150 to 230 px)
  const reserve = clamp(0.25 * H, 150, 230)
  return { fov: 34, elev: (24 * Math.PI) / 180, hMax: 1.3, wMax: 1.25, region: { x0: 0.06 * W, x1: 0.94 * W, y0: 0.06 * H, y1: H - reserve } }
}

/** Largest creature box (world units) for a cutout of aspect `h / w`. */
export function creatureBox(cutout: { w: number; h: number } | null, hMax: number, wMax: number) {
  const ratio = cutout && cutout.w > 0 && cutout.h > 0 ? cutout.h / cutout.w : 1
  const height = Math.min(hMax, wMax * ratio)
  return { height, width: height / ratio }
}

export interface RiteLayout {
  viewport: Viewport
  camera: RiteCamera
  /** the nominal creature box on the ring (world), tilted by the camera pitch */
  billboard: Billboard
  /** that box on screen (px) */
  rect: Rect
  /** px per plane-local unit at the creature (the billboard is perpendicular to the view axis) */
  scale: number
  /** screen position (px) of the billboard centre */
  centre: { x: number; y: number }
}

const RING_SAMPLES = 72
/** outer reach of the ring decorations in world units (the cardinal crosses stick out past the salt line) */
const REACH = SALT_R * SALT_CROSS + 0.07

function build(spec: Spec, vp: Viewport, cutoutBox: { width: number; height: number }, dist: number, ty: number) {
  const cam: RiteCamera = { position: [0, dist * Math.tan(spec.elev), dist], target: [0, ty, 0], fov: spec.fov }
  const proj = makeProjector(cam, vp.width, vp.height)
  const bb: Billboard = { width: cutoutBox.width, height: cutoutBox.height, pitch: proj.pitch }
  const box = emptyBox()
  for (let i = 0; i < RING_SAMPLES; i++) {
    const p = proj.project(ringPoint(REACH, i / RING_SAMPLES))
    grow(box, p.x, p.y)
  }
  for (const [a, b] of [
    [-bb.width / 2, -bb.height / 2],
    [bb.width / 2, -bb.height / 2],
    [-bb.width / 2, bb.height / 2],
    [bb.width / 2, bb.height / 2],
  ] as const) {
    const p = proj.project(billboardPoint(bb, a, b))
    grow(box, p.x, p.y)
  }
  return { cam, proj, bb, box }
}

/**
 * Camera for a viewport: the closest camera at which ring + creature fit the free region, aimed so the group sits
 * centred in it. Deterministic; a few thousand projections, fine on resize.
 */
export function riteLayout(cutout: { w: number; h: number } | null, vp: Viewport): RiteLayout {
  const spec = specFor(vp)
  const cutoutBox = creatureBox(cutout, spec.hMax, spec.wMax)
  const regionW = spec.region.x1 - spec.region.x0
  const regionH = spec.region.y1 - spec.region.y0
  const regionCy = (spec.region.y0 + spec.region.y1) / 2
  // vertical aim: raise the target until the group's centre sits at the region centre (monotonic in ty)
  const aim = (dist: number) => {
    let lo = -3
    let hi = 4
    for (let i = 0; i < 28; i++) {
      const mid = (lo + hi) / 2
      const b = build(spec, vp, cutoutBox, dist, mid).box
      if ((b.y0 + b.y1) / 2 < regionCy) lo = mid
      else hi = mid
    }
    return (lo + hi) / 2
  }
  const fits = (dist: number) => {
    const b = build(spec, vp, cutoutBox, dist, aim(dist)).box
    return b.x1 - b.x0 <= regionW && b.y1 - b.y0 <= regionH
  }
  // closest distance that fits (the group shrinks monotonically with distance)
  let near = 2.2
  let far = 16
  if (fits(near)) far = near
  else
    for (let i = 0; i < 26; i++) {
      const mid = (near + far) / 2
      if (fits(mid)) far = mid
      else near = mid
    }
  const dist = far
  const ty = aim(dist)
  const { cam, proj, bb } = build(spec, vp, cutoutBox, dist, ty)
  const c = proj.project(billboardPoint(bb, 0, 0))
  const w = bb.width * c.scale
  const h = bb.height * c.scale
  return {
    viewport: vp,
    camera: cam,
    billboard: bb,
    rect: { left: c.x - w / 2, top: c.y - h / 2, width: w, height: h },
    scale: c.scale,
    centre: { x: c.x, y: c.y },
  }
}

/** Plane-local box (centre x/y relative to the billboard centre, size) to a px rect. */
export function localToRect(layout: RiteLayout, q: { cx: number; cy: number; w: number; h: number }): Rect {
  const w = q.w * layout.scale
  const h = q.h * layout.scale
  return { left: layout.centre.x + q.cx * layout.scale - w / 2, top: layout.centre.y - q.cy * layout.scale - h / 2, width: w, height: h }
}

/** Where the living creature stands inside its canvas: fractions of the canvas, y down. */
export interface Footprint {
  x0: number
  y0: number
  x1: number
  y1: number
}

/**
 * Tight bounds of the visible pixels of an RGBA image (alpha above `threshold`), as fractions of its size.
 * null when nothing is visible yet.
 */
export function alphaBounds(data: ArrayLike<number>, w: number, h: number, threshold = 24): Footprint | null {
  let x0 = w
  let y0 = h
  let x1 = -1
  let y1 = -1
  for (let y = 0; y < h; y++) {
    const row = y * w * 4
    for (let x = 0; x < w; x++) {
      if (data[row + x * 4 + 3] > threshold) {
        if (x < x0) x0 = x
        if (x > x1) x1 = x
        if (y < y0) y0 = y
        y1 = y
      }
    }
  }
  if (x1 < 0) return null
  return { x0: x0 / w, y0: y0 / h, x1: (x1 + 1) / w, y1: (y1 + 1) / h }
}

/**
 * Size and place a canvas (aspect `canvasAspect` = w / h) so the creature inside it, which occupies `fp`, fits the
 * nominal billboard box and stands on its bottom centre. Returns the canvas as a plane-local box.
 */
export function quadForFootprint(fp: Footprint, canvasAspect: number, nominal: { width: number; height: number }) {
  const fw = Math.max(1e-3, fp.x1 - fp.x0)
  const fh = Math.max(1e-3, fp.y1 - fp.y0)
  const h = Math.min(nominal.height / fh, nominal.width / (fw * canvasAspect))
  const w = h * canvasAspect
  const footX = ((fp.x0 + fp.x1) / 2) * w - w / 2
  const footY = h / 2 - fp.y1 * h
  return { cx: -footX, cy: -nominal.height / 2 - footY, w, h }
}

/** The canvas before it has been measured: the nominal box with a little room for the framing. */
export function guessQuad(nominal: { width: number; height: number }, canvasAspect: number) {
  const h = nominal.height * 1.28
  return { cx: 0, cy: -nominal.height / 2 + h / 2 - nominal.height * 0.06, w: h * canvasAspect, h }
}

/** Canvas aspect that gives the creature's frame room: a little wider than the nominal box. */
export const canvasAspectFor = (nominal: { width: number; height: number }) => clamp((nominal.width / nominal.height + 0.2) / 1.3, 0.5, 1.4)
