/**
 * Web Speech voice selection by language + gender preference. Pure and testable.
 * `SpeechSynthesisVoice` exposes NO gender, so gender is a NAME HEURISTIC over the voices commonly shipped
 * with Windows / macOS / Android / Chrome / Edge. Unknown names score neutral rather than guessing.
 */
import type { Language } from '@shared/schemas'

export interface VoiceLike {
  name: string
  lang: string
  voiceURI: string
  localService: boolean
  default?: boolean
}

export type GenderPref = 'female' | 'male' | 'any'
export type Gender = 'female' | 'male' | 'unknown'

/** Accepts whatever shape the personality presets use ('female' | 'male' | 'neutral' | 'f' | 'm' | ...). */
export const normaliseGender = (g: unknown): GenderPref => {
  if (typeof g !== 'string') return 'any'
  const s = g.trim().toLowerCase()
  if (s.startsWith('f') || s === 'woman' || s === 'girl') return 'female'
  if (s.startsWith('m') || s === 'man' || s === 'boy') return 'male'
  return 'any'
}

const FEMALE =
  /\b(female|woman|zira|hazel|susan|samantha|victoria|karen|moira|tessa|fiona|veena|heera|kalpana|swara|neerja|aria|jenny|emma|sonia|libby|natasha|clara|catherine|linda|hemlata|amy|joanna|kendra|kimberly|salli|ivy|raveena|aditi|priya|lekha|sara|paulina|siri)\b/i
const MALE =
  /\b(male|man|david|mark|george|daniel|alex|fred|rishi|ravi|hemant|madhur|prabhat|guy|ryan|james|richard|oliver|thomas|brian|joey|matthew|justin|kevin|arthur|gordon|aaron|ethan|nathan)\b/i

export const guessGender = (name: string): Gender => {
  // 'female' contains 'male': test FEMALE first
  if (FEMALE.test(name)) return 'female'
  if (MALE.test(name)) return 'male'
  return 'unknown'
}

const norm = (lang: string) => lang.toLowerCase().replace(/_/g, '-')

/** Ordered BCP-47 preferences per app language. Hinglish is romanised: an Indian-English voice reads it best. */
export const langPreferences = (language: Language): { exact: string[]; family: string[] } => {
  switch (language) {
    case 'hi':
      return { exact: ['hi-in'], family: ['hi'] }
    case 'hinglish':
      return { exact: ['en-in', 'hi-in', 'en-gb', 'en-us'], family: ['en', 'hi'] }
    default:
      return { exact: ['en-us', 'en-gb', 'en-in', 'en-au'], family: ['en'] }
  }
}

export interface PickOptions {
  language: Language
  preferGender?: GenderPref
  /** a voiceURI the user picked explicitly; wins when present and usable */
  preferredVoiceURI?: string
}

export const scoreVoice = (v: VoiceLike, o: PickOptions): number => {
  const lang = norm(v.lang)
  const { exact, family } = langPreferences(o.language)
  let score: number
  const exactIdx = exact.indexOf(lang)
  if (exactIdx >= 0) score = 100 - exactIdx * 8
  else {
    const famIdx = family.findIndex((f) => lang === f || lang.startsWith(f + '-'))
    if (famIdx < 0) return -Infinity
    score = 40 - famIdx * 10
  }
  const want = o.preferGender ?? 'any'
  if (want !== 'any') {
    const g = guessGender(v.name)
    if (g === want) score += 12
    else if (g !== 'unknown') score -= 8
  }
  // local voices fire word-boundary events (live re-timing); network voices usually do not
  if (v.localService) score += 4
  if (/natural|neural|online/i.test(v.name)) score += 2
  if (v.default) score += 1
  return score
}

/** Best usable voice or null when nothing matches the language (caller falls back to Silent honestly). */
export const pickVoice = <T extends VoiceLike>(voices: readonly T[], o: PickOptions): T | null => {
  if (o.preferredVoiceURI) {
    const hit = voices.find((v) => v.voiceURI === o.preferredVoiceURI)
    if (hit && Number.isFinite(scoreVoice(hit, o))) return hit
  }
  let best: T | null = null
  let bestScore = -Infinity
  for (const v of voices) {
    const s = scoreVoice(v, o)
    if (s > bestScore || (s === bestScore && best && v.voiceURI < best.voiceURI)) {
      best = v
      bestScore = s
    }
  }
  return Number.isFinite(bestScore) ? best : null
}

/** `getVoices()` is empty until `voiceschanged` fires on Chrome. Resolve with whatever exists after `timeoutMs`. */
export const getVoicesAsync = <T extends VoiceLike>(
  synth: { getVoices(): T[]; addEventListener?: (t: 'voiceschanged', cb: () => void) => void; removeEventListener?: (t: 'voiceschanged', cb: () => void) => void },
  timeoutMs = 1500,
): Promise<T[]> => {
  const now = synth.getVoices()
  if (now.length > 0 || !synth.addEventListener) return Promise.resolve(now)
  return new Promise((resolve) => {
    let done = false
    const finish = () => {
      if (done) return
      done = true
      clearTimeout(timer)
      synth.removeEventListener?.('voiceschanged', finish)
      resolve(synth.getVoices())
    }
    const timer = setTimeout(finish, timeoutMs)
    synth.addEventListener?.('voiceschanged', finish)
  })
}
