/**
 * POSSESSED — F21 blended personality for fused creatures (Stitch).
 *
 * blendCreatureConfig(a, b, weight) is pure and deterministic. `weight` is B's share: 0 -> exactly A, 1 -> exactly B,
 * 0.5 -> an even cross. Continuous values (sliders, rate, pitch, accent, animation numbers) are linearly interpolated;
 * discrete values follow the DOMINANT parent (weight < 0.5 -> A, > 0.5 -> B, exactly 0.5 -> a stable symmetric
 * tie-break, so blend(a,b) and blend(b,a) pick the same creature). In the middle zone (1/3 <= weight <= 2/3) the face is
 * a true cross (eyes from A, mouth from B), accessories merge, the catchphrase can fall back to the other parent and the
 * writing style mentions both. Output always validates against shared/schemas.ts (Sliders, VoiceConfig, CreatureAppearance).
 *
 * shared/ rules: relative imports only, no DOM APIs.
 */
import type { Creature, CreatureAppearance, PersonalityId, Sliders, VoiceConfig } from './schemas'
import { getPersonality, hashString } from './personalities'
import type { PersonalityPreset } from './personalities'

/** The slice of a Creature the blend reads. A full `Creature` satisfies it. */
export type BlendableCreature = Pick<Creature, 'personalityCardId' | 'sliders' | 'voiceConfig' | 'appearance'> &
  Partial<Pick<Creature, 'catchphrase' | 'cursedVariant'>>

export interface BlendedCreatureConfig {
  /** spread into the fused Creature */
  personalityCardId: PersonalityId
  sliders: Sliders
  voiceConfig: VoiceConfig
  appearance: CreatureAppearance
  catchphrase?: string
  cursedVariant: boolean
  /** for prompts/UI: the result card's writing style, crossed with the other parent's in the middle zone */
  writingStyle: string
  /** idle/rig parameters: parents' preset animation blended; eye/mouth equal appearance's */
  animation: PersonalityPreset['animation']
  /** which parent drove the discrete choices */
  dominant: 'a' | 'b'
}

export interface BlendOptions {
  /** force the resulting card (e.g. FusionConcept.personalityCardId from the AI); default = the dominant parent's card */
  personalityCardId?: PersonalityId
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))
/** a + (b - a) * w, exact at both ends (w = 0 -> a, w = 1 -> b) and exactly `a` when a === b */
const lerp = (a: number, b: number, w: number) => (w <= 0 ? a : w >= 1 ? b : a + (b - a) * w)

/** Middle zone: weight in [1/3, 2/3]. */
export const isMiddleZone = (w: number) => w >= 1 / 3 && w <= 2 / 3

const key = (c: BlendableCreature) =>
  JSON.stringify([
    c.personalityCardId,
    Object.values(c.sliders),
    c.voiceConfig.engine,
    c.voiceConfig.engineVoice ?? '',
    c.voiceConfig.language,
    c.appearance.eyeStyle,
    c.appearance.mouthStyle,
    c.catchphrase ?? '',
  ])

function dominantSide(a: BlendableCreature, b: BlendableCreature, w: number): 'a' | 'b' {
  if (w < 0.5) return 'a'
  if (w > 0.5) return 'b'
  const ka = key(a)
  const kb = key(b)
  if (ka === kb) return 'a'
  // symmetric: the same creature wins whichever order the parents are passed in
  const smallerWins = hashString([ka, kb].sort().join('\n')) % 2 === 0
  return smallerWins === ka < kb ? 'a' : 'b'
}

function lerpHex(x: string, y: string, w: number): string {
  if (w <= 0 || x.toLowerCase() === y.toLowerCase()) return x
  if (w >= 1) return y
  const ch = (h: string, i: number) => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16)
  const out = [0, 1, 2].map((i) => Math.round(clamp(lerp(ch(x, i), ch(y, i), w), 0, 255)).toString(16).padStart(2, '0'))
  return `#${out.join('')}`.toUpperCase()
}

export function blendCreatureConfig(
  a: BlendableCreature,
  b: BlendableCreature,
  weight = 0.5,
  opts: BlendOptions = {},
): BlendedCreatureConfig {
  const w = Number.isFinite(weight) ? clamp(weight, 0, 1) : 0.5
  const side = dominantSide(a, b, w)
  const dom = side === 'a' ? a : b
  const oth = side === 'a' ? b : a
  const mid = isMiddleZone(w)

  const pa = getPersonality(a.personalityCardId)
  const pb = getPersonality(b.personalityCardId)
  const card = opts.personalityCardId ?? dom.personalityCardId
  const base = getPersonality(card)
  const other = pa.id !== card ? pa : pb.id !== card ? pb : undefined

  const sl = (k: keyof Sliders) => clamp(lerp(a.sliders[k], b.sliders[k], w), 0, 100)
  const sliders: Sliders = { drama: sl('drama'), sass: sl('sass'), energy: sl('energy'), spookiness: sl('spookiness') }

  const va = a.voiceConfig
  const vb = b.voiceConfig
  const dv = dom.voiceConfig
  const voiceConfig: VoiceConfig = {
    engine: dv.engine,
    ...(dv.engineVoice !== undefined ? { engineVoice: dv.engineVoice } : {}),
    rate: clamp(lerp(va.rate, vb.rate, w), 0.5, 2),
    pitch: clamp(lerp(va.pitch, vb.pitch, w), 0.5, 2),
    language: dv.language,
  }

  // face: dominant parent's, except the middle zone is a true cross (eyes A, mouth B)
  const eyeStyle = mid ? a.appearance.eyeStyle : dom.appearance.eyeStyle
  const mouthStyle = mid ? b.appearance.mouthStyle : dom.appearance.mouthStyle
  const appearance: CreatureAppearance = {
    eyeStyle,
    mouthStyle,
    accessories: mid
      ? [...new Set([...dom.appearance.accessories, ...oth.appearance.accessories])].slice(0, 4)
      : dom.appearance.accessories,
    accent: lerpHex(a.appearance.accent, b.appearance.accent, w),
  }

  const catchphrase = mid ? (dom.catchphrase ?? oth.catchphrase) : dom.catchphrase

  const animation: PersonalityPreset['animation'] = {
    blinkIntervalMs: [
      lerp(pa.animation.blinkIntervalMs[0], pb.animation.blinkIntervalMs[0], w),
      lerp(pa.animation.blinkIntervalMs[1], pb.animation.blinkIntervalMs[1], w),
    ],
    breathRateHz: lerp(pa.animation.breathRateHz, pb.animation.breathRateHz, w),
    breathAmp: lerp(pa.animation.breathAmp, pb.animation.breathAmp, w),
    idleSway: lerp(pa.animation.idleSway, pb.animation.idleSway, w),
    squashResponse: lerp(pa.animation.squashResponse, pb.animation.squashResponse, w),
    gazeSpeed: lerp(pa.animation.gazeSpeed, pb.animation.gazeSpeed, w),
    eyeStyle,
    mouthStyle,
  }

  return {
    personalityCardId: card,
    sliders,
    voiceConfig,
    appearance,
    ...(catchphrase !== undefined ? { catchphrase } : {}),
    cursedVariant: dom.cursedVariant ?? false,
    writingStyle:
      mid && other ? `${base.writingStyle} Crossed with ${other.name}: ${other.writingStyle}` : base.writingStyle,
    animation,
    dominant: side,
  }
}
