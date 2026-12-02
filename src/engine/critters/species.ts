/**
 * Critter species are pure data. The walker (walker.ts) is generic over leg count, gait groups and
 * proportions; behaviour (world.ts) reads the motion block; silk is optional. Frame conventions:
 * body frame = body-length units, +x forward (towards the head), +y to the critter's right.
 */

export interface LegSpec {
  /** hip joint, body frame */
  hip: readonly [number, number]
  /** resting foot position, body frame */
  home: readonly [number, number]
  /** femur length (units) */
  upper: number
  /** patella..tarsus length (units) */
  lower: number
  /** which side of the hip→foot chord the knee sits on (+1 clockwise in screen space) */
  bend: 1 | -1
  /** gait group: a group only lifts while every leg of the other group is planted */
  group: 0 | 1
  /** reared up in the threat display */
  display?: boolean
}

export interface GaitSpec {
  /** a planted foot this far (units) from its home asks to step */
  stepThreshold: number
  /** swing duration in seconds: [at full chase speed, when ambling] */
  swingTime: readonly [number, number]
  /** peak foot lift (units), knee and body height above the page (units, shadows only) */
  stepHeight: number
  kneeHeight: number
  bodyHeight: number
  /** how far a raised knee bulges sideways in the top view, per px of knee height (default 0.32; lizards splay) */
  kneeBulge?: number
}

export interface MotionSpec {
  /** units per second */
  chaseSpeed: number
  wanderSpeed: number
  fleeSpeed: number
  /** units per second squared */
  accel: number
  /** radians per second */
  turnRate: number
  /** distance (units) she keeps from the pointer */
  standoff: number
  /** pointer speed (units/s) within `flinchRadius` (units) that startles her */
  flinchSpeed: number
  flinchRadius: number
}

export interface SilkSpec {
  /** spinneret position on the body x axis (units, negative = behind) */
  spinneret: number
  /** travel (units) between dragline attachment discs */
  pinEvery: readonly [number, number]
  /** orb web radius (units) */
  webRadius: readonly [number, number]
  /** seconds to spin an orb web, and seconds of rest before she starts one */
  spinTime: number
  restBeforeSpin: number
}

export interface SpeciesConfig {
  id: string
  /** px per body unit at scale 1 */
  unit: number
  /** ellipses used by drawing and silk (centre x on the body axis, radii), units */
  head: { x: number; rx: number; ry: number }
  abdomen: { x: number; rx: number; ry: number }
  legs: readonly LegSpec[]
  gait: GaitSpec
  motion: MotionSpec
  silk?: SilkSpec
}

/**
 * One right-side leg from a polar rest pose around `origin`, plus its mirrored left twin.
 * `bentness` > 1 makes the leg longer than its rest chord so the knee stays raised and visible.
 * `front` legs bulge out-and-back, rear legs out-and-forward (how arthropod knees read from above).
 */
export function legPair(
  hip: readonly [number, number],
  angleDeg: number,
  radius: number,
  opts: { bentness: number; upperFrac: number; group: 0 | 1; front: boolean; origin?: readonly [number, number]; display?: boolean },
): [LegSpec, LegSpec] {
  const [ox, oy] = opts.origin ?? [0, 0]
  const a = (angleDeg * Math.PI) / 180
  const home = [ox + Math.cos(a) * radius, oy + Math.sin(a) * radius] as const
  const chord = Math.hypot(home[0] - hip[0], home[1] - hip[1])
  const total = chord * opts.bentness
  const right: LegSpec = {
    hip,
    home,
    upper: total * opts.upperFrac,
    lower: total * (1 - opts.upperFrac),
    bend: opts.front ? 1 : -1,
    group: opts.group,
    display: opts.display,
  }
  const left: LegSpec = {
    hip: [hip[0], -hip[1]],
    home: [home[0], -home[1]],
    upper: right.upper,
    lower: right.lower,
    bend: opts.front ? -1 : 1,
    group: opts.group === 0 ? 1 : 0,
    display: opts.display,
  }
  return [right, left]
}

const HEAD: readonly [number, number] = [0.2, 0]

/**
 * The Possessed house spider: an orb-weaver-ish build with long front legs. Gait = alternating
 * tetrapod (L1 R2 L3 R4 | R1 L2 R3 L4), as real spiders walk.
 */
export const SPIDER: SpeciesConfig = {
  id: 'spider',
  unit: 56,
  head: { x: 0.2, rx: 0.225, ry: 0.178 },
  abdomen: { x: -0.36, rx: 0.37, ry: 0.285 },
  legs: [
    ...legPair([0.33, 0.085], 38, 1.32, { bentness: 1.32, upperFrac: 0.44, group: 1, front: true, origin: HEAD, display: true }),
    ...legPair([0.25, 0.13], 76, 1.12, { bentness: 1.3, upperFrac: 0.45, group: 0, front: true, origin: HEAD }),
    ...legPair([0.15, 0.145], 118, 1.04, { bentness: 1.3, upperFrac: 0.45, group: 1, front: false, origin: HEAD }),
    ...legPair([0.06, 0.12], 152, 1.3, { bentness: 1.3, upperFrac: 0.44, group: 0, front: false, origin: HEAD }),
  ],
  gait: { stepThreshold: 0.3, swingTime: [0.085, 0.2], stepHeight: 0.22, kneeHeight: 0.42, bodyHeight: 0.2 },
  motion: {
    chaseSpeed: 5.2,
    wanderSpeed: 1.7,
    fleeSpeed: 11,
    accel: 34,
    turnRate: 7.5,
    standoff: 1.35,
    flinchSpeed: 22,
    flinchRadius: 2.3,
  },
  silk: { spinneret: -0.74, pinEvery: [1.1, 2.6], webRadius: [1.5, 2.1], spinTime: 2.6, restBeforeSpin: 1.5 },
}

/**
 * A cockroach: flat, glossy, fast. Six legs in the alternating tripod gait (R1 L2 R3 | L1 R2 L3), long hind legs,
 * the front pair reaching forward. Scurries in bursts, flees a fast cursor and slips under page elements.
 */
export const ROACH: SpeciesConfig = {
  id: 'roach',
  unit: 40,
  head: { x: 0.5, rx: 0.08, ry: 0.09 },
  abdomen: { x: -0.12, rx: 0.43, ry: 0.2 },
  legs: [
    ...legPair([0.3, 0.1], 34, 0.56, { bentness: 1.28, upperFrac: 0.46, group: 0, front: true, origin: [0.22, 0] }),
    ...legPair([0.16, 0.13], 82, 0.6, { bentness: 1.3, upperFrac: 0.46, group: 1, front: false, origin: [0.08, 0] }),
    ...legPair([0.03, 0.12], 132, 0.86, { bentness: 1.22, upperFrac: 0.5, group: 0, front: false, origin: [-0.02, 0] }),
  ],
  gait: { stepThreshold: 0.2, swingTime: [0.045, 0.11], stepHeight: 0.1, kneeHeight: 0.22, bodyHeight: 0.09, kneeBulge: 0.5 },
  motion: { chaseSpeed: 10, wanderSpeed: 7.5, fleeSpeed: 17, accel: 120, turnRate: 13, standoff: 3, flinchSpeed: 13, flinchRadius: 4.2 },
}

/**
 * A gecko-like night lizard: four splayed legs in the diagonal-pair trot (RF LH | LF RH), knees and elbows held out
 * to the side. The body frame is the trunk; the drawing bends the spine into an S with the gait and trails the tail.
 */
export const GECKO: SpeciesConfig = {
  id: 'gecko',
  unit: 58,
  head: { x: 0.66, rx: 0.19, ry: 0.15 },
  abdomen: { x: -0.02, rx: 0.42, ry: 0.15 },
  legs: [
    ...legPair([0.33, 0.08], 54, 0.42, { bentness: 1.14, upperFrac: 0.47, group: 0, front: true, origin: [0.33, 0] }),
    ...legPair([-0.33, 0.08], 126, 0.44, { bentness: 1.14, upperFrac: 0.47, group: 1, front: false, origin: [-0.33, 0] }),
  ],
  gait: { stepThreshold: 0.2, swingTime: [0.1, 0.22], stepHeight: 0.08, kneeHeight: 0.15, bodyHeight: 0.07, kneeBulge: 0.85 },
  motion: { chaseSpeed: 5.5, wanderSpeed: 2.8, fleeSpeed: 13, accel: 45, turnRate: 6.5, standoff: 3, flinchSpeed: 15, flinchRadius: 3.6 },
}

/** A segmented crawler: plates that follow the head, a leg pair per plate, the legs rippling in a travelling wave. */
export interface ChainSpec {
  id: string
  /** px per unit at scale 1 */
  unit: number
  segments: number
  /** distance between plate centres (units) */
  spacing: number
  /** plate half-width (units) */
  width: number
  leg: {
    /** hip: lateral offset from the axis (units) */
    hip: number
    /** resting foot: lateral offset, and how far ahead of the plate centre (units) */
    out: number
    ahead: number
    upper: number
    lower: number
  }
  gait: {
    /** travel per leg cycle (units) */
    stride: number
    /** fraction of the cycle a foot spends in the air */
    duty: number
    /** phase lag per segment (cycles): the wave runs from tail to head when positive */
    wave: number
    stepHeight: number
    bodyHeight: number
  }
  motion: { speed: number; fastSpeed: number; accel: number; turnRate: number }
}

export const CENTIPEDE: ChainSpec = {
  id: 'centipede',
  unit: 50,
  segments: 17,
  spacing: 0.17,
  width: 0.11,
  leg: { hip: 0.09, out: 0.34, ahead: 0.02, upper: 0.17, lower: 0.25 },
  gait: { stride: 0.42, duty: 0.4, wave: 0.115, stepHeight: 0.06, bodyHeight: 0.05 },
  motion: { speed: 2.6, fastSpeed: 6.5, accel: 18, turnRate: 3.4 },
}
