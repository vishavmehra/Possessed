/**
 * Operating-table placement for the Stitch scene (pure maths, no three.js).
 * Node positions are the ones baked into /assets/models/lab/env-operating-table-v01.glb (docs/_handoff/BLENDER-LAB.md,
 * glTF space, metres, Y up, front = +Z). When the GLB is loaded prefer the live values: `nodes.slot_A.getWorldPosition(v)`.
 *
 * Creatures are flat cutout planes (billboards) facing +Z. `center` is the plane CENTRE, `frame` is [width, height] in
 * the units `<StitchSeam frame>` expects, so `<StitchSeam seamPath={result.seamPath} frame={p.frame} position={p.center} />`
 * lays the stitches exactly on the fused cutout.
 */
import type { NormPoint } from '@shared/schemas'

export type Vec3 = [number, number, number]

export const TABLE_NODES = {
  slot_A: [-0.68, 1.112, 0] as Vec3,
  slot_B: [0.68, 1.112, 0] as Vec3,
  /** where the arcs meet and the seam is sewn */
  seam_focus: [0, 1.5, 0] as Vec3,
  bolt_A: [-0.389, 1.85, -0.145] as Vec3,
  bolt_B: [0.389, 1.85, -0.145] as Vec3,
}

export interface Placement {
  width: number
  height: number
  /** plane centre in table space */
  center: Vec3
  /** [width, height] for StitchSeam / a PlaneGeometry */
  frame: [number, number]
}

/** A parent standing on a platform: plane bottom-centre on `slot`, `height` m tall, never wider than `maxWidth` (platform r ~ 0.33). */
export function parentPlacement(size: { w: number; h: number }, slot: Vec3 = TABLE_NODES.slot_A, opts: { height?: number; maxWidth?: number } = {}): Placement {
  const aspect = size.w / size.h
  let height = opts.height ?? 0.55
  const maxWidth = opts.maxWidth ?? 0.62
  if (height * aspect > maxWidth) height = maxWidth / aspect
  const width = height * aspect
  return { width, height, center: [slot[0], slot[1] + height / 2, slot[2]], frame: [width, height] }
}

/** Mean of the seam points (they are evenly spaced by arc length, so this is the middle of the seam). */
export function seamCentroid(seamPath: readonly NormPoint[]): NormPoint {
  if (!seamPath.length) return { x: 0.5, y: 0.5 }
  return { x: seamPath.reduce((s, p) => s + p.x, 0) / seamPath.length, y: seamPath.reduce((s, p) => s + p.y, 0) / seamPath.length }
}

/**
 * The fused creature, positioned so the MIDDLE OF ITS SEAM sits on `seam_focus`: the bolts (`bolt_A/B` -> `seam_focus`)
 * strike the seam and the stitches are sewn right under them.
 */
export function fusedPlacement(
  size: { w: number; h: number },
  seamPath: readonly NormPoint[],
  opts: { height?: number; maxWidth?: number; focus?: Vec3 } = {},
): Placement {
  const focus = opts.focus ?? TABLE_NODES.seam_focus
  const aspect = size.w / size.h
  let height = opts.height ?? 0.55
  const maxWidth = opts.maxWidth ?? 1.0
  if (height * aspect > maxWidth) height = maxWidth / aspect
  const width = height * aspect
  const c = seamCentroid(seamPath)
  // local seam point on the centred plane: x right, y UP (normalised y points down)
  const lx = (c.x - 0.5) * width
  const ly = (0.5 - c.y) * height
  return { width, height, center: [focus[0] - lx, focus[1] - ly, focus[2]], frame: [width, height] }
}
