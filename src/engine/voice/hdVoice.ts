/**
 * "HD voice" (Kokoro-82M) opt-in state. Nothing downloads until `enable()` is called from an explicit user
 * action, and the UI copy next to that action MUST show `hdVoiceDownloadCopy(mode)` (CLAUDE.md §3.2: the
 * model download is explicit). Consent persists in localStorage; the model itself is cached by the browser.
 */
import { create } from 'zustand'
import { getKokoroClient, kokoroSupported, webGpuPresent, type ClientEvent, type KokoroClientLike } from './kokoroClient'
import { KOKORO_PLANS, formatMB, type KokoroDevice } from './kokoroProtocol'

export type HdStatus = 'off' | 'idle' | 'downloading' | 'loading' | 'ready' | 'error' | 'unsupported'

const LS_KEY = 'possessed.hdvoice.v1'

interface Persisted {
  optedIn: boolean
  mode: KokoroDevice
}
const readPersisted = (): Persisted => {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(LS_KEY) : null
    if (raw) {
      const p = JSON.parse(raw) as Partial<Persisted>
      return { optedIn: p.optedIn === true, mode: p.mode === 'webgpu' ? 'webgpu' : 'wasm' }
    }
  } catch {
    /* ignore */
  }
  return { optedIn: false, mode: 'wasm' }
}
const writePersisted = (p: Persisted) => {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(p))
  } catch {
    /* ignore */
  }
}

export const hdVoiceDownloadCopy = (mode: KokoroDevice): string =>
  `Downloads the Kokoro-82M voice model once (about ${formatMB(KOKORO_PLANS[mode].bytes)}, ${KOKORO_PLANS[mode].label}) ` +
  `and keeps it in your browser. Speech is then generated on this device; nothing you type is sent anywhere. English only (Hindi and Hinglish use the browser voice).`

interface HdVoiceState {
  optedIn: boolean
  mode: KokoroDevice
  status: HdStatus
  /** 0..1 across all model files while downloading */
  progress: number
  /** device actually in use once ready (may differ from `mode` after a fallback) */
  device: KokoroDevice | null
  fellBack: boolean
  error: string | null
  setMode: (m: KokoroDevice) => void
  /** Explicit user consent + download. Safe to call again after an error. */
  enable: (mode?: KokoroDevice) => Promise<void>
  /** Forget consent. (The cached model stays in the browser Cache API; clear site data to remove it.) */
  disable: () => void
  /** @internal */
  _attach: (client: KokoroClientLike) => void
}

const initial = readPersisted()
let attached: (() => void) | null = null

export const useHdVoice = create<HdVoiceState>()((set, get) => ({
  optedIn: initial.optedIn,
  mode: initial.mode,
  status: !kokoroSupported() ? 'unsupported' : initial.optedIn ? 'idle' : 'off',
  progress: 0,
  device: null,
  fellBack: false,
  error: null,
  setMode: (mode) => {
    set({ mode })
    writePersisted({ optedIn: get().optedIn, mode })
  },
  _attach: (client) => {
    attached?.()
    attached = client.subscribe((e: ClientEvent) => {
      if (e.type === 'progress') set({ status: e.progress >= 1 ? 'loading' : 'downloading', progress: e.progress })
      else if (e.type === 'ready') set({ status: 'ready', progress: 1, device: e.device, fellBack: e.fellBack, error: null })
      else if (e.type === 'error') set({ status: 'error', error: e.message })
    })
  },
  enable: async (mode) => {
    if (!kokoroSupported()) {
      set({ status: 'unsupported', error: 'This browser has no Web Worker / WebAssembly / Web Audio support.' })
      return
    }
    const m: KokoroDevice = (mode ?? get().mode) === 'webgpu' && webGpuPresent() ? 'webgpu' : 'wasm'
    set({ optedIn: true, mode: m, status: 'downloading', progress: 0, error: null })
    writePersisted({ optedIn: true, mode: m })
    const client = getKokoroClient()
    get()._attach(client)
    try {
      const r = await client.ensureLoaded(m)
      set({ status: 'ready', progress: 1, device: r.device, fellBack: r.fellBack, error: null })
    } catch (err) {
      set({ status: 'error', error: err instanceof Error ? err.message : String(err) })
    }
  },
  disable: () => {
    writePersisted({ optedIn: false, mode: get().mode })
    set({ optedIn: false, status: kokoroSupported() ? 'off' : 'unsupported', progress: 0, error: null })
  },
}))
