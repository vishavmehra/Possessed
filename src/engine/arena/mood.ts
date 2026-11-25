/**
 * Vote share -> creature mood (docs digest: "maps vote share to each creature's mood (smug, panicked, furious)").
 * PURE and read-only: it looks at a RoomView and returns emotions; it never touches the tally (docs/18 §11.2:
 * "live mood changes do not corrupt the vote tally"). Emotions are the shared Emotion ids used by CreatureStage.
 */
import type { Emotion } from '@shared/schemas'
import type { RoomView, Side } from '@shared/arena/protocol'

export interface ArenaMoods {
  a: Emotion
  b: Emotion
}

/** |share - 0.5| below this counts as a close contest */
export const CLOSE_BAND = 0.1
export const LEAD = 0.62
export const ROUT = 0.82

const FLAT: ArenaMoods = { a: 'idle', b: 'idle' }

export function moodsFor(room: Pick<RoomView, 'round'> | null): ArenaMoods {
  const r = room?.round
  if (!r) return FLAT

  if (r.status === 'closed') {
    if (r.tie || r.winner === null) return { a: 'anger', b: 'anger' } // dead heat: both furious, rematch energy
    const margin = Math.abs(r.a - r.b)
    const winMood: Emotion = margin <= 1 ? 'smug' : 'laugh'
    return r.winner === 'A' ? { a: winMood, b: 'sadness' } : { a: 'sadness', b: winMood }
  }

  if (r.total === 0) return FLAT
  const shareA = r.a / r.total
  if (Math.abs(shareA - 0.5) < CLOSE_BAND) return { a: 'anger', b: 'anger' }
  const lead = Math.max(shareA, 1 - shareA)
  const [winMood, loseMood]: [Emotion, Emotion] = lead >= ROUT ? ['laugh', 'shock'] : lead >= LEAD ? ['smug', 'fear'] : ['happy', 'anger']
  return shareA > 0.5 ? { a: winMood, b: loseMood } : { a: loseMood, b: winMood }
}

/** Trash-talk the host screen can show in a speech bubble. Flavour text written by us, not model output, not data. */
const LINES: Partial<Record<Emotion, readonly string[]>> = {
  idle: ['Scan the code. Pick a side.', 'Waiting for someone brave.', 'Tell your friends. Tell your enemies.'],
  happy: ['I am doing fine, thank you.', 'Look at that. Votes.'],
  anger: ['Neck and neck. I will remember this.', 'This is personal now.', 'Vote again! Wait, you cannot. Good.'],
  smug: ['Obviously.', 'Tell me again who is winning.', 'I accept your applause.'],
  laugh: ['Ha! Never stood a chance.', 'Is that all you have?', 'Somebody call a ghost doctor.'],
  fear: ['Those numbers are wrong. Check them.', 'Why is everyone leaving me?', 'This is fine. I am fine.'],
  shock: ['That many votes? For THAT?', 'This is a conspiracy.', 'I demand a recount.'],
  sadness: ['I was not even trying. Fine, I was.', 'The shelf was a safer place.', 'Remember me kindly.'],
  surprise: ['Well. That happened.'],
}

export function reactionLine(emotion: Emotion, seed: number): string {
  const pool = LINES[emotion] ?? LINES.idle!
  return pool[Math.abs(Math.trunc(seed)) % pool.length]
}

export const sideName = (room: Pick<RoomView, 'contestants'>, side: Side): string => (side === 'A' ? room.contestants[0].name : room.contestants[1].name)
