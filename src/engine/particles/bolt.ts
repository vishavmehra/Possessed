/**
 * Procedural lightning — pure, DOM-free, deterministic (CLAUDE.md §3.3 operating-table strike, docs/04 §12.3).
 *
 * generateBolt: midpoint displacement trunk from `from` to `to` (endpoints exact) + seeded branches that
 * sprout from trunk / branch vertices. strikeEnvelope: progress 0..1 → leader growth, return-stroke peaks,
 * restrikes and fade. Photosensitivity: restrikes are capped so one strike never exceeds 3 flashes.
 */
import { mulberry32, range, type Rng } from './rng'

export type Vec3 = readonly [number, number, number]
type V3 = [number, number, number]

export interface BoltOptions {
  seed?: number
  /** midpoint-displacement passes on the trunk: 2^generations segments (default 6 → 64) */
  generations?: number
  /** largest first-pass jag as a fraction of the from→to distance (default 0.18) */
  displacement?: number
  /** chance an interior trunk vertex sprouts a branch (default 0.16, decays with depth) */
  branchChance?: number
  /** branch nesting depth (default 2) */
  maxDepth?: number
  /** hard cap on branch count, bounds the draw cost (default 8) */
  maxBranches?: number
}

export interface BoltPath {
  points: V3[]
  /** arc length of each point from the strike origin, normalised so the trunk spans exactly 0..1 */
  t: number[]
  /** 0 = trunk */
  depth: number
  /** parent path index, -1 for the trunk */
  parent: number
}

export interface Bolt {
  /** paths[0] is the trunk */
  paths: BoltPath[]
  /** world length of the trunk polyline */
  length: number
  /** largest t over all paths (branch tips can pass 1) */
  tMax: number
}

const sub = (a: Vec3, b: Vec3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const len = (v: Vec3) => Math.hypot(v[0], v[1], v[2])
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const norm = (v: Vec3): V3 => {
  const l = len(v) || 1
  return [v[0] / l, v[1] / l, v[2] / l]
}

/** random unit vector perpendicular to the unit vector `dir` */
function randomPerp(dir: Vec3, rng: Rng): V3 {
  for (let i = 0; i < 8; i++) {
    const z = rng() * 2 - 1
    const th = rng() * Math.PI * 2
    const s = Math.sqrt(1 - z * z)
    const r: V3 = [s * Math.cos(th), s * Math.sin(th), z]
    const d = dot(r, dir)
    const p: V3 = [r[0] - d * dir[0], r[1] - d * dir[1], r[2] - d * dir[2]]
    if (len(p) > 1e-3) return norm(p)
  }
  return norm(Math.abs(dir[0]) < 0.9 ? [0, -dir[2], dir[1]] : [-dir[2], 0, dir[0]])
}

/** midpoint displacement from a to b; returns 2^generations + 1 points, endpoints are a and b exactly */
function displace(a: V3, b: V3, generations: number, amp: number, rng: Rng): V3[] {
  let pts: V3[] = [a, b]
  let off = amp
  for (let g = 0; g < generations; g++) {
    const next: V3[] = [pts[0]]
    for (let i = 0; i < pts.length - 1; i++) {
      const p = pts[i]
      const q = pts[i + 1]
      const n = randomPerp(norm(sub(q, p)), rng)
      const k = (rng() * 2 - 1) * off
      next.push([(p[0] + q[0]) / 2 + n[0] * k, (p[1] + q[1]) / 2 + n[1] * k, (p[2] + q[2]) / 2 + n[2] * k], q)
    }
    pts = next
    off *= 0.5
  }
  return pts
}

function arcT(points: V3[], t0: number, scale: number): number[] {
  const t = [t0]
  for (let i = 1; i < points.length; i++) t.push(t[i - 1] + len(sub(points[i], points[i - 1])) * scale)
  return t
}

export function generateBolt(from: Vec3, to: Vec3, opts: BoltOptions = {}): Bolt {
  const {
    seed = 1,
    generations = 6,
    displacement = 0.18,
    branchChance = 0.16,
    maxDepth = 2,
    maxBranches = 8,
  } = opts
  const rng = mulberry32(seed)
  const a: V3 = [from[0], from[1], from[2]]
  const b: V3 = [to[0], to[1], to[2]]
  const dist = len(sub(b, a))
  const trunkPts = displace(a, b, generations, dist * displacement, rng)

  let trunkLen = 0
  for (let i = 1; i < trunkPts.length; i++) trunkLen += len(sub(trunkPts[i], trunkPts[i - 1]))
  const inv = trunkLen > 0 ? 1 / trunkLen : 0
  const t = arcT(trunkPts, 0, inv)
  t[t.length - 1] = 1 // exact, no float drift
  const paths: BoltPath[] = [{ points: trunkPts, t, depth: 0, parent: -1 }]

  const sprout = (parentIndex: number, depth: number) => {
    const parent = paths[parentIndex]
    const pts = parent.points
    for (let i = 1; i < pts.length - 1; i++) {
      if (paths.length - 1 >= maxBranches) return
      // no branches right at the impact point, they read as noise there
      if (parentIndex === 0 && (parent.t[i] < 0.05 || parent.t[i] > 0.85)) continue
      if (rng() >= branchChance * Math.pow(0.6, depth)) continue
      const start = pts[i]
      const fwd = norm(sub(pts[i + 1], pts[i - 1]))
      const side = randomPerp(fwd, rng)
      const ang = range(rng, 0.35, 0.8)
      const dir = norm([
        fwd[0] * Math.cos(ang) + side[0] * Math.sin(ang),
        fwd[1] * Math.cos(ang) + side[1] * Math.sin(ang),
        fwd[2] * Math.cos(ang) + side[2] * Math.sin(ang),
      ])
      const L = trunkLen * range(rng, 0.12, 0.3) * Math.pow(0.65, depth)
      const end: V3 = [start[0] + dir[0] * L, start[1] + dir[1] * L, start[2] + dir[2] * L]
      const gens = Math.max(2, generations - 2 - depth)
      const bpts = displace([start[0], start[1], start[2]], end, gens, L * displacement, rng)
      paths.push({ points: bpts, t: arcT(bpts, parent.t[i], inv), depth: depth + 1, parent: parentIndex })
      if (depth + 1 < maxDepth) sprout(paths.length - 1, depth + 1)
    }
  }
  if (maxDepth > 0 && maxBranches > 0) sprout(0, 0)

  let tMax = 1
  for (const p of paths) tMax = Math.max(tMax, p.t[p.t.length - 1])
  return { paths, length: trunkLen, tMax }
}

// ---------------------------------------------------------------------------------------------------------------
// Strike envelope

export interface StrikeState {
  /** reveal front in trunk-normalised arc length; a large value shows the whole channel */
  leader: number
  /** channel brightness 0..1 */
  brightness: number
  /** visible pre-generated channel shape: 0 = first strike, k = k-th restrike */
  variant: number
  /** impact flash 0..1 (glow + light at the strike point) */
  flash: number
  /** branch brightness factor 0..1 */
  branches: number
}

/** hard cap: 1 return stroke + 2 restrikes = at most 3 flashes per strike (WCAG 2.3.1) */
export const MAX_RESTRIKES = 2
/** progress at which the stepped leader reaches the target and the return stroke fires */
export const LEADER_END = 0.16
const LAST_PEAK = 0.7
const FULL = 1e6

const smooth = (e0: number, e1: number, x: number) => {
  const k = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)))
  return k * k * (3 - 2 * k)
}

export const strikePeak = (k: number, restrikes: number) =>
  k === 0 ? LEADER_END : LEADER_END + (k * (LAST_PEAK - LEADER_END)) / restrikes

export const newStrikeState = (): StrikeState => ({ leader: 0, brightness: 0, variant: 0, flash: 0, branches: 0 })

/**
 * progress 0..1 → strike state (writes into `out`, no allocation). Phases: dim stepped leader grows to the
 * target (0..LEADER_END), return-stroke peak, `restrikes` evenly spaced re-illuminations, glow fades to 0 at 1.
 */
export function strikeEnvelope(progress: number, restrikes = MAX_RESTRIKES, out: StrikeState = newStrikeState()): StrikeState {
  const p = Math.min(1, Math.max(0, progress))
  const n = Math.min(MAX_RESTRIKES, Math.max(0, Math.round(restrikes)))
  if (p <= 0 || p >= 1) {
    out.leader = p >= 1 ? FULL : 0
    out.brightness = out.flash = out.branches = 0
    out.variant = p >= 1 ? n : 0
    return out
  }
  if (p < LEADER_END) {
    const k = p / LEADER_END
    out.leader = k
    out.brightness = 0.16 + 0.2 * k
    out.variant = 0
    out.flash = 0
    out.branches = 1
    return out
  }
  let b = 0
  let variant = 0
  for (let k = 0; k <= n; k++) {
    const pk = strikePeak(k, n)
    if (p < pk) break
    variant = k
    b = Math.max(b, (k === 0 ? 1 : 0.82) * Math.exp(-(p - pk) / 0.06))
  }
  // the channel keeps a faint residual glow between strokes, everything fades to 0 by progress 1
  const tail = 1 - smooth(0.78, 1, p)
  out.leader = FULL
  out.brightness = Math.max(b, 0.14) * tail
  out.variant = variant
  out.flash = b * b
  out.branches = variant === 0 ? Math.exp(-(p - LEADER_END) / 0.1) : 0.35 * b
  return out
}
