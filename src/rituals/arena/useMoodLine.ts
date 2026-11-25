import { useEffect, useState } from 'react'
import type { Emotion } from '@shared/schemas'
import type { RoomView } from '@shared/arena/protocol'
import { arenaLine, leaderOf, type LineContext } from './arenaMoods'

/** Changes when the round turns over or the lead changes hands; the speech bubbles pick a fresh line then. */
export function roundEpoch(round: RoomView['round']): string {
  const lead = round?.status === 'closed' ? round.winner : leaderOf(round)
  return `${round?.index ?? -1}:${round?.status ?? 'none'}:${lead ?? 'level'}`
}

/**
 * One caption line per mood CHANGE or turn of the round (lead changes hands, round closes), not per vote, so a bubble
 * does not flicker at 5 Hz. The seed only moves when the emotion or the epoch changes. `base` keeps the two creatures
 * on different lines. Used by the host stage and by the phone's ballot, so both show the same words.
 */
export function useMoodLine(emotion: Emotion, base: number, epoch: string, ctx: LineContext): string {
  const key = `${emotion}|${epoch}`
  const [state, setState] = useState({ key, seed: base })
  useEffect(() => {
    setState((s) => (s.key === key ? s : { key, seed: s.seed + 3 }))
  }, [key])
  return arenaLine(emotion, state.seed, ctx)
}
