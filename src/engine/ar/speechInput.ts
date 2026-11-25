import type { SpeechHandle } from '@/engine/contracts'
import type { SpeechInput } from '@/engine/rig/animator'

/**
 * Pure: what the rig animator should be told about speech this frame. Uses the handle's own audio clock when it
 * has one (VoiceHandle.elapsedMs) so the mouth stays on the audio; otherwise the observed start time.
 * `startedAt` is caller-owned state, reset whenever nothing is playing.
 */
export function speechInputFor(h: SpeechHandle | null | undefined, nowMs: number, startedAt: { v: number | null }): SpeechInput | null {
  if (!h || !h.playing) {
    startedAt.v = null
    return null
  }
  const own = (h as { elapsedMs?: unknown }).elapsedMs
  if (startedAt.v === null) startedAt.v = nowMs
  const elapsedMs = typeof own === 'function' ? (own as () => number).call(h) : nowMs - startedAt.v
  return elapsedMs >= 0 ? { elapsedMs, sample: h.sample(elapsedMs), timeline: h.timeline } : null
}
