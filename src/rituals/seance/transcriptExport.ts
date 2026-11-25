/**
 * Plain-text transcript for Copy and "Save as .txt" (AC24). Text nodes only: no HTML, no markup, speaker-labelled.
 */
import type { SeanceSession } from '@/engine/seance'
import { USER_SPEAKER, visibleText } from '@/engine/seance'
import { COPY, intentLabel, reactionText, sourceLabel } from './copy'

export function transcriptToText(session: Pick<SeanceSession, 'topic' | 'creatures' | 'transcript'>, when: Date): string {
  const out: string[] = []
  out.push('SEANCE ROOM TRANSCRIPT')
  out.push(`Date: ${when.toISOString().slice(0, 10)}`)
  out.push(`Topic: ${session.topic || COPY.moderator.topicNone}`)
  out.push(`At the table: ${session.creatures.map((c) => c.name).join(', ') || 'nobody'}`)
  out.push('')
  const names = new Map(session.creatures.map((c) => [c.id, c.name]))
  for (const e of session.transcript) {
    const isUser = e.speaker === USER_SPEAKER
    const target = e.targetId ? (e.targetId === USER_SPEAKER ? 'you' : (names.get(e.targetId) ?? 'the table')) : 'the table'
    const tag = intentLabel(e.intent).toLowerCase()
    const head = isUser ? `${COPY.transcript.you} (to ${target})` : `${e.speakerName} (${tag}, to ${target})`
    out.push(`${head}: ${isUser ? e.text : visibleText(e)}`)
    if (!isUser) out.push(`  [${sourceLabel(e)}]`)
    for (const r of e.reactions) out.push(`  * ${reactionText(r.creatureName, r.label)}`)
  }
  return out.join('\n') + '\n'
}
