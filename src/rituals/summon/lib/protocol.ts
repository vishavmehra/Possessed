/**
 * The ritual protocol shown on the specimen label: the four things the lab does to a product, each with its REAL
 * status read from the Summon state (never a timer, never a guess). Before a photo arrives every step is "waiting",
 * so the label explains what will be written on it instead of sitting empty.
 */
import type { SummonState } from '../state/machine'

export type StepId = 'isolate' | 'identify' | 'face' | 'body'
export type StepStatus = 'waiting' | 'active' | 'done' | 'failed'

export interface ProtocolStep {
  id: StepId
  status: StepStatus
}

export const PROTOCOL_ORDER: readonly StepId[] = ['isolate', 'identify', 'face', 'body']

const ACTIVE_ISOLATE = new Set(['isolating', 'refine'])

export function protocolSteps(s: Pick<SummonState, 'phase' | 'source' | 'accepted' | 'identify' | 'draft'> & { prompts?: SummonState['prompts']; error?: SummonState['error'] }): ProtocolStep[] {
  const sourceId = s.source?.id ?? -2
  const identified = s.identify.status === 'done' && s.identify.forSource === sourceId
  // isolation starts with the first tap, not when a photo merely lies on the table
  const isolating = ACTIVE_ISOLATE.has(s.phase) || (s.phase === 'select' && (s.prompts?.length ?? 0) > 0)
  const isolate: StepStatus = s.accepted
    ? 'done'
    : s.source && s.error?.where === 'isolate'
      ? 'failed'
      : s.source && isolating
        ? 'active'
        : 'waiting'
  const identify: StepStatus = !s.accepted ? 'waiting' : identified ? 'done' : 'active'
  const faceConfirmed = s.accepted && s.draft?.anchorStatus === 'confirmed'
  const face: StepStatus = faceConfirmed ? 'done' : s.accepted && (s.phase === 'specimen' || s.phase === 'saving') ? 'active' : 'waiting'
  const body: StepStatus = s.phase === 'saving' ? 'active' : 'waiting'
  return [
    { id: 'isolate', status: isolate },
    { id: 'identify', status: identify },
    { id: 'face', status: face },
    { id: 'body', status: body },
  ]
}
