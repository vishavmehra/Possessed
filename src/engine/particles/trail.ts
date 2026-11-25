/**
 * Fixed-capacity ring buffer of trail samples (GhostTrail, ectoplasm trail). Push one sample per frame; read
 * them back oldest → newest into a preallocated array. No allocation after construction.
 * A target that stops moving collapses its trail onto itself after `capacity` pushes (the trail "catches up").
 */
export class TrailBuffer {
  readonly ring: Float32Array
  private head = -1
  private size = 0

  constructor(readonly capacity: number) {
    this.ring = new Float32Array(Math.max(2, Math.floor(capacity)) * 3)
  }

  get length() {
    return this.size
  }

  push(x: number, y: number, z: number) {
    const cap = this.ring.length / 3
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return
    this.head = (this.head + 1) % cap
    this.ring[this.head * 3] = x
    this.ring[this.head * 3 + 1] = y
    this.ring[this.head * 3 + 2] = z
    if (this.size < cap) this.size++
  }

  /** fill the whole buffer with one point (e.g. on mount / teleport) so the trail does not streak */
  reset(x: number, y: number, z: number) {
    const cap = this.ring.length / 3
    this.size = 0
    this.head = -1
    for (let i = 0; i < cap; i++) this.push(x, y, z)
  }

  /**
   * Write `capacity` points oldest → newest into `out` (length ≥ capacity·3). Missing old samples repeat the
   * oldest one. Returns the polyline length (sum of segment lengths) — 0 when the target stood still.
   */
  ordered(out: Float32Array): number {
    const cap = this.ring.length / 3
    if (this.size === 0) {
      out.fill(0, 0, cap * 3)
      return 0
    }
    const oldest = (this.head - this.size + 1 + cap) % cap
    let len = 0
    for (let i = 0; i < cap; i++) {
      const k = i < cap - this.size ? oldest : (oldest + i - (cap - this.size)) % cap
      out[i * 3] = this.ring[k * 3]
      out[i * 3 + 1] = this.ring[k * 3 + 1]
      out[i * 3 + 2] = this.ring[k * 3 + 2]
      if (i > 0) len += Math.hypot(out[i * 3] - out[i * 3 - 3], out[i * 3 + 1] - out[i * 3 - 2], out[i * 3 + 2] - out[i * 3 - 1])
    }
    return len
  }
}

/**
 * Unit direction (toward newer samples) for each of `count` ordered points. Zero-length segments (a target
 * that paused between frames) borrow the nearest real direction, so a camera-facing ribbon never flips.
 * A fully stationary trail gets +X. Writes count·3 floats into `out`; no allocation.
 */
export function trailDirections(points: Float32Array, count: number, out: Float32Array) {
  let have = false
  for (let i = count - 1; i >= 0; i--) {
    const j = Math.min(i, count - 2)
    const x = points[j * 3 + 3] - points[j * 3]
    const y = points[j * 3 + 4] - points[j * 3 + 1]
    const z = points[j * 3 + 5] - points[j * 3 + 2]
    const l = Math.hypot(x, y, z)
    if (l > 1e-7) {
      out[i * 3] = x / l
      out[i * 3 + 1] = y / l
      out[i * 3 + 2] = z / l
      have = true
    } else if (have) {
      out[i * 3] = out[i * 3 + 3]
      out[i * 3 + 1] = out[i * 3 + 4]
      out[i * 3 + 2] = out[i * 3 + 5]
    } else {
      out[i * 3] = Number.NaN
    }
  }
  // only a newest-end suffix can still be unset (no real segment at or after it): carry the older one forward
  for (let i = 0; i < count; i++) {
    if (!Number.isNaN(out[i * 3])) continue
    const prev = i > 0 && !Number.isNaN(out[i * 3 - 3])
    out[i * 3] = prev ? out[i * 3 - 3] : 1
    out[i * 3 + 1] = prev ? out[i * 3 - 2] : 0
    out[i * 3 + 2] = prev ? out[i * 3 - 1] : 0
  }
}
