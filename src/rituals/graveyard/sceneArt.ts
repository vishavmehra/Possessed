import { hashString } from '@shared/personalities'

/** Procedural moonlit scenery: stars, a bare tree and a ridge line. Pure functions of a seed, so the scene never changes between visits. */

function rng(seed: string) {
  let a = hashString(seed) >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const r1 = (v: number) => Math.round(v * 10) / 10

export interface Star {
  x: number
  y: number
  size: number
  twinkle: boolean
  delay: number
}

/** `x` in cqw, `y` in cqh (the upper 55% of the stage). */
export function buildStars(count = 46, seed = 'graveyard-stars'): Star[] {
  const rand = rng(seed)
  const stars: Star[] = []
  while (stars.length < count) {
    const x = r1(rand() * 100)
    const y = r1(rand() * 55)
    const size = rand() > 0.82 ? 3 : 2
    const twinkle = rand() > 0.7
    const delay = r1(rand() * 6)
    // keep the sky behind the title text clear, so no star reads as a speck on a letter
    if (x < TITLE_BOX.x && y < TITLE_BOX.y) continue
    stars.push({ x, y, size, twinkle, delay })
  }
  return stars
}

/** The top-left of the stage (cqw, cqh) where the title and intro sit. */
export const TITLE_BOX = { x: 52, y: 36 } as const

/**
 * A bare tree as one stroked path: a trunk that forks recursively. viewBox 0 0 100 140, trunk at the bottom centre.
 * Branch angles lean toward `lean` (radians, negative = toward the left) so the tree reaches for the moon.
 */
export function buildTree(seed = 'graveyard-tree', lean = -0.25): { trunk: string; twigs: string } {
  const rand = rng(seed)
  const trunk: string[] = []
  const twigs: string[] = []
  const grow = (x: number, y: number, angle: number, len: number, depth: number) => {
    const x2 = x + Math.sin(angle) * len
    const y2 = y - Math.cos(angle) * len
    ;(depth >= 4 ? twigs : trunk).push(`M${r1(x)} ${r1(y)}L${r1(x2)} ${r1(y2)}`)
    if (depth >= 6 || len < 3) return
    const kids = depth < 2 ? 2 : rand() > 0.35 ? 2 : 1
    for (let i = 0; i < kids; i++) {
      const spread = (rand() * 0.5 + 0.28) * (kids === 1 ? 0.6 : i === 0 ? -1 : 1)
      grow(x2, y2, angle + spread + lean * 0.12, len * (0.68 + rand() * 0.12), depth + 1)
    }
  }
  grow(50, 140, lean, 30, 0)
  return { trunk: trunk.join(''), twigs: twigs.join('') }
}

/** A ridge line closed along the bottom: viewBox 0 0 100 100, stretched to fill (preserveAspectRatio none). */
export function buildRidge(seed: string, base = 55, amp = 22, points = 9): string {
  const rand = rng(seed)
  const ys = Array.from({ length: points }, (_, i) => r1(base - rand() * amp - Math.sin((i / (points - 1)) * Math.PI) * 6))
  const step = 100 / (points - 1)
  let d = `M0 100V${ys[0]}`
  for (let i = 1; i < points; i++) {
    const x0 = (i - 1) * step
    const x1 = i * step
    d += `C${r1(x0 + step / 2)} ${ys[i - 1]} ${r1(x1 - step / 2)} ${ys[i]} ${r1(x1)} ${ys[i]}`
  }
  return `${d}V100Z`
}
