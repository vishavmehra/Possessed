/**
 * Personality-driven motion parameters (docs/04 §10: "translated into configurable animation parameters rather than
 * hardcoded into every creature"). Base values come from @shared/personalities (PERSONA owner); this module adds
 * rig-side extras the shared preset does not carry, and applies the slider effects (applySliders).
 */
import { applySliders, getPersonality, type PersonalityPreset } from '@shared/personalities'
import { PERSONALITY_IDS, type PersonalityId, type Sliders } from '@shared/schemas'

/** Shape published by @shared/personalities (PersonalityPreset['animation']). */
export type PersonaAnimation = PersonalityPreset['animation']

/** Rig-side behaviour extras (not part of the shared preset). */
export interface MotionExtras {
  /** reaction amplitude multiplier for emotions / pokes */
  reaction: number
  /** nervous tremble 0..1 */
  jitter: number
  /** levitation bob 0..1 */
  float: number
  /** random quick glances per second */
  glanceRate: number
  /** probability an idle gaze window is spent looking away */
  lookAway: number
  /** constant gaze bias (lookAt convention: y down) */
  gazeBias: { x: number; y: number }
  /** closed-hold duration of a blink, ms */
  blinkHoldMs: number
  /** chance a blink is a double blink */
  doubleBlink: number
  /** rhythmic idle bounce 0..1 */
  bounce: number
  /** how much the body turns toward the gaze 0..1 */
  turn: number
}

export interface CreatureMotion extends PersonaAnimation, MotionExtras {
  /** movement multiplier (applySliders.energyScale), 0.4..2 */
  energy: number
  /** blink FREQUENCY multiplier (applySliders.blinkScale), 0.5..2 */
  blinkScale: number
}

const X = (e: Partial<MotionExtras>): MotionExtras => ({
  reaction: 1,
  jitter: 0,
  float: 0,
  glanceRate: 0.05,
  lookAway: 0,
  gazeBias: { x: 0, y: 0 },
  blinkHoldMs: 55,
  doubleBlink: 0.1,
  bounce: 0,
  turn: 0.5,
  ...e,
})

/** docs/04 §10 behavioural directions → numbers. */
export const MOTION_EXTRAS: Readonly<Record<PersonalityId, MotionExtras>> = Object.freeze({
  'dramatic-diva': X({ reaction: 1.45, glanceRate: 0.05, gazeBias: { x: 0, y: -0.06 }, blinkHoldMs: 60, doubleBlink: 0.22, bounce: 0.1, turn: 0.9 }),
  'sleepy-grandpa': X({ reaction: 0.6, glanceRate: 0, gazeBias: { x: 0, y: 0.15 }, blinkHoldMs: 280, doubleBlink: 0.04, turn: 0.3 }),
  'hype-monster': X({ reaction: 1.35, jitter: 0.1, glanceRate: 0.1, blinkHoldMs: 40, doubleBlink: 0.15, bounce: 0.7, turn: 0.6 }),
  'savage-critic': X({ reaction: 0.8, glanceRate: 0.08, gazeBias: { x: 0.32, y: 0 }, blinkHoldMs: 75, doubleBlink: 0.05, turn: 0.4 }),
  'gym-bro': X({ reaction: 1.2, glanceRate: 0.04, blinkHoldMs: 50, bounce: 0.35, turn: 0.5 }),
  'royal-snob': X({ reaction: 0.6, glanceRate: 0.03, lookAway: 0.15, gazeBias: { x: 0, y: -0.22 }, blinkHoldMs: 95, doubleBlink: 0, turn: 0.25 }),
  'bollywood-hero': X({ reaction: 1.35, float: 0.15, glanceRate: 0.05, gazeBias: { x: 0, y: -0.1 }, bounce: 0.25, turn: 1 }),
  'conspiracy-uncle': X({ jitter: 0.25, glanceRate: 0.45, lookAway: 0.2, doubleBlink: 0.25, turn: 0.6 }),
  'cosmic-oracle': X({ reaction: 0.55, float: 0.85, glanceRate: 0.02, gazeBias: { x: 0, y: -0.15 }, blinkHoldMs: 130, doubleBlink: 0, turn: 0.3 }),
  'shy-ghost': X({ reaction: 0.7, jitter: 0.08, float: 0.6, glanceRate: 0.15, lookAway: 0.55, gazeBias: { x: 0, y: 0.25 }, blinkHoldMs: 70, doubleBlink: 0.15, turn: 0.4 }),
  'grumpy-pirate': X({ reaction: 1.15, glanceRate: 0.06, blinkHoldMs: 60, doubleBlink: 0.05, bounce: 0.15, turn: 0.6 }),
  'nervous-intern': X({ reaction: 1.1, jitter: 0.6, glanceRate: 0.35, lookAway: 0.3, blinkHoldMs: 35, doubleBlink: 0.35, turn: 0.5 }),
})

/** Neutral defaults (used when no personality is known, e.g. a raw product in the lab). */
export const DEFAULT_MOTION: Readonly<CreatureMotion> = Object.freeze({
  blinkIntervalMs: [2400, 5200] as [number, number],
  breathRateHz: 0.28,
  breathAmp: 0.018,
  idleSway: 0.45,
  squashResponse: 1,
  gazeSpeed: 0.65,
  eyeStyle: 'round',
  mouthStyle: 'classic',
  ...X({}),
  energy: 1,
  blinkScale: 1,
})

/** Personality breathAmp (fraction of body size) that maps to a full mesh breath (DEFORM_K.breathY/breathX ≈ 3%). */
export const FULL_BREATH_AMP = 0.03

/** Motion for a personality + slider values (sliders relative to the preset, see applySliders). */
export function motionFor(id: PersonalityId, sliders?: Sliders | null): CreatureMotion {
  const preset = getPersonality(id)
  const extras = MOTION_EXTRAS[id] ?? X({})
  const fx = sliders ? applySliders(preset, sliders) : { blinkScale: 1, energyScale: 1 }
  return {
    ...preset.animation,
    blinkIntervalMs: [preset.animation.blinkIntervalMs[0], preset.animation.blinkIntervalMs[1]],
    ...extras,
    gazeBias: { ...extras.gazeBias },
    energy: fx.energyScale,
    blinkScale: fx.blinkScale,
  }
}

export const isPersonalityId = (v: unknown): v is PersonalityId => typeof v === 'string' && (PERSONALITY_IDS as readonly string[]).includes(v)

/** Merge + sanitise a partial motion over the defaults (garbage in → safe numbers out). */
export function resolveMotion(m?: Partial<CreatureMotion> | null): CreatureMotion {
  const d = DEFAULT_MOTION
  const num = (v: unknown, fb: number, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fb)
  const bi = m?.blinkIntervalMs
  const bmin = num(bi?.[0], d.blinkIntervalMs[0], 400, 20000)
  const bmax = Math.max(bmin, num(bi?.[1], d.blinkIntervalMs[1], 400, 30000))
  return {
    blinkIntervalMs: [bmin, bmax],
    breathRateHz: num(m?.breathRateHz, d.breathRateHz, 0.05, 1.5),
    breathAmp: num(m?.breathAmp, d.breathAmp, 0, 0.06),
    idleSway: num(m?.idleSway, d.idleSway, 0, 1),
    squashResponse: num(m?.squashResponse, d.squashResponse, 0, 2),
    gazeSpeed: num(m?.gazeSpeed, d.gazeSpeed, 0, 1),
    eyeStyle: m?.eyeStyle ?? d.eyeStyle,
    mouthStyle: m?.mouthStyle ?? d.mouthStyle,
    reaction: num(m?.reaction, d.reaction, 0, 2),
    jitter: num(m?.jitter, d.jitter, 0, 1),
    float: num(m?.float, d.float, 0, 1),
    glanceRate: num(m?.glanceRate, d.glanceRate, 0, 2),
    lookAway: num(m?.lookAway, d.lookAway, 0, 1),
    gazeBias: { x: num(m?.gazeBias?.x, 0, -0.6, 0.6), y: num(m?.gazeBias?.y, 0, -0.6, 0.6) },
    blinkHoldMs: num(m?.blinkHoldMs, d.blinkHoldMs, 0, 1000),
    doubleBlink: num(m?.doubleBlink, d.doubleBlink, 0, 1),
    bounce: num(m?.bounce, d.bounce, 0, 1),
    turn: num(m?.turn, d.turn, 0, 1),
    energy: num(m?.energy, d.energy, 0.4, 2),
    blinkScale: num(m?.blinkScale, d.blinkScale, 0.5, 2),
  }
}
