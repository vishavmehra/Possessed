/// <reference lib="webworker" />
/**
 * Kokoro-82M text-to-speech in a Web Worker (kokoro-js -> transformers.js -> onnxruntime-web).
 * Only ever spawned after the user explicitly opts in to "HD voice" (src/engine/voice/kokoroClient.ts).
 *
 * Device ladder: WebGPU (fp16) when requested and the adapter exists, otherwise WASM (q8).
 * If WebGPU initialisation throws, we transparently fall back to WASM and say so in the `ready` message.
 * Model files are cached by transformers.js in the browser Cache API, so the download happens once.
 */
import { KokoroTTS, type GenerateOptions } from 'kokoro-js'
import { KOKORO_MODEL_ID, KOKORO_PLANS, type FromWorker, type KokoroDevice, type ToWorker } from '../engine/voice/kokoroProtocol'

const scope = self as unknown as DedicatedWorkerGlobalScope
const post = (msg: FromWorker, transfer: Transferable[] = []) => scope.postMessage(msg, transfer)

let tts: KokoroTTS | null = null
let loading: Promise<void> | null = null

const hasWebGpu = async (): Promise<boolean> => {
  try {
    const gpu = (navigator as unknown as { gpu?: { requestAdapter(): Promise<unknown> } }).gpu
    return !!gpu && !!(await gpu.requestAdapter())
  } catch {
    return false
  }
}

const progress = (info: { status: string; file?: string; loaded?: number; total?: number }) =>
  post({ type: 'progress', info: { status: info.status, file: info.file, loaded: info.loaded, total: info.total } })

const load = (wanted: KokoroDevice): Promise<void> => {
  if (tts) return Promise.resolve()
  if (loading) return loading
  loading = (async () => {
    let device: KokoroDevice = wanted === 'webgpu' && (await hasWebGpu()) ? 'webgpu' : 'wasm'
    let fellBack = device !== wanted
    try {
      tts = await KokoroTTS.from_pretrained(KOKORO_MODEL_ID, { dtype: KOKORO_PLANS[device].dtype, device, progress_callback: progress })
    } catch (err) {
      if (device !== 'webgpu') throw err
      device = 'wasm'
      fellBack = true
      tts = await KokoroTTS.from_pretrained(KOKORO_MODEL_ID, { dtype: KOKORO_PLANS.wasm.dtype, device: 'wasm', progress_callback: progress })
    }
    post({ type: 'ready', device, dtype: KOKORO_PLANS[device].dtype, fellBack })
  })().finally(() => {
    loading = null
  })
  return loading
}

type VoiceId = NonNullable<GenerateOptions['voice']>

scope.onmessage = async (ev: MessageEvent<ToWorker>) => {
  const msg = ev.data
  if (msg.type === 'load') {
    try {
      await load(msg.device)
    } catch (err) {
      post({ type: 'error', phase: 'load', message: err instanceof Error ? err.message : String(err) })
    }
    return
  }
  if (msg.type === 'generate') {
    try {
      if (!tts) throw new Error('Kokoro model is not loaded')
      const chunks: Float32Array[] = []
      let sampleRate = 24000
      for (let i = 0; i < msg.texts.length; i++) {
        // one sentence-sized chunk at a time: avoids the 512-token truncation of a single long generate()
        const audio = await tts.generate(msg.texts[i] as string, { voice: msg.voice as VoiceId, speed: msg.speed })
        sampleRate = audio.sampling_rate
        chunks.push(new Float32Array(audio.audio))
        post({ type: 'generating', id: msg.id, done: i + 1, total: msg.texts.length })
      }
      post({ type: 'audio', id: msg.id, sampleRate, chunks }, chunks.map((c) => c.buffer))
    } catch (err) {
      post({ type: 'error', id: msg.id, phase: 'generate', message: err instanceof Error ? err.message : String(err) })
    }
  }
}
