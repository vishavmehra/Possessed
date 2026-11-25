/// <reference lib="webworker" />
/**
 * Vision worker: runs the pure pixel half of the Summon pipeline (cleanup, cutout, colours, polygon, anchor,
 * identify crop) off the main thread. MediaPipe inference stays on the main thread (it needs a WebGL canvas and
 * its loader is not module-worker friendly); see src/engine/vision/segment.ts.
 */
import { processMask, resultBuffers, type ProcessInput, type ProcessStage } from '@/engine/vision/process'

export type VisionWorkerRequest = { type: 'process'; id: number; input: ProcessInput }
export type VisionWorkerResponse =
  | { type: 'stage'; id: number; stage: ProcessStage; status: 'start' | 'done' }
  | { type: 'result'; id: number; result: ReturnType<typeof processMask> }
  | { type: 'error'; id: number; message: string }

const ctx = self as unknown as DedicatedWorkerGlobalScope

ctx.onmessage = (ev: MessageEvent<VisionWorkerRequest>) => {
  const msg = ev.data
  if (msg.type !== 'process') return
  try {
    const result = processMask(msg.input, (stage, status) => {
      const res: VisionWorkerResponse = { type: 'stage', id: msg.id, stage, status }
      ctx.postMessage(res)
    })
    const res: VisionWorkerResponse = { type: 'result', id: msg.id, result }
    ctx.postMessage(res, resultBuffers(result))
  } catch (e) {
    const res: VisionWorkerResponse = { type: 'error', id: msg.id, message: (e as Error).message }
    ctx.postMessage(res)
  }
}
