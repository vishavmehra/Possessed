/** Pure layout helpers for the Codex shelf (the "wall"): tilt, column drop, focus neighbours. */

/** FNV-1a, deterministic per id. */
export const hash = (s: string): number => {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}

/** Largest card tilt in degrees (either direction). */
export const TILT_MAX_DEG = 3

/** Deterministic card tilt in [-3, 3] degrees, in 0.1deg steps. */
export function tiltFor(id: string): number {
  const steps = TILT_MAX_DEG * 20 + 1
  return ((hash(id) % steps) - TILT_MAX_DEG * 10) / 10
}

/** True when the card at `index` sits in an odd column of a `cols`-wide grid (these drop a little, like pinned cards). */
export function isDropped(index: number, cols: number): boolean {
  return cols > 1 && (index % cols) % 2 === 1
}

/**
 * For every id that left the list, the id that should receive focus: the next card by position that is still
 * there, else the previous one, else null (the shelf is empty).
 */
export function successorIds(prev: readonly string[], next: readonly string[]): Map<string, string | null> {
  const kept = new Set(next)
  const out = new Map<string, string | null>()
  prev.forEach((id, i) => {
    if (kept.has(id)) return
    let found: string | null = null
    for (let j = i + 1; j < prev.length && found === null; j++) {
      const c = prev[j]
      if (c !== undefined && kept.has(c)) found = c
    }
    for (let j = i - 1; j >= 0 && found === null; j--) {
      const c = prev[j]
      if (c !== undefined && kept.has(c)) found = c
    }
    out.set(id, found)
  })
  return out
}
