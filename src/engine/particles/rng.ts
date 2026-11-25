/**
 * Deterministic PRNG for every FX generator (mulberry32). Same seed → same sequence on every device,
 * so bolts, seams, particle fields and noise textures render identically in preview, export and tests.
 */
export type Rng = () => number

export function mulberry32(seed: number): Rng {
  // mix the seed so 0, 1, 2… start far apart; Math.imul keeps it 32-bit on every engine
  let a = Math.imul((Math.floor(seed) | 0) ^ 0x9e3779b9, 0x85ebca6b) >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** uniform in [lo, hi) */
export const range = (rng: Rng, lo: number, hi: number) => lo + (hi - lo) * rng()
