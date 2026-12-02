/**
 * The 2D salt ring of the Exorcism rite: what the viewer sees from the first frame, before the 3D stage has
 * compiled (or when WebGL or motion is off). Grains of salt are placed in WORLD space on the floor circle and projected
 * with the rite camera, so the ring sits exactly where SaltCircle draws it in 3D; the phases come from `saltPhases`,
 * the same maths as the shader. Square crystals, clockwise pour with a bright head, four crosses, the seal ignites.
 * Pure drawing: no React, no DOM beyond the 2D context it is handed.
 */
import { mulberry32 } from '@/engine/particles/rng'
import { SALT_CROSS, SALT_INNER, SALT_OUTER, saltPhases } from '@/components/fx3d/saltPour'
import { makeProjector, ringPoint, SALT_R, type RiteLayout, type V3 } from './riteLayout'

interface Grain {
  /** position along the line, 0..1 in the direction the line is laid */
  t: number
  x: number
  y: number
  /** px size and brightness 0..1 */
  s: number
  b: number
}

export interface RingColors {
  salt: string
  seal: string
}

export interface SaltRing2D {
  /** projects the grains for a layout (call on mount and on resize) */
  setLayout(layout: RiteLayout): void
  /** draws the ring for the timeline's salt `progress` (0 nothing, 0.85 poured, 1 sealed) into the whole canvas */
  draw(ctx: CanvasRenderingContext2D, o: { progress: number; time: number; calm: boolean; colors: RingColors; alpha?: number }): void
}

const TAU = Math.PI * 2
const smooth = (x: number) => x * x * (3 - 2 * x)

/** Smooth periodic noise around the circle (cells per turn), like the shader's pnoise. */
function ring1d(rng: () => number, cells: number) {
  const v = Array.from({ length: cells }, () => rng())
  return (a: number) => {
    const x = (((a % 1) + 1) % 1) * cells
    const i = Math.floor(x)
    const f = smooth(x - i)
    return v[i % cells] * (1 - f) + v[(i + 1) % cells] * f
  }
}

export function createSaltRing(seed: number): SaltRing2D {
  const rng = mulberry32(seed + 17)
  const widthNoise = ring1d(rng, 41)
  const wobbleNoise = ring1d(rng, 17)
  const innerWidthNoise = ring1d(rng, 29)
  // grain layout in world space: [turn, radial offset (units), size (px at the reference scale), brightness]. How many
  // grains it takes to look like the shader's chalky band depends on the size of the ring on screen, so the sources are
  // drawn per layout (same seed, same pattern).
  const outerSrc = (n: number) => {
    const g = mulberry32(seed + 31)
    return Array.from({ length: n }, (_, i) => {
      const t = (i + g()) / n
      const w = 0.03 * SALT_R * (0.65 + 0.7 * widthNoise(t))
      const wob = (wobbleNoise(t + 0.37) - 0.5) * 0.03 * SALT_R * 1.1
      return { t, off: wob + (g() * 2 - 1) * w, s: 0.7 + g() * 0.9, b: 0.55 + g() * 0.45 }
    })
  }
  const innerSrc = (n: number) => {
    const g = mulberry32(seed + 47)
    return Array.from({ length: n }, (_, i) => {
      const t = (i + g()) / n // laid counter-clockwise: t counts the distance from 12 o'clock going left
      const w = 0.011 * SALT_R * (0.65 + 0.7 * innerWidthNoise(t))
      return { t, off: (g() * 2 - 1) * w, s: 0.6 + g() * 0.7, b: 0.5 + g() * 0.4 }
    })
  }
  const looseSrc = Array.from({ length: 260 }, () => ({ t: rng(), off: (rng() * 2 - 1) * 0.1 * SALT_R, s: 0.6 + rng() * 0.6, b: 0.35 + rng() * 0.4 })).sort((a, b) => a.t - b.t)

  // grains in three brightness buckets (each sorted by t): one alpha change per bucket instead of one per grain
  type Buckets = [Grain[], Grain[], Grain[]]
  const bucket = (list: Grain[]): Buckets => {
    const out: Buckets = [[], [], []]
    for (const g of list) out[g.b < 0.62 ? 0 : g.b < 0.82 ? 1 : 2].push(g)
    return out
  }
  const BUCKET_ALPHA = [0.55, 0.78, 1] as const
  let outer: Buckets = [[], [], []]
  let inner: Buckets = [[], [], []]
  let loose: Buckets = [[], [], []]
  let headGrains: Grain[] = []
  let outline: { x: number; y: number }[] = []
  let innerOutline: { x: number; y: number }[] = []
  let crosses: { th: number; a: [number, number, number, number]; b: [number, number, number, number]; w: number }[] = []
  let centre = { x: 0, y: 0 }
  let rx = 1
  let ry = 1
  let ref = 1
  let w = 0
  let h = 0

  return {
    setLayout(layout) {
      const proj = makeProjector(layout.camera, layout.viewport.width, layout.viewport.height)
      w = layout.viewport.width
      h = layout.viewport.height
      ref = Math.min(1.35, Math.max(0.55, layout.scale / 330)) // grains scale with the ring, within reason
      const R = SALT_R * SALT_OUTER
      const Ri = SALT_R * SALT_INNER
      const place = (src: { t: number; off: number; s: number; b: number }[], radius: number, ccw: boolean): Grain[] =>
        src.map((g) => {
          const turn = ccw ? 1 - g.t : g.t
          const p = proj.project(ringPoint(radius + g.off, turn))
          return { t: g.t, x: p.x, y: p.y, s: Math.max(0.8, g.s * ref * (p.scale / layout.scale) * 1.15), b: g.b }
        })
      const line = (radius: number) => Array.from({ length: 120 }, (_, i) => proj.project(ringPoint(radius, i / 120)))
      outline = line(R)
      innerOutline = line(Ri)
      const perimeter = (pts: { x: number; y: number }[]) => pts.reduce((sum, p, i) => sum + Math.hypot(p.x - pts[(i + 1) % pts.length].x, p.y - pts[(i + 1) % pts.length].y), 0)
      // about 40 % of the band covered by crystals, like the shader's chalky line
      const nOuter = Math.round(Math.min(12000, Math.max(1500, (perimeter(outline) * 0.063 * layout.scale * 0.42) / 1.7)))
      const nInner = Math.round(Math.min(5000, Math.max(600, (perimeter(innerOutline) * 0.023 * layout.scale * 0.4) / 1.5)))
      const placed = place(outerSrc(nOuter), R, false)
      outer = bucket(placed)
      headGrains = placed
      inner = bucket(place(innerSrc(nInner), Ri, true))
      loose = bucket(
        looseSrc.map((g) => {
          const p = proj.project(ringPoint(R + g.off, g.t))
          return { t: g.t, x: p.x, y: p.y, s: Math.max(0.8, g.s * ref), b: g.b }
        }),
      )
      const c = proj.project([0, 0.012, 0])
      centre = { x: c.x, y: c.y }
      const east = proj.project(ringPoint(R, 0.25))
      const north = proj.project(ringPoint(R, 0))
      rx = Math.abs(east.x - c.x)
      ry = Math.abs(c.y - north.y)
      const arm = 0.047 * SALT_R
      crosses = [0, 1, 2, 3].map((i) => {
        const th = i * 0.25
        const [cx, cy, cz] = ringPoint(SALT_R * SALT_CROSS, th)
        const pt = (dx: number, dz: number) => proj.project([cx + dx, cy, cz + dz] as V3)
        const a0 = pt(-arm, 0)
        const a1 = pt(arm, 0)
        const b0 = pt(0, -arm)
        const b1 = pt(0, arm)
        return { th, a: [a0.x, a0.y, a1.x, a1.y], b: [b0.x, b0.y, b1.x, b1.y], w: Math.max(2, 0.018 * a0.scale) }
      })
    },

    draw(ctx, { progress, time, calm, colors, alpha = 1 }) {
      ctx.clearRect(0, 0, w, h)
      if (progress <= 0 || alpha <= 0) return
      const ph = saltPhases(progress, calm)
      const fade = (calm ? ph.pour : 1) * alpha
      const lit = 0.88 + ph.seal * 0.12
      ctx.save()
      ctx.globalAlpha = fade

      // seal glow first (under the grains): the ring ignites, flares, stays lit
      if (ph.seal > 0) {
        ctx.globalCompositeOperation = 'lighter'
        const glow = ph.seal * 0.5 + ph.flare * 0.45
        const path = (pts: { x: number; y: number }[]) => {
          ctx.beginPath()
          pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)))
          ctx.closePath()
        }
        ctx.strokeStyle = colors.seal
        ctx.shadowColor = colors.seal
        ctx.shadowBlur = 14 + 26 * ph.flare
        ctx.globalAlpha = Math.min(1, glow) * fade
        ctx.lineWidth = Math.max(5, 0.06 * ref * 330)
        path(outline)
        ctx.stroke()
        ctx.lineWidth = Math.max(3, 0.026 * ref * 330)
        ctx.globalAlpha = Math.min(1, glow * 0.8) * fade
        path(innerOutline)
        ctx.stroke()
        ctx.shadowBlur = 0
        // a faint pool of light on the floor inside the ring
        const g = ctx.createRadialGradient(centre.x, centre.y, 0, centre.x, centre.y, rx)
        g.addColorStop(0, colors.seal)
        g.addColorStop(1, 'transparent')
        ctx.save()
        ctx.translate(centre.x, centre.y)
        ctx.scale(1, ry / rx)
        ctx.translate(-centre.x, -centre.y)
        ctx.globalAlpha = (0.05 * ph.seal + 0.16 * ph.flare) * fade
        ctx.fillStyle = g
        ctx.beginPath()
        ctx.arc(centre.x, centre.y, rx, 0, TAU)
        ctx.fill()
        ctx.restore()
        ctx.globalCompositeOperation = 'source-over'
        ctx.globalAlpha = fade
      }

      // salt crystals: bone, warming to the seal colour as it ignites
      const lay = (buckets: Buckets, upTo: number, tone: string, gain: number) => {
        ctx.fillStyle = tone
        buckets.forEach((list, k) => {
          ctx.globalAlpha = Math.min(1, BUCKET_ALPHA[k] * gain * lit) * fade
          for (const g of list) {
            if (g.t >= upTo) break
            ctx.fillRect(g.x - g.s / 2, g.y - g.s / 2, g.s, g.s)
          }
        })
      }
      const tone = ph.seal > 0.35 ? mixHex(colors.salt, colors.seal, ph.seal * 0.75) : colors.salt
      lay(outer, calm ? 1.01 : ph.outer, tone, 1)
      lay(inner, calm ? 1.01 : ph.inner, tone, 0.8)
      lay(loose, calm ? 1.01 : ph.outer, tone, 0.7)

      // four crosses laid as the pour passes them
      ctx.strokeStyle = tone
      ctx.lineCap = 'round'
      for (const c of crosses) {
        if (!calm && ph.outer < c.th + 0.02) continue
        ctx.lineWidth = c.w
        ctx.globalAlpha = 0.8 * lit * fade
        ctx.beginPath()
        ctx.moveTo(c.a[0], c.a[1])
        ctx.lineTo(c.a[2], c.a[3])
        ctx.moveTo(c.b[0], c.b[1])
        ctx.lineTo(c.b[2], c.b[3])
        ctx.stroke()
      }

      // the pour head: a brighter heap with falling glitter at the front of the outer line
      if (!calm && ph.outer > 0 && ph.outer < 0.999) {
        const k = Math.min(headGrains.length - 1, Math.floor(ph.outer * headGrains.length))
        const head = headGrains[k]
        if (head) {
          ctx.globalCompositeOperation = 'lighter'
          const r = 22 * ref
          const g = ctx.createRadialGradient(head.x, head.y, 0, head.x, head.y, r)
          g.addColorStop(0, colors.salt)
          g.addColorStop(1, 'transparent')
          ctx.globalAlpha = 0.55 * fade
          ctx.fillStyle = g
          ctx.fillRect(head.x - r, head.y - r, r * 2, r * 2)
          const tick = Math.floor(time * 24)
          const r2 = mulberry32(tick * 7919 + 3)
          ctx.fillStyle = colors.salt
          for (let i = 0; i < 9; i++) {
            ctx.globalAlpha = (0.35 + 0.6 * r2()) * fade
            const s = 1 + r2() * 1.6 * ref
            ctx.fillRect(head.x + (r2() - 0.5) * 20 * ref, head.y + r2() * 26 * ref, s, s)
          }
          ctx.globalCompositeOperation = 'source-over'
        }
      }
      ctx.restore()
    },
  }
}

/** '#rrggbb' mixed toward another. */
export function mixHex(a: string, b: string, t: number): string {
  const n = (s: string) => Number.parseInt(s.replace('#', ''), 16)
  const x = n(a)
  const y = n(b)
  const ch = (shift: number) => Math.round(((x >> shift) & 255) * (1 - t) + ((y >> shift) & 255) * t)
  return `rgb(${ch(16)} ${ch(8)} ${ch(0)})`
}
