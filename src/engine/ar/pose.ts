/**
 * Anchor pose smoothing. The tracker delivers poses at its own (often 15-30 Hz) rate and with a little
 * jitter; the renderer runs at display rate. Each render frame we ease the displayed pose toward the latest
 * tracked pose: heavy smoothing while the camera is still (no shimmer or drift), almost none while it moves
 * (no lag). Position/scale lerp, rotation slerp (shortest arc), all frame-rate independent via
 * alpha = 1 - exp(-dt / tau).
 *
 * three's math classes only (no WebGL), so everything here runs and tests in Node.
 */
import { Matrix4, Quaternion, Vector3 } from 'three'

export interface Pose {
  position: Vector3
  quaternion: Quaternion
  scale: Vector3
}

export interface SmoothOptions {
  /** time constant while the target is (almost) still, ms */
  tauStillMs: number
  /** time constant while it moves fast, ms */
  tauFastMs: number
  /** translation speed (target widths per second) at which smoothing is at tauFastMs */
  speedRef: number
  /** rotation speed (rad/s) at which smoothing is at tauFastMs */
  angularSpeedRef: number
}

export const DEFAULT_SMOOTHING: SmoothOptions = { tauStillMs: 110, tauFastMs: 14, speedRef: 1.2, angularSpeedRef: 2.5 }

export const createPose = (): Pose => ({ position: new Vector3(), quaternion: new Quaternion(), scale: new Vector3(1, 1, 1) })

export function clonePose(p: Pose): Pose {
  return { position: p.position.clone(), quaternion: p.quaternion.clone(), scale: p.scale.clone() }
}

export function copyPose(from: Pose, to: Pose): Pose {
  to.position.copy(from.position)
  to.quaternion.copy(from.quaternion)
  to.scale.copy(from.scale)
  return to
}

const tmpM = new Matrix4()

/** Decompose a column-major 4x4 (array of 16 or Matrix4) into `out`. */
export function poseFromMatrix(m: ArrayLike<number> | Matrix4, out: Pose = createPose()): Pose {
  if (m instanceof Matrix4) tmpM.copy(m)
  else tmpM.fromArray(m as ArrayLike<number> as number[])
  tmpM.decompose(out.position, out.quaternion, out.scale)
  return out
}

export function poseToMatrix(p: Pose, out: Matrix4 = new Matrix4()): Matrix4 {
  return out.compose(p.position, p.quaternion, p.scale)
}

/** Frame-rate independent exponential smoothing factor in [0,1]. tau <= 0 means "no smoothing". */
export function smoothingAlpha(dtMs: number, tauMs: number): number {
  if (!(dtMs > 0)) return 0
  if (!(tauMs > 0)) return 1
  return 1 - Math.exp(-dtMs / tauMs)
}

/** Speed-adaptive time constant between tauStill and tauFast. Pure scalar maths. */
export function adaptiveTau(speed: number, angularSpeed: number, o: SmoothOptions = DEFAULT_SMOOTHING): number {
  const k = Math.min(1, Math.max(0, Math.max(speed / o.speedRef, angularSpeed / o.angularSpeedRef)))
  return o.tauStillMs + (o.tauFastMs - o.tauStillMs) * k
}

const tmpQ = new Quaternion()

/**
 * Moves `current` toward `target` in place and returns it. `dtMs` is the time since the previous call.
 * Speeds are measured from the remaining error, per second, in target widths (scale.x is the target width).
 */
export function smoothPoseToward(current: Pose, target: Pose, dtMs: number, o: SmoothOptions = DEFAULT_SMOOTHING): Pose {
  if (!(dtMs > 0)) return current
  const dist = current.position.distanceTo(target.position)
  const widths = Math.max(1e-6, Math.abs(target.scale.x))
  const speed = dist / widths / (dtMs / 1000)
  // angleTo is in [0, PI] (shortest arc already)
  const angular = current.quaternion.angleTo(target.quaternion) / (dtMs / 1000)
  const a = smoothingAlpha(dtMs, adaptiveTau(speed, angular, o))
  current.position.lerp(target.position, a)
  current.scale.lerp(target.scale, a)
  tmpQ.copy(target.quaternion)
  current.quaternion.slerp(tmpQ, a).normalize()
  return current
}
