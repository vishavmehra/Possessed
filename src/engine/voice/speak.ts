/**
 * createSpeech - the one entry point screens use. Picks an engine with the fallback chain
 * kokoro -> webspeech -> silent and returns a playable, honest `VoiceHandle`.
 *
 *   const h = await createSpeech('Hello, mortal.', voiceConfig, { muted, midnight })
 *   h.play()                       // audio (or paced silence when muted)
 *   // per frame: const { viseme, mouthOpen, wordIndex } = h.sampleNow()
 *   h.syncQuality / h.engineId / h.note   // show these - never call 'estimated' lip-sync
 *
 * Rules: muted => SilentEngine (no audio is ever generated, mouth + captions still move);
 * Kokoro is used only after the user opted in to HD voice (hdVoice.ts) and only for English.
 */
import type { Language, VoiceConfig } from '@shared/schemas'
import type { SpeechHandle } from '../contracts'
import { VoiceUnavailableError, type EngineId, type VoiceHandle } from './handle'
import { KokoroEngine } from './kokoro'
import { kokoroSupported } from './kokoroClient'
import { useHdVoice } from './hdVoice'
import type { PrepareOptions } from './midnight'
import { SilentEngine } from './silent'
import { WebSpeechEngine } from './webspeech'

/** Structural engine as createSpeech uses it: `VoiceEngine` plus the optional third `opts` argument all our engines accept. */
export interface SpeakEngine {
  readonly id: EngineId
  isAvailable(): Promise<boolean>
  prepare(text: string, config: VoiceConfig, opts?: SpeakOptions): Promise<SpeechHandle>
}

export interface SpeakOptions extends PrepareOptions {
  /** 'female' | 'male' | 'any' - from PersonalityPreset.voice.webSpeech.preferGender */
  preferGender?: string
  /** Kokoro voice id - from PersonalityPreset.voice.kokoroVoice */
  kokoroVoice?: string
  /** explicit Web Speech voiceURI picked in a voice picker */
  voiceURI?: string
  /** allow the HD voice upgrade when the user has opted in (default true) */
  allowHd?: boolean
  /** engine instances, for tests */
  engines?: Partial<Record<EngineId, SpeakEngine>>
}

export interface EnginePlanInput {
  requested: EngineId
  language: Language
  muted: boolean
  allowHd?: boolean
  hdOptedIn: boolean
  hdSupported: boolean
  webspeechSupported: boolean
}

/** Pure engine-order planner (unit-tested). Silent is always the last resort. */
export const planEngines = (i: EnginePlanInput): EngineId[] => {
  if (i.muted || i.requested === 'silent') return ['silent']
  const order: EngineId[] = []
  const kokoroOk = i.allowHd !== false && i.hdOptedIn && i.hdSupported && i.language === 'en'
  if (kokoroOk) order.push('kokoro')
  if (i.webspeechSupported) order.push('webspeech')
  order.push('silent')
  return order
}

const webspeechSupported = () => typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined'

let defaults: Record<EngineId, SpeakEngine> | null = null
const defaultEngines = (): Record<EngineId, SpeakEngine> =>
  (defaults ??= { kokoro: new KokoroEngine(), webspeech: new WebSpeechEngine(), silent: new SilentEngine() })

const active = new Set<VoiceHandle>()

/** Stops every utterance created through createSpeech (e.g. on route change). */
export const stopAllSpeech = (): void => {
  for (const h of [...active]) h.stop()
  active.clear()
}

export const createSpeech = async (text: string, config: VoiceConfig, opts: SpeakOptions = {}): Promise<VoiceHandle> => {
  const engines = { ...defaultEngines(), ...opts.engines }
  const hd = useHdVoice.getState()
  const order = planEngines({
    requested: config.engine,
    language: config.language,
    muted: opts.muted === true,
    allowHd: opts.allowHd,
    hdOptedIn: hd.optedIn,
    hdSupported: opts.engines?.kokoro ? true : kokoroSupported(),
    webspeechSupported: opts.engines?.webspeech ? true : webspeechSupported(),
  })

  const notes: string[] = []
  const prepareOpts = { ...opts, engines: undefined }
  if (opts.muted !== true && config.engine === 'kokoro' && !order.includes('kokoro')) {
    notes.push(config.language !== 'en' ? 'kokoro: English only' : 'kokoro: HD voice is off (not downloaded)')
  }
  for (const id of order) {
    const engine = engines[id]
    try {
      if (!(await engine.isAvailable())) {
        notes.push(`${id}: unavailable`)
        continue
      }
      const handle = (await engine.prepare(text, config, prepareOpts)) as VoiceHandle
      if (notes.length > 0) handle.note = notes.join('; ')
      active.add(handle)
      handle.onStateChange((s) => {
        if (s === 'ended' || s === 'stopped' || s === 'error') active.delete(handle)
      })
      return handle
    } catch (err) {
      notes.push(`${id}: ${err instanceof Error ? err.message : String(err)}`)
    }
  }
  throw new VoiceUnavailableError(`no voice engine could prepare this speech (${notes.join('; ')})`, 'silent')
}
