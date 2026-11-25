import type { TranscriptEntry } from '@/engine/seance'

/**
 * The engine marks a line `cutAt` when it PLANS the next turn (runner.ts), so the mark can exist while the speaker is
 * still talking, or stay on a line nobody ever cut in on (End before the interrupter spoke). The UI only shows "cut off"
 * once the interrupter's own line is in the transcript (an entry whose `interrupts` is this entry's id).
 */
export function isInterrupted(transcript: readonly Pick<TranscriptEntry, 'interrupts'>[], entry: Pick<TranscriptEntry, 'id' | 'cutAt'>): boolean {
  if (entry.cutAt === undefined) return false
  return transcript.some((e) => e.interrupts === entry.id)
}
