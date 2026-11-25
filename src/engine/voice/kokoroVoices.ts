/**
 * Kokoro voice ids accepted by kokoro-js 1.2.1 (its `VOICES` table). Duplicated here ON PURPOSE so that
 * importing voice metadata never pulls kokoro-js / transformers.js into the main bundle.
 * kokoro-js 1.2.1 only phonemises English (`a` = American, `b` = British): Hindi voices exist in the model
 * repo but are rejected by the library, so Kokoro is offered for `en` only.
 */
export interface KokoroVoiceInfo {
  id: string
  gender: 'female' | 'male'
  accent: 'US' | 'UK'
}

const f = (id: string): KokoroVoiceInfo => ({ id, gender: 'female', accent: id.startsWith('b') ? 'UK' : 'US' })
const m = (id: string): KokoroVoiceInfo => ({ id, gender: 'male', accent: id.startsWith('b') ? 'UK' : 'US' })

export const KOKORO_VOICES: readonly KokoroVoiceInfo[] = [
  f('af_heart'), f('af_alloy'), f('af_aoede'), f('af_bella'), f('af_jessica'), f('af_kore'), f('af_nicole'), f('af_nova'), f('af_river'), f('af_sarah'), f('af_sky'),
  m('am_adam'), m('am_echo'), m('am_eric'), m('am_fenrir'), m('am_liam'), m('am_michael'), m('am_onyx'), m('am_puck'), m('am_santa'),
  f('bf_emma'), f('bf_isabella'), f('bf_alice'), f('bf_lily'),
  m('bm_george'), m('bm_lewis'), m('bm_daniel'), m('bm_fable'),
]

const IDS: ReadonlySet<string> = new Set(KOKORO_VOICES.map((v) => v.id))
export const isKokoroVoice = (id: unknown): id is string => typeof id === 'string' && IDS.has(id)

export const defaultKokoroVoice = (gender: 'female' | 'male' | 'any' = 'any'): string => (gender === 'male' ? 'am_michael' : 'af_heart')
