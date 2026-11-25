/**
 * getLanguageSupport - "can this device actually SPEAK this language?", answered before the user presses play,
 * so a screen can show an honest unavailable state instead of a silent failure (CLAUDE.md §3.2, §23).
 *
 *   const s = await getLanguageSupport('hi')
 *   if (!s.audible) show(s.reason)        // e.g. "No Hindi (hi-IN) voice is installed on this device..."
 *
 * Hindi and Hinglish are Web Speech only (kokoro-js 1.2.1 is English-only); Kokoro counts for English once the
 * user has opted in to HD voice. Never starts a download and never speaks.
 */
import type { Language } from '@shared/schemas'
import { useHdVoice } from './hdVoice'
import { kokoroSupported } from './kokoroClient'
import { pickVoice, normaliseGender, type GenderPref, type VoiceLike } from './voices'
import { WebSpeechEngine } from './webspeech'

export interface LanguageSupport {
  language: Language
  /** true when a real audible voice exists for this language on this device */
  audible: boolean
  engine: 'kokoro' | 'webspeech' | 'none'
  voiceLabel: string | null
  /** set when `!audible` (captions-only) or when the match is imperfect: show it to the user */
  reason: string | null
}

export interface LanguageSupportOptions {
  preferGender?: GenderPref | string
  /** injectable for tests */
  webSpeech?: Pick<WebSpeechEngine, 'isAvailable' | 'listVoices'>
  hdOptedIn?: boolean
  hdSupported?: boolean
}

const LANG_NAME: Record<Language, string> = { en: 'English', hi: 'Hindi (hi-IN)', hinglish: 'English or Hindi' }

export const getLanguageSupport = async (language: Language, opts: LanguageSupportOptions = {}): Promise<LanguageSupport> => {
  const hdOptedIn = opts.hdOptedIn ?? useHdVoice.getState().optedIn
  const hdSupported = opts.hdSupported ?? kokoroSupported()
  if (language === 'en' && hdOptedIn && hdSupported) {
    return { language, audible: true, engine: 'kokoro', voiceLabel: 'Kokoro HD voice', reason: null }
  }
  const ws = opts.webSpeech ?? new WebSpeechEngine()
  if (!(await ws.isAvailable())) {
    return { language, audible: false, engine: 'none', voiceLabel: null, reason: 'This browser has no speech synthesis, so speech is shown as captions only.' }
  }
  const voices: VoiceLike[] = await ws.listVoices()
  const voice = pickVoice(voices, { language, preferGender: normaliseGender(opts.preferGender) })
  if (!voice) {
    return {
      language,
      audible: false,
      engine: 'none',
      voiceLabel: null,
      reason: `No ${LANG_NAME[language]} voice is installed on this device, so speech is shown as captions only. Install one in your system speech settings.`,
    }
  }
  const indian = /^(en|hi)-in$/i.test(voice.lang.replace('_', '-'))
  const reason = language === 'hinglish' && !indian ? `No Indian-English voice is installed: Hinglish is read by ${voice.name} (${voice.lang}) and will sound accented.` : null
  return { language, audible: true, engine: 'webspeech', voiceLabel: `${voice.name} (${voice.lang})`, reason }
}
