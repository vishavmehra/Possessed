/**
 * Turn manager: who speaks next, to whom, with what intent, and whether they cut in.
 *
 * `decideNextTurn(session)` is a PURE function of the session (transcript, creatures, sliders, config, seed): calling it twice on
 * the same state gives the same answer, so a conversation is reproducible and the runner can re-derive decisions freely.
 *
 * Rules, in priority order:
 *   0. fewer than two unmuted creatures -> null (no conversation)
 *   1. HARD: nobody speaks a third time in a row (user lines do not reset the streak)
 *   2. moderator cue ("you're up")                      -> that creature
 *   3. the moderator addressed a creature               -> that creature (user interjection gets the next reply)
 *   4. nobody has spoken yet                            -> first seat (the opener)
 *   5. HARD fairness: a creature silent for >= N turns (N = unmuted creatures) is forced, longest-silent first. Guarantees every
 *      unmuted creature speaks within any window of 2N creature turns (see turns.test.ts)
 *   6. otherwise personality-weighted: energy + drama make a creature chattier; just-spoke is damped; being addressed by the
 *      previous line / mentioned by name is a big boost; silence adds a soft boost. `orderMode: 'round-robin'` uses seating order.
 * Interruptions: a creature with drama >= 60 can cut in on the previous creature line (probability from drama x energy,
 * x1.6 when that line was aimed at them, 3-line cooldown, never after a human line).
 */
import { makeRng, type Rng } from '@shared/offline/rng'
import type { Sliders } from '@shared/schemas'
import {
  MIN_ACTIVE_SPEAKERS,
  USER_SPEAKER,
  type DecisionReason,
  type SeanceCreature,
  type SeanceSession,
  type TranscriptEntry,
  type TurnDecision,
  type TurnIntent,
} from './types'
import { activeCreatures, creatureEntries, getCreature, speakerStreak } from './session'
import { chooseIntent, chooseUserIntent, pickWeighted } from './intents'
import { mentionsName, pickCutIndex } from './text'

const s01 = (c: SeanceCreature, k: keyof Sliders): number => {
  const v = c.sliders[k]
  return Number.isFinite(v) ? Math.min(1, Math.max(0, v / 100)) : 0.5
}

/** RNG for one decision point. Seeded by (session seed, label, transcript length), so every point is independent and stable. */
export const decisionRng = (s: SeanceSession, label: string): Rng => makeRng('seance', s.seed, label, s.transcript.length)

/** Creature turns since `id` last spoke (never spoken = all turns so far). */
export function silenceOf(lines: readonly TranscriptEntry[], id: string): number {
  for (let i = lines.length - 1; i >= 0; i--) if (lines[i]!.speaker === id) return lines.length - 1 - i
  return lines.length
}

function pickSpeaker(
  s: SeanceSession,
  active: SeanceCreature[],
  candidates: SeanceCreature[],
  lines: TranscriptEntry[],
  lastLine: TranscriptEntry | undefined,
): { speaker: SeanceCreature; reason: DecisionReason } {
  const cued = s.cue ? candidates.find((c) => c.id === s.cue) : undefined
  if (cued) return { speaker: cued, reason: 'cue' }

  const addressed = s.pendingUser?.to ? candidates.find((c) => c.id === s.pendingUser!.to) : undefined
  if (addressed) return { speaker: addressed, reason: 'user-addressed' }

  if (lines.length === 0 && !s.pendingUser) return { speaker: candidates[0]!, reason: 'opener' }

  const rng = decisionRng(s, 'speaker')

  if (s.config.orderMode === 'round-robin') {
    const lastSeat = lastLine ? s.creatures.findIndex((c) => c.id === lastLine.speaker) : -1
    for (let step = 1; step <= s.creatures.length; step++) {
      const c = s.creatures[(lastSeat + step + s.creatures.length) % s.creatures.length]!
      if (candidates.some((x) => x.id === c.id)) return { speaker: c, reason: 'round-robin' }
    }
  }

  if (!s.pendingUser) {
    const threshold = active.length
    let starved: SeanceCreature | undefined
    let worst = -1
    for (const c of candidates) {
      const sil = silenceOf(lines, c.id)
      if (sil >= threshold && sil > worst) {
        worst = sil
        starved = c
      }
    }
    if (starved) return { speaker: starved, reason: 'starvation' }
  }

  const targetedId = lastLine?.targetId
  const weight = (c: SeanceCreature): number => {
    let w = 1 + 1.2 * s01(c, 'energy') + 0.6 * s01(c, 'drama')
    if (lastLine && c.id === lastLine.speaker) w *= 0.25
    if (targetedId === c.id) w *= 6
    if (lastLine && c.id !== lastLine.speaker && mentionsName(lastLine.text, c.name)) w *= 3
    w *= 1 + 0.35 * Math.min(silenceOf(lines, c.id), 6)
    // seating order is the tie-breaker
    w -= s.creatures.findIndex((x) => x.id === c.id) * 0.001
    return w
  }
  return { speaker: pickWeighted(rng, candidates, weight), reason: 'weighted' }
}

function pickTarget(
  s: SeanceSession,
  speaker: SeanceCreature,
  active: SeanceCreature[],
  lines: TranscriptEntry[],
  lastLine: TranscriptEntry | undefined,
): { target: SeanceCreature; replyTo?: string } {
  const rng = decisionRng(s, 'target')
  const others = active.filter((c) => c.id !== speaker.id)
  const lastBy = lastLine && lastLine.speaker !== speaker.id ? others.find((c) => c.id === lastLine.speaker) : undefined
  if (lastBy && (others.length === 1 || rng.chance(0.8))) return { target: lastBy, replyTo: lastLine!.id }
  const target = pickWeighted(rng, others, (c) => 1 + Math.min(silenceOf(lines, c.id), 6) * 0.5)
  const theirs = [...lines].reverse().find((e) => e.speaker === target.id)
  return { target, ...(theirs ? { replyTo: theirs.id } : {}) }
}

function rollInterrupt(
  s: SeanceSession,
  speaker: SeanceCreature,
  lastLine: TranscriptEntry,
): { interrupt: boolean; cutAt?: number } {
  if (!s.config.interruptions) return { interrupt: false }
  // only a creature line directly followed by this turn can be cut in on (not after a human line)
  if (s.transcript[s.transcript.length - 1]?.id !== lastLine.id) return { interrupt: false }
  const lines = creatureEntries(s)
  if (lines.slice(-3).some((e) => e.interrupts)) return { interrupt: false }
  const drama = s01(speaker, 'drama')
  if (drama < 0.6) return { interrupt: false }
  let p = 0.55 * drama * (0.4 + 0.6 * s01(speaker, 'energy'))
  if (lastLine.targetId === speaker.id) p *= 1.6
  p = Math.min(0.5, p)
  const rng = decisionRng(s, 'interrupt')
  if (!rng.chance(p)) return { interrupt: false }
  const cutAt = pickCutIndex(lastLine.text, rng.next())
  return cutAt === undefined ? { interrupt: false } : { interrupt: true, cutAt }
}

export function decideNextTurn(s: SeanceSession): TurnDecision | null {
  if (s.status === 'ended') return null
  const active = activeCreatures(s)
  if (active.length < MIN_ACTIVE_SPEAKERS) return null

  const lines = creatureEntries(s)
  const lastLine = lines[lines.length - 1]
  const streak = speakerStreak(s)
  const blockedId = streak && streak.length >= 2 ? streak.id : undefined
  const candidates = active.filter((c) => c.id !== blockedId)
  if (candidates.length === 0) return null

  const { speaker, reason } = pickSpeaker(s, active, candidates, lines, lastLine)
  const intentRng = decisionRng(s, 'intent')

  if (s.pendingUser) {
    const userEntry = s.transcript.find((e) => e.id === s.pendingUser!.entryId)
    const intent: TurnIntent = chooseUserIntent(speaker, userEntry?.text ?? '', intentRng)
    return { kind: 'user', speakerId: speaker.id, intent, targetId: USER_SPEAKER, replyTo: s.pendingUser.entryId, interrupt: false, reason }
  }

  if (lines.length === 0 || !lastLine) {
    return { kind: 'opener', speakerId: speaker.id, intent: 'open', interrupt: false, reason }
  }

  const { target, replyTo } = pickTarget(s, speaker, active, lines, lastLine)
  const incoming = lastLine.targetId === speaker.id ? lastLine.intent : undefined
  const intent = chooseIntent({ session: s, speaker, target, ...(incoming ? { incoming } : {}) }, intentRng)
  const cut = replyTo === lastLine.id ? rollInterrupt(s, speaker, lastLine) : { interrupt: false }
  return {
    kind: 'creature',
    speakerId: speaker.id,
    intent,
    targetId: target.id,
    ...(replyTo ? { replyTo } : {}),
    interrupt: cut.interrupt,
    ...(cut.cutAt !== undefined ? { cutAt: cut.cutAt } : {}),
    reason,
  }
}

/** Convenience for UIs: the creature that would speak next, if any. */
export const peekNextSpeaker = (s: SeanceSession): SeanceCreature | undefined => {
  const d = decideNextTurn(s)
  return d ? getCreature(s, d.speakerId) : undefined
}
