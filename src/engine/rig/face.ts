/**
 * Creature face model: layout from FaceAnchor, parametric eyes / brows / 9-viseme mouth, emotion targets.
 * CLAUDE.md §3.2, docs/04 §7.3–7.6, docs/06 §4.6 + §5.3 + §5.9. Pure + DOM-free.
 *
 * F-SPACE: face-local coordinates, origin = face centre, x right, y UP, unit = face width.
 * Rig space ↔ normalised cutout coords: see mesh.ts header.
 * FaceAnchor.rotation is clockwise-positive as seen on screen (CSS convention) → rig rotation = −anchor.rotation.
 */
import type { CreaturePose, VisemeId } from '../contracts'
import { EMOTIONS, type Emotion, type EyeStyle, type FaceAnchor, type MouthStyle } from '@shared/schemas'
import { clamp, clamp01, lerp } from './math'
import type { AlphaMask } from './mesh'

/* ───────────────────────── geometry constants (f-space) ───────────────────────── */

export const FACE_GEOMETRY = Object.freeze({
  eye: { x: 0.235, y: 0.09, rx: 0.14, ry: 0.155 },
  brow: { y: 0.315, halfLen: 0.1, thick: 0.026, raiseStep: 0.075, archStep: 0.035 },
  mouth: { y: -0.25, halfWidth: 0.175, maxOpen: 0.25, cornerLift: 0.055, asymLift: 0.035 },
  line: 0.016,
  /** max eye scale multiplier coming from expressions (shock) */
  maxEyeScale: 1.2,
  /** max total mouth width multiplier (viseme/emotion × style) */
  maxMouthWidth: 1.4,
})

/**
 * Conservative bounding circles (f-space) that contain every rendered feature for ANY style/expression in range
 * (eye: wide style 1.12/1.18 × shock 1.2 + outline; brow: max raise + arch + thickness; mouth: max width + smile).
 * Layout containment is proven against these — see layoutFace.
 */
export const FEATURE_CIRCLES: ReadonlyArray<{ x: number; y: number; r: number }> = Object.freeze([
  { x: -FACE_GEOMETRY.eye.x, y: FACE_GEOMETRY.eye.y, r: 0.2315 },
  { x: FACE_GEOMETRY.eye.x, y: FACE_GEOMETRY.eye.y, r: 0.2315 },
  { x: -FACE_GEOMETRY.eye.x, y: FACE_GEOMETRY.brow.y, r: 0.21 },
  { x: FACE_GEOMETRY.eye.x, y: FACE_GEOMETRY.brow.y, r: 0.21 },
  { x: 0, y: FACE_GEOMETRY.mouth.y, r: 0.27 },
])

/** face height / face width — used to honour FaceAnchor.height */
export const FACE_HEIGHT_RATIO = 0.74
/** extent of the face quad in f-space (features + glow + shadows) */
export const FACE_QUAD_HALF = 0.68

/* ───────────────────────── styles ───────────────────────── */

export interface EyeStyleSpec {
  id: number
  /** ellipse radius multipliers */
  sx: number
  sy: number
  /** iris radius as fraction of min(rx, ry) */
  iris: number
  /** pupil radius as fraction of iris (slit width for 'sharp') */
  pupil: number
  /** resting upper-lid cover added on top of the expression */
  lidBias: number
}

export const EYE_STYLE_SPECS: Readonly<Record<EyeStyle, EyeStyleSpec>> = Object.freeze({
  round: { id: 0, sx: 1, sy: 1, iris: 0.6, pupil: 0.56, lidBias: 0 },
  sleepy: { id: 1, sx: 1.04, sy: 0.96, iris: 0.6, pupil: 0.52, lidBias: 0.36 },
  sharp: { id: 2, sx: 1.12, sy: 0.82, iris: 0.66, pupil: 0.28, lidBias: 0.06 },
  sparkle: { id: 3, sx: 1.08, sy: 1.12, iris: 0.72, pupil: 0.42, lidBias: 0 },
  spiral: { id: 4, sx: 1, sy: 1, iris: 0.8, pupil: 0.2, lidBias: 0 },
  hollow: { id: 5, sx: 1, sy: 1.15, iris: 0.34, pupil: 0.5, lidBias: 0.04 },
  button: { id: 6, sx: 0.98, sy: 0.98, iris: 0, pupil: 0, lidBias: 0 },
  wide: { id: 7, sx: 1.12, sy: 1.18, iris: 0.4, pupil: 0.62, lidBias: 0 },
})

export interface MouthStyleSpec {
  id: number
  width: number
  teethBias: number
  smileBias: number
}

export const MOUTH_STYLE_SPECS: Readonly<Record<MouthStyle, MouthStyleSpec>> = Object.freeze({
  classic: { id: 0, width: 1, teethBias: 0, smileBias: 0 },
  fangs: { id: 1, width: 1, teethBias: 0, smileBias: 0.05 },
  grin: { id: 2, width: 1.12, teethBias: 0.35, smileBias: 0.12 },
  pout: { id: 3, width: 0.8, teethBias: 0, smileBias: -0.12 },
  'gap-tooth': { id: 4, width: 1, teethBias: 0.25, smileBias: 0.05 },
  ghostly: { id: 5, width: 0.9, teethBias: -1, smileBias: 0 },
})

/* ───────────────────────── face state ───────────────────────── */

export interface EyeState {
  /** 0 = closed (blink / asleep) .. 1 = open */
  open: number
  /** upper-lid cover 0..1 (squint, anger, sleepy) */
  upper: number
  /** lower-lid raise 0..1 (smile squint) */
  lower: number
  /** -1 sad (outer corners down) .. +1 angry (inner corners down) */
  tilt: number
  /** size multiplier 0.85..1.2 */
  scale: number
}

export interface BrowState {
  /** -1 low .. +1 high */
  raise: number
  /** -1 worried (inner up) .. +1 angry (inner down) */
  angle: number
  /** -0.5 flat/down .. +1 arched */
  curve: number
}

export interface MouthState {
  /** 0..1 opening (1 = FACE_GEOMETRY.mouth.maxOpen tall) */
  open: number
  /** 0.5..1.35 width multiplier */
  width: number
  /** -1 frown .. +1 smile (corner lift) */
  smile: number
  /** 0..1 pucker (O shape) */
  round: number
  /** 0..1 teeth visibility */
  teeth: number
  /** 0..1 tongue visibility */
  tongue: number
  /** -1..1 smirk (one corner up) */
  asym: number
}

export interface FaceState {
  /** [left, right] as seen by the viewer */
  eyes: [EyeState, EyeState]
  /** gaze -1..1, x right, y DOWN (same convention as CreaturePose.lookAt) */
  gaze: { x: number; y: number }
  /** pupil dilation 0.5..1.4 */
  pupil: number
  brows: [BrowState, BrowState]
  mouth: MouthState
}

/** Documented ranges (clampFace enforces them; property tests check them). */
export const FACE_RANGES = Object.freeze({
  eye: { open: [0, 1], upper: [0, 1], lower: [0, 1], tilt: [-1, 1], scale: [0.85, FACE_GEOMETRY.maxEyeScale] },
  brow: { raise: [-1, 1], angle: [-1, 1], curve: [-0.5, 1] },
  mouth: { open: [0, 1], width: [0.5, 1.35], smile: [-1, 1], round: [0, 1], teeth: [0, 1], tongue: [0, 1], asym: [-1, 1] },
  pupil: [0.5, 1.4],
} as const)

/* ───────────────────────── visemes ───────────────────────── */

export type MouthShape = Omit<MouthState, 'asym'>

/**
 * THE viseme → mouth-shape mapping (docs/06 §5.3: one consistent mapping for TTS, timeline, animator, reel, AR).
 * `open` mirrors src/engine/voice/visemes.ts VISEME_OPENNESS (asserted by face.test.ts); the rendered opening
 * comes from SpeechSample.mouthOpen, the other fields give the lip shape.
 *   rest   silence           closed  p b m (lips pressed)   open   aa ah uh (jaw drop)
 *   wide   eh ay ae (spread) round   oh oo w (pucker)       narrow t d n l k g r, short ih (small gap, tongue tip)
 *   teeth  f v s z sh ch th j (teeth on lip)                smile  ee, final y (spread high)
 *   frown  never emitted by speech — emotion layer (sadness)
 */
export const VISEME_SHAPES: Readonly<Record<VisemeId, MouthShape>> = Object.freeze({
  rest: { open: 0, width: 1, smile: 0.05, round: 0, teeth: 0, tongue: 0 },
  closed: { open: 0.02, width: 0.92, smile: 0, round: 0, teeth: 0, tongue: 0 },
  open: { open: 1, width: 1, smile: 0, round: 0.12, teeth: 0.3, tongue: 0.65 },
  wide: { open: 0.62, width: 1.28, smile: 0.15, round: 0, teeth: 0.5, tongue: 0.35 },
  round: { open: 0.55, width: 0.62, smile: 0, round: 1, teeth: 0, tongue: 0.2 },
  narrow: { open: 0.28, width: 0.84, smile: 0, round: 0.3, teeth: 0.35, tongue: 0.45 },
  teeth: { open: 0.3, width: 1.08, smile: 0.1, round: 0, teeth: 1, tongue: 0 },
  smile: { open: 0.4, width: 1.25, smile: 0.75, round: 0, teeth: 0.75, tongue: 0.1 },
  frown: { open: 0.12, width: 0.92, smile: -0.8, round: 0, teeth: 0, tongue: 0 },
})

/* ───────────────────────── emotions ───────────────────────── */

export interface Expression {
  eye: { upper: number; lower: number; tilt: number; scale: number }
  /** extra upper-lid cover on the RIGHT eye only (skeptical squint) */
  eyeAsym: number
  pupil: number
  brow: BrowState
  /** added to the right brow raise, subtracted from the left (one brow up) */
  browAsym: number
  mouth: MouthState
}

const ex = (e: Partial<Omit<Expression, 'eye' | 'brow' | 'mouth'>> & {
  eye: Partial<Expression['eye']>
  brow: Partial<BrowState>
  mouth: Partial<MouthState>
}): Expression => ({
  eye: { upper: 0.08, lower: 0, tilt: 0, scale: 1, ...e.eye },
  eyeAsym: e.eyeAsym ?? 0,
  pupil: e.pupil ?? 1,
  brow: { raise: 0, angle: 0.05, curve: 0.15, ...e.brow },
  browAsym: e.browAsym ?? 0,
  mouth: { open: 0, width: 0.95, smile: 0.18, round: 0, teeth: 0, tongue: 0, asym: 0, ...e.mouth },
})

/** Emotion → face targets. docs/04 §7.4–7.6 + §9.4. */
export const EXPRESSIONS: Readonly<Record<Emotion, Expression>> = Object.freeze({
  idle: ex({ eye: {}, brow: {}, mouth: {} }),
  happy: ex({
    eye: { upper: 0.04, lower: 0.42, tilt: -0.05 },
    pupil: 1.08,
    brow: { raise: 0.3, angle: -0.1, curve: 0.45 },
    mouth: { open: 0.28, width: 1.18, smile: 0.85, teeth: 0.55, tongue: 0.3 },
  }),
  laugh: ex({
    eye: { upper: 0.3, lower: 0.72, tilt: -0.1, scale: 0.96 },
    brow: { raise: 0.42, angle: -0.15, curve: 0.5 },
    mouth: { open: 0.72, width: 1.22, smile: 0.95, teeth: 0.6, tongue: 0.5 },
  }),
  anger: ex({
    eye: { upper: 0.42, lower: 0.12, tilt: 0.6 },
    pupil: 0.8,
    brow: { raise: -0.5, angle: 0.8, curve: -0.15 },
    mouth: { open: 0.16, width: 1.1, smile: -0.5, teeth: 0.9 },
  }),
  surprise: ex({
    eye: { upper: 0, lower: 0, scale: 1.14 },
    pupil: 0.72,
    brow: { raise: 0.8, angle: -0.05, curve: 0.6 },
    mouth: { open: 0.55, width: 0.7, smile: 0, round: 0.85, tongue: 0.1 },
  }),
  shock: ex({
    eye: { upper: 0, lower: 0, scale: 1.2 },
    pupil: 0.55,
    brow: { raise: 1, angle: -0.3, curve: 0.5 },
    mouth: { open: 0.88, width: 0.85, smile: -0.15, round: 0.45, teeth: 0.2, tongue: 0.2 },
  }),
  sadness: ex({
    eye: { upper: 0.3, lower: 0.08, tilt: -0.55, scale: 0.97 },
    pupil: 1.22,
    brow: { raise: 0.15, angle: -0.7, curve: 0.1 },
    mouth: { open: 0.04, width: 0.85, smile: -0.75 },
  }),
  smug: ex({
    eye: { upper: 0.4, lower: 0.22, tilt: 0.1 },
    eyeAsym: 0.15,
    pupil: 0.95,
    brow: { raise: 0.1, angle: 0.2, curve: 0.3 },
    browAsym: 0.45,
    mouth: { open: 0, width: 1, smile: 0.55, asym: 0.75 },
  }),
  fear: ex({
    eye: { upper: 0, lower: 0.1, tilt: -0.35, scale: 1.14 },
    pupil: 0.6,
    brow: { raise: 0.7, angle: -0.6, curve: 0.2 },
    mouth: { open: 0.3, width: 1.15, smile: -0.4, teeth: 0.75 },
  }),
  recoil: ex({
    eye: { upper: 0.05, lower: 0.25, tilt: -0.15, scale: 1.08 },
    pupil: 0.75,
    brow: { raise: 0.5, angle: -0.25, curve: 0.3 },
    mouth: { open: 0.35, width: 0.8, smile: -0.25, round: 0.4, teeth: 0.2 },
  }),
})

/* ───────────────────────── blending ───────────────────────── */

const lerpBrow = (a: BrowState, b: BrowState, t: number): BrowState => ({
  raise: lerp(a.raise, b.raise, t),
  angle: lerp(a.angle, b.angle, t),
  curve: lerp(a.curve, b.curve, t),
})

export const lerpMouth = (a: MouthState, b: MouthState, t: number): MouthState => ({
  open: lerp(a.open, b.open, t),
  width: lerp(a.width, b.width, t),
  smile: lerp(a.smile, b.smile, t),
  round: lerp(a.round, b.round, t),
  teeth: lerp(a.teeth, b.teeth, t),
  tongue: lerp(a.tongue, b.tongue, t),
  asym: lerp(a.asym, b.asym, t),
})

export const lerpShape = (a: MouthShape, b: MouthShape, t: number): MouthShape => ({
  open: lerp(a.open, b.open, t),
  width: lerp(a.width, b.width, t),
  smile: lerp(a.smile, b.smile, t),
  round: lerp(a.round, b.round, t),
  teeth: lerp(a.teeth, b.teeth, t),
  tongue: lerp(a.tongue, b.tongue, t),
})

export const lerpExpression = (a: Expression, b: Expression, t: number): Expression => ({
  eye: {
    upper: lerp(a.eye.upper, b.eye.upper, t),
    lower: lerp(a.eye.lower, b.eye.lower, t),
    tilt: lerp(a.eye.tilt, b.eye.tilt, t),
    scale: lerp(a.eye.scale, b.eye.scale, t),
  },
  eyeAsym: lerp(a.eyeAsym, b.eyeAsym, t),
  pupil: lerp(a.pupil, b.pupil, t),
  brow: lerpBrow(a.brow, b.brow, t),
  browAsym: lerp(a.browAsym, b.browAsym, t),
  mouth: lerpMouth(a.mouth, b.mouth, t),
})

export const cloneExpression = (e: Expression): Expression => lerpExpression(e, e, 0)

/* ───────────────────────── composition ───────────────────────── */

export interface SpeechMouth {
  /** blended viseme lip shape */
  shape: MouthShape
  /** actual opening (SpeechSample.mouthOpen) */
  open: number
  /** 0..1 how much speech drives the mouth (fades in/out at utterance edges) */
  weight: number
}

export interface ComposeInput {
  expr: Expression
  eyeStyle: EyeStyle
  mouthStyle: MouthStyle
  /** 0 open .. 1 closed */
  blink: number
  /** 0 asleep .. 1 awake */
  awake: number
  /** 0..1 midnight / cursed look */
  cursed: number
  gaze: { x: number; y: number }
  speech?: SpeechMouth | null
  /** extra pupil dilation (e.g. delight), multiplicative */
  pupilMul?: number
}

/** Mouth while speaking: viseme lip shape, opening from the sample, emotion keeps colouring the corners. */
export function speakingMouth(s: SpeechMouth, expr: Expression): MouthState {
  return {
    open: s.open,
    width: s.shape.width * (1 + (expr.mouth.width - 1) * 0.4),
    smile: s.shape.smile + expr.mouth.smile * 0.45,
    round: s.shape.round,
    teeth: Math.max(s.shape.teeth, expr.mouth.teeth * 0.5),
    tongue: s.shape.tongue,
    asym: expr.mouth.asym * 0.5,
  }
}

export function composeFace(inp: ComposeInput): FaceState {
  const { expr } = inp
  const style = EYE_STYLE_SPECS[inp.eyeStyle] ?? EYE_STYLE_SPECS.round
  const mstyle = MOUTH_STYLE_SPECS[inp.mouthStyle] ?? MOUTH_STYLE_SPECS.classic
  const awake = clamp01(inp.awake)
  const cursed = clamp01(inp.cursed)
  const sleep = 1 - awake
  // eyes stay shut until the creature is ~15% awake, fully open at ~85%
  const awakeOpen = clamp01((awake - 0.15) / 0.7)
  const open = clamp01((1 - clamp01(inp.blink)) * awakeOpen)
  const upperBase = expr.eye.upper + style.lidBias + cursed * 0.14
  const mkEye = (extraUpper: number): EyeState => ({
    open,
    upper: clamp(upperBase + extraUpper, 0, 0.92),
    lower: clamp(expr.eye.lower, 0, 0.92),
    tilt: clamp(expr.eye.tilt + cursed * 0.25, -1, 1),
    scale: clamp(expr.eye.scale, FACE_RANGES.eye.scale[0], FACE_RANGES.eye.scale[1]),
  })

  // brows relax while asleep
  const sleepBrow: BrowState = { raise: -0.15, angle: 0, curve: 0.1 }
  const baseBrow = lerpBrow(expr.brow, sleepBrow, sleep)
  const browAngle = baseBrow.angle + cursed * 0.3
  const mkBrow = (asym: number): BrowState => ({
    raise: clamp(baseBrow.raise + asym, -1, 1),
    angle: clamp(browAngle, -1, 1),
    curve: clamp(baseBrow.curve, -0.5, 1),
  })

  // mouth: emotion rest pose ↔ speech
  const restMouth = lerpMouth(expr.mouth, { ...VISEME_SHAPES.rest, asym: 0 }, sleep)
  const sp = inp.speech
  const w = sp ? clamp01(sp.weight) : 0
  let mouth = w > 0 && sp ? lerpMouth(restMouth, speakingMouth(sp, expr), w) : restMouth
  mouth = {
    ...mouth,
    width: mouth.width * mstyle.width,
    smile: mouth.smile + mstyle.smileBias + cursed * 0.15,
    teeth: mouth.teeth + mstyle.teethBias * Math.max(mouth.open, 0.3),
  }

  return clampFace({
    eyes: [mkEye(0), mkEye(expr.eyeAsym)],
    gaze: { x: inp.gaze.x, y: inp.gaze.y },
    pupil: expr.pupil * (inp.pupilMul ?? 1),
    brows: [mkBrow(-expr.browAsym), mkBrow(expr.browAsym)],
    mouth,
  })
}

const c = (v: number, r: readonly [number, number]) => (Number.isFinite(v) ? clamp(v, r[0], r[1]) : r[0] <= 0 && r[1] >= 0 ? 0 : r[0])

export function clampFace(f: FaceState): FaceState {
  const R = FACE_RANGES
  const eye = (e: EyeState): EyeState => ({
    open: c(e.open, R.eye.open),
    upper: c(e.upper, R.eye.upper),
    lower: c(e.lower, R.eye.lower),
    tilt: c(e.tilt, R.eye.tilt),
    scale: Number.isFinite(e.scale) ? clamp(e.scale, R.eye.scale[0], R.eye.scale[1]) : 1,
  })
  const brow = (b: BrowState): BrowState => ({ raise: c(b.raise, R.brow.raise), angle: c(b.angle, R.brow.angle), curve: c(b.curve, R.brow.curve) })
  const gl = Math.hypot(f.gaze.x, f.gaze.y)
  const gx = Number.isFinite(f.gaze.x) ? f.gaze.x : 0
  const gy = Number.isFinite(f.gaze.y) ? f.gaze.y : 0
  const gs = gl > 1 ? 1 / gl : 1
  const m = f.mouth
  return {
    eyes: [eye(f.eyes[0]), eye(f.eyes[1])],
    gaze: { x: gx * gs, y: gy * gs },
    pupil: Number.isFinite(f.pupil) ? clamp(f.pupil, R.pupil[0], R.pupil[1]) : 1,
    brows: [brow(f.brows[0]), brow(f.brows[1])],
    mouth: {
      open: c(m.open, R.mouth.open),
      width: Number.isFinite(m.width) ? clamp(m.width, R.mouth.width[0], R.mouth.width[1]) : 1,
      smile: c(m.smile, R.mouth.smile),
      round: c(m.round, R.mouth.round),
      teeth: c(m.teeth, R.mouth.teeth),
      tongue: c(m.tongue, R.mouth.tongue),
      asym: c(m.asym, R.mouth.asym),
    },
  }
}

/**
 * Stateless face for a raw CreaturePose (renderers that do not use the animator): emotion target, viseme shape
 * with pose.mouthOpen, blink, gaze, awake, cursed.
 */
export function faceFromPose(pose: CreaturePose, eyeStyle: EyeStyle, mouthStyle: MouthStyle): FaceState {
  const expr = EXPRESSIONS[pose.emotion] ?? EXPRESSIONS.idle
  const speaking = pose.viseme !== 'rest' || pose.mouthOpen > 0.02
  return composeFace({
    expr,
    eyeStyle,
    mouthStyle,
    blink: pose.blink,
    awake: pose.awake,
    cursed: pose.cursed ? 1 : 0,
    gaze: pose.lookAt,
    speech: speaking ? { shape: VISEME_SHAPES[pose.viseme] ?? VISEME_SHAPES.rest, open: pose.mouthOpen, weight: 1 } : null,
  })
}

export const isEmotion = (v: unknown): v is Emotion => typeof v === 'string' && (EMOTIONS as readonly string[]).includes(v)

/* ───────────────────────── layout ───────────────────────── */

export const normToRig = (nx: number, ny: number, aspect: number) => ({ x: (nx - 0.5) * aspect, y: 1 - ny })
export const rigToNorm = (x: number, y: number, aspect: number) => ({ nx: x / aspect + 0.5, ny: 1 - y })

/** Coarse occupancy grid of the product region (alpha ≥ 50% coverage), y down, plus its distance field. */
export interface MaskGrid {
  w: number
  h: number
  /** 1 = product, 0 = background; row-major, top row first */
  inside: Uint8Array
  /** cutout aspect w/h */
  aspect: number
  /** Euclidean distance (in cells, centre to centre) to the nearest background cell or the image border */
  dist: Float32Array
}

/** Downsample an alpha mask to ≤ maxDim cells on the long side. */
export function maskGridFromAlpha(mask: AlphaMask, opts: { maxDim?: number; threshold?: number; coverage?: number } = {}): MaskGrid {
  const maxDim = Math.max(8, Math.round(opts.maxDim ?? 96))
  const thr = opts.threshold ?? 128
  const need = opts.coverage ?? 0.6
  const W = mask.width
  const H = mask.height
  const s = Math.min(1, maxDim / Math.max(W, H))
  const w = Math.max(4, Math.round(W * s))
  const h = Math.max(4, Math.round(H * s))
  const inside = new Uint8Array(w * h)
  for (let gy = 0; gy < h; gy++) {
    const y0 = Math.floor((gy * H) / h)
    const y1 = Math.max(y0 + 1, Math.floor(((gy + 1) * H) / h))
    for (let gx = 0; gx < w; gx++) {
      const x0 = Math.floor((gx * W) / w)
      const x1 = Math.max(x0 + 1, Math.floor(((gx + 1) * W) / w))
      let hit = 0
      let tot = 0
      for (let y = y0; y < y1; y++)
        for (let x = x0; x < x1; x++) {
          tot++
          if ((mask.alpha[y * W + x] as number) >= thr) hit++
        }
      inside[gy * w + gx] = tot > 0 && hit / tot >= need ? 1 : 0
    }
  }
  return gridFromOccupancy(inside, w, h, W / H)
}

/** Build a MaskGrid (with exact EDT) from an occupancy array. */
export function gridFromOccupancy(inside: Uint8Array, w: number, h: number, aspect: number): MaskGrid {
  return { w, h, inside, aspect, dist: edt(inside, w, h) }
}

/** Exact Euclidean distance transform (Felzenszwalb–Huttenlocher), border counts as background. */
function edt(inside: Uint8Array, w: number, h: number): Float32Array {
  const W = w + 2
  const H = h + 2
  const INF = 1e20
  const f = new Float64Array(W * H)
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const ix = x - 1
      const iy = y - 1
      const isIn = ix >= 0 && iy >= 0 && ix < w && iy < h && inside[iy * w + ix] === 1
      f[y * W + x] = isIn ? INF : 0
    }
  const n = Math.max(W, H)
  const fb = new Float64Array(n)
  const d = new Float64Array(n)
  const v = new Int32Array(n)
  const z = new Float64Array(n + 1)
  const pass = (len: number) => {
    let k = 0
    v[0] = 0
    z[0] = -Infinity
    z[1] = Infinity
    for (let q = 1; q < len; q++) {
      let s = (fb[q]! + q * q - (fb[v[k]!]! + v[k]! * v[k]!)) / (2 * q - 2 * v[k]!)
      while (s <= z[k]!) {
        k--
        s = (fb[q]! + q * q - (fb[v[k]!]! + v[k]! * v[k]!)) / (2 * q - 2 * v[k]!)
      }
      k++
      v[k] = q
      z[k] = s
      z[k + 1] = Infinity
    }
    k = 0
    for (let q = 0; q < len; q++) {
      while (z[k + 1]! < q) k++
      const dq = q - v[k]!
      d[q] = dq * dq + fb[v[k]!]!
    }
  }
  // columns
  for (let x = 0; x < W; x++) {
    for (let y = 0; y < H; y++) fb[y] = f[y * W + x]!
    pass(H)
    for (let y = 0; y < H; y++) f[y * W + x] = d[y]!
  }
  // rows
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) fb[x] = f[y * W + x]!
    pass(W)
    for (let x = 0; x < W; x++) f[y * W + x] = d[x]!
  }
  const out = new Float32Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out[y * w + x] = Math.sqrt(f[(y + 1) * W + (x + 1)]!)
  return out
}

/** Is the rig-space point inside the product region of the grid? (cell lookup) */
export function insideGrid(grid: MaskGrid, x: number, y: number): boolean {
  const gx = Math.floor((x / grid.aspect + 0.5) * grid.w)
  const gy = Math.floor((1 - y) * grid.h)
  if (gx < 0 || gy < 0 || gx >= grid.w || gy >= grid.h) return false
  return grid.inside[gy * grid.w + gx] === 1
}

export interface FaceLayout {
  /** face centre, rig space */
  cx: number
  cy: number
  /** face width, rig units */
  size: number
  /** rig-space rotation (CCW, radians) */
  rotation: number
  /** feature bounding circles in rig space */
  circles: { x: number; y: number; r: number }[]
  /** false when the product region is too small for a legible face (it is still placed at the most interior point) */
  fits: boolean
  /** true when the anchor had to be moved / shrunk to stay inside the product */
  adjusted: boolean
  /** the effective anchor (normalised) — persist it if the adjusted placement should stick */
  anchor: FaceAnchor
}

const circlesFor = (cx: number, cy: number, size: number, rot: number) => {
  const cs = Math.cos(rot)
  const sn = Math.sin(rot)
  return FEATURE_CIRCLES.map((fc) => ({
    x: cx + (fc.x * cs - fc.y * sn) * size,
    y: cy + (fc.x * sn + fc.y * cs) * size,
    r: fc.r * size,
  }))
}

/** f-space radius of the whole face (max over circles of |centre| + r) */
export const FACE_RADIUS = FEATURE_CIRCLES.reduce((m, fc) => Math.max(m, Math.hypot(fc.x, fc.y) + fc.r), 0)

/** Minimum legible face width as a fraction of the requested one before `fits` turns false. */
const MIN_LEGIBLE = 0.3
/** Containment margin in grid cells (covers centre-cell discretisation, see layoutFace). */
const MARGIN = 1.5

/**
 * Place the face from a FaceAnchor and keep every feature inside the product (docs/06 §4.6:
 * "Face anchor must remain inside the visible product region").
 *
 * Guarantee (property-tested): when `fits`, every point of every FEATURE_CIRCLE lies in an inside cell of `grid`.
 * Proof sketch: dist() is the exact distance from cell centres to background cell centres, which is 1-Lipschitz.
 * We require dist(cell(c_i)) ≥ r_i + 1.5 for each circle i, so every point q in circle i has
 * D(q) ≥ dist(cell(c_i)) − 0.71 − r_i ≥ 0.79 > 0.71, hence q's own cell centre has D > 0 → inside.
 * Fallback: the face is centred on argmax(dist) and scaled so the whole face radius fits there.
 */
export function layoutFace(anchor: FaceAnchor, aspect: number, grid?: MaskGrid | null): FaceLayout {
  const nx = clamp(Number.isFinite(anchor.x) ? anchor.x : 0.5, 0, 1)
  const ny = clamp(Number.isFinite(anchor.y) ? anchor.y : 0.5, 0, 1)
  const rot = -(Number.isFinite(anchor.rotation ?? 0) ? (anchor.rotation ?? 0) : 0)
  let size = clamp((anchor.width ?? anchor.scale) || 0.35, 0.02, 1) * aspect
  if (anchor.height !== undefined && anchor.height > 0) size = Math.min(size, anchor.height / FACE_HEIGHT_RATIO)
  const c0 = normToRig(nx, ny, aspect)

  const result = (cx: number, cy: number, s: number, fits: boolean, adjusted: boolean): FaceLayout => {
    const n = rigToNorm(cx, cy, aspect)
    return {
      cx,
      cy,
      size: s,
      rotation: rot,
      circles: circlesFor(cx, cy, s, rot),
      fits,
      adjusted,
      anchor: {
        ...anchor,
        x: clamp(n.nx, 0, 1),
        y: clamp(n.ny, 0, 1),
        scale: clamp(s / aspect, 0.05, 1),
        width: anchor.width !== undefined ? clamp(s / aspect, 0, 1) : undefined,
      },
    }
  }
  if (!grid) return result(c0.x, c0.y, size, true, false)

  const kx = grid.w / grid.aspect
  const ky = grid.h
  const k = Math.max(kx, ky) // grid cells per rig unit (conservative)
  const distAt = (x: number, y: number): number => {
    const gx = Math.floor((x / grid.aspect + 0.5) * grid.w)
    const gy = Math.floor((1 - y) * grid.h)
    if (gx < 0 || gy < 0 || gx >= grid.w || gy >= grid.h) return -1
    return grid.dist[gy * grid.w + gx] as number
  }
  const check = (cx: number, cy: number, s: number): boolean => {
    for (const ci of circlesFor(cx, cy, s, rot)) if (distAt(ci.x, ci.y) < ci.r * k + MARGIN) return false
    return true
  }
  if (check(c0.x, c0.y, size)) return result(c0.x, c0.y, size, true, false)

  // most interior cell
  let best = -1
  let bi = 0
  for (let i = 0; i < grid.dist.length; i++) {
    const d = grid.dist[i] as number
    if (d > best) {
      best = d
      bi = i
    }
  }
  const bx = (((bi % grid.w) + 0.5) / grid.w - 0.5) * grid.aspect
  const by = 1 - (Math.floor(bi / grid.w) + 0.5) / grid.h

  const scales = [1, 0.9, 0.8, 0.7, 0.6, 0.5, 0.42, 0.36, MIN_LEGIBLE]
  for (const t of [0, 0.25, 0.5, 0.75, 1]) {
    const cx = lerp(c0.x, bx, t)
    const cy = lerp(c0.y, by, t)
    for (const f of scales) if (check(cx, cy, size * f)) return result(cx, cy, size * f, true, true)
  }
  // guaranteed fallback: whole face radius inside the inscribed circle at the most interior cell
  let s = Math.max(0, (best - 2.3) / (FACE_RADIUS * k))
  for (let i = 0; i < 8 && s > 0 && !check(bx, by, s); i++) s *= 0.85
  const ok = s > 0 && check(bx, by, s)
  return result(bx, by, ok ? s : Math.max(s, size * 0.05), ok && s >= size * MIN_LEGIBLE * 0.5, true)
}
