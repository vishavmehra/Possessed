/** Tiny deterministic helpers (no deps, no DOM). Same seed parts => same sequence, in the browser and in the worker. */

/** 32-bit FNV-1a */
export function fnv1a(str: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export interface Rng {
  /** [0,1) */
  next(): number
  /** integer in [0,n) */
  int(n: number): number
  pick<T>(arr: readonly T[]): T
  chance(p: number): boolean
}

export function seedFrom(...parts: Array<string | number | undefined | null>): number {
  return fnv1a(parts.map((p) => (p === undefined || p === null ? '' : String(p))).join('\u241f'))
}

export function makeRng(...parts: Array<string | number | undefined | null>): Rng {
  const next = mulberry32(seedFrom(...parts))
  return {
    next,
    int: (n) => (n <= 1 ? 0 : Math.floor(next() * n)),
    pick: <T>(arr: readonly T[]): T => {
      if (arr.length === 0) throw new Error('rng.pick: empty array')
      return arr[Math.floor(next() * arr.length)] as T
    },
    chance: (p) => next() < p,
  }
}
