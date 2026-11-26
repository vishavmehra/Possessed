import type { PersonalityId } from '@shared/schemas'
import { hashString } from '@shared/personalities'

/**
 * Procedural ghost silhouettes for the Product Graveyard. A ghost is NOT clip art: its body is built from the
 * product type (a clock gets bells and legs, a toaster gets slots and a lever, an unknown product gets a seeded
 * jar-like blob), its ghostly tail is a set of tapering wisps, and its accessory comes from the personality.
 * Everything is a pure function of (id, productType, personality): the same grave always raises the same ghost.
 *
 * Coordinate space: viewBox 0 0 120 160, y down. The product sits in y 12..106, the wisps trail to y 152.
 */
export const GHOST_VIEWBOX = { w: 120, h: 160 } as const

export const PRODUCT_KINDS = ['clock', 'toaster', 'packet', 'jar', 'cup', 'phone', 'nightlight', 'ship', 'generic'] as const
export type ProductKind = (typeof PRODUCT_KINDS)[number]

export const ACCESSORY_KINDS = ['nightcap', 'shout', 'brow', 'headband', 'monocle', 'foil', 'orbit', 'eyepatch'] as const
export type AccessoryKind = (typeof ACCESSORY_KINDS)[number]

/** One accessory per personality that has a recognisable prop; the rest get none. */
const ACCESSORY_BY_PERSONALITY: Partial<Record<PersonalityId, AccessoryKind>> = {
  'sleepy-grandpa': 'nightcap',
  'hype-monster': 'shout',
  'savage-critic': 'brow',
  'gym-bro': 'headband',
  'royal-snob': 'monocle',
  'conspiracy-uncle': 'foil',
  'cosmic-oracle': 'orbit',
  'grumpy-pirate': 'eyepatch',
}

export const accessoryFor = (personality: PersonalityId): AccessoryKind | null => ACCESSORY_BY_PERSONALITY[personality] ?? null

export interface Point {
  x: number
  y: number
}
export interface Eye extends Point {
  r: number
}

export interface GhostArt {
  kind: ProductKind
  /** filled, translucent product shapes (back to front) */
  body: string[]
  /** stroke-only inner detail */
  lines: string[]
  /** small filled details (stars, dials, biscuit crumbs) */
  marks: Eye[]
  /** the ghostly wisps under the product (filled, fade out downward) */
  wisps: string[]
  eyes: Eye[]
  /** centre of the mouth and its resting width */
  mouth: { x: number; y: number; w: number }
  accessory: { kind: AccessoryKind; fill: string[]; solid: string[]; stroke: string[] } | null
  /** degrees, +/-4 */
  tilt: number
  /** seconds, 0..3: keeps eight bobbing ghosts out of step */
  phase: number
}

/* ---------- path helpers (only M L H V Q C T Z, numbers rounded) ---------- */

const n = (v: number) => String(Math.round(v * 10) / 10)

/** Rounded rectangle. */
const rr = (x: number, y: number, w: number, h: number, r: number) => {
  const k = Math.min(r, w / 2, h / 2)
  return `M${n(x + k)} ${n(y)}H${n(x + w - k)}Q${n(x + w)} ${n(y)} ${n(x + w)} ${n(y + k)}V${n(y + h - k)}Q${n(x + w)} ${n(y + h)} ${n(x + w - k)} ${n(y + h)}H${n(x + k)}Q${n(x)} ${n(y + h)} ${n(x)} ${n(y + h - k)}V${n(y + k)}Q${n(x)} ${n(y)} ${n(x + k)} ${n(y)}Z`
}

/** Circle or ellipse from four quadratic arcs (no `A` commands, so the path stays trivially checkable). */
const oval = (cx: number, cy: number, rx: number, ry: number) => {
  const k = 0.5523
  const ox = rx * k
  const oy = ry * k
  return `M${n(cx + rx)} ${n(cy)}C${n(cx + rx)} ${n(cy + oy)} ${n(cx + ox)} ${n(cy + ry)} ${n(cx)} ${n(cy + ry)}C${n(cx - ox)} ${n(cy + ry)} ${n(cx - rx)} ${n(cy + oy)} ${n(cx - rx)} ${n(cy)}C${n(cx - rx)} ${n(cy - oy)} ${n(cx - ox)} ${n(cy - ry)} ${n(cx)} ${n(cy - ry)}C${n(cx + ox)} ${n(cy - ry)} ${n(cx + rx)} ${n(cy - oy)} ${n(cx + rx)} ${n(cy)}Z`
}

const poly = (pts: Array<[number, number]>, close = true) => `M${pts.map(([x, y]) => `${n(x)} ${n(y)}`).join('L')}${close ? 'Z' : ''}`

/** Five-point star outline. */
const star = (cx: number, cy: number, r: number) => {
  const pts: Array<[number, number]> = []
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5
    const rad = i % 2 === 0 ? r : r * 0.45
    pts.push([cx + Math.cos(a) * rad, cy + Math.sin(a) * rad])
  }
  return poly(pts)
}

/** Deterministic 0..1 stream from a string (mulberry32 over the shared FNV hash). */
function rngFrom(seed: string) {
  let a = hashString(seed) >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/* ---------- product kinds ---------- */

const KIND_PATTERNS: Array<[RegExp, ProductKind]> = [
  [/clock|alarm|watch|timer/i, 'clock'],
  [/toast/i, 'toaster'],
  [/biscuit|cookie|cracker|snack|crisp|chip|packet|wrapper|pouch|bag/i, 'packet'],
  [/phone|telephone|walkie|intercom|can\b/i, 'phone'],
  [/night ?light|lamp|lantern|bulb|torch/i, 'nightlight'],
  [/bath|boat|ship|galleon|sail|duck|float/i, 'ship'],
  [/tea|cup|mug|bowl|saucer|chalice|goblet/i, 'cup'],
  [/jar|tin|canister|container|storage|pot|bottle|flask|tub/i, 'jar'],
]

/** Which silhouette family a product type belongs to. Unknown types get the seeded generic body. */
export function productKindOf(productType: string): ProductKind {
  const hit = KIND_PATTERNS.find(([re]) => re.test(productType))
  return hit ? hit[1] : 'generic'
}

interface Body {
  body: string[]
  lines: string[]
  marks: Eye[]
  eyes: Eye[]
  mouth: { x: number; y: number; w: number }
  /** where the wisps start: y and the x span */
  tail: { y: number; x0: number; x1: number }
  /** top centre of the product, for hats */
  top: Point
}

function clock(): Body {
  const ticks: string[] = []
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6
    const r0 = i % 3 === 0 ? 26 : 28.5
    ticks.push(`M${n(60 + Math.sin(a) * r0)} ${n(60 - Math.cos(a) * r0)}L${n(60 + Math.sin(a) * 31)} ${n(60 - Math.cos(a) * 31)}`)
  }
  return {
    body: [
      'M40 90L33 104H43L48 93Z',
      'M80 90L87 104H77L72 93Z',
      'M21 32Q20 18 33 17Q46 18 45 32Z',
      'M75 32Q74 18 87 17Q100 18 99 32Z',
      oval(60, 62, 36, 36),
    ],
    lines: [...ticks, 'M60 26V18M55 18H65', 'M30 30L26 26M90 30L94 26'],
    marks: [],
    eyes: [
      { x: 47, y: 57, r: 5.4 },
      { x: 73, y: 57, r: 5.4 },
    ],
    mouth: { x: 60, y: 76, w: 13 },
    tail: { y: 100, x0: 34, x1: 86 },
    top: { x: 60, y: 24 },
  }
}

function toaster(): Body {
  return {
    body: [
      'M30 58V46Q30 36 43 36Q56 36 56 46V58Z',
      'M64 58V46Q64 36 77 36Q90 36 90 46V58Z',
      rr(14, 52, 92, 50, 13),
      rr(106, 64, 8, 16, 3),
      rr(24, 102, 14, 6, 2),
      rr(82, 102, 14, 6, 2),
    ],
    lines: ['M28 54H58M62 54H92', 'M40 44V50M72 44V50', 'M24 62H96'],
    marks: [{ x: 94, y: 90, r: 3 }],
    eyes: [
      { x: 42, y: 76, r: 5.6 },
      { x: 78, y: 76, r: 5.6 },
    ],
    mouth: { x: 60, y: 90, w: 15 },
    tail: { y: 106, x0: 26, x1: 94 },
    top: { x: 60, y: 36 },
  }
}

function packet(): Body {
  const top: Array<[number, number]> = []
  const bottom: Array<[number, number]> = []
  const teeth = 9
  for (let i = 0; i <= teeth; i++) {
    const x = 28 + (64 / teeth) * i
    top.push([x, i % 2 === 0 ? 12 : 19])
    bottom.push([92 - (64 / teeth) * i, i % 2 === 0 ? 106 : 99])
  }
  const outline = `M${top.map(([x, y]) => `${n(x)} ${n(y)}`).join('L')}Q99 58 ${n(bottom[0][0])} ${n(bottom[0][1])}L${bottom
    .slice(1)
    .map(([x, y]) => `${n(x)} ${n(y)}`)
    .join('L')}Q21 58 ${n(top[0][0])} ${n(top[0][1])}Z`
  return {
    body: [outline],
    lines: [rr(40, 34, 40, 38, 7), 'M30 24H90M30 94H90'],
    marks: [
      { x: 47, y: 66, r: 1.6 },
      { x: 73, y: 66, r: 1.6 },
      { x: 60, y: 69, r: 1.6 },
    ],
    eyes: [
      { x: 51, y: 48, r: 5 },
      { x: 69, y: 48, r: 5 },
    ],
    mouth: { x: 60, y: 61, w: 12 },
    tail: { y: 103, x0: 32, x1: 88 },
    top: { x: 60, y: 14 },
  }
}

function jar(): Body {
  const ridges: string[] = []
  for (let x = 36; x <= 84; x += 6) ridges.push(`M${x} 19V31`)
  return {
    body: [rr(28, 14, 64, 20, 5), 'M34 34H86Q98 42 98 58V92Q98 104 86 104H34Q22 104 22 92V58Q22 42 34 34Z'],
    lines: [...ridges, rr(33, 66, 54, 28, 5)],
    marks: [],
    eyes: [
      { x: 47, y: 52, r: 5.6 },
      { x: 73, y: 52, r: 5.6 },
    ],
    mouth: { x: 60, y: 80, w: 13 },
    tail: { y: 102, x0: 28, x1: 92 },
    top: { x: 60, y: 14 },
  }
}

function cup(): Body {
  return {
    body: [oval(60, 100, 46, 8), 'M24 46H96Q96 86 60 90Q24 86 24 46Z', 'M96 54Q118 50 113 68Q108 84 90 80L91 74Q104 76 106 67Q108 58 95 60Z'],
    lines: [oval(60, 46, 36, 5), 'M46 36Q40 28 46 22Q52 16 46 8', 'M62 36Q56 28 62 22Q68 16 62 8', 'M38 98H82'],
    marks: [],
    eyes: [
      { x: 47, y: 62, r: 5.2 },
      { x: 73, y: 62, r: 5.2 },
    ],
    mouth: { x: 60, y: 77, w: 12 },
    tail: { y: 104, x0: 30, x1: 90 },
    top: { x: 60, y: 46 },
  }
}

function phone(): Body {
  return {
    body: [rr(12, 48, 42, 56, 5), rr(68, 38, 42, 56, 5)],
    lines: [oval(33, 48, 21, 4), oval(89, 38, 21, 4), 'M12 62H54M12 90H54', 'M68 52H110M68 80H110', 'M54 72Q62 66 60 76', 'M68 62Q60 56 62 66'],
    marks: [],
    eyes: [
      { x: 33, y: 74, r: 5.8 },
      { x: 89, y: 64, r: 5.8 },
    ],
    mouth: { x: 33, y: 93, w: 11 },
    tail: { y: 102, x0: 18, x1: 100 },
    top: { x: 60, y: 40 },
  }
}

function nightlight(): Body {
  return {
    body: [rr(46, 108, 8, 10, 2), rr(66, 108, 8, 10, 2), rr(24, 96, 72, 13, 5), 'M27 96Q22 42 60 26Q98 42 93 96Z'],
    lines: ['M60 26V18Q60 14 64 14'],
    marks: [
      { x: 38, y: 48, r: 4.5 },
      { x: 84, y: 54, r: 4 },
      { x: 34, y: 82, r: 3.6 },
      { x: 86, y: 82, r: 4.4 },
    ],
    eyes: [
      { x: 49, y: 64, r: 5.4 },
      { x: 71, y: 64, r: 5.4 },
    ],
    mouth: { x: 60, y: 82, w: 12 },
    tail: { y: 118, x0: 36, x1: 84 },
    top: { x: 60, y: 28 },
  }
}

function ship(): Body {
  return {
    body: [
      rr(44, 16, 4, 52, 1),
      rr(80, 26, 4, 42, 1),
      'M48 18Q76 36 48 62Z',
      'M84 28Q108 42 84 60Z',
      'M46 16V8L60 12Z',
      'M12 70H108Q102 100 84 108H36Q18 100 12 70Z',
    ],
    lines: ['M6 98Q12 92 18 98T30 98T42 98T54 98T66 98T78 98T90 98T102 98T114 98'],
    marks: [],
    eyes: [
      { x: 45, y: 84, r: 6 },
      { x: 75, y: 84, r: 6 },
    ],
    mouth: { x: 60, y: 95, w: 11 },
    tail: { y: 106, x0: 32, x1: 88 },
    top: { x: 46, y: 8 },
  }
}

function generic(rand: () => number): Body {
  const w = 54 + Math.round(rand() * 22)
  const h = 56 + Math.round(rand() * 24)
  const x = 60 - w / 2
  const y = 24 + Math.round(rand() * 8)
  const r = 6 + Math.round(rand() * 14)
  const lidH = 10 + Math.round(rand() * 6)
  return {
    body: [rr(x + 4, y - lidH + 2, w - 8, lidH, 4), rr(x, y, w, h, r)],
    lines: [rr(x + 6, y + h * 0.58, w - 12, h * 0.26, 4)],
    marks: [],
    eyes: [
      { x: 60 - w * 0.2, y: y + h * 0.3, r: 5.4 },
      { x: 60 + w * 0.2, y: y + h * 0.3, r: 5.4 },
    ],
    mouth: { x: 60, y: y + h * 0.5, w: 12 },
    tail: { y: y + h - 2, x0: x + 4, x1: x + w - 4 },
    top: { x: 60, y: y - lidH + 2 },
  }
}

/* ---------- wisps ---------- */

/** Tapering S-curved tendrils, a filled polygon each. Pure function of the seed. */
export function buildWisps(tail: { y: number; x0: number; x1: number }, rand: () => number): string[] {
  const count = 3 + (rand() > 0.5 ? 1 : 0)
  const out: string[] = []
  const span = tail.x1 - tail.x0
  for (let k = 0; k < count; k++) {
    const cx = tail.x0 + (span * (k + 0.5)) / count
    const half = Math.max(5, span / count / 2 + 1)
    const length = 36 + rand() * 14 - Math.abs(k - (count - 1) / 2) * 5
    const sway = (rand() - 0.5) * 22
    const dir = k % 2 === 0 ? 1 : -1
    const left: Array<[number, number]> = []
    const right: Array<[number, number]> = []
    const steps = 10
    for (let i = 0; i <= steps; i++) {
      const t = i / steps
      const x = cx + Math.sin(t * Math.PI * 1.4) * sway * dir * 0.5 + sway * t * 0.3
      const y = tail.y - 2 + t * length
      const w = half * (1 - t) ** 1.2
      left.push([x - w, y])
      right.push([x + w, y])
    }
    out.push(poly([...left, ...right.reverse()]))
  }
  return out
}

/* ---------- accessories ---------- */

function buildAccessory(kind: AccessoryKind, b: Body): NonNullable<GhostArt['accessory']> {
  const [e1, e2] = b.eyes
  const { top } = b
  const fill: string[] = []
  const solid: string[] = []
  const stroke: string[] = []
  switch (kind) {
    case 'nightcap':
      fill.push(`M${n(top.x - 22)} ${n(top.y + 3)}Q${n(top.x - 14)} ${n(top.y - 22)} ${n(top.x + 20)} ${n(top.y - 16)}Q${n(top.x + 26)} ${n(top.y - 4)} ${n(top.x + 22)} ${n(top.y + 3)}Z`, oval(top.x + 22, top.y - 17, 4.2, 4.2))
      break
    case 'shout':
      stroke.push(`M${n(top.x - 22)} ${n(top.y - 4)}L${n(top.x - 30)} ${n(top.y - 14)}M${n(top.x)} ${n(top.y - 8)}V${n(top.y - 20)}M${n(top.x + 22)} ${n(top.y - 4)}L${n(top.x + 30)} ${n(top.y - 14)}`)
      break
    case 'brow':
      stroke.push(`M${n(e1.x - 8)} ${n(e1.y - 9)}L${n(e1.x + 6)} ${n(e1.y - 12)}`, `M${n(e2.x - 6)} ${n(e2.y - 10)}Q${n(e2.x + 2)} ${n(e2.y - 18)} ${n(e2.x + 9)} ${n(e2.y - 11)}`)
      break
    case 'headband':
      solid.push(`M${n(e1.x - 14)} ${n(e1.y - 12)}H${n(e2.x + 14)}V${n(e1.y - 8)}H${n(e1.x - 14)}Z`)
      stroke.push(`M${n(e2.x + 14)} ${n(e1.y - 10)}L${n(e2.x + 20)} ${n(e1.y - 4)}M${n(e2.x + 14)} ${n(e1.y - 10)}L${n(e2.x + 21)} ${n(e1.y - 14)}`)
      break
    case 'monocle':
      stroke.push(oval(e2.x, e2.y, e2.r + 4.5, e2.r + 4.5), `M${n(e2.x + 3)} ${n(e2.y + e2.r + 4)}Q${n(e2.x + 12)} ${n(e2.y + 18)} ${n(e2.x + 8)} ${n(e2.y + 30)}`)
      break
    case 'foil':
      fill.push(`M${n(top.x - 16)} ${n(top.y + 2)}L${n(top.x + 2)} ${n(top.y - 26)}L${n(top.x + 18)} ${n(top.y + 2)}L${n(top.x + 11)} ${n(top.y - 1)}L${n(top.x + 4)} ${n(top.y + 3)}L${n(top.x - 4)} ${n(top.y - 1)}Z`)
      stroke.push(`M${n(top.x - 2)} ${n(top.y - 16)}L${n(top.x + 3)} ${n(top.y - 6)}`)
      break
    case 'orbit':
      stroke.push(`M${n(top.x - 54)} ${n(top.y + 38)}Q60 ${n(top.y + 8)} ${n(top.x + 54)} ${n(top.y + 34)}`)
      fill.push(star(top.x + 40, top.y + 14, 5), star(top.x - 44, top.y + 22, 3.6))
      break
    case 'eyepatch':
      solid.push(oval(e1.x, e1.y, e1.r + 3.6, e1.r + 3.6))
      stroke.push(`M${n(e1.x - e1.r - 3)} ${n(e1.y - 4)}L${n(e1.x - e1.r - 12)} ${n(e1.y - 12)}M${n(e1.x + e1.r + 3)} ${n(e1.y - 1)}L${n(e2.x - e2.r - 2)} ${n(e2.y - 5)}`)
      break
  }
  return { kind, fill, solid, stroke }
}

/* ---------- the entry point ---------- */

export interface GhostSource {
  id: string
  productType: string
  personality: PersonalityId
}

export function buildGhostArt(src: GhostSource): GhostArt {
  const kind = productKindOf(src.productType)
  const rand = rngFrom(`${src.id}|${src.productType}`)
  const body: Body = {
    clock,
    toaster,
    packet,
    jar,
    cup,
    phone,
    nightlight,
    ship,
    generic: () => generic(rand),
  }[kind]()
  const acc = accessoryFor(src.personality)
  return {
    kind,
    body: body.body,
    lines: body.lines,
    marks: body.marks,
    wisps: buildWisps(body.tail, rand),
    eyes: body.eyes,
    mouth: body.mouth,
    accessory: acc ? buildAccessory(acc, body) : null,
    tilt: Math.round((rand() - 0.5) * 80) / 10,
    phase: Math.round(rand() * 30) / 10,
  }
}
