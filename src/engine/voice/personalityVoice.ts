/**
 * Personality -> voice. Thin adapter over `@shared/personalities` (PersonalityPreset.voice, applySliders,
 * buildVoiceConfig, cursed.voiceShift) so screens call ONE function:
 *
 *   const { config, options } = voiceFor('dramatic-diva', 'en', { sliders, midnight })
 *   const speech = await createSpeech(text, config, { ...options, muted })
 */
import type { Language, PersonalityId, Sliders, VoiceConfig } from '@shared/schemas'
import { buildVoiceConfig, getPersonality } from '@shared/personalities'
import { createSpeech, type SpeakOptions } from './speak'
import type { VoiceHandle } from './handle'

export interface VoiceForOptions {
  /** current slider values; defaults to the preset's own */
  sliders?: Sliders
  /** engine recorded in the VoiceConfig (the runtime still falls back; default 'kokoro' as the preset intends) */
  engine?: VoiceConfig['engine']
  midnight?: boolean
}

export interface PersonalityVoice {
  config: VoiceConfig
  /** pass straight to createSpeech: preferGender, kokoroVoice, midnightShift, midnight */
  options: Pick<SpeakOptions, 'preferGender' | 'kokoroVoice' | 'midnight' | 'midnightShift'>
}

export const voiceFor = (id: PersonalityId, language: Language, opts: VoiceForOptions = {}): PersonalityVoice => {
  const p = getPersonality(id)
  const config = buildVoiceConfig(p, opts.sliders ?? p.sliders, language, opts.engine ?? 'kokoro')
  return {
    config,
    options: {
      preferGender: p.voice.webSpeech.preferGender,
      kokoroVoice: p.voice.kokoroVoice,
      midnight: opts.midnight === true,
      midnightShift: p.cursed.voiceShift,
    },
  }
}

/** One call: personality + text -> prepared speech. */
export const speakAs = async (
  id: PersonalityId,
  text: string,
  o: VoiceForOptions & { language: Language; muted?: boolean },
): Promise<VoiceHandle> => {
  const { config, options } = voiceFor(id, o.language, o)
  return createSpeech(text, config, { ...options, muted: o.muted })
}
