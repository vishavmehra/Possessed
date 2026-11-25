/**
 * Camera framing shared by the R3F stage and the offscreen frame renderer, so a creature looks the same in the
 * studio, in reels and on calling cards.
 */
import * as THREE from 'three'
import type { FrameBox } from './CreatureView'

export const CREATURE_FOV = 28

/**
 * Fit `box` (creature-local) into a viewport of `aspect` (w/h) with a perspective camera looking down −z.
 * `align` places the box vertically when the viewport is taller than needed (0 = bottom, 0.5 = centre).
 */
export function frameCamera(
  camera: THREE.PerspectiveCamera,
  box: FrameBox,
  aspect: number,
  opts: { padding?: number; align?: number; zoom?: number } = {},
): void {
  const pad = opts.padding ?? 0.04
  const w = box.maxX - box.minX + 2 * pad
  const h = box.maxY - box.minY + 2 * pad
  const cx = (box.minX + box.maxX) / 2
  const cy = (box.minY + box.maxY) / 2
  const a = Number.isFinite(aspect) && aspect > 0 ? aspect : 1
  camera.fov = CREATURE_FOV
  camera.aspect = a
  const t = Math.tan(THREE.MathUtils.degToRad(CREATURE_FOV) / 2)
  const dist = Math.max(h / 2 / t, w / 2 / (t * a)) / (opts.zoom ?? 1)
  // vertical slack when the viewport is relatively taller than the box
  const visibleH = 2 * dist * t
  const slack = Math.max(0, visibleH - h)
  const align = opts.align ?? 0.5
  const y = cy + slack * (0.5 - align)
  camera.position.set(cx, y, dist)
  camera.lookAt(cx, y, 0)
  camera.near = Math.max(0.01, dist / 20)
  camera.far = dist * 20
  camera.updateProjectionMatrix()
}
