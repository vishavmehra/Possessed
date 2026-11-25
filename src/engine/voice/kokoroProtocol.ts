/** Message contract between the main thread (kokoroClient.ts) and src/workers/kokoro.worker.ts. Types only. */

export type KokoroDevice = 'wasm' | 'webgpu'
export type KokoroDtype = 'q8' | 'fp16'

/**
 * Download plans. Sizes verified against the Hugging Face repo `onnx-community/Kokoro-82M-v1.0-ONNX`
 * (Content-Length of onnx/model_quantized.onnx and onnx/model_fp16.onnx); voice pack + tokenizer add < 1 MB.
 */
export const KOKORO_MODEL_ID = 'onnx-community/Kokoro-82M-v1.0-ONNX'
export const KOKORO_PLANS: Readonly<Record<KokoroDevice, { dtype: KokoroDtype; bytes: number; label: string }>> = {
  wasm: { dtype: 'q8', bytes: 92_361_116, label: 'CPU (WebAssembly), 8-bit' },
  webgpu: { dtype: 'fp16', bytes: 163_234_740, label: 'GPU (WebGPU), 16-bit' },
}
export const formatMB = (bytes: number) => `${Math.round(bytes / 1_000_000)} MB`

export type ToWorker =
  | { type: 'load'; device: KokoroDevice }
  | { type: 'generate'; id: number; texts: string[]; voice: string; speed: number }

export interface ProgressInfo {
  status: string
  file?: string
  loaded?: number
  total?: number
}

export type FromWorker =
  | { type: 'progress'; info: ProgressInfo }
  | { type: 'ready'; device: KokoroDevice; dtype: KokoroDtype; fellBack: boolean }
  | { type: 'generating'; id: number; done: number; total: number }
  | { type: 'audio'; id: number; sampleRate: number; chunks: Float32Array[] }
  | { type: 'error'; id?: number; phase: 'load' | 'generate'; message: string }
