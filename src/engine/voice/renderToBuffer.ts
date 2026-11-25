/**
 * renderToBuffer: record one line through the Kokoro HD voice into an AudioBuffer (for the reel MP4).
 *
 *   const check = await voiceRecordingAvailability('en')
 *   if (check.ok) { const speech = await renderToBuffer(line, config, { ...voiceFor(id, 'en').options, signal }) }
 *
 * Web Speech plays through the operating system and cannot be captured, so it is never a fallback here: when Kokoro
 * cannot record, callers get `ok: false` with a UI-ready reason and must export captions + music only, saying so.
 * Kokoro is English only (kokoro-js 1.2.1); Hindi and Hinglish lines are never recorded.
 */
import type { Language, VoiceConfig } from '@shared/schemas'
import { getSharedKokoroEngine, type KokoroEngine, type RenderToBufferOptions } from './kokoro'
import type { RenderedSpeech } from './offlineRender'

export type { RenderedSpeech, RenderedWord } from './offlineRender'
export type { RenderToBufferOptions } from './kokoro'

export type RecordingUnavailableReason = 'language' | 'hd-off'

export type RecordingAvailability =
  | { ok: true }
  | { ok: false; reason: RecordingUnavailableReason; message: string }

/** UI-ready reasons (no em dashes; shown next to the export). */
export const RECORDING_UNAVAILABLE_COPY: Readonly<Record<RecordingUnavailableReason, string>> = {
  language: 'the HD voice speaks English only, so Hindi and Hinglish lines are not recorded',
  'hd-off': 'the HD voice is not enabled on this device, and the browser voice cannot be recorded',
}

type Recorder = Pick<KokoroEngine, 'isAvailable' | 'supportsLanguage' | 'renderToBuffer'>

/** Never triggers a download: only reports whether recording would work right now. */
export const voiceRecordingAvailability = async (language: Language, engine: Recorder = getSharedKokoroEngine()): Promise<RecordingAvailability> => {
  if (!engine.supportsLanguage(language)) return { ok: false, reason: 'language', message: RECORDING_UNAVAILABLE_COPY.language }
  if (!(await engine.isAvailable())) return { ok: false, reason: 'hd-off', message: RECORDING_UNAVAILABLE_COPY['hd-off'] }
  return { ok: true }
}

export const renderToBuffer = (
  text: string,
  voiceConfig: VoiceConfig,
  opts: RenderToBufferOptions & { engine?: Recorder } = {},
): Promise<RenderedSpeech> => {
  const { engine, ...rest } = opts
  return (engine ?? getSharedKokoroEngine()).renderToBuffer(text, voiceConfig, rest)
}
