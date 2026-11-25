/**
 * Cut-plan validation, deterministic fallback and region building for Stitch (docs/06 §6.4, CLAUDE.md §3.3).
 * Pure geometry: no DOM. Everything here is testable in node.
 *
 * How a FusionCutPlan v1 is interpreted (this is the contract the /fuse prompt must follow):
 * - seamPath is a polyline in normalised FUSED-canvas space (0..1). It splits the canvas in two:
 *   mostly horizontal seam => parts stack top / bottom, mostly vertical => left / right.
 *   The seam is oriented along its long axis and extended to the canvas borders, so it always cuts the canvas in two.
 * - "before" part = top (horizontal) or left (vertical). `region` hints ("top", "cap", "head", "left", "bottom", "body",
 *   "right" ...) decide which of A / B is the "before" part; A is "before" when the hints say nothing.
 * - proportion = how much of that source is kept; the seam position is authoritative and must agree with the
 *   proportion of the "before" source (±0.2 of canvas area) — otherwise the plan is rejected.
 * - transform = tweak of the kept part inside its own region, around the region centre:
 *   x / y are fractions of the fused canvas width / height, scale multiplies, rotation in radians.
 */
import { FusionCutPlan } from '@shared/schemas'
import {
  EPS,
  area,
  bbox,
  chaikin,
  dedupe,
  isClosedPolygon,
  isFinitePt,
  resample,
  selfIntersects,
  withWinding,
  type Pt,
} from './geometry'
import { clamp01 } from './util'

export type Orientation = 'horizontal' | 'vertical'
export interface Size {
  w: number
  h: number
}
/** Canvas-style 2x3 affine: x' = a x + c y + e ; y' = b x + d y + f */
export interface Affine {
  a: number
  b: number
  c: number
  d: number
  e: number
  f: number
}
export const applyAffine = (t: Affine, p: Pt): Pt => ({ x: t.a * p.x + t.c * p.y + t.e, y: t.b * p.x + t.d * p.y + t.f })

export const LIMITS = {
  /** each region must cover at least this share of the fused canvas */
  minRegionArea: 0.05,
  proportionSumTolerance: 0.15,
  seamProportionTolerance: 0.2,
  /** seam must travel across at least this much of the canvas */
  minSeamSpan: 0.5,
  maxOffset: 0.35,
  minScale: 0.5,
  maxScale: 2.5,
  maxRotation: Math.PI / 4,
} as const

export class FusionGeometryError extends Error {
  constructor(public readonly errors: string[]) {
    super(`Invalid fusion geometry: ${errors.join('; ')}`)
    this.name = 'FusionGeometryError'
  }
}

/* ───────────── seam → regions (normalised space) ───────────── */

export interface GeoOpts {
  /** Chaikin iterations on the seam (default 2; 0 keeps a torn/jagged seam crisp) */
  smooth?: number
  /** seam resolution after arc-length resampling (default 48) */
  samples?: number
  /** how far (0..1 of the split axis) the "before" part extends under the seam (default 0.012) */
  overlap?: number
}

export interface SeamGeometry {
  orientation: Orientation
  /** true when source A is the top / left part */
  aIsBefore: boolean
  /** smoothed, resampled seam; first / last point sit on the canvas borders */
  seam: Pt[]
  before: Pt[]
  after: Pt[]
  /** "before" polygon pushed past the seam — hidden underlay so no gap shows between the parts */
  overlapBefore: Pt[]
}

const BEFORE_WORDS = /\b(top|upper|up|cap|head|lid|crown|neck|left|front|nozzle|spout|hat)\b/
const AFTER_WORDS = /\b(bottom|lower|down|base|body|foot|feet|leg|legs|right|back|stand|sole)\b/
function sideOf(region: string): 'before' | 'after' | null {
  const r = region.toLowerCase()
  const b = BEFORE_WORDS.test(r)
  const a = AFTER_WORDS.test(r)
  return b && !a ? 'before' : a && !b ? 'after' : null
}
function aIsBeforePart(plan: FusionCutPlan): boolean {
  const a = sideOf(plan.sourceA.region)
  if (a) return a === 'before'
  const b = sideOf(plan.sourceB.region)
  if (b) return b === 'after'
  return true
}

function polysFromSeam(seam: Pt[], o: Orientation): { before: Pt[]; after: Pt[] } {
  const rev = [...seam].reverse()
  const raw =
    o === 'horizontal'
      ? { before: [{ x: 0, y: 0 }, { x: 1, y: 0 }, ...rev], after: [...seam, { x: 1, y: 1 }, { x: 0, y: 1 }] }
      : { before: [{ x: 0, y: 0 }, ...seam, { x: 0, y: 1 }], after: [{ x: 1, y: 0 }, { x: 1, y: 1 }, ...rev] }
  return { before: withWinding(dedupe(raw.before), 1), after: withWinding(dedupe(raw.after), 1) }
}

/** Build seam + the two regions. Never throws; returns the reasons when the geometry is unusable. */
export function buildGeometry(plan: FusionCutPlan, opts: GeoOpts = {}): { errors: string[]; geo?: SeamGeometry } {
  const { smooth = 2, samples = 48, overlap = 0.012 } = opts
  const errors: string[] = []
  const raw: Pt[] = plan.seamPath.map((p) => ({ x: p.x, y: p.y }))
  if (raw.length < 2) return { errors: ['seamPath needs at least 2 points'] }
  if (!raw.every((p) => isFinitePt(p) && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1)) {
    return { errors: ['seamPath has non-finite or out-of-range coordinates'] }
  }

  const bb = bbox(raw)
  const spanX = bb.maxX - bb.minX
  const spanY = bb.maxY - bb.minY
  const orientation: Orientation = spanX >= spanY ? 'horizontal' : 'vertical'
  const long = orientation === 'horizontal' ? 'x' : 'y'
  if (Math.max(spanX, spanY) < LIMITS.minSeamSpan) {
    return { errors: [`seam is degenerate: it spans only ${(Math.max(spanX, spanY) * 100).toFixed(0)}% of the canvas`] }
  }

  // orient along the long axis, then extend to both borders
  let pts = raw[0][long] > raw[raw.length - 1][long] ? [...raw].reverse() : [...raw]
  // snap to the borders (or extend with a straight run when the path stops short)
  if (pts[0][long] > EPS) pts.unshift({ ...pts[0], [long]: 0 })
  else pts[0] = { ...pts[0], [long]: 0 }
  const end = pts.length - 1
  if (pts[end][long] < 1 - EPS) pts.push({ ...pts[end], [long]: 1 })
  else pts[end] = { ...pts[end], [long]: 1 }
  pts = pts.filter((p, i) => i === 0 || Math.hypot(p.x - pts[i - 1].x, p.y - pts[i - 1].y) > EPS)

  const seam = resample(chaikin(pts, smooth), Math.max(2, samples)).map((p) => ({ x: clamp01(p.x), y: clamp01(p.y) }))
  const { before, after } = polysFromSeam(seam, orientation)

  for (const [name, poly] of [['before', before], ['after', after]] as const) {
    if (!isClosedPolygon(poly)) errors.push(`${name} region is not a closed, non-degenerate polygon`)
    else if (selfIntersects(poly)) errors.push(`${name} region self-intersects (the seam crosses itself or touches the border)`)
    else if (area(poly) < LIMITS.minRegionArea) errors.push(`${name} region is too small (${(area(poly) * 100).toFixed(1)}% of the canvas)`)
  }
  if (errors.length) return { errors }

  const aIsBefore = aIsBeforePart(plan)
  const pBefore = aIsBefore ? plan.sourceA.proportion : plan.sourceB.proportion
  if (Math.abs(area(before) - pBefore) > LIMITS.seamProportionTolerance) {
    return {
      errors: [`seam position (${(area(before) * 100).toFixed(0)}% for the ${orientation === 'horizontal' ? 'top' : 'left'} part) disagrees with the declared proportion (${(pBefore * 100).toFixed(0)}%)`],
    }
  }

  const shifted = seam.map((p) => (orientation === 'horizontal' ? { x: p.x, y: clamp01(p.y + overlap) } : { x: clamp01(p.x + overlap), y: p.y }))
  const overlapBefore = polysFromSeam(shifted, orientation).before
  return { errors: [], geo: { orientation, aIsBefore, seam, before, after, overlapBefore } }
}

/* ───────────── validation ───────────── */

export interface PlanAnalysis {
  errors: string[]
  plan?: FusionCutPlan
  geo?: SeamGeometry
}

/** Schema + semantic + geometry checks in one pass; collects every problem it can find. */
export function analysePlan(input: unknown, opts: GeoOpts = {}): PlanAnalysis {
  const parsed = FusionCutPlan.safeParse(input)
  if (!parsed.success) {
    return { errors: parsed.error.issues.map((i) => `${i.path.join('.') || 'plan'}: ${i.message}`) }
  }
  const plan = parsed.data
  const errors: string[] = []

  const sum = plan.sourceA.proportion + plan.sourceB.proportion
  if (Math.abs(sum - 1) > LIMITS.proportionSumTolerance) errors.push(`proportions must sum to ~1 (got ${sum.toFixed(2)})`)

  for (const [name, t] of [['sourceA', plan.sourceA.transform], ['sourceB', plan.sourceB.transform]] as const) {
    if (![t.x, t.y, t.scale, t.rotation].every(Number.isFinite)) errors.push(`${name}.transform is not finite`)
    if (Math.abs(t.x) > LIMITS.maxOffset || Math.abs(t.y) > LIMITS.maxOffset) errors.push(`${name}.transform offset exceeds ±${LIMITS.maxOffset}`)
    if (t.scale < LIMITS.minScale || t.scale > LIMITS.maxScale) errors.push(`${name}.transform.scale must be within ${LIMITS.minScale}..${LIMITS.maxScale}`)
    if (Math.abs(t.rotation) > LIMITS.maxRotation) errors.push(`${name}.transform.rotation exceeds ±${Math.round((LIMITS.maxRotation * 180) / Math.PI)}°`)
  }

  const g = buildGeometry(plan, opts)
  errors.push(...g.errors)
  return { errors, plan, geo: errors.length ? undefined : g.geo }
}

export function validateCutPlan(plan: unknown): { ok: boolean; errors: string[] } {
  const { errors } = analysePlan(plan)
  return { ok: errors.length === 0, errors }
}

/* ───────────── deterministic default ───────────── */

export interface PlanSource {
  name?: string
  size?: Size
}

function fnv1a(s: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193)
  return h >>> 0
}
function mulberry32(seed: number) {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const IDENTITY = { x: 0, y: 0, scale: 1, rotation: 0 }

/**
 * Deterministic fallback: A keeps its top 40 %, B its bottom 60 %, joined by a gently wavy seam.
 * Same inputs always give the same plan. `torn` makes a jagged torn-paper seam for the collage style.
 */
export function defaultCutPlan(a: PlanSource, b: PlanSource, opts: { torn?: boolean } = {}): FusionCutPlan {
  const key = `${a.name ?? ''}|${b.name ?? ''}|${a.size?.w ?? 0}x${a.size?.h ?? 0}|${b.size?.w ?? 0}x${b.size?.h ?? 0}`
  const rnd = mulberry32(fnv1a(key))
  const pA = 0.4
  const amp = 0.025 + rnd() * 0.02
  const phase = rnd() * Math.PI * 2
  const n = opts.torn ? 41 : 9
  const seamPath = Array.from({ length: n }, (_, i) => {
    const x = i / (n - 1)
    const jag = opts.torn && i > 0 && i < n - 1 ? (rnd() - 0.5) * 0.05 : 0
    // round to 4 decimals so the plan is byte-stable once serialised
    return { x: +x.toFixed(4), y: +Math.min(0.9, Math.max(0.1, pA + amp * Math.sin(Math.PI * 3 * x + phase) + jag)).toFixed(4) }
  })
  return {
    version: 1,
    sourceA: { region: 'top', proportion: pA, transform: { ...IDENTITY } },
    sourceB: { region: 'bottom', proportion: 1 - pA, transform: { ...IDENTITY } },
    seamPath,
  }
}

/** Validate; when invalid, apply the deterministic default so the user still gets a fusion. */
export function resolveCutPlan(
  input: unknown,
  a: PlanSource,
  b: PlanSource,
  opts: { forceFallback?: boolean; torn?: boolean } = {},
): { plan: FusionCutPlan; fallback: boolean; errors: string[] } {
  const { errors, plan } = opts.forceFallback ? { errors: ['fallback forced'], plan: undefined } : analysePlan(input)
  if (!errors.length && plan) return { plan, fallback: false, errors: [] }
  return { plan: defaultCutPlan(a, b, { torn: opts.torn }), fallback: true, errors }
}

/* ───────────── plan → output layout (pixels) ───────────── */

export interface FusionLayer {
  src: 'A' | 'B'
  /** clip polygon in output pixels */
  clip: Pt[]
  /** source pixel -> output pixel */
  transform: Affine
}

export interface FusionLayout {
  size: Size
  orientation: Orientation
  aIsBefore: boolean
  /** closed, non-self-intersecting, same winding; together they tile the canvas exactly */
  regionA: Pt[]
  regionB: Pt[]
  /** draw order: underlay (extends past the seam) first, overlay (exact region) second */
  layers: [FusionLayer, FusionLayer]
  /** smoothed seam in output pixels */
  seam: Pt[]
  /** same seam, normalised to the output canvas */
  seamNorm: Pt[]
}

const MAX_DIM = 1536
const clampN = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const validSize = (s: Size) => Number.isFinite(s.w) && Number.isFinite(s.h) && s.w > 0 && s.h > 0

/**
 * Turn a (valid) plan + the two source sizes into the fused canvas size, two closed regions in output pixels and the
 * source->output transforms. Throws FusionGeometryError for an invalid plan or size — call validateCutPlan /
 * resolveCutPlan first when the plan comes from the AI.
 */
export function planToRegions(plan: FusionCutPlan, sizeA: Size, sizeB: Size, opts: GeoOpts = {}): FusionLayout {
  if (!validSize(sizeA) || !validSize(sizeB)) throw new FusionGeometryError(['source image size is invalid'])
  const { errors, geo } = analysePlan(plan, opts)
  if (!geo) throw new FusionGeometryError(errors)

  // 1. canvas size: both sources are scaled to fill the stacking axis, the cross axis takes the wider one
  const horizontal = geo.orientation === 'horizontal'
  let s = { A: 1, B: 1 }
  let W: number
  let H: number
  if (horizontal) {
    const ref = clampN(Math.max(sizeA.h, sizeB.h), 256, 1280)
    s = { A: ref / sizeA.h, B: ref / sizeB.h }
    H = ref
    W = Math.max(sizeA.w * s.A, sizeB.w * s.B)
  } else {
    const ref = clampN(Math.max(sizeA.w, sizeB.w), 256, 1280)
    s = { A: ref / sizeA.w, B: ref / sizeB.w }
    W = ref
    H = Math.max(sizeA.h * s.A, sizeB.h * s.B)
  }
  const f = Math.min(1, MAX_DIM / Math.max(W, H))
  W = Math.max(1, Math.round(W * f))
  H = Math.max(1, Math.round(H * f))
  s = { A: s.A * f, B: s.B * f }

  // 2. polygons to pixels
  const px = (poly: Pt[]) => poly.map((p) => ({ x: p.x * W, y: p.y * H }))
  const before = px(geo.before)
  const after = px(geo.after)
  const regionA = geo.aIsBefore ? before : after
  const regionB = geo.aIsBefore ? after : before

  // 3. per-source transform: base placement (fill stacking axis, centre cross axis) then the plan's tweak about the region centre
  const make = (src: 'A' | 'B', size: Size, region: Pt[], isBefore: boolean): Affine => {
    const t = (src === 'A' ? plan.sourceA : plan.sourceB).transform
    const k = s[src]
    const ox = horizontal ? (W - size.w * k) / 2 : isBefore ? 0 : W - size.w * k
    const oy = horizontal ? (isBefore ? 0 : H - size.h * k) : (H - size.h * k) / 2
    const bb = bbox(region)
    const P = { x: (bb.minX + bb.maxX) / 2, y: (bb.minY + bb.maxY) / 2 }
    const cos = Math.cos(t.rotation)
    const sin = Math.sin(t.rotation)
    const vx = ox - P.x
    const vy = oy - P.y
    const kk = t.scale * k
    return {
      a: kk * cos,
      b: kk * sin,
      c: -kk * sin,
      d: kk * cos,
      e: P.x + t.x * W + t.scale * (cos * vx - sin * vy),
      f: P.y + t.y * H + t.scale * (sin * vx + cos * vy),
    }
  }
  const tA = make('A', sizeA, regionA, geo.aIsBefore)
  const tB = make('B', sizeB, regionB, !geo.aIsBefore)

  const underlay: FusionLayer = geo.aIsBefore
    ? { src: 'A', clip: px(geo.overlapBefore), transform: tA }
    : { src: 'B', clip: px(geo.overlapBefore), transform: tB }
  const overlay: FusionLayer = geo.aIsBefore ? { src: 'B', clip: regionB, transform: tB } : { src: 'A', clip: regionA, transform: tA }

  return {
    size: { w: W, h: H },
    orientation: geo.orientation,
    aIsBefore: geo.aIsBefore,
    regionA,
    regionB,
    layers: [underlay, overlay],
    seam: px(geo.seam),
    seamNorm: geo.seam.map((p) => ({ ...p })),
  }
}
