/**
 * Possession Studio: pure creature-draft + conversation logic (no DOM, no stores). Tested in logic.test.ts.
 * Plan: docs/_screens/possess.md §4. Every function returns a NEW Creature that still validates as `Creature`.
 */
import { PERSONALITY_LIST, applyCursedAppearance, applySliders, buildVoiceConfig, getPersonality } from '@shared/personalities'
import type { BrandProfile, Creature, Emotion, Language, PersonalityId, Product, Sliders, SpeakRequest } from '@shared/schemas'
import type { SyncQuality, VoiceHandle, VoiceState } from '@/engine/voice'

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))
const round2 = (n: number) => Math.round(n * 100) / 100

/* ───────────── catchphrase ───────────── */

const PRESET_LINES = new Set(
  PERSONALITY_LIST.flatMap((p) => [...Object.values(p.catchphrases).flat(), ...Object.values(p.cursed.catchphrase)]).map((l) => l.trim()),
)
/** true when the catchphrase is empty or one of the authored preset lines (so it may follow personality/language). */
export const isPresetLine = (text: string | undefined): boolean => !text?.trim() || PRESET_LINES.has(text.trim())

export const presetLine = (id: PersonalityId, language: Language, cursed: boolean): string => {
  const p = getPersonality(id)
  return cursed ? p.cursed.catchphrase[language] : p.catchphrases[language][0]
}

/* ───────────── personality / sliders / voice ───────────── */

export interface ApplyOptions {
  cursed: boolean
  /** the product's own accent (identity.colors[0]); restored when the curse lifts */
  productAccent: string
}

/** Switch the creature's spirit: preset sliders, derived voice, preset (or Cursed) face, catchphrase if still a preset line. */
export function applyPersonality(c: Creature, id: PersonalityId, { cursed, productAccent }: ApplyOptions): Creature {
  const p = getPersonality(id)
  const language = c.voiceConfig.language
  const sliders: Sliders = { ...p.sliders }
  // leaving a curse: drop the accessories the old card's curse added, and get the product colour back
  const prev = getPersonality(c.personalityCardId)
  const accessories = c.cursedVariant ? c.appearance.accessories.filter((a) => !prev.cursed.appearance.addAccessories.includes(a)) : c.appearance.accessories
  const plain = {
    accessories,
    accent: c.cursedVariant ? productAccent : c.appearance.accent,
    eyeStyle: p.animation.eyeStyle,
    mouthStyle: p.animation.mouthStyle,
  }
  return {
    ...c,
    personalityCardId: id,
    cursedVariant: cursed,
    sliders,
    voiceConfig: buildVoiceConfig(p, sliders, language),
    appearance: cursed ? applyCursedAppearance(p, plain) : plain,
    catchphrase: isPresetLine(c.catchphrase) ? presetLine(id, language, cursed) : c.catchphrase,
  }
}

/** "Restore preset": sliders, speed/pitch, eyes/mouth back to the card (lossless; accessories + custom catchphrase kept). */
export const restorePreset = (c: Creature, productAccent: string): Creature =>
  applyPersonality(c, c.personalityCardId, { cursed: c.cursedVariant, productAccent })

/** New slider values; the user's speed/pitch trim is kept as a ratio over the slider-derived voice. */
export function retune(c: Creature, next: Sliders): Creature {
  const p = getPersonality(c.personalityCardId)
  const sliders: Sliders = {
    drama: clamp(Math.round(next.drama), 0, 100),
    sass: clamp(Math.round(next.sass), 0, 100),
    energy: clamp(Math.round(next.energy), 0, 100),
    spookiness: clamp(Math.round(next.spookiness), 0, 100),
  }
  const before = applySliders(p, c.sliders)
  const after = applySliders(p, sliders)
  return {
    ...c,
    sliders,
    voiceConfig: {
      ...c.voiceConfig,
      rate: round2(clamp((c.voiceConfig.rate / before.rate) * after.rate, 0.5, 2)),
      pitch: round2(clamp((c.voiceConfig.pitch / before.pitch) * after.pitch, 0.5, 2)),
    },
  }
}

export function changeLanguage(c: Creature, language: Language): Creature {
  const p = getPersonality(c.personalityCardId)
  const vc = buildVoiceConfig(p, c.sliders, language)
  return {
    ...c,
    voiceConfig: { ...vc, rate: c.voiceConfig.rate, pitch: c.voiceConfig.pitch },
    catchphrase: isPresetLine(c.catchphrase) ? presetLine(c.personalityCardId, language, c.cursedVariant) : c.catchphrase,
  }
}

export const setVoiceTrim = (c: Creature, key: 'rate' | 'pitch', v: number): Creature => ({
  ...c,
  voiceConfig: { ...c.voiceConfig, [key]: round2(clamp(v, 0.5, 2)) },
})

export const MAX_ACCESSORIES = 4
export function toggleAccessory(c: Creature, id: string): Creature {
  const has = c.appearance.accessories.includes(id)
  if (!has && c.appearance.accessories.length >= MAX_ACCESSORIES) return c
  const accessories = has ? c.appearance.accessories.filter((a) => a !== id) : [...c.appearance.accessories, id]
  return { ...c, appearance: { ...c.appearance, accessories } }
}

/* ───────────── conversation ───────────── */

export interface Turn {
  id: number
  role: 'user' | 'creature' | 'notice'
  text: string
  language: Language
  mode?: 'live' | 'cache' | 'offline'
  fallbackReason?: string
  guardrail?: boolean
  /** a Possession Meter interruption, not a reply */
  interrupt?: boolean
}

export const MAX_HISTORY = 12
export const MAX_MESSAGE = 500

/** Last 12 real exchanges (notices dropped), each text capped to the schema's 600 chars. */
export const capHistory = (turns: Turn[]): SpeakRequest['history'] =>
  turns
    .filter((t): t is Turn & { role: 'user' | 'creature' } => t.role !== 'notice')
    .slice(-MAX_HISTORY)
    .map((t) => ({ role: t.role, text: t.text.slice(0, 600) }))

export function buildSpeakRequest(c: Creature, product: Product, history: Turn[], message: string, brand?: BrandProfile): SpeakRequest {
  const id = product.identity
  return {
    creature: {
      name: c.name,
      personality: c.personalityCardId,
      sliders: c.sliders,
      language: c.voiceConfig.language,
      ...(c.catchphrase?.trim() ? { catchphrase: c.catchphrase.trim() } : {}),
    },
    identity: {
      category: id.category,
      productName: id.productName ?? product.name.slice(0, 80),
      ...(id.brandGuess ? { brandGuess: id.brandGuess } : {}),
      likelyUse: id.likelyUse,
      productFacts: (product.facts.length ? product.facts : id.productFacts).slice(0, 30),
    },
    history: capHistory(history),
    message: message.trim().slice(0, MAX_MESSAGE),
    ...(brand ? { brand } : {}),
  }
}

/**
 * The log row that is currently the big live caption (so the same line is not shown twice). Only the LAST turn,
 * only a creature turn, only while that exact text is being voiced. Once speech ends it shows in the log as usual.
 */
export function liveCaptionTurnId(turns: readonly Turn[], liveText: string | undefined, state: VoiceState): number | null {
  if (!liveText || !(state === 'generating' || state === 'playing' || state === 'paused')) return null
  const last = turns[turns.length - 1]
  return last && last.role === 'creature' && last.text === liveText ? last.id : null
}

/* ───────────── emotes + copy ───────────── */

export interface Emote {
  id: string
  label: string
  /** real rig state; `sleeping` uses the stage's sleeping prop instead of an emotion */
  emotion: Emotion | 'sleeping'
}
export const EMOTES: Emote[] = [
  { id: 'happy', label: 'Happy', emotion: 'happy' },
  { id: 'angry', label: 'Angry', emotion: 'anger' },
  { id: 'surprised', label: 'Surprised', emotion: 'surprise' },
  { id: 'sleepy', label: 'Sleepy', emotion: 'sleeping' },
  { id: 'suspicious', label: 'Suspicious', emotion: 'smug' },
  { id: 'excited', label: 'Excited', emotion: 'laugh' },
]
export const EMOTE_MS = 1600

/** Never say "lip-sync" for estimated timing (VOICE.md honesty rule). */
export const syncCopy = (q: SyncQuality): string =>
  q === 'audio-aligned' ? 'Lip-sync: audio-aligned' : q === 'boundary-anchored' ? 'Lip-sync: word-anchored' : 'Mouth paced by the text, not by the audio'

/**
 * What Stop should do for the one live handle. `cancel` = bump the run token so a line still being prepared
 * (no handle yet, or a handle still generating) never starts; `stop` = the handle reports 'stopped' itself.
 */
export function stopAction(handleState: VoiceState | null): 'stop' | 'cancel' | 'none' {
  if (handleState === null || handleState === 'generating' || handleState === 'idle') return 'cancel'
  if (handleState === 'playing' || handleState === 'paused' || handleState === 'ready') return 'stop'
  return 'none'
}

/** In-world wording for the Spirit Router's fallback reason (the raw code stays in a tooltip, AC13). */
export function fallbackCopy(reason: string | undefined): string {
  if (!reason) return 'Spirit unavailable'
  if (reason === 'router_unreachable' || /^http/i.test(reason) || reason === 'network') return 'Router asleep'
  if (/timeout|timed_out/i.test(reason)) return 'Spirit took too long'
  if (reason === 'invalid_response' || /schema|parse|format/i.test(reason)) return 'Spirit refused the format'
  if (reason === 'no_provider') return 'No live spirit configured'
  if (reason === 'offline_only' || reason === 'manual') return 'Offline by choice'
  if (/rate|quota|429/i.test(reason)) return 'Spirit needs a rest'
  return 'Spirit unavailable'
}

/** Voice engine notes in plain words; unknown notes pass through unchanged so nothing is hidden. */
export function engineNoteCopy(note: string): string {
  return note
    .split('; ')
    .map((n) =>
      n === 'kokoro: HD voice is off (not downloaded)'
        ? 'HD voice sleeps until you download it.'
        : n === 'kokoro: English only'
          ? 'HD voice speaks English only. The browser voice is used.'
          : n.endsWith(': unavailable')
            ? `${n.slice(0, -': unavailable'.length) === 'webspeech' ? 'Browser voice' : n.slice(0, -': unavailable'.length)} is unavailable here.`
            : n,
    )
    .join(' ')
}

export const VOICE_STATE_COPY: Record<VoiceState, string> = {
  idle: 'Waiting to speak',
  generating: 'Finding its voice…',
  ready: 'Ready',
  playing: 'Speaking',
  paused: 'Paused',
  ended: 'Finished',
  stopped: 'Stopped',
  error: 'Lost its voice',
}

export const LANGUAGE_LABEL: Record<Language, string> = { en: 'English', hi: 'Hindi', hinglish: 'Hinglish' }

/** Which engine actually produced the line (VOICE.md: always show engineId next to the sync quality). */
export const ENGINE_LABEL: Record<VoiceHandle['engineId'], string> = {
  kokoro: 'HD voice (in browser)',
  webspeech: 'Browser voice',
  silent: 'Silent engine, captions only',
}
