/**
 * Pure view model for the Judge's Path ticket (the stamped ticket in the HUD). All state comes from
 * `@/state/journey`; this file only turns it into rows and sentences, so the ticket can never show a tick
 * the journey store has not recorded from a real possession event.
 */
import { RITES, isComplete, isFinished, nextRite, riteState, type JourneyState, type RiteId, type RiteState } from '@/state/journey'
import type { SigilName } from '@/components/ui/Sigil'
import { RITUALS } from './nav'

export const JOURNEY_COPY = {
  title: 'Two-minute possession',
  pill: 'Possession ticket',
  next: 'Next rite',
  skip: 'Skip this rite',
  end: 'End the path',
  close: 'Close the ticket',
  honest: 'A rite ticks only when the real ritual finishes. Skipping never counts as done.',
} as const

/** Text for each state (never colour only). */
export const STATE_LABEL: Readonly<Record<RiteState, string>> = {
  done: 'Done',
  skipped: 'Skipped',
  next: 'Next',
  later: 'Waiting',
}

export interface TicketRow {
  id: RiteId
  numeral: string
  label: string
  sigil: SigilName
  state: RiteState
  stateLabel: string
}

const NAV = Object.fromEntries(RITUALS.map((r) => [r.id, r])) as Record<RiteId, (typeof RITUALS)[number]>

export function ticketRows(s: JourneyState): TicketRow[] {
  return RITES.map((id) => {
    const state = riteState(s, id)
    return { id, numeral: NAV[id].numeral, label: NAV[id].label, sigil: NAV[id].sigil, state, stateLabel: STATE_LABEL[state] }
  })
}

/** "2/5": rites done by real events. */
export const progressText = (s: JourneyState): string => `${s.done.length}/${RITES.length}`

/** Name of the rite the "Next rite" link opens, or null when nothing is left. */
export function nextLabel(s: JourneyState): string | null {
  const rite = nextRite(s)
  return rite ? NAV[rite].label : null
}

/** One sentence for the ticket header and the screen reader. */
export function ticketHeadline(s: JourneyState): string {
  const done = s.done.length
  if (isComplete(s)) return 'All five rites done. The creature is possessed.'
  if (isFinished(s)) return `The path is finished. ${done} of ${RITES.length} rites done, ${s.skipped.length} skipped.`
  const next = nextLabel(s)
  return `${done} of ${RITES.length} rites done. Next: ${next}.`
}

/** Which creature the "Next rite" link carries, said plainly (never guessed: an id the Crypt does not hold is reported as such). */
export function carryLine(creatureId: string | null, name: string | null): string {
  if (!creatureId) return 'No creature yet. Summon makes one.'
  return name ? `Carrying ${name}.` : 'The carried creature is not in this Crypt.'
}

/** Rites that went from not done to done between two states (for the tick toast). */
export function newlyDone(prev: readonly RiteId[], next: readonly RiteId[]): RiteId[] {
  return next.filter((r) => !prev.includes(r))
}

export const riteLabel = (id: RiteId): string => NAV[id].label
