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
import type { AudioEngine } from '../audio/engine'
import { audio } from '../audio/runtime'
import type { SpeechHandle } from '../contracts'
import { VoiceUnavailableError, type EngineId, type VoiceHandle } from './handle'
import { getSharedKokoroEngine } from './kokoro'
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
  /** audio engine whose ambience is ducked while the handle plays (default: the app-wide `audio`), for tests */
  audio?: Pick<AudioEngine, 'duck'>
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
  (defaults ??= { kokoro: getSharedKokoroEngine(), webspeech: new WebSpeechEngine(), silent: new SilentEngine() })

/** live handles -> release of their ambience duck (no-op when not ducked) */
const active = new Map<VoiceHandle, () => void>()

/** Stops every utterance created through createSpeech (e.g. on route change) and releases their ducks. */
export const stopAllSpeech = (): void => {
  for (const [h, release] of [...active]) {
    h.stop()
    release()
  }
  active.clear()
}

let duckSeq = 0
/** Safety net only: the engine auto-releases after this, so keep it well past any real utterance. */
const duckMaxMs = (h: VoiceHandle): number => Math.max(20_000, (Number.isFinite(h.estimatedDurationMs) ? h.estimatedDurationMs : 0) * 3)

/**
 * Ducks the ambience from the first 'playing' until ended / stopped / error / dispose. Each handle gets its own
 * duck key so overlapping speakers (Seance) and a screen's own `useDuck` never release each other. Pause keeps the duck;
 * resume does not duck twice. Returns the idempotent release.
 */
const attachDuck = (handle: VoiceHandle, engine: Pick<AudioEngine, 'duck'>): (() => void) => {
  const key = `voice:${++duckSeq}`
  let releaseDuck: (() => void) | null = null
  const release = () => {
    const r = releaseDuck
    releaseDuck = null
    r?.()
  }
  handle.onStateChange((s) => {
    if (s === 'playing' && !releaseDuck) {
      active.set(handle, release) // a replay after 'ended' is tracked again for stopAllSpeech
      try {
        releaseDuck = engine.duck(key, { maxMs: duckMaxMs(handle) })
      } catch {
        releaseDuck = null // sound is decoration; speech must still play
      }
    } else if (s === 'ended' || s === 'stopped' || s === 'error') {
      release()
      active.delete(handle)
    }
  })
  const dispose = handle.dispose.bind(handle)
  handle.dispose = () => {
    try {
      dispose()
    } finally {
      release()
      active.delete(handle)
    }
  }
  return release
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
  const prepareOpts = { ...opts, engines: undefined, audio: undefined }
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
      active.set(handle, attachDuck(handle, opts.audio ?? audio))
      return handle
    } catch (err) {
      notes.push(`${id}: ${err instanceof Error ? err.message : String(err)}`)
    }
  }
  throw new VoiceUnavailableError(`no voice engine could prepare this speech (${notes.join('; ')})`, 'silent')
}
