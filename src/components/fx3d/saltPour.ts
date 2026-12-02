/**
 * The salt circle's phase math, three.js free so the light 2D stand-in of the Exorcism rite (and its tests) can share
 * it with the shader. SaltCircle.tsx derives its GLSL from these constants; the 2D ring reads `saltPhases`.
 *
 *   progress 0 → SALT_POURED : the outer line runs clockwise from 12 o'clock, the inner line follows counter-clockwise
 *   SALT_POURED → 1          : the seal ignites (flare peaks mid-way, then the circle stays lit)
 */

/** the salt-poured phase ends here; the rest of progress is the seal */
export const SALT_POURED = 0.85

/** the outer / inner line radius as a fraction of the SaltCircle radius, the cross ring, the half-quad extent */
export const SALT_OUTER = 0.9
export const SALT_INNER = 0.77
export const SALT_CROSS = 1.0

const clamp01 = (x: number) => Math.min(1, Math.max(0, x))
const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}

export interface SaltPhases {
  /** 0..1 how much of the pour is done */
  pour: number
  /** fraction of the outer line laid (clockwise from 12 o'clock) */
  outer: number
  /** fraction of the inner line laid (counter-clockwise from 12 o'clock) */
  inner: number
  /** 0..1 seal ignition */
  seal: number
  /** 0..1..0 flare, peaks half way through the seal (always 0 under calm) */
  flare: number
}

/** Mirrors the fragment shader line for line (`pour`, `k1`, `k2`, `seal`, `flare`). */
export function saltPhases(progress: number, calm = false): SaltPhases {
  const pour = clamp01(progress / SALT_POURED)
  const seal = smoothstep(SALT_POURED, 1, progress)
  return {
    pour,
    outer: clamp01(pour * 1.25),
    inner: clamp01(pour * 1.25 - 0.25),
    seal,
    flare: calm ? 0 : Math.sin(Math.PI * seal),
  }
}
