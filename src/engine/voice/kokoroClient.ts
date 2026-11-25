/**
 * Main-thread side of the Kokoro worker. The Worker is created lazily on the first `ensureLoaded()`,
 * i.e. only after the user opted in to HD voice - nothing here runs (or downloads) otherwise.
 */
import type { FromWorker, KokoroDevice, ProgressInfo, ToWorker } from './kokoroProtocol'

export type ClientEvent =
  | { type: 'progress'; progress: number; status: string }
  | { type: 'ready'; device: KokoroDevice; fellBack: boolean }
  | { type: 'error'; message: string }
  | { type: 'generating'; done: number; total: number }

export interface KokoroGenerated {
  sampleRate: number
  chunks: Float32Array[]
}

export interface KokoroClientLike {
  ensureLoaded(device: KokoroDevice): Promise<{ device: KokoroDevice; fellBack: boolean }>
  generate(texts: string[], voice: string, speed: number): Promise<KokoroGenerated>
  subscribe(listener: (e: ClientEvent) => void): () => void
  terminate(): void
}

/** Fold per-file download events into one 0..1 value. */
export class ProgressAggregator {
  private files = new Map<string, { loaded: number; total: number }>()
  update(info: ProgressInfo): number {
    if (info.file && typeof info.total === 'number' && info.total > 0) {
      const loaded = info.status === 'done' ? info.total : Math.min(info.total, info.loaded ?? 0)
      this.files.set(info.file, { loaded, total: info.total })
    }
    return this.value
  }
  get value(): number {
    let loaded = 0
    let total = 0
    for (const f of this.files.values()) {
      loaded += f.loaded
      total += f.total
    }
    return total > 0 ? Math.min(1, loaded / total) : 0
  }
  reset() {
    this.files.clear()
  }
}

export const kokoroSupported = (): boolean =>
  typeof Worker !== 'undefined' && typeof WebAssembly !== 'undefined' && (typeof AudioContext !== 'undefined' || 'webkitAudioContext' in globalThis)

export const webGpuPresent = (): boolean => typeof navigator !== 'undefined' && 'gpu' in navigator

export class KokoroClient implements KokoroClientLike {
  private worker: Worker | null = null
  private loadPromise: Promise<{ device: KokoroDevice; fellBack: boolean }> | null = null
  private loadSettle: { resolve: (v: { device: KokoroDevice; fellBack: boolean }) => void; reject: (e: Error) => void } | null = null
  private nextId = 1
  private pending = new Map<number, { resolve: (v: KokoroGenerated) => void; reject: (e: Error) => void }>()
  private listeners = new Set<(e: ClientEvent) => void>()
  private agg = new ProgressAggregator()

  subscribe(listener: (e: ClientEvent) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
  private emit(e: ClientEvent) {
    for (const l of [...this.listeners]) l(e)
  }

  private spawn(): Worker {
    if (this.worker) return this.worker
    const w = new Worker(new URL('../../workers/kokoro.worker.ts', import.meta.url), { type: 'module', name: 'kokoro-tts' })
    w.onmessage = (ev: MessageEvent<FromWorker>) => this.onMessage(ev.data)
    w.onerror = (ev) => this.failAll(new Error(ev.message || 'Kokoro worker crashed'))
    this.worker = w
    return w
  }

  private onMessage(msg: FromWorker) {
    switch (msg.type) {
      case 'progress':
        this.emit({ type: 'progress', progress: this.agg.update(msg.info), status: msg.info.status })
        break
      case 'ready':
        this.loadSettle?.resolve({ device: msg.device, fellBack: msg.fellBack })
        this.loadSettle = null
        this.emit({ type: 'ready', device: msg.device, fellBack: msg.fellBack })
        break
      case 'generating':
        this.emit({ type: 'generating', done: msg.done, total: msg.total })
        break
      case 'audio': {
        const p = this.pending.get(msg.id)
        this.pending.delete(msg.id)
        p?.resolve({ sampleRate: msg.sampleRate, chunks: msg.chunks })
        break
      }
      case 'error': {
        const err = new Error(msg.message)
        if (msg.phase === 'load') {
          this.loadSettle?.reject(err)
          this.loadSettle = null
          this.loadPromise = null
          this.emit({ type: 'error', message: msg.message })
        } else if (msg.id !== undefined) {
          const p = this.pending.get(msg.id)
          this.pending.delete(msg.id)
          p?.reject(err)
        }
        break
      }
    }
  }

  private failAll(err: Error) {
    this.loadSettle?.reject(err)
    this.loadSettle = null
    this.loadPromise = null
    for (const p of this.pending.values()) p.reject(err)
    this.pending.clear()
    this.emit({ type: 'error', message: err.message })
    this.worker?.terminate()
    this.worker = null
  }

  ensureLoaded(device: KokoroDevice): Promise<{ device: KokoroDevice; fellBack: boolean }> {
    if (this.loadPromise) return this.loadPromise
    this.agg.reset()
    this.loadPromise = new Promise((resolve, reject) => {
      this.loadSettle = { resolve, reject }
      const msg: ToWorker = { type: 'load', device }
      this.spawn().postMessage(msg)
    })
    this.loadPromise.catch(() => undefined)
    return this.loadPromise
  }

  generate(texts: string[], voice: string, speed: number): Promise<KokoroGenerated> {
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      const msg: ToWorker = { type: 'generate', id, texts, voice, speed }
      this.spawn().postMessage(msg)
    })
  }

  terminate() {
    this.failAll(new Error('Kokoro worker terminated'))
  }
}

let singleton: KokoroClient | null = null
/** The app-wide client. Constructing it is free; the Worker only starts on first use. */
export const getKokoroClient = (): KokoroClient => (singleton ??= new KokoroClient())
