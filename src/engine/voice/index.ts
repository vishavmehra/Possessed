/** Public surface of the voice engine. Screens import from '@/engine/voice'. */
export * from './visemes'
export * from './handle'
export { createSpeech, planEngines, stopAllSpeech, type SpeakOptions, type EnginePlanInput } from './speak'
export { voiceFor, speakAs, type PersonalityVoice, type VoiceForOptions } from './personalityVoice'
export { SilentEngine } from './silent'
export { WebSpeechEngine } from './webspeech'
export { KokoroEngine, kokoroCacheKey, getSharedAudioContext, getSharedKokoroEngine } from './kokoro'
export {
  renderToBuffer,
  voiceRecordingAvailability,
  RECORDING_UNAVAILABLE_COPY,
  type RecordingAvailability,
  type RecordingUnavailableReason,
  type RenderedSpeech,
  type RenderedWord,
  type RenderToBufferOptions,
} from './renderToBuffer'
export { useHdVoice, hdVoiceDownloadCopy, type HdStatus } from './hdVoice'
export { KOKORO_PLANS, formatMB, type KokoroDevice } from './kokoroProtocol'
export { KOKORO_VOICES, isKokoroVoice } from './kokoroVoices'
export { createListener, queryMicPermission, isListenSupported, recognitionLang, type Listener, type ListenState, type MicPermission } from './listen'
export { MIDNIGHT, effectiveVoice, type MidnightShift, type PrepareOptions } from './midnight'
export { pickVoice, guessGender, type VoiceLike } from './voices'
export { getLanguageSupport, type LanguageSupport, type LanguageSupportOptions } from './support'
