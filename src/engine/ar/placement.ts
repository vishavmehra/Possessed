/** Where the creature sits inside the AR anchor, and in the untracked camera overlay. Pure. */
import { DEFAULT_PLACEMENT, type ArPlacement } from './types'

export const PLACEMENT_LIMITS = {
  scale: { min: 0.1, max: 2.5 },
  offset: { min: -1.5, max: 1.5 },
  lift: { min: 0, max: 1 },
  tiltDeg: { min: 0, max: 80 },
} as const

const clamp = (v: number, lo: number, hi: number) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : lo)

/** Merges a partial placement over the defaults and clamps every field to sane limits. */
export function resolvePlacement(p?: Partial<ArPlacement>): ArPlacement {
  const m = { ...DEFAULT_PLACEMENT, ...p }
  return {
    scale: clamp(m.scale, PLACEMENT_LIMITS.scale.min, PLACEMENT_LIMITS.scale.max),
    offsetX: clamp(m.offsetX, PLACEMENT_LIMITS.offset.min, PLACEMENT_LIMITS.offset.max),
    offsetY: clamp(m.offsetY, PLACEMENT_LIMITS.offset.min, PLACEMENT_LIMITS.offset.max),
    lift: clamp(m.lift, PLACEMENT_LIMITS.lift.min, PLACEMENT_LIMITS.lift.max),
    tiltDeg: clamp(m.tiltDeg, PLACEMENT_LIMITS.tiltDeg.min, PLACEMENT_LIMITS.tiltDeg.max),
  }
}

export interface PlacementTransform {
  /** in target widths, origin = target centre */
  position: [number, number, number]
  /** radians; positive lifts the creature's top edge off the packaging */
  rotationX: number
  /** uniform scale (creature root is 1 unit wide) */
  scale: number
}

/**
 * Creature roots are 1 unit wide with the origin at the bottom-centre. `offsetY` positions the creature's
 * CENTRE (so a flat overlay at offset 0 is centred on the label); tilt pivots about the bottom edge.
 */
export function computePlacement(p: ArPlacement, creatureAspect: number): PlacementTransform {
  const aspect = creatureAspect > 0 ? creatureAspect : 1
  const heightInTargetWidths = p.scale / aspect
  return {
    position: [p.offsetX, p.offsetY - heightInTargetWidths / 2, p.lift],
    rotationX: (p.tiltDeg * Math.PI) / 180,
    scale: p.scale,
  }
}

/**
 * Untracked camera overlay (NOT anchored to anything): the creature stands in front of the lens, centred
 * low in the frame at a fixed distance. Returns position/scale for a creature root in camera space.
 */
export function computePassthroughLayout(fovDeg: number, creatureAspect: number, containerAspect: number, distance = 2) {
  const aspect = creatureAspect > 0 ? creatureAspect : 1
  const viewH = 2 * distance * Math.tan((fovDeg * Math.PI) / 360)
  const viewW = viewH * containerAspect
  // height = 52% of the view, but never wider than 80% of the view
  const height = Math.min(viewH * 0.52, (viewW * 0.8) / aspect)
  return { position: [0, -viewH * 0.42, -distance] as [number, number, number], scale: height * aspect }
}

export interface FitOptions {
  /** max creature width as a fraction of the target width (default 0.9) */
  widthFactor?: number
  /** max creature height as a fraction of the target HEIGHT (default 1.15: may stand a little taller than the label) */
  heightFactor?: number
}

/**
 * Scale (in target widths) at which a creature of `creatureAspect` (w/h) fits the label of `targetAspect` (w/h)
 * without towering over it: a tall narrow bottle must not be scaled by width alone. Pure, clamped to the limits.
 */
export function fitScale(creatureAspect: number, targetAspect: number, o: FitOptions = {}): number {
  const ca = creatureAspect > 0 ? creatureAspect : 1
  const ta = targetAspect > 0 ? targetAspect : 1
  const byHeight = ((o.heightFactor ?? 1.15) / ta) * ca // creature height = scale / ca target widths; target height = 1 / ta
  return clamp(Math.min(o.widthFactor ?? 0.9, byHeight), PLACEMENT_LIMITS.scale.min, PLACEMENT_LIMITS.scale.max)
}
