/**
 * Small deterministic math helpers for the creature rig. Pure, DOM-free.
 * Randomness is STATELESS (hash of seed + index) so any pose is a pure function of (seed, t, inputs).
 */

export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v)
export const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v)
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t
export const invLerp = (a: number, b: number, v: number): number => (b === a ? 0 : (v - a) / (b - a))

export const smoothstep = (e0: number, e1: number, x: number): number => {
  const t = clamp01((x - e0) / (e1 - e0))
  return t * t * (3 - 2 * t)
}
export const easeOutCubic = (t: number): number => 1 - (1 - clamp01(t)) ** 3
export const easeInOutCubic = (t: number): number => {
  const c = clamp01(t)
  return c < 0.5 ? 4 * c * c * c : 1 - (-2 * c + 2) ** 3 / 2
}
/** strong ease-out (Emil's cubic-bezier(0.23, 1, 0.32, 1) approximated by an exponential) */
export const easeOutExpo = (t: number): number => {
  const c = clamp01(t)
  return c >= 1 ? 1 : 1 - 2 ** (-10 * c)
}

/** 32-bit avalanche mix (lowbias32). */
export const mix32 = (x: number): number => {
  let h = x | 0
  h ^= h >>> 16
  h = Math.imul(h, 0x7feb352d)
  h ^= h >>> 15
  h = Math.imul(h, 0x846ca68b)
  h ^= h >>> 16
  return h >>> 0
}

/** Stable 32-bit seed from a number or string (FNV-1a for strings). */
export const hashSeed = (seed: number | string): number => {
  if (typeof seed === 'number') return mix32(Math.floor(seed) ^ 0x5bd1e995)
  let h = 0x811c9dc5
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return mix32(h)
}

/** Deterministic uniform float in [0, 1) for integer coordinates (seed, a, b). */
export const hash01 = (seed: number, a: number, b = 0): number =>
  mix32(seed ^ mix32((a | 0) + 0x9e3779b9) ^ mix32(((b | 0) + 0x632be5ab) ^ 0x2c1b3c6d)) / 4294967296

/** Deterministic float in [lo, hi). */
export const hashRange = (seed: number, a: number, b: number, lo: number, hi: number): number => lo + (hi - lo) * hash01(seed, a, b)

/** Smooth 1D value noise in [-1, 1], deterministic per (seed, channel). */
export const noise1 = (seed: number, channel: number, x: number): number => {
  const i = Math.floor(x)
  const f = x - i
  const u = f * f * (3 - 2 * f)
  const a = hash01(seed, i, channel) * 2 - 1
  const b = hash01(seed, i + 1, channel) * 2 - 1
  return a + (b - a) * u
}

/** Exponential approach factor for a time step (frame-rate independent smoothing). */
export const approach = (dtMs: number, tauMs: number): number => (tauMs <= 0 ? 1 : 1 - Math.exp(-Math.max(0, dtMs) / tauMs))

/** Clamp a 2D vector to the unit disk. */
export const clampDisk = (x: number, y: number, r = 1): { x: number; y: number } => {
  const l = Math.hypot(x, y)
  if (!(l > r)) return { x: Number.isFinite(x) ? x : 0, y: Number.isFinite(y) ? y : 0 }
  return { x: (x / l) * r, y: (y / l) * r }
}

export const finiteOr = (v: number | undefined | null, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? v : fallback
