/**
 * Accessory art: every part is painted with the 2D canvas API into a sprite (original artwork, Possessed sticker
 * language: ~bone outline hugging the whole silhouette, a hard offset shadow, flat fills with one tone of facet shade
 * and one highlight, hairline ink details). Each sprite holds BOTH looks side by side, the living one on the left and
 * the cursed / Midnight one on the right, so the shader can cross-fade them with the creature's curse level.
 *
 * Painters work in the part's LOCAL units (y up, see SPRITE_RECTS); `paintPartInto` sets the transform. Colours are the
 * design tokens plus fixed tints of them (documented below): no new hues.
 */
import { SPRITE_RECTS, type PartId, type SpriteRect } from './accessories'
import { TOKENS } from './tokens'

export type SpriteCtx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D

/** pixels per local unit (sprite resolution): ~1.5-2x the largest on-screen size (a 1080 px reel), ~14 MB of canvas for all six parts */
export const SPRITE_PX: Readonly<Record<PartId, number>> = Object.freeze({ crown: 520, hornL: 480, hornR: 480, sunglasses: 760, monocle: 900, chain: 700 })

/** tokens + tints of them (shade = the token pushed toward void, hi = pushed toward bone) */
const K = {
  void: TOKENS.void,
  ink: TOKENS.ink,
  bone: TOKENS.bone,
  ecto: TOKENS.ecto,
  violet: TOKENS.violet,
  candy: TOKENS.candy,
  blood: TOKENS.blood,
  candyDeep: '#D4500A',
  candyHi: '#FFB36B',
  violetDeep: '#4A2AAE',
  violetHi: '#B9A0FF',
  bloodMid: '#C4123F',
  bloodDeep: '#8F0F2E',
  ironDark: '#150F1D',
  ironMid: '#2E2140',
}

type Pt = readonly [number, number]

/* ───────────────────────── helpers ───────────────────────── */

interface Shape {
  trace: (c: SpriteCtx) => void
  /** half the width of the shape's own stroke (the outline wraps outside it) */
  grow?: number
  /** false for line-work (rings, frames, links): the interior stays see-through */
  fill?: boolean
}

interface Style {
  outline: number
  shadow: Pt
}

/** hard offset shadow, then the bone outline hugging every shape (the "die-cut sticker" edge) */
function stickerEdge(c: SpriteCtx, shapes: readonly Shape[], st: Style): void {
  c.save()
  c.lineJoin = 'round'
  c.lineCap = 'round'
  c.save()
  c.translate(st.shadow[0], st.shadow[1])
  c.globalAlpha = 0.92
  c.fillStyle = K.void
  c.strokeStyle = K.void
  for (const s of shapes) {
    s.trace(c)
    if (s.fill !== false) c.fill()
    c.lineWidth = 2 * ((s.grow ?? 0) + st.outline)
    c.stroke()
  }
  c.restore()
  c.fillStyle = K.bone
  c.strokeStyle = K.bone
  for (const s of shapes) {
    s.trace(c)
    if (s.fill !== false) c.fill()
    c.lineWidth = 2 * ((s.grow ?? 0) + st.outline)
    c.stroke()
  }
  c.restore()
}

const lin = (c: SpriteCtx, a: Pt, b: Pt, stops: readonly (readonly [number, string])[]) => {
  const g = c.createLinearGradient(a[0], a[1], b[0], b[1])
  for (const [t, col] of stops) g.addColorStop(t, col)
  return g
}
const rad = (c: SpriteCtx, p: Pt, r0: number, r1: number, stops: readonly (readonly [number, string])[]) => {
  const g = c.createRadialGradient(p[0], p[1], r0, p[0], p[1], r1)
  for (const [t, col] of stops) g.addColorStop(t, col)
  return g
}

const poly = (c: SpriteCtx, pts: readonly Pt[]) => {
  c.beginPath()
  pts.forEach((p, i) => (i === 0 ? c.moveTo(p[0], p[1]) : c.lineTo(p[0], p[1])))
  c.closePath()
}
const circle = (c: SpriteCtx, x: number, y: number, r: number) => {
  c.beginPath()
  c.arc(x, y, r, 0, Math.PI * 2)
}
/** polygon with rounded corners (arcTo): radii must stay under half the shortest adjoining edge */
const roundedPoly = (c: SpriteCtx, pts: readonly (readonly [number, number, number])[]) => {
  const n = pts.length
  c.beginPath()
  c.moveTo((pts[n - 1]![0] + pts[0]![0]) / 2, (pts[n - 1]![1] + pts[0]![1]) / 2)
  for (let i = 0; i < n; i++) {
    const p = pts[i]!
    const q = pts[(i + 1) % n]!
    c.arcTo(p[0], p[1], (p[0] + q[0]) / 2, (p[1] + q[1]) / 2, p[2])
  }
  c.closePath()
}
const bez = (p0: Pt, p1: Pt, p2: Pt, p3: Pt, t: number): Pt => {
  const u = 1 - t
  const a = u * u * u
  const b = 3 * u * u * t
  const d = 3 * u * t * t
  const e = t * t * t
  return [a * p0[0] + b * p1[0] + d * p2[0] + e * p3[0], a * p0[1] + b * p1[1] + d * p2[1] + e * p3[1]]
}
const bezTan = (p0: Pt, p1: Pt, p2: Pt, p3: Pt, t: number): Pt => {
  const u = 1 - t
  return [
    3 * u * u * (p1[0] - p0[0]) + 6 * u * t * (p2[0] - p1[0]) + 3 * t * t * (p3[0] - p2[0]),
    3 * u * u * (p1[1] - p0[1]) + 6 * u * t * (p2[1] - p1[1]) + 3 * t * t * (p3[1] - p2[1]),
  ]
}
const line = (c: SpriteCtx, pts: readonly Pt[], width: number, style: string | CanvasGradient, alpha = 1) => {
  c.save()
  c.globalAlpha *= alpha
  c.lineWidth = width
  c.strokeStyle = style
  c.lineJoin = 'round'
  c.lineCap = 'round'
  c.beginPath()
  pts.forEach((p, i) => (i === 0 ? c.moveTo(p[0], p[1]) : c.lineTo(p[0], p[1])))
  c.stroke()
  c.restore()
}

/* ───────────────────────── crown ───────────────────────── */

const CROWN_STYLE: Style = { outline: 0.02, shadow: [0.034, -0.038] }
const CROWN_BAND = 0.14

function paintCrown(c: SpriteCtx, cursed: boolean): void {
  const tips: readonly Pt[] = cursed
    ? [[-0.5, 0.38], [-0.3, 0.6], [-0.08, 0.47], [0.14, 0.76], [0.34, 0.53], [0.5, 0.35]]
    : [[-0.5, 0.45], [-0.25, 0.58], [0, 0.74], [0.25, 0.58], [0.5, 0.45]]
  const valleys: readonly Pt[] = cursed
    ? [[-0.4, 0.21], [-0.19, 0.28], [0.03, 0.23], [0.25, 0.25], [0.42, 0.18]]
    : [[-0.375, 0.27], [-0.125, 0.32], [0.125, 0.32], [0.375, 0.27]]
  const outline: Pt[] = [[-0.5, 0]]
  tips.forEach((t, i) => {
    outline.push(t)
    const v = valleys[i]
    if (v) outline.push(v)
  })
  outline.push([0.5, 0])

  const hull: Shape = { trace: (g) => poly(g, outline) }
  const balls: Shape[] = cursed ? [] : tips.map((t) => ({ trace: (g: SpriteCtx) => circle(g, t[0], t[1], 0.042) }))
  const drips: { x: number; len: number }[] = cursed ? [{ x: -0.3, len: 0.2 }, { x: 0.2, len: 0.3 }, { x: 0.43, len: 0.12 }] : []
  const dripShape = (x: number, len: number) => (g: SpriteCtx) => {
    const y0 = 0.05
    g.beginPath()
    g.moveTo(x - 0.026, y0)
    g.bezierCurveTo(x - 0.026, y0 - len * 0.5, x - 0.05, y0 - len * 0.6, x - 0.05, y0 - len * 0.82)
    g.bezierCurveTo(x - 0.05, y0 - len * 1.12, x + 0.05, y0 - len * 1.12, x + 0.05, y0 - len * 0.82)
    g.bezierCurveTo(x + 0.05, y0 - len * 0.6, x + 0.026, y0 - len * 0.5, x + 0.026, y0)
    g.closePath()
  }
  stickerEdge(c, [hull, ...balls, ...drips.map((d) => ({ trace: dripShape(d.x, d.len) }))], CROWN_STYLE)

  // body
  c.save()
  hull.trace(c)
  c.fillStyle = cursed
    ? lin(c, [0, 0], [0, 0.76], [[0, K.ironDark], [0.7, K.ironMid], [1, K.bloodDeep]])
    : lin(c, [0, 0], [0, 0.74], [[0, K.candyDeep], [0.55, K.candy], [1, K.candyHi]])
  c.fill()
  c.clip()
  // facets: the right half of every spike falls into shade
  tips.forEach((t, i) => {
    const right: Pt = valleys[i] ?? [0.5, CROWN_BAND]
    poly(c, [t, right, [t[0], CROWN_BAND]])
    c.fillStyle = cursed ? 'rgba(5,3,10,0.45)' : 'rgba(20,15,27,0.2)'
    c.fill()
    // and a thin highlight down the left edge of the spike
    const left: Pt = valleys[i - 1] ?? [-0.5, CROWN_BAND]
    line(c, [left, t], 0.014, cursed ? K.blood : K.bone, cursed ? 0.85 : 0.5)
  })
  // band
  c.fillStyle = cursed ? lin(c, [0, 0], [0, CROWN_BAND], [[0, K.bloodDeep], [1, K.bloodMid]]) : lin(c, [0, 0], [0, CROWN_BAND], [[0, K.candyDeep], [1, '#E8630F']])
  c.fillRect(-0.52, -0.02, 1.04, CROWN_BAND + 0.02)
  line(c, [[-0.5, CROWN_BAND], [0.5, CROWN_BAND]], 0.012, K.ink)
  line(c, [[-0.48, 0.108], [0.48, 0.108]], 0.01, cursed ? K.blood : K.bone, cursed ? 0.5 : 0.55)
  c.restore()

  // studs along the band
  for (const x of cursed ? [-0.42, -0.2, 0.2, 0.42] : [-0.42, 0.42]) {
    circle(c, x, 0.066, 0.02)
    c.fillStyle = cursed ? K.bone : K.ink
    c.fill()
  }
  // tip finish
  if (cursed) {
    for (const t of tips) {
      circle(c, t[0], t[1] - 0.015, 0.02)
      c.fillStyle = K.candy
      c.fill()
    }
  } else {
    for (const t of tips) {
      circle(c, t[0], t[1], 0.042)
      c.fillStyle = K.bone
      c.fill()
      c.lineWidth = 0.008
      c.strokeStyle = K.ink
      c.stroke()
      circle(c, t[0] - 0.012, t[1] + 0.014, 0.011)
      c.fillStyle = '#FFFFFF'
      c.fill()
    }
  }
  // drips of the cursed crown
  for (const d of drips) {
    c.save()
    dripShape(d.x, d.len)(c)
    c.fillStyle = lin(c, [0, 0.05], [0, 0.05 - d.len], [[0, K.bloodMid], [1, K.blood]])
    c.fill()
    c.restore()
    circle(c, d.x - 0.014, 0.05 - d.len * 0.78, 0.011)
    c.fillStyle = K.bone
    c.globalAlpha = 0.7
    c.fill()
    c.globalAlpha = 1
  }
  // centre gem (the crown's one saturated accent)
  const gem: Pt = [0, 0.066]
  if (cursed) {
    circle(c, gem[0], gem[1], 0.13)
    c.fillStyle = rad(c, gem, 0.03, 0.13, [[0, 'rgba(255,46,99,0.55)'], [1, 'rgba(255,46,99,0)']])
    c.fill()
  }
  circle(c, gem[0], gem[1], 0.055)
  c.fillStyle = cursed ? rad(c, [-0.01, 0.081], 0.004, 0.06, [[0, K.candy], [0.5, K.blood], [1, K.bloodDeep]]) : rad(c, [-0.014, 0.081], 0.004, 0.06, [[0, K.violetHi], [0.55, K.violet], [1, K.violetDeep]])
  c.fill()
  c.lineWidth = 0.01
  c.strokeStyle = K.ink
  c.stroke()
  circle(c, -0.019, 0.086, 0.012)
  c.fillStyle = '#FFFFFF'
  c.globalAlpha = 0.9
  c.fill()
  c.globalAlpha = 1
  if (!cursed)
    for (const x of [-0.27, 0.27]) {
      circle(c, x, 0.066, 0.028)
      c.fillStyle = rad(c, [x - 0.009, 0.075], 0.003, 0.034, [[0, '#F2FFC9'], [0.5, K.ecto], [1, '#6E9E10']])
      c.fill()
      c.lineWidth = 0.008
      c.strokeStyle = K.ink
      c.stroke()
    }
}

/* ───────────────────────── horns ───────────────────────── */

const HORN_STYLE: Style = { outline: 0.034, shadow: [0.05, -0.056] }

interface HornGeo {
  /** the spine: a cubic from the base centre to the tip, bowing outward then hooking in */
  spine: [Pt, Pt, Pt, Pt]
  /** half-width at the base */
  w0: number
  /** taper exponent: larger = fatter for longer */
  taper: number
}
const HORN_LIVING: HornGeo = { spine: [[0, 0], [-0.04, 0.42], [0.14, 0.86], [0.5, 1.12]], w0: 0.215, taper: 0.8 }
const HORN_CURSED: HornGeo = { spine: [[0, 0], [-0.1, 0.5], [0.1, 0.98], [0.64, 1.1]], w0: 0.25, taper: 0.95 }
const HORN_SAMPLES = 28

/** the horn outline as a polyline: left flank base→tip, then right flank tip→base (smooth: enough samples for round joins) */
function hornOutline(g: HornGeo): { outline: Pt[]; left: Pt[]; right: Pt[]; at: (u: number) => { p: Pt; n: Pt; w: number } } {
  const at = (u: number) => {
    const p = bez(g.spine[0], g.spine[1], g.spine[2], g.spine[3], u)
    const d = bezTan(g.spine[0], g.spine[1], g.spine[2], g.spine[3], Math.min(0.999, Math.max(0.001, u)))
    const l = Math.hypot(d[0], d[1]) || 1
    const n: Pt = [d[1] / l, -d[0] / l] // pointing to the outer (+x) flank
    const w = g.w0 * Math.pow(1 - u, g.taper) * (1 + 0.12 * Math.sin(Math.PI * Math.min(1, u * 1.6)))
    return { p, n, w }
  }
  const left: Pt[] = []
  const right: Pt[] = []
  for (let i = 0; i <= HORN_SAMPLES; i++) {
    const u = i / HORN_SAMPLES
    const { p, n, w } = at(u)
    left.push([p[0] - n[0] * w, p[1] - n[1] * w])
    right.push([p[0] + n[0] * w, p[1] + n[1] * w])
  }
  return { outline: [...left, ...right.reverse()], left, right: [...right].reverse(), at }
}

function paintHorn(c: SpriteCtx, cursed: boolean, mirror: boolean): void {
  const g = cursed ? HORN_CURSED : HORN_LIVING
  const sx = mirror ? -1 : 1
  const geo = hornOutline(g)
  c.save()
  c.scale(sx, 1)
  const trace = (k: SpriteCtx) => {
    k.beginPath()
    geo.outline.forEach((p, i) => (i === 0 ? k.moveTo(p[0], p[1]) : k.lineTo(p[0], p[1])))
    // a rounded foot: the horn grows out of the head, not off a flat cut
    k.quadraticCurveTo(0, -0.1, geo.outline[0]![0], geo.outline[0]![1])
    k.closePath()
  }
  // the cursed horn grows a thorn on its outer flank
  const spur: Pt[] = (() => {
    const a = geo.at(0.3)
    const b = geo.at(0.5)
    const tip: Pt = [a.p[0] + a.n[0] * (a.w + 0.26), a.p[1] + a.n[1] * (a.w + 0.26) + 0.1]
    return [[a.p[0] + a.n[0] * (a.w - 0.03), a.p[1] + a.n[1] * (a.w - 0.03)], tip, [b.p[0] + b.n[0] * (b.w - 0.03), b.p[1] + b.n[1] * (b.w - 0.03)]]
  })()
  const shapes: Shape[] = [{ trace }]
  if (cursed) shapes.push({ trace: (k) => poly(k, spur) })
  stickerEdge(c, shapes, { outline: HORN_STYLE.outline, shadow: [HORN_STYLE.shadow[0] * sx, HORN_STYLE.shadow[1]] })

  if (cursed) {
    poly(c, spur)
    c.fillStyle = K.ironMid
    c.fill()
  }
  const tipPt = g.spine[3]
  c.save()
  trace(c)
  c.fillStyle = cursed
    ? lin(c, [0, 0], tipPt, [[0, K.ironDark], [0.5, K.ironMid], [0.8, K.bloodDeep], [1, K.candy]])
    : lin(c, [0, 0], tipPt, [[0, K.violetDeep], [0.45, K.violet], [0.74, K.violetHi], [0.9, K.bone], [1, K.bone]])
  c.fill()
  c.clip()
  // growth rings: arcs across the horn, bowed toward the tip
  for (const u of [0.1, 0.24, 0.38, 0.52, 0.66]) {
    const { p, n, w } = geo.at(u)
    const a: Pt = [p[0] - n[0] * w, p[1] - n[1] * w]
    const b: Pt = [p[0] + n[0] * w, p[1] + n[1] * w]
    const tan: Pt = [n[1] * -1, n[0]] // along the spine toward the tip
    c.save()
    c.lineWidth = 0.017 * (1 - u * 0.5)
    c.strokeStyle = cursed ? K.blood : K.violetDeep
    c.globalAlpha = 0.6
    c.lineCap = 'round'
    c.beginPath()
    c.moveTo(a[0], a[1])
    c.quadraticCurveTo(p[0] + tan[0] * 0.07, p[1] + tan[1] * 0.07, b[0], b[1])
    c.stroke()
    c.restore()
  }
  // light along the outer flank
  const hl: Pt[] = []
  for (let i = 0; i <= 14; i++) {
    const { p, n, w } = geo.at(0.1 + (i / 14) * 0.66)
    hl.push([p[0] + n[0] * w * 0.58, p[1] + n[1] * w * 0.58])
  }
  line(c, hl, 0.03, K.bone, cursed ? 0.26 : 0.4)
  if (cursed) {
    // ember cracks
    const c1 = geo.at(0.32)
    const c2 = geo.at(0.5)
    line(c, [[c1.p[0] - c1.w * 0.5, c1.p[1]], [c1.p[0] + c1.w * 0.1, c1.p[1] + 0.07], [c1.p[0] - c1.w * 0.2, c1.p[1] + 0.14], [c2.p[0] + c2.w * 0.2, c2.p[1] + 0.05]], 0.012, K.candy, 0.9)
    const c3 = geo.at(0.14)
    line(c, [[c3.p[0] + c3.w * 0.3, c3.p[1]], [c3.p[0] + c3.w * 0.5, c3.p[1] + 0.09], [c3.p[0] + c3.w * 0.2, c3.p[1] + 0.15]], 0.01, K.candy, 0.8)
  }
  c.restore()
  c.restore()
}

/* ───────────────────────── sunglasses ───────────────────────── */

const SUN_STYLE: Style = { outline: 0.013, shadow: [0.015, -0.018] }
const FRAME_W = 0.044
const LENS_X = 0.235

/** one lens outline (right lens; the left is its mirror image) */
const lensPts = (side: 1 | -1): (readonly [number, number, number])[] => {
  const pts: [number, number, number][] = [
    [-0.205, 0.15, 0.04],
    [0.205, 0.19, 0.045],
    [0.208, -0.07, 0.1],
    [0.1, -0.175, 0.1],
    [-0.14, -0.172, 0.09],
    [-0.208, -0.06, 0.07],
  ]
  return pts.map(([x, y, r]) => [LENS_X * side + x * side, y, r] as const)
}

function paintSunglasses(c: SpriteCtx, cursed: boolean): void {
  const lens = (side: 1 | -1) => (g: SpriteCtx) => roundedPoly(g, lensPts(side))
  const bridge = (g: SpriteCtx) => {
    g.beginPath()
    g.moveTo(-0.045, 0.1)
    g.quadraticCurveTo(0, 0.17, 0.045, 0.1)
  }
  const arm = (side: 1 | -1) => (g: SpriteCtx) => {
    g.beginPath()
    g.moveTo(side * 0.425, 0.165)
    g.lineTo(side * 0.54, 0.145)
  }
  const half = FRAME_W / 2
  stickerEdge(
    c,
    [
      { trace: lens(-1), grow: half },
      { trace: lens(1), grow: half },
      { trace: bridge, grow: half * 0.85, fill: false },
      { trace: arm(-1), grow: half * 0.8, fill: false },
      { trace: arm(1), grow: half * 0.8, fill: false },
    ],
    SUN_STYLE,
  )
  for (const side of [-1, 1] as const) {
    // glass
    c.save()
    lens(side)(c)
    c.fillStyle = cursed
      ? lin(c, [0, 0.19], [0, -0.17], [[0, '#1A0B15'], [1, K.void]])
      : lin(c, [0, 0.19], [0, -0.17], [[0, '#4B35A0'], [0.55, '#241651'], [1, '#0F0A1C']])
    c.fill()
    c.clip()
    if (cursed) {
      // the slit eye burning behind the glass
      const e: Pt = [LENS_X * side, -0.004]
      c.fillStyle = rad(c, e, 0.01, 0.17, [[0, 'rgba(255,122,26,0.55)'], [0.45, 'rgba(255,46,99,0.28)'], [1, 'rgba(255,46,99,0)']])
      c.fillRect(e[0] - 0.2, -0.2, 0.4, 0.4)
      c.beginPath()
      c.ellipse(e[0], e[1], 0.118, 0.03, 0, 0, Math.PI * 2)
      c.fillStyle = K.blood
      c.fill()
      c.beginPath()
      c.ellipse(e[0], e[1], 0.082, 0.014, 0, 0, Math.PI * 2)
      c.fillStyle = K.candy
      c.fill()
      c.beginPath()
      c.ellipse(e[0], e[1], 0.04, 0.007, 0, 0, Math.PI * 2)
      c.fillStyle = '#FFF3D6'
      c.fill()
    }
    // glare: two slanted bars
    const gx = LENS_X * side
    for (const [off, w, a] of [[-0.075, 0.05, cursed ? 0.22 : 0.5], [0.0, 0.018, cursed ? 0.14 : 0.32]] as const) {
      poly(c, [[gx + off - 0.03, 0.2], [gx + off + w - 0.03, 0.2], [gx + off + w + 0.1, -0.18], [gx + off + 0.1, -0.18]])
      c.fillStyle = K.bone
      c.globalAlpha = a
      c.fill()
      c.globalAlpha = 1
    }
    c.restore()
    lens(side)(c)
    c.lineWidth = FRAME_W
    c.lineJoin = 'round'
    c.strokeStyle = cursed ? K.bloodMid : K.ink
    c.stroke()
    // inner frame highlight
    line(c, [[gx - 0.17 * side, 0.168], [gx + 0.15 * side, 0.186]], 0.008, cursed ? K.blood : K.bone, cursed ? 0.9 : 0.45)
  }
  for (const [tr, w] of [[bridge, FRAME_W * 0.85], [arm(-1), FRAME_W * 0.8], [arm(1), FRAME_W * 0.8]] as const) {
    tr(c)
    c.lineWidth = w
    c.lineCap = 'round'
    c.strokeStyle = cursed ? K.bloodMid : K.ink
    c.stroke()
  }
  if (cursed) {
    // a crack across the right lens
    line(c, [[0.36, 0.178], [0.322, 0.07], [0.375, -0.02], [0.3, -0.12], [0.322, -0.17]], 0.008, K.bone, 0.75)
    line(c, [[0.322, 0.07], [0.27, 0.04]], 0.006, K.bone, 0.6)
  }
}

/* ───────────────────────── monocle + chain ───────────────────────── */

const MONO_STYLE: Style = { outline: 0.012, shadow: [0.013, -0.016] }
const RING_R = 0.19
const RING_W = 0.04
const HOOK_ANGLE = -0.9076
const HOOK: Pt = [RING_R * Math.cos(HOOK_ANGLE), RING_R * Math.sin(HOOK_ANGLE)]

function paintMonocle(c: SpriteCtx, cursed: boolean): void {
  const ring = (g: SpriteCtx) => circle(g, 0, 0, RING_R)
  const hook = (g: SpriteCtx) => circle(g, HOOK[0], HOOK[1], 0.03)
  stickerEdge(c, [{ trace: ring, grow: RING_W / 2, fill: false }, { trace: hook }], MONO_STYLE)

  // glass (the eye stays visible through it)
  c.save()
  circle(c, 0, 0, RING_R - RING_W / 2)
  c.fillStyle = cursed
    ? lin(c, [-0.15, 0.15], [0.15, -0.15], [[0, 'rgba(255,46,99,0.3)'], [1, 'rgba(143,15,46,0.34)']])
    : lin(c, [-0.15, 0.15], [0.15, -0.15], [[0, 'rgba(244,239,230,0.26)'], [1, 'rgba(182,255,59,0.12)']])
  c.fill()
  c.clip()
  poly(c, [[-0.12, 0.17], [-0.07, 0.17], [0.05, -0.17], [0.0, -0.17]])
  c.fillStyle = K.bone
  c.globalAlpha = cursed ? 0.3 : 0.5
  c.fill()
  c.globalAlpha = 1
  if (cursed) {
    line(c, [[0.02, 0.01], [0.09, 0.07], [0.15, 0.04]], 0.007, K.bone, 0.8)
    line(c, [[0.02, 0.01], [-0.03, -0.08], [0.0, -0.15]], 0.007, K.bone, 0.8)
    line(c, [[0.02, 0.01], [0.1, -0.06]], 0.006, K.bone, 0.7)
  }
  c.restore()

  // rim
  ring(c)
  c.lineWidth = RING_W
  c.strokeStyle = cursed ? K.bloodMid : K.candy
  c.stroke()
  c.beginPath()
  c.arc(0, 0, RING_R + 0.008, Math.PI * 0.62, Math.PI * 0.98)
  c.lineWidth = 0.011
  c.lineCap = 'round'
  c.strokeStyle = cursed ? K.blood : K.candyHi
  c.stroke()
  c.beginPath()
  c.arc(0, 0, RING_R - RING_W / 2 + 0.003, 0, Math.PI * 2)
  c.lineWidth = 0.006
  c.strokeStyle = K.ink
  c.globalAlpha = 0.7
  c.stroke()
  c.globalAlpha = 1
  hook(c)
  c.fillStyle = cursed ? K.bloodMid : K.candy
  c.fill()
  circle(c, HOOK[0], HOOK[1], 0.013)
  c.fillStyle = K.ink
  c.fill()
}

const CHAIN: [Pt, Pt, Pt, Pt] = [[0, 0], [0.1, -0.3], [-0.06, -0.6], [0.035, -0.84]]
const CHAIN_STYLE: Style = { outline: 0.008, shadow: [0.011, -0.013] }

function paintChain(c: SpriteCtx, cursed: boolean): void {
  const N = 12
  const links: { x: number; y: number; ang: number; thin: boolean }[] = []
  for (let i = 0; i < N; i++) {
    const t = (i + 0.4) / (N - 0.2)
    const p = bez(...CHAIN, t)
    const d = bezTan(...CHAIN, t)
    links.push({ x: p[0], y: p[1], ang: Math.atan2(d[1], d[0]), thin: i % 2 === 1 })
  }
  const end = bez(...CHAIN, 1)
  const link = (l: (typeof links)[number]) => (g: SpriteCtx) => {
    g.beginPath()
    g.ellipse(l.x, l.y, l.thin ? 0.012 : 0.037, l.thin ? 0.014 : 0.021, l.ang, 0, Math.PI * 2)
  }
  const fob = (g: SpriteCtx) => poly(g, [[end[0], end[1] - 0.012], [end[0] + 0.036, end[1] - 0.06], [end[0], end[1] - 0.112], [end[0] - 0.036, end[1] - 0.06]])
  const shapes: Shape[] = [...links.map((l) => ({ trace: link(l), grow: 0.0065, fill: false })), { trace: fob }]
  stickerEdge(c, shapes, CHAIN_STYLE)
  for (const l of links) {
    link(l)(c)
    c.lineWidth = l.thin ? 0.016 : 0.013
    c.strokeStyle = cursed ? K.bloodMid : K.candy
    c.stroke()
  }
  fob(c)
  c.fillStyle = cursed ? rad(c, [end[0] - 0.01, end[1] - 0.05], 0.003, 0.06, [[0, K.candy], [0.5, K.blood], [1, K.bloodDeep]]) : rad(c, [end[0] - 0.01, end[1] - 0.05], 0.003, 0.06, [[0, K.violetHi], [0.55, K.violet], [1, K.violetDeep]])
  c.fill()
  c.lineWidth = 0.007
  c.strokeStyle = K.ink
  c.stroke()
}

/* ───────────────────────── entry points ───────────────────────── */

const PAINTERS: Readonly<Record<PartId, (c: SpriteCtx, cursed: boolean) => void>> = {
  crown: paintCrown,
  hornL: (c, k) => paintHorn(c, k, true),
  hornR: (c, k) => paintHorn(c, k, false),
  sunglasses: paintSunglasses,
  monocle: paintMonocle,
  chain: paintChain,
}

/** Paint one look of one part into a context whose transform is already the part's local frame (y up). */
export const paintPart = (c: SpriteCtx, part: PartId, cursed: boolean): void => PAINTERS[part](c, cursed)

export interface SpriteSize {
  /** width of ONE look in px */
  w: number
  h: number
}
export const spriteSize = (part: PartId): SpriteSize => {
  const r: SpriteRect = SPRITE_RECTS[part]
  const px = SPRITE_PX[part]
  return { w: Math.round((r.x1 - r.x0) * px), h: Math.round((r.y1 - r.y0) * px) }
}

/** Paint BOTH looks of a part (living left, cursed right) into a 2D context of size (2w, h). */
export function paintPartInto(c: SpriteCtx, part: PartId): void {
  const r = SPRITE_RECTS[part]
  const px = SPRITE_PX[part]
  const { w, h } = spriteSize(part)
  for (const cursed of [false, true]) {
    const ox = cursed ? w : 0
    c.save()
    c.beginPath()
    c.rect(ox, 0, w, h)
    c.clip()
    c.setTransform(px, 0, 0, -px, ox - r.x0 * px, r.y1 * px)
    paintPart(c, part, cursed)
    c.restore()
  }
}

type SpriteCanvas = HTMLCanvasElement | OffscreenCanvas
const cache = new Map<PartId, SpriteCanvas>()

/** The painted sprite canvas of a part (cached per page / worker: painting is done once). Browser or worker only. */
export function getSpriteCanvas(part: PartId): SpriteCanvas {
  const hit = cache.get(part)
  if (hit) return hit
  const { w, h } = spriteSize(part)
  const canvas: SpriteCanvas = typeof document !== 'undefined' ? Object.assign(document.createElement('canvas'), { width: w * 2, height: h }) : new OffscreenCanvas(w * 2, h)
  const ctx = canvas.getContext('2d') as SpriteCtx | null
  if (!ctx) throw new Error('accessory sprites need a 2D canvas')
  paintPartInto(ctx, part)
  cache.set(part, canvas)
  return canvas
}
