/**
 * Analytic two-bone IK in the plane (law of cosines). Never allocates, never returns NaN for finite
 * input, and the bones always keep their exact lengths: an unreachable target is met by the fully
 * extended (or fully folded) leg pointing at it, so a leg can never stretch beyond its reach.
 */
export interface TwoBone {
  kx: number
  ky: number
  /** end effector (where the foot is drawn) */
  ex: number
  ey: number
  /** false when the target was out of reach and the leg is clamped */
  reached: boolean
}

export const twoBone = (): TwoBone => ({ kx: 0, ky: 0, ex: 0, ey: 0, reached: true })

export function solveTwoBone(
  hx: number,
  hy: number,
  tx: number,
  ty: number,
  upper: number,
  lower: number,
  bend: number,
  out: TwoBone,
): TwoBone {
  let dx = tx - hx
  let dy = ty - hy
  let d = Math.hypot(dx, dy)
  if (!(d > 1e-9) || !Number.isFinite(d)) {
    // degenerate or non-finite target: point straight along +x so the pose stays defined
    dx = 1
    dy = 0
    d = 0
  } else {
    dx /= d
    dy /= d
  }
  const span = upper + lower
  const eps = span * 1e-7
  const dMin = Math.abs(upper - lower) + eps
  const dMax = span - eps
  const dc = d < dMin ? dMin : d > dMax ? dMax : d
  let c = (upper * upper + dc * dc - lower * lower) / (2 * upper * dc)
  c = c < -1 ? -1 : c > 1 ? 1 : c
  const a = Math.acos(c) * (bend < 0 ? -1 : 1)
  const ca = Math.cos(a)
  const sa = Math.sin(a)
  // knee = hip + upper * rotate(dir, a)
  out.kx = hx + upper * (dx * ca - dy * sa)
  out.ky = hy + upper * (dx * sa + dy * ca)
  out.ex = hx + dx * dc
  out.ey = hy + dy * dc
  out.reached = d >= dMin && d <= dMax
  return out
}
