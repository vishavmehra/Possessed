/**
 * Pure math helpers for the reel renderer: easing, colour mixing, deterministic noise.
 * Nothing here touches Date.now / Math.random — every value is a pure function of its arguments,
 * which is what keeps preview and MP4 export frame-identical (CLAUDE.md §3.4, docs/06 §7.6).
 */

export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v)
export const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v)
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t

export const smoothstep = (e0: number, e1: number, x: number): number => {
  const t = clamp01((x - e0) / (e1 - e0 || 1))
  return t * t * (3 - 2 * t)
}
export const easeOutCubic = (t: number): number => 1 - (1 - clamp01(t)) ** 3
export const easeInCubic = (t: number): number => clamp01(t) ** 3
export const easeInOutCubic = (t: number): number => {
  const x = clamp01(t)
  return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2
}
export const easeOutExpo = (t: number): number => (t >= 1 ? 1 : 1 - 2 ** (-10 * clamp01(t)))
export const easeOutBack = (t: number, s = 1.70158): number => {
  const x = clamp01(t) - 1
  return 1 + (s + 1) * x * x * x + s * x * x
}
/** Damped spring step response, t in SECONDS. Overshoots then settles to 1. */
export const springOut = (tSec: number, freq = 11, damp = 7): number =>
  tSec <= 0 ? 0 : 1 - Math.exp(-damp * tSec) * Math.cos(freq * tSec)
/** 0 -> 1 -> 0 over p in [0,1]. */
export const bell = (p: number): number => Math.sin(Math.PI * clamp01(p))
/** Triangle wave in [0,1], period 1. */
export const tri = (x: number): number => 1 - Math.abs(2 * (x - Math.floor(x)) - 1)

/* ───────────────────────── colour ───────────────────────── */

export const hexToRgb = (hex: string): [number, number, number] => {
  const h = hex.replace('#', '')
  const n = h.length === 3 ? h.split('').map((c) => c + c).join('') : h.padEnd(6, '0').slice(0, 6)
  const v = Number.parseInt(n, 16)
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255]
}
export const rgba = (hex: string, a: number): string => {
  const [r, g, b] = hexToRgb(hex)
  return `rgba(${r},${g},${b},${clamp01(a).toFixed(3)})`
}
export const mixHex = (a: string, b: string, t: number): string => {
  const [ar, ag, ab] = hexToRgb(a)
  const [br, bg, bb] = hexToRgb(b)
  const k = clamp01(t)
  const h = (x: number) => Math.round(x).toString(16).padStart(2, '0')
  return `#${h(lerp(ar, br, k))}${h(lerp(ag, bg, k))}${h(lerp(ab, bb, k))}`
}

/* ───────────────────────── deterministic noise ───────────────────────── */

/** Integer hash -> float in [0,1). Same inputs always give the same output. */
export const hash01 = (a: number, b = 0, c = 0): number => {
  let h = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1) ^ Math.imul(c | 0, 0x9e3779b1)
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b)
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35)
  h ^= h >>> 16
  return (h >>> 0) / 4294967296
}

export const mulberry32 = (seed: number): (() => number) => {
  let a = seed | 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Smooth 1-D value noise in [-1, 1]. x in any unit; seed picks the lattice. */
export const valueNoise = (x: number, seed = 0): number => {
  const i = Math.floor(x)
  const f = x - i
  const u = f * f * (3 - 2 * f)
  const a = hash01(i, seed) * 2 - 1
  const b = hash01(i + 1, seed) * 2 - 1
  return a + (b - a) * u
}

/** Stable small string hash (FNV-1a) for seeding from ids / titles. */
export const hashString = (s: string): number => {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}
