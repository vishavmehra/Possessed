/**
 * Main-thread client for src/workers/vision.worker.ts. Imported dynamically by pipeline.ts (only in browsers),
 * so node tests never evaluate `new Worker(new URL(...))`.
 */
import type { ProcessInput, ProcessResult, ProcessStage } from './process'
import type { VisionWorkerResponse } from '@/workers/vision.worker'

interface Pending {
  resolve: (r: ProcessResult) => void
  reject: (e: Error) => void
  onStage?: (stage: ProcessStage, status: 'start' | 'done') => void
}

let worker: Worker | null = null
let seq = 0
const pending = new Map<number, Pending>()

function ensureWorker(): Worker {
  if (worker) return worker
  const w = new Worker(new URL('../../workers/vision.worker.ts', import.meta.url), { type: 'module' })
  w.onmessage = (ev: MessageEvent<VisionWorkerResponse>) => {
    const msg = ev.data
    const p = pending.get(msg.id)
    if (!p) return
    if (msg.type === 'stage') p.onStage?.(msg.stage, msg.status)
    else if (msg.type === 'result') {
      pending.delete(msg.id)
      p.resolve(msg.result)
    } else {
      pending.delete(msg.id)
      p.reject(new Error(msg.message))
    }
  }
  w.onerror = (ev) => {
    const err = new Error(ev.message || 'vision worker crashed')
    for (const p of pending.values()) p.reject(err)
    pending.clear()
    w.terminate()
    if (worker === w) worker = null
  }
  worker = w
  return w
}

export const canUseVisionWorker = () => typeof Worker !== 'undefined'

/** The input is structured-cloned, never transferred: the caller keeps its buffers so an inline retry stays possible. */
export function processInWorker(input: ProcessInput, onStage?: Pending['onStage']): Promise<ProcessResult> {
  const w = ensureWorker()
  const id = ++seq
  return new Promise<ProcessResult>((resolve, reject) => {
    pending.set(id, { resolve, reject, onStage })
    w.postMessage({ type: 'process', id, input })
  })
}

export function terminateVisionWorker(): void {
  worker?.terminate()
  worker = null
  pending.clear()
}
