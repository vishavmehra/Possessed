/**
 * Speech INPUT via the browser's Web Speech Recognition (docs/07 §12). en-IN / hi-IN.
 *
 * Privacy / honesty (show this in UI copy): in Chrome and Edge, recognition streams the microphone audio to the
 * browser vendor's cloud service; Safari/Firefox support differs (Firefox has none). Nothing is recorded by us.
 * Hard rules enforced here:
 *  - never listens until `start()` is called from a user gesture; one-shot (`continuous = false`)
 *  - stops on `stop()`, `dispose()`, and when the page is hidden (no background listening)
 *  - every outcome is an explicit `ListenState`; a text-input fallback must always remain on screen
 */
import type { Language } from '@shared/schemas'

export type MicPermission = 'prompt' | 'granted' | 'denied' | 'unsupported'

export type ListenState =
  | 'idle'
  | 'requesting' // start() called, waiting for the browser's permission prompt / audio to open
  | 'listening'
  | 'processing' // audio ended, waiting for the final transcript
  | 'denied' // permission refused (user or policy)
  | 'unsupported'
  | 'no-mic' // no capture hardware
  | 'no-speech' // opened fine, nothing heard
  | 'network' // cloud recogniser unreachable
  | 'error'

/** App language -> recognition locale. Hinglish speech is romanised, so the Indian-English recogniser fits it best. */
export const recognitionLang = (language: Language): string => (language === 'hi' ? 'hi-IN' : 'en-IN')

/** SpeechRecognition `error` codes -> our states. Pure (tested). */
export const mapRecognitionError = (code: string): ListenState => {
  switch (code) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'denied'
    case 'audio-capture':
      return 'no-mic'
    case 'no-speech':
      return 'no-speech'
    case 'network':
      return 'network'
    case 'aborted':
      return 'idle'
    default:
      return 'error'
  }
}

/* Minimal structural typings: lib.dom does not ship SpeechRecognition. */
interface RecAlternative {
  transcript: string
  confidence: number
}
interface RecResult {
  readonly isFinal: boolean
  readonly length: number
  [i: number]: RecAlternative
}
export interface RecognitionEvent {
  readonly resultIndex: number
  readonly results: { readonly length: number; [i: number]: RecResult }
}
export interface RecognitionLike {
  lang: string
  continuous: boolean
  interimResults: boolean
  maxAlternatives: number
  onstart: (() => void) | null
  onaudiostart: (() => void) | null
  onresult: ((e: RecognitionEvent) => void) | null
  onerror: ((e: { error: string }) => void) | null
  onend: (() => void) | null
  start(): void
  stop(): void
  abort(): void
}
type RecognitionCtor = new () => RecognitionLike

const getCtor = (): RecognitionCtor | null => {
  const g = globalThis as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor }
  return g.SpeechRecognition ?? g.webkitSpeechRecognition ?? null
}

export const isListenSupported = (): boolean => getCtor() !== null

/** Joins results into { final, interim } text. Pure (tested). */
export const collectTranscript = (results: RecognitionEvent['results']): { final: string; interim: string; confidence: number | null } => {
  let final = ''
  let interim = ''
  let confidence: number | null = null
  for (let i = 0; i < results.length; i++) {
    const r = results[i] as RecResult
    const alt = r[0]
    if (!alt) continue
    if (r.isFinal) {
      final += alt.transcript
      confidence = Math.max(confidence ?? 0, alt.confidence)
    } else interim += alt.transcript
  }
  return { final: final.trim(), interim: interim.trim(), confidence }
}

/**
 * Best-effort microphone permission state WITHOUT opening the mic.
 * `navigator.permissions` does not know 'microphone' everywhere (Safari/Firefox): then we honestly say 'prompt'.
 */
export const queryMicPermission = async (): Promise<MicPermission> => {
  if (!isListenSupported()) return 'unsupported'
  try {
    const res = await navigator.permissions?.query({ name: 'microphone' as PermissionName })
    if (res?.state === 'granted') return 'granted'
    if (res?.state === 'denied') return 'denied'
  } catch {
    /* unsupported descriptor */
  }
  return 'prompt'
}

export interface ListenerOptions {
  language: Language
  onState?: (s: ListenState) => void
  onInterim?: (text: string) => void
  /** fired once with the final transcript; the UI should show it for confirmation before sending (docs/07 §12.2) */
  onFinal?: (text: string, confidence: number | null) => void
  /** test hook */
  ctor?: RecognitionCtor | null
}

export interface Listener {
  readonly state: ListenState
  /** Must be called from a user gesture (click/tap/keypress). */
  start(): void
  /** Stop capturing; a final transcript may still arrive. */
  stop(): void
  /** Stop immediately and discard. Also called when the page is hidden. */
  abort(): void
  /** Release everything. After this the listener is inert. */
  dispose(): void
}

export const createListener = (opts: ListenerOptions): Listener => {
  const Ctor = opts.ctor === undefined ? getCtor() : opts.ctor
  let state: ListenState = Ctor ? 'idle' : 'unsupported'
  let rec: RecognitionLike | null = null
  let delivered = false
  let disposed = false

  const set = (s: ListenState) => {
    if (state === s) return
    state = s
    opts.onState?.(s)
  }
  if (!Ctor) queueMicrotask(() => opts.onState?.('unsupported'))

  const onVisibility = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') api.abort()
  }
  const cleanup = () => {
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility)
    if (rec) {
      rec.onstart = rec.onaudiostart = rec.onresult = rec.onerror = rec.onend = null
      rec = null
    }
  }

  const api: Listener = {
    get state() {
      return state
    },
    start() {
      if (disposed || !Ctor) return
      if (rec) return // already running
      delivered = false
      const r = new Ctor()
      rec = r
      r.lang = recognitionLang(opts.language)
      r.continuous = false
      r.interimResults = true
      r.maxAlternatives = 1
      r.onstart = () => set('requesting')
      r.onaudiostart = () => set('listening')
      r.onresult = (e) => {
        const t = collectTranscript(e.results)
        if (t.interim) opts.onInterim?.(t.interim)
        if (t.final && !delivered) {
          delivered = true
          set('processing')
          opts.onFinal?.(t.final, t.confidence)
        }
      }
      r.onerror = (e) => {
        const next = mapRecognitionError(e.error)
        set(next)
      }
      r.onend = () => {
        const wasTerminal = state !== 'listening' && state !== 'requesting' && state !== 'processing'
        cleanup()
        if (!wasTerminal) set('idle')
      }
      if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility)
      set('requesting')
      try {
        r.start()
      } catch {
        cleanup()
        set('error')
      }
    },
    stop() {
      try {
        rec?.stop()
      } catch {
        /* already stopped */
      }
    },
    abort() {
      try {
        rec?.abort()
      } catch {
        /* already stopped */
      }
      cleanup()
      if (state === 'listening' || state === 'requesting' || state === 'processing') set('idle')
    },
    dispose() {
      api.abort()
      disposed = true
    },
  }
  return api
}
