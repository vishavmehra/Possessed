/**
 * Deformable 2D mesh for a product cutout. CLAUDE.md §3.2 / §15.2, docs/06 §5.2, docs/18 §5.2.
 *
 * RIG SPACE (used by everything in src/engine/rig and src/engine/creature):
 *   isotropic units, the FULL cutout image is 1 unit tall and `aspect` (= w/h) units wide,
 *   x right, y UP, image centre column at x = 0, image bottom row at y = 0.
 *   normalised cutout coords (0..1, y down) <-> rig space:  x = (nx - 0.5) * aspect,  y = 1 - ny.
 * UVs are image space (u = nx, v = ny, y down) — textures must be uploaded with flipY = false.
 *
 * The grid covers the opaque content bounds (+1 padding ring), cells whose pixels are all below the alpha
 * threshold are dropped (then the kept set is dilated by `dilate` cells so the ectoplasm rim/glow has room).
 *
 * DEFORMATION MODEL (all terms are functions of the point's height h above the pinned base):
 *   x' = px + (x - px)·Sx(h) + lean(h) + wobble(h)        y' = py + Y(y - py)
 * with Sx > 0 and dY/dy > 0 everywhere, so the Jacobian det = Sx·Y' > 0: the continuous map is injective and
 * orientation preserving. Squash/stretch is volume preserving in 3D (Sx = 1/√sy) and ramps in above the base,
 * so the base line never moves (pinned). Local area factor ∈ [0.887, 1.139] for the documented ranges — inside
 * the ±15% tolerance of docs/18 §5.2 (property-tested per triangle and in total in mesh.test.ts).
 * Every grid triangle has two vertices on one row, so its deformed area = row-width·Sx · ΔY > 0: flips are
 * impossible by construction, not just unlikely.
 */
import { clamp, smoothstep } from './math'

/** One alpha byte per pixel, row-major, top row first. */
export interface AlphaMask {
  width: number
  height: number
  alpha: Uint8Array | Uint8ClampedArray
}

export interface RigMeshOptions {
  /** approximate cell count over the content box before dropping (adaptive cols × rows). docs/06 §5.2 → 200–400 tris. */
  targetCells?: number
  cols?: number
  rows?: number
  /** alpha (0..255) above which a pixel counts as product. Low on purpose: keeps anti-aliased edges. */
  alphaThreshold?: number
  /** cells of dilation around covered cells (room for rim / glow). 0 = exact coverage. */
  dilate?: number
}

export interface Box {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

export interface RigMesh {
  /** cutout image aspect (w / h) */
  aspect: number
  cols: number
  rows: number
  /** rest positions, xy interleaved, rig space */
  rest: Float32Array
  /** uv pairs, image space (y down) */
  uv: Float32Array
  /** CCW triangles (in y-up rig space) */
  indices: Uint16Array | Uint32Array
  vertexCount: number
  triangleCount: number
  /** base centre of the opaque content — the pinned point (rig space) */
  pivot: { x: number; y: number }
  /** opaque content size in rig units */
  width: number
  height: number
  content: Box
  /** rest bounds of the mesh (incl. dilation ring) */
  bounds: Box
  /** true when the mask had no pixel above the threshold (full rectangle used as fallback) */
  emptyMask: boolean
}

export interface DeformParams {
  /** 0..1 inhale level (already scaled by personality amplitude) */
  breath: number
  /** -1 squash .. +1 stretch */
  squash: number
  /** -1 left .. +1 right (shear growing with height) */
  lean: number
  /** -1..1 travelling jelly wave amplitude */
  wobble: number
  /** wave phase, radians */
  wobblePhase: number
}

export const REST_PARAMS: Readonly<DeformParams> = Object.freeze({ breath: 0, squash: 0, lean: 0, wobble: 0, wobblePhase: 0 })

/** Documented input ranges. Values outside are clamped by deform(). */
export const DEFORM_RANGES = Object.freeze({
  breath: [0, 1] as const,
  squash: [-1, 1] as const,
  lean: [-1, 1] as const,
  wobble: [-1, 1] as const,
})

/** Deformation constants (rig units are relative to content height H). */
export const DEFORM_K = Object.freeze({
  /** sy = e^(squash·k): stretch +17% / squash −21% */
  stretchLog: 0.16,
  squashLog: 0.24,
  /** full inhale (breath = 1): +2.4% height, +3% chest width — personality breathAmp 0.03 maps to breath = 1 */
  breathY: 0.024,
  breathX: 0.03,
  /** top displacement for |lean| = 1, × H */
  lean: 0.16,
  /** wobble amplitude at the top, × H */
  wobble: 0.045,
  wobbleWaveK: 2.4,
  /** height (fraction of H) over which squash ramps in above the pinned base */
  ramp: 0.3,
})

/** Area tolerance from docs/18 §5.2 — "within ±15% of the expected area". */
export const AREA_TOLERANCE = 0.15

const DEFAULT_TARGET_CELLS = 220
export const MIN_ROWS = 8
export const MIN_COLS = 3

/* ───────────────────────── building ───────────────────────── */

/** Extract one alpha byte per pixel from RGBA data. */
export function alphaFromRGBA(rgba: Uint8Array | Uint8ClampedArray, width: number, height: number): AlphaMask {
  const n = width * height
  const alpha = new Uint8Array(n)
  for (let i = 0; i < n; i++) alpha[i] = rgba[i * 4 + 3] as number
  return { width, height, alpha }
}

/** Opaque content bounds in normalised coords (0..1, y down) or null when nothing is above the threshold. */
export function contentBoundsNorm(mask: AlphaMask, threshold: number): { u0: number; v0: number; u1: number; v1: number } | null {
  const { width: w, height: h, alpha } = mask
  let minX = w
  let minY = h
  let maxX = -1
  let maxY = -1
  for (let y = 0; y < h; y++) {
    const row = y * w
    for (let x = 0; x < w; x++) {
      if ((alpha[row + x] as number) > threshold) {
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
      }
    }
  }
  if (maxX < 0) return null
  return { u0: minX / w, v0: minY / h, u1: (maxX + 1) / w, v1: (maxY + 1) / h }
}

/**
 * Build the rig mesh. `mask` null → full rectangle (e.g. tests or a missing mask).
 * Deterministic: same mask + options ⇒ identical mesh.
 */
export function buildRigMesh(mask: AlphaMask | null, aspect: number, opts: RigMeshOptions = {}): RigMesh {
  if (!(aspect > 0) || !Number.isFinite(aspect)) throw new Error(`buildRigMesh: invalid aspect ${aspect}`)
  const threshold = clamp(Math.round(opts.alphaThreshold ?? 10), 0, 254)
  const dilate = clamp(Math.round(opts.dilate ?? 1), 0, 4)

  const cb = mask ? contentBoundsNorm(mask, threshold) : null
  const emptyMask = mask !== null && cb === null
  const { u0, v0, u1, v1 } = cb ?? { u0: 0, v0: 0, u1: 1, v1: 1 }

  // content box in rig space
  const x0 = (u0 - 0.5) * aspect
  const x1 = (u1 - 0.5) * aspect
  const yBot = 1 - v1
  const yTop = 1 - v0
  const cw = Math.max(1e-6, x1 - x0)
  const ch = Math.max(1e-6, yTop - yBot)

  const target = clamp(Math.round(opts.targetCells ?? DEFAULT_TARGET_CELLS), 8, 4000)
  // ≥ 8 rows: the squash ramp spans 0.3·H, coarser rows would let single triangles exceed the area tolerance
  const cols = clamp(Math.round(opts.cols ?? Math.sqrt((target * cw) / ch)), MIN_COLS, 96)
  const rows = clamp(Math.round(opts.rows ?? target / cols), MIN_ROWS, 96)
  const dx = cw / cols
  const dy = ch / rows

  // full grid incl. one padding ring of cells on every side
  const pad = 1
  const gc = cols + 2 * pad
  const gr = rows + 2 * pad
  const gx0 = x0 - pad * dx
  const gy0 = yBot - pad * dy

  // coverage per cell (r = 0 is the BOTTOM row)
  const covered = new Uint8Array(gc * gr)
  if (!mask || emptyMask) {
    for (let r = pad; r < pad + rows; r++) for (let c = pad; c < pad + cols; c++) covered[r * gc + c] = 1
  } else {
    const { width: W, height: H, alpha } = mask
    for (let r = 0; r < gr; r++) {
      const cy0 = gy0 + r * dy
      const cy1 = cy0 + dy
      // rig y -> pixel row (y down)
      const py0 = Math.max(0, Math.floor((1 - cy1) * H))
      const py1 = Math.min(H, Math.ceil((1 - cy0) * H))
      for (let c = 0; c < gc; c++) {
        const cx0 = gx0 + c * dx
        const cx1 = cx0 + dx
        const px0 = Math.max(0, Math.floor((cx0 / aspect + 0.5) * W))
        const px1 = Math.min(W, Math.ceil((cx1 / aspect + 0.5) * W))
        let hit = 0
        for (let py = py0; py < py1 && !hit; py++) {
          const row = py * W
          for (let px = px0; px < px1; px++) {
            if ((alpha[row + px] as number) > threshold) {
              hit = 1
              break
            }
          }
        }
        covered[r * gc + c] = hit
      }
    }
  }

  // dilation (8-neighbourhood), repeated `dilate` times
  let kept = covered
  for (let it = 0; it < dilate; it++) {
    const next = new Uint8Array(kept)
    for (let r = 0; r < gr; r++) {
      for (let c = 0; c < gc; c++) {
        if (kept[r * gc + c]) continue
        let any = 0
        for (let rr = Math.max(0, r - 1); rr <= Math.min(gr - 1, r + 1) && !any; rr++)
          for (let cc = Math.max(0, c - 1); cc <= Math.min(gc - 1, c + 1); cc++)
            if (kept[rr * gc + cc]) {
              any = 1
              break
            }
        next[r * gc + c] = any
      }
    }
    kept = next
  }

  // compact vertex indices
  const vcols = gc + 1
  const vrows = gr + 1
  const vindex = new Int32Array(vcols * vrows).fill(-1)
  let vertexCount = 0
  let cellCount = 0
  for (let r = 0; r < gr; r++)
    for (let c = 0; c < gc; c++) {
      if (!kept[r * gc + c]) continue
      cellCount++
      for (const [vc, vr] of [
        [c, r],
        [c + 1, r],
        [c + 1, r + 1],
        [c, r + 1],
      ] as const) {
        const k = vr * vcols + vc
        if (vindex[k] === -1) vindex[k] = vertexCount++
      }
    }

  const rest = new Float32Array(vertexCount * 2)
  const uv = new Float32Array(vertexCount * 2)
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (let vr = 0; vr < vrows; vr++)
    for (let vc = 0; vc < vcols; vc++) {
      const i = vindex[vr * vcols + vc] as number
      if (i < 0) continue
      const x = gx0 + vc * dx
      const y = gy0 + vr * dy
      rest[i * 2] = x
      rest[i * 2 + 1] = y
      uv[i * 2] = x / aspect + 0.5
      uv[i * 2 + 1] = 1 - y
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
    }

  const triangleCount = cellCount * 2
  const indices = vertexCount > 65535 ? new Uint32Array(triangleCount * 3) : new Uint16Array(triangleCount * 3)
  let t = 0
  for (let r = 0; r < gr; r++)
    for (let c = 0; c < gc; c++) {
      if (!kept[r * gc + c]) continue
      const a = vindex[r * vcols + c] as number // bottom-left
      const b = vindex[r * vcols + c + 1] as number // bottom-right
      const d = vindex[(r + 1) * vcols + c + 1] as number // top-right
      const e = vindex[(r + 1) * vcols + c] as number // top-left
      // alternate diagonals so left/right deformation is symmetric; all CCW in y-up space
      if ((c + r) % 2 === 0) {
        indices[t++] = a
        indices[t++] = b
        indices[t++] = d
        indices[t++] = a
        indices[t++] = d
        indices[t++] = e
      } else {
        indices[t++] = a
        indices[t++] = b
        indices[t++] = e
        indices[t++] = b
        indices[t++] = d
        indices[t++] = e
      }
    }

  return {
    aspect,
    cols,
    rows,
    rest,
    uv,
    indices,
    vertexCount,
    triangleCount,
    pivot: { x: (x0 + x1) / 2, y: yBot },
    width: cw,
    height: ch,
    content: { minX: x0, minY: yBot, maxX: x1, maxY: yTop },
    bounds: vertexCount ? { minX, minY, maxX, maxY } : { minX: x0, minY: yBot, maxX: x1, maxY: yTop },
    emptyMask,
  }
}

/* ───────────────────────── deformation ───────────────────────── */

/** ∫₀ʰ smoothstep(0, a, t) dt  (closed form) */
const rampIntegral = (h: number, a: number): number => {
  if (h <= 0) return 0
  if (h >= a) return h - a / 2
  const x = h / a
  return a * (x * x * x - (x * x * x * x) / 2)
}

/** sanitised params (clamped to the documented ranges, NaN → 0) */
export function sanitizeDeform(p: Partial<DeformParams>): DeformParams {
  const f = (v: number | undefined, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : 0)
  return {
    breath: f(p.breath, 0, 1),
    squash: f(p.squash, -1, 1),
    lean: f(p.lean, -1, 1),
    wobble: f(p.wobble, -1, 1),
    wobblePhase: typeof p.wobblePhase === 'number' && Number.isFinite(p.wobblePhase) ? p.wobblePhase : 0,
  }
}

/** Precomputed per-call coefficients (so deformPoint and deform share one code path). */
interface DeformCoeffs {
  px: number
  py: number
  H: number
  sy: number
  breath: number
  lean: number
  wobble: number
  phase: number
}

const coeffs = (mesh: RigMesh, p: DeformParams): DeformCoeffs => ({
  px: mesh.pivot.x,
  py: mesh.pivot.y,
  H: mesh.height,
  sy: Math.exp(p.squash >= 0 ? p.squash * DEFORM_K.stretchLog : p.squash * DEFORM_K.squashLog),
  breath: p.breath,
  lean: p.lean,
  wobble: p.wobble,
  phase: p.wobblePhase,
})

function deformXY(k: DeformCoeffs, x: number, y: number, out: { x: number; y: number }): void {
  const dy = y - k.py
  if (dy <= 0) {
    // at / below the pinned base: rigid
    out.x = x
    out.y = y
    return
  }
  const h = dy / k.H
  const a = DEFORM_K.ramp
  const ramp = smoothstep(0, a, h)
  // vertical: Y' = 1 + (sy-1)·ramp + breathY·breath·ramp  →  integrate the ramp
  const yScaleExtra = k.sy - 1 + DEFORM_K.breathY * k.breath
  const Y = dy + yScaleExtra * k.H * rampIntegral(h, a)
  // horizontal: volume-preserving 1/√(sy_local), plus chest swell in the middle band
  const syLocal = 1 + (k.sy - 1) * ramp
  const band = smoothstep(0.1, 0.45, h) * (1 - smoothstep(0.75, 1.05, h))
  const Sx = (1 + DEFORM_K.breathX * k.breath * band) / Math.sqrt(syLocal)
  const leanDx = k.lean * DEFORM_K.lean * k.H * (0.55 * h + 0.45 * h * h)
  const wobDx = k.wobble === 0 ? 0 : k.wobble * DEFORM_K.wobble * k.H * Math.pow(h, 1.3) * Math.sin(k.phase - DEFORM_K.wobbleWaveK * h)
  out.x = k.px + (x - k.px) * Sx + leanDx + wobDx
  out.y = k.py + Y
}

/** Deform a single rig-space point (face anchors, accessories, hit tests). */
export function deformPoint(mesh: RigMesh, params: Partial<DeformParams>, x: number, y: number, out = { x: 0, y: 0 }): { x: number; y: number } {
  deformXY(coeffs(mesh, sanitizeDeform(params)), x, y, out)
  return out
}

/**
 * Deform every rest vertex into `out` (xy interleaved, same layout as mesh.rest).
 * Zero params reproduce the rest pose.
 */
export function deform(mesh: RigMesh, params: Partial<DeformParams>, out?: Float32Array): Float32Array {
  const dst = out ?? new Float32Array(mesh.rest.length)
  const k = coeffs(mesh, sanitizeDeform(params))
  const tmp = { x: 0, y: 0 }
  const src = mesh.rest
  for (let i = 0; i < mesh.vertexCount; i++) {
    deformXY(k, src[i * 2] as number, src[i * 2 + 1] as number, tmp)
    dst[i * 2] = tmp.x
    dst[i * 2 + 1] = tmp.y
  }
  return dst
}

/**
 * Deform an arbitrary point list (xy interleaved, rig space) — used for the face grid so features stay
 * glued to the body.
 */
export function deformPoints(mesh: RigMesh, params: Partial<DeformParams>, src: Float32Array, out?: Float32Array): Float32Array {
  const dst = out ?? new Float32Array(src.length)
  const k = coeffs(mesh, sanitizeDeform(params))
  const tmp = { x: 0, y: 0 }
  const n = src.length >> 1
  for (let i = 0; i < n; i++) {
    deformXY(k, src[i * 2] as number, src[i * 2 + 1] as number, tmp)
    dst[i * 2] = tmp.x
    dst[i * 2 + 1] = tmp.y
  }
  return dst
}

/* ───────────────────────── analysis (tests, debug, culling) ───────────────────────── */

/** Signed area of triangle i (positive = CCW in y-up space). */
export function triangleArea(pos: Float32Array, indices: ArrayLike<number>, i: number): number {
  const a = indices[i * 3] as number
  const b = indices[i * 3 + 1] as number
  const c = indices[i * 3 + 2] as number
  const ax = pos[a * 2] as number
  const ay = pos[a * 2 + 1] as number
  const bx = pos[b * 2] as number
  const by = pos[b * 2 + 1] as number
  const cx = pos[c * 2] as number
  const cy = pos[c * 2 + 1] as number
  return 0.5 * ((bx - ax) * (cy - ay) - (cx - ax) * (by - ay))
}

export function totalArea(pos: Float32Array, mesh: RigMesh): number {
  let s = 0
  for (let i = 0; i < mesh.triangleCount; i++) s += triangleArea(pos, mesh.indices, i)
  return s
}

/**
 * Conservative box every deformed vertex stays inside for ANY params in DEFORM_RANGES
 * ("no deformation outside the configured bounds", docs/18 §5.2).
 */
export function deformEnvelope(mesh: RigMesh): Box {
  const H = mesh.height
  const b = mesh.bounds
  const hMax = Math.max(0, (b.maxY - mesh.pivot.y) / H)
  const syMax = Math.exp(DEFORM_K.stretchLog)
  const syMin = Math.exp(-DEFORM_K.squashLog)
  const sxMax = (1 + DEFORM_K.breathX) / Math.sqrt(syMin)
  const halfW = Math.max(mesh.pivot.x - b.minX, b.maxX - mesh.pivot.x)
  const dxScale = halfW * (sxMax - 1)
  const dxLean = DEFORM_K.lean * H * (0.55 * hMax + 0.45 * hMax * hMax)
  const dxWob = DEFORM_K.wobble * H * Math.pow(hMax, 1.3)
  const dx = dxScale + dxLean + dxWob + 1e-6
  const yExtra = (syMax - 1 + DEFORM_K.breathY) * H * rampIntegral(hMax, DEFORM_K.ramp)
  return { minX: b.minX - dx, maxX: b.maxX + dx, minY: b.minY - 1e-6, maxY: b.maxY + yExtra + 1e-6 }
}
