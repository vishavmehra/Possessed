/**
 * Creature animator: (tMs, inputs) → RigPose. CLAUDE.md §3.2 / §7.4, docs/04 §9–10, docs/06 §5.2 + §5.9.
 *
 * DETERMINISM: no Math.random, no wall clock. Random behaviour (blink schedule, saccades, glances, sway phases)
 * is a stateless hash of (seed, index). Springs are closed-form impulse responses of event times. The few
 * smoothed channels (gaze, speech weight, cursed fade) use exact exponential steps, so the same seed + the same
 * sequence of update() calls ⇒ bit-identical poses (reel export, AR and the studio all agree).
 * Time going backwards (scrubbing) resets the stateful channels.
 */
import type { CreaturePose, SpeechSample, VisemeId, VisemeTimeline } from '../contracts'
import type { Emotion, EyeStyle, MouthStyle } from '@shared/schemas'
import {
  EXPRESSIONS,
  VISEME_SHAPES,
  cloneExpression,
  composeFace,
  lerpExpression,
  lerpShape,
  type Expression,
  type FaceState,
  type MouthShape,
} from './face'
import { approach, clamp, clamp01, clampDisk, easeInOutCubic, easeOutCubic, hash01, hashSeed, lerp, noise1 } from './math'
import { FULL_BREATH_AMP, resolveMotion, type CreatureMotion } from './motion'

/* ───────────────────────── public types ───────────────────────── */

export interface SpeechInput {
  /** ms since the utterance started playing (same clock as the audio) */
  elapsedMs: number
  /** SpeechHandle.sample(elapsedMs) */
  sample: SpeechSample
  /** optional full timeline → exact, frame-rate independent 40 ms viseme crossfades */
  timeline?: VisemeTimeline | null
}

export interface AnimatorInputs {
  speech?: SpeechInput | null
  /** pointer / touch / camera target in creature space (-1..1, x right, y DOWN); null → idle wander */
  pointer?: { x: number; y: number } | null
  emotion?: Emotion
  /** register a poke at this tMs (true = 1, or a strength 0..1.5) */
  poke?: boolean | number
  /** target wakefulness (default awake) */
  awake?: boolean | number
  cursed?: boolean
  reducedMotion?: boolean
}

/** CreaturePose + the continuous channels the creature renderer uses (all optional for other producers). */
export interface RigPose extends CreaturePose {
  face: FaceState
  /** -1..1 jelly wave amplitude */
  wobble: number
  wobblePhase: number
  /** vertical lift, fraction of creature height (0..0.12) */
  hop: number
  /** -1..1 body yaw toward the gaze */
  turn: number
  /** 0..1 smooth midnight fade */
  cursedLevel: number
}

export interface AnimatorOptions {
  seed: number | string
  motion?: Partial<CreatureMotion> | null
  eyeStyle?: EyeStyle
  mouthStyle?: MouthStyle
  reducedMotion?: boolean
}

export interface Animator {
  update(tMs: number, inputs?: AnimatorInputs): RigPose
  /** register a poke at tMs (strength 0..1.5) */
  poke(tMs: number, strength?: number): void
  /** forget all state (next update starts fresh) */
  reset(): void
  setMotion(m: Partial<CreatureMotion> | null): void
  setStyles(eyeStyle: EyeStyle, mouthStyle: MouthStyle): void
  readonly motion: CreatureMotion
  readonly seed: number
}

/* ───────────────────────── constants ───────────────────────── */

export const BLINK_CLOSE_MS = 70
export const BLINK_OPEN_MS = 120
export const SPEECH_FADE_MS = 60
export const VISEME_EASE_MS = 40
const EMOTION_BLEND_MS = 220
const WAKE_MS = 900
const SLEEP_MS = 1600
const POKE_WINDOW_MS = 3500
const FIRST_BLINK_MS = 700

/* ───────────────────────── pure helpers (exported for tests) ───────────────────────── */

/** Start time of scheduled blink k (k ≥ 0) — cumulative, so callers cache. */
export function blinkInterval(seed: number, k: number, m: CreatureMotion): number {
  const [lo, hi] = m.blinkIntervalMs
  return lerp(lo, hi, hash01(seed, k, 11)) / m.blinkScale
}

/** Blink envelope 0..1 for a blink starting at s (close fast, hold, open slower). */
export function blinkEnvelope(t: number, s: number, holdMs: number): number {
  const tau = t - s
  if (tau < 0) return 0
  if (tau < BLINK_CLOSE_MS) {
    const x = tau / BLINK_CLOSE_MS
    return x * x // accelerate shut
  }
  if (tau < BLINK_CLOSE_MS + holdMs) return 1
  const o = (tau - BLINK_CLOSE_MS - holdMs) / BLINK_OPEN_MS
  return o >= 1 ? 0 : 1 - easeOutCubic(o)
}

/**
 * Closed-form damped spring impulse response: starts at 0 with negative velocity (impact squash), dips to −1,
 * rebounds positive, decays. Peak magnitude normalised to 1.
 */
export function springImpulse(tauMs: number, freqHz = 3.2, zeta = 0.3): number {
  if (tauMs <= 0) return 0
  const w = 2 * Math.PI * freqHz
  const wd = w * Math.sqrt(1 - zeta * zeta)
  const t = tauMs / 1000
  const tp = Math.atan2(wd, zeta * w) / wd
  const peak = Math.exp(-zeta * w * tp) * Math.sin(wd * tp)
  return (-Math.exp(-zeta * w * t) * Math.sin(wd * t)) / peak
}

/** Reduced-motion pulse: one gentle dip, no oscillation (peak −1 at 90 ms). */
export function gentlePulse(tauMs: number): number {
  if (tauMs <= 0) return 0
  const x = tauMs / 90
  return -x * Math.exp(1 - x)
}

const segmentAt = (timeline: VisemeTimeline, t: number): number => {
  const n = timeline.length
  if (n === 0 || t < 0) return -1
  if (t >= timeline[n - 1]!.endMs) return -1
  let lo = 0
  let hi = n - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (timeline[mid]!.startMs <= t) lo = mid
    else hi = mid - 1
  }
  return lo
}

/**
 * Lip shape at t from a viseme timeline — pure. Crossfades from the previous segment's shape over easeMs.
 * Outside the timeline → rest. Every field is a convex combination of two VISEME_SHAPES (tested).
 */
export function visemeShapeAt(timeline: VisemeTimeline, t: number, easeMs = VISEME_EASE_MS): { shape: MouthShape; viseme: VisemeId } {
  const i = segmentAt(timeline, t)
  if (i < 0) return { shape: VISEME_SHAPES.rest, viseme: 'rest' }
  const cur = timeline[i]!
  const prev = timeline[i - 1]
  const x = clamp01((t - cur.startMs) / Math.max(1, easeMs))
  const w = x * x * (3 - 2 * x)
  const from = prev ? VISEME_SHAPES[prev.viseme] : VISEME_SHAPES.rest
  return { shape: lerpShape(from, VISEME_SHAPES[cur.viseme], w), viseme: cur.viseme }
}

/* ───────────────────────── animator ───────────────────────── */

interface Poke {
  t: number
  a: number
  side: number
}

export function createAnimator(opts: AnimatorOptions): Animator {
  const seed = hashSeed(opts.seed)
  let motion = resolveMotion(opts.motion)
  let eyeStyle: EyeStyle = opts.eyeStyle ?? motion.eyeStyle
  let mouthStyle: MouthStyle = opts.mouthStyle ?? motion.mouthStyle

  // per-seed constant phases / sides
  const ph = (k: number) => hash01(seed, 900 + k, 3) * Math.PI * 2
  const smugSide = hash01(seed, 77, 5) < 0.5 ? -1 : 1

  // ── state ──
  let started = false
  let lastT = 0
  let breathPhase = 0
  let blinkStarts: number[] = []
  let eventBlinks: { t: number; hold: number }[] = []
  let pokes: Poke[] = []
  let pokeCount = 0
  let emotion: Emotion = 'idle'
  let emotionT = -Infinity
  let fromExpr: Expression = cloneExpression(EXPRESSIONS.idle)
  let lastExpr: Expression = cloneExpression(EXPRESSIONS.idle)
  let gaze = { x: 0, y: 0 }
  let turn = 0
  let awakeTarget = 1
  let awakeFrom = 1
  let awakeT = -Infinity
  let awakeLevel = 1
  let cursedLevel = 0
  let speechW = 0
  let shapeSm: MouthShape = { ...VISEME_SHAPES.rest }
  let lastViseme: VisemeId = 'rest'
  let lastWord = -1
  let nodT = -Infinity

  const reset = () => {
    started = false
    lastT = 0
    breathPhase = 0
    blinkStarts = []
    eventBlinks = []
    pokes = []
    pokeCount = 0
    emotion = 'idle'
    emotionT = -Infinity
    fromExpr = cloneExpression(EXPRESSIONS.idle)
    lastExpr = cloneExpression(EXPRESSIONS.idle)
    gaze = { x: 0, y: 0 }
    turn = 0
    awakeTarget = 1
    awakeFrom = 1
    awakeT = -Infinity
    awakeLevel = 1
    cursedLevel = 0
    speechW = 0
    shapeSm = { ...VISEME_SHAPES.rest }
    lastViseme = 'rest'
    lastWord = -1
    nodT = -Infinity
  }

  /** scheduled blink value at t (cached cumulative schedule) */
  const scheduledBlink = (t: number): number => {
    if (blinkStarts.length === 0) blinkStarts.push(FIRST_BLINK_MS + hash01(seed, 0, 12) * 1400)
    while (blinkStarts[blinkStarts.length - 1]! <= t) {
      const k = blinkStarts.length - 1
      blinkStarts.push(blinkStarts[k]! + blinkInterval(seed, k, motion))
    }
    let v = 0
    const hold = motion.blinkHoldMs
    // the last two started blinks (+ their optional double) can overlap t
    for (let k = Math.max(0, blinkStarts.length - 3); k < blinkStarts.length; k++) {
      const s = blinkStarts[k]!
      if (s > t) break
      v = Math.max(v, blinkEnvelope(t, s, hold))
      if (hash01(seed, k, 13) < motion.doubleBlink) v = Math.max(v, blinkEnvelope(t, s + BLINK_CLOSE_MS + hold + BLINK_OPEN_MS * 0.6, hold * 0.6))
    }
    return v
  }

  const poke = (t: number, strength = 1) => {
    const a = clamp(Number.isFinite(strength) ? strength : 1, 0, 1.5)
    if (a <= 0) return
    const side = hash01(seed, ++pokeCount, 21) < 0.5 ? -1 : 1
    pokes.push({ t, a, side })
    if (pokes.length > 8) pokes = pokes.slice(-8)
    eventBlinks.push({ t: t + 10, hold: 150 })
  }

  const setAwakeTarget = (t: number, target: number) => {
    if (Math.abs(target - awakeTarget) < 1e-6) return
    awakeFrom = awakeLevel
    awakeTarget = target
    awakeT = t
    if (target > awakeFrom) {
      // eyes flutter open after waking
      eventBlinks.push({ t: t + WAKE_MS + 120, hold: 40 }, { t: t + WAKE_MS + 520, hold: 30 })
    }
  }

  const update = (tIn: number, inputs: AnimatorInputs = {}): RigPose => {
    const t = Number.isFinite(tIn) ? tIn : lastT
    if (started && t < lastT - 1) reset()
    const reduced = inputs.reducedMotion ?? opts.reducedMotion ?? false
    const awakeIn = inputs.awake === undefined ? 1 : typeof inputs.awake === 'boolean' ? (inputs.awake ? 1 : 0) : clamp01(inputs.awake)
    if (!started) {
      started = true
      lastT = t
      awakeTarget = awakeFrom = awakeLevel = awakeIn
      cursedLevel = inputs.cursed ? 1 : 0
      emotion = inputs.emotion ?? 'idle'
      fromExpr = cloneExpression(EXPRESSIONS[emotion])
      lastExpr = cloneExpression(fromExpr)
    }
    const dt = Math.min(250, Math.max(0, t - lastT))
    lastT = t
    const m = motion
    const E = m.energy
    const R = m.reaction
    const tS = t / 1000

    // ── inputs → events ──
    if (inputs.poke) poke(t, typeof inputs.poke === 'number' ? inputs.poke : 1)
    pokes = pokes.filter((p) => t - p.t < POKE_WINDOW_MS)
    eventBlinks = eventBlinks.filter((b) => t - b.t < 1500)
    setAwakeTarget(t, awakeIn)
    const nextEmotion = inputs.emotion ?? emotion
    if (nextEmotion !== emotion) {
      fromExpr = cloneExpression(lastExpr)
      emotion = nextEmotion
      emotionT = t
      if (emotion === 'surprise' || emotion === 'shock' || emotion === 'fear') eventBlinks.push({ t: t + 20, hold: 25 })
    }

    // ── awake level ──
    {
      const dur = awakeTarget > awakeFrom ? WAKE_MS : SLEEP_MS
      const x = clamp01((t - awakeT) / dur)
      awakeLevel = lerp(awakeFrom, awakeTarget, awakeTarget > awakeFrom ? easeOutCubic(x) : easeInOutCubic(x))
    }
    const sleep = 1 - awakeLevel

    // ── cursed fade ──
    cursedLevel = lerp(cursedLevel, inputs.cursed ? 1 : 0, approach(dt, 180))

    // ── breathing (integrated phase: rate slows while asleep without phase jumps) ──
    breathPhase += 2 * Math.PI * m.breathRateHz * lerp(1, 0.62, sleep) * (dt / 1000)
    const inhale = 0.5 - 0.5 * Math.cos(breathPhase + ph(0))
    const breathLevel = clamp01((m.breathAmp / FULL_BREATH_AMP) * lerp(1, 1.3, sleep) * (reduced ? 0.6 : 1))
    const breath = clamp01(inhale * breathLevel)

    // ── expression (emotion blend + poke surprise overlay) ──
    const blendX = clamp01((t - emotionT) / (EMOTION_BLEND_MS / Math.sqrt(Math.max(0.4, E))))
    let expr = lerpExpression(fromExpr, EXPRESSIONS[emotion], easeOutCubic(blendX))
    let pokeOverlay = 0
    for (const p of pokes) pokeOverlay = Math.max(pokeOverlay, p.a * Math.exp(-(t - p.t) / 380) * (t >= p.t ? 1 : 0))
    if (pokeOverlay > 0.001) expr = lerpExpression(expr, EXPRESSIONS.surprise, clamp01(pokeOverlay * 0.75))
    lastExpr = expr
    const emoW = easeOutCubic(blendX) // body motion of the target emotion ramps in with the blend

    // ── body: idle ──
    const motionAmt = reduced ? 0.3 : 1
    let lean =
      m.idleSway * E * 0.22 * motionAmt * (0.65 * Math.sin(2 * Math.PI * 0.11 * tS + ph(1)) + 0.35 * Math.sin(2 * Math.PI * 0.23 * tS + ph(2)))
    let squash = 0
    let hop = m.float * motionAmt * 0.02 * (0.5 + 0.5 * Math.sin(2 * Math.PI * 0.17 * tS + ph(3)))
    if (!reduced && m.jitter > 0) {
      lean += m.jitter * 0.05 * noise1(seed, 31, t * 0.012)
      squash += m.jitter * 0.04 * noise1(seed, 32, t * 0.015)
    }
    if (!reduced && m.bounce > 0 && sleep < 0.5) {
      const b = Math.abs(Math.sin(Math.PI * 1.7 * tS + ph(4)))
      hop += m.bounce * E * 0.022 * b * awakeLevel
      squash += m.bounce * E * 0.12 * (b < 0.25 ? -(0.25 - b) * 4 : 0) * awakeLevel // squash on landing
    }

    // ── body: emotion ──
    const tau = t - emotionT
    // reaction transient: rises in ~45 ms (no pop), decays with time constant k
    const onset = (k: number) => (tau < 0 ? 0 : (1 - Math.exp(-tau / 45)) * Math.exp(-tau / k))
    const px = inputs.pointer ? clamp(inputs.pointer.x, -1, 1) : 0
    const away = px === 0 ? smugSide : -Math.sign(px)
    const r = R * E * (reduced ? 0.35 : 1)
    switch (emotion) {
      case 'happy':
        if (!reduced) {
          hop += 0.018 * r * Math.abs(Math.sin(Math.PI * 2.2 * tS)) * emoW
          squash += 0.07 * r * Math.sin(2 * Math.PI * 2.2 * tS) * emoW
        }
        break
      case 'laugh':
        if (!reduced) {
          squash += 0.24 * r * Math.sin(2 * Math.PI * 6.5 * tS) * emoW
          lean += 0.1 * r * Math.sin(2 * Math.PI * 3.2 * tS) * emoW
          hop += 0.012 * r * Math.abs(Math.sin(Math.PI * 6.5 * tS)) * emoW
        }
        break
      case 'anger':
        squash -= 0.12 * r * emoW
        if (!reduced) lean += 0.06 * r * noise1(seed, 41, t * 0.03) * emoW
        break
      case 'surprise':
        squash += (0.12 + 0.5 * onset(260)) * r * emoW
        lean += 0.15 * away * r * emoW
        break
      case 'shock':
        squash += (0.2 + 0.6 * onset(320)) * r * emoW
        if (!reduced) lean += 0.05 * r * noise1(seed, 42, t * 0.05) * emoW
        break
      case 'sadness':
        squash -= 0.22 * r * emoW
        lean += 0.1 * r * Math.sin(2 * Math.PI * 0.05 * tS + ph(5)) * emoW
        break
      case 'smug':
        lean += 0.32 * smugSide * r * emoW
        squash += 0.05 * r * emoW
        break
      case 'fear':
        squash -= 0.12 * r * emoW
        lean += 0.25 * away * r * emoW
        if (!reduced) lean += 0.08 * r * noise1(seed, 43, t * 0.05) * emoW
        break
      case 'recoil':
        squash += 0.4 * onset(300) * r * emoW
        lean += 0.45 * away * r * (0.4 + 0.6 * onset(600)) * emoW
        break
      default:
        break
    }

    // ── body: pokes ──
    let wobble = 0
    let wobblePhase = 0
    for (const p of pokes) {
      const tp = t - p.t
      if (tp < 0) continue
      const amp = p.a * m.squashResponse * Math.sqrt(E)
      if (reduced) {
        squash += 0.3 * amp * gentlePulse(tp)
      } else {
        squash += 0.85 * amp * springImpulse(tp)
        lean += 0.3 * amp * p.side * springImpulse(tp + 40, 2.1, 0.32)
        const w = 0.85 * amp * Math.exp(-tp / 520)
        if (w > Math.abs(wobble)) {
          wobble = w
          wobblePhase = 2 * Math.PI * 2.6 * (tp / 1000)
        }
      }
    }
    // waking stretch (a yawn)
    if (awakeTarget > awakeFrom && !reduced) squash += 0.35 * Math.max(0, -springImpulse(t - awakeT - 200, 1.4, 0.45))
    // sleeping slump
    squash -= 0.1 * sleep

    // ── speech ──
    const sp = inputs.speech ?? null
    speechW = lerp(speechW, sp ? 1 : 0, approach(dt, SPEECH_FADE_MS / 2.5))
    let open = 0
    let viseme: VisemeId = 'rest'
    if (sp) {
      const s = sp.sample
      open = clamp01(Number.isFinite(s.mouthOpen) ? s.mouthOpen : 0)
      viseme = s.viseme
      if (sp.timeline && sp.timeline.length > 0) {
        shapeSm = visemeShapeAt(sp.timeline, sp.elapsedMs).shape
      } else {
        shapeSm = lerpShape(shapeSm, VISEME_SHAPES[s.viseme] ?? VISEME_SHAPES.rest, approach(dt, VISEME_EASE_MS / 3))
      }
      if (s.wordIndex >= 0 && s.wordIndex !== lastWord) {
        lastWord = s.wordIndex
        nodT = t
      }
      lastViseme = viseme
    } else {
      shapeSm = lerpShape(shapeSm, VISEME_SHAPES.rest, approach(dt, VISEME_EASE_MS))
      lastViseme = 'rest'
    }
    if (speechW > 0.001 && !reduced) {
      squash += 0.08 * open * E * speechW
      // each new word nudges the head (alternating sides)
      const nod = Math.exp(-(t - nodT) / 220) * (t >= nodT ? 1 : 0)
      lean += 0.06 * nod * (lastWord % 2 === 0 ? 1 : -1) * E * speechW
    }

    // ── gaze ──
    let target: { x: number; y: number }
    const win = Math.floor(t / 1400)
    const looksAway = sleep < 0.5 && hash01(seed, win, 51) < m.lookAway * (inputs.pointer ? 1 : 0.6)
    if (inputs.pointer) {
      const pd = clampDisk(inputs.pointer.x, inputs.pointer.y, 1)
      target = { x: pd.x * 0.95 + m.gazeBias.x, y: pd.y * 0.95 + m.gazeBias.y }
    } else {
      // idle saccades: hold a random point for 0.8–3 s
      const sacc = Math.floor(t / 1000 / lerp(0.8, 3, hash01(seed, Math.floor(t / 3000), 52)))
      const a = hash01(seed, sacc, 53) * Math.PI * 2
      const rr = 0.55 * Math.sqrt(hash01(seed, sacc, 54))
      target = { x: Math.cos(a) * rr + m.gazeBias.x, y: Math.sin(a) * rr * 0.6 + m.gazeBias.y }
    }
    if (looksAway) target = { x: (hash01(seed, win, 55) < 0.5 ? -1 : 1) * 0.8, y: 0.45 }
    // quick glances (conspiracy, nervous): short random looks
    const gWin = Math.floor(t / 600)
    if (m.glanceRate > 0 && hash01(seed, gWin, 56) < m.glanceRate * 0.6 && (t % 600) < 320) {
      const a = hash01(seed, gWin, 57) * Math.PI * 2
      target = { x: Math.cos(a) * 0.85, y: Math.sin(a) * 0.5 }
    }
    if (speechW > 0.5) target = { x: lerp(target.x, 0, 0.45 * speechW), y: lerp(target.y, 0, 0.45 * speechW) }
    target = clampDisk(target.x, target.y, 1)
    const gazeTau = lerp(260, 45, m.gazeSpeed) / Math.sqrt(Math.max(0.4, E))
    const ga = approach(dt, gazeTau)
    gaze = { x: lerp(gaze.x, target.x, ga), y: lerp(gaze.y, target.y, ga) }
    const micro = reduced ? 0 : 0.025
    const lookAt = clampDisk(gaze.x + micro * noise1(seed, 61, t * 0.004), gaze.y + micro * noise1(seed, 62, t * 0.004), 1)
    turn = lerp(turn, gaze.x * m.turn * (reduced ? 0.5 : 1) * awakeLevel, approach(dt, 240))

    // ── blink ──
    let blink = scheduledBlink(t)
    for (const b of eventBlinks) blink = Math.max(blink, blinkEnvelope(t, b.t, b.hold))
    blink = clamp01(blink)

    // ── face ──
    const face = composeFace({
      expr,
      eyeStyle,
      mouthStyle,
      blink,
      awake: awakeLevel,
      cursed: cursedLevel,
      gaze: lookAt,
      speech: speechW > 0.001 ? { shape: shapeSm, open: open * (sp ? 1 : 0), weight: speechW } : null,
      pupilMul: 1 - 0.25 * clamp01(pokeOverlay),
    })

    const reactionDominant: Emotion = pokeOverlay > 0.5 && emotion === 'idle' ? 'surprise' : emotion
    return {
      tMs: t,
      emotion: reactionDominant,
      viseme: lastViseme,
      mouthOpen: face.mouth.open,
      lookAt,
      blink: Math.max(blink, 1 - clamp01((awakeLevel - 0.15) / 0.7)),
      squash: clamp(squash, -1, 1),
      lean: clamp(lean, -1, 1),
      breath,
      awake: awakeLevel,
      cursed: cursedLevel > 0.5,
      face,
      wobble: clamp(wobble, -1, 1),
      wobblePhase,
      hop: clamp(hop, 0, 0.12),
      turn: clamp(turn, -1, 1),
      cursedLevel,
    }
  }

  return {
    update,
    poke,
    reset,
    setMotion(mm) {
      motion = resolveMotion(mm)
      blinkStarts = [] // schedule depends on the motion; rebuild lazily
    },
    setStyles(e, mo) {
      eyeStyle = e
      mouthStyle = mo
    },
    get motion() {
      return motion
    },
    seed,
  }
}
