/**
 * Counts interruptions so the table can replay its flame gutter and rune-ring pulse once per interruption.
 * `interrupting` is true while a seat is lining up to cut in; only the false -> true flip counts.
 */
export interface InterruptTrack {
  prev: boolean
  count: number
}

export const initialInterruptTrack: InterruptTrack = { prev: false, count: 0 }

/** Returns the SAME object when nothing changed, so it is safe in a set-state-during-render pattern. */
export function advanceInterrupt(t: InterruptTrack, interrupting: boolean): InterruptTrack {
  if (t.prev === interrupting) return t
  return { prev: interrupting, count: t.count + (interrupting ? 1 : 0) }
}
