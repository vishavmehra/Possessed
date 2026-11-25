/**
 * Tracking presence state machine (pure, time passed in).
 *
 * DECISION (docs/04 §11.5 says the creature "must disappear or show a tracking-lost state"; docs/06 §8.2
 * says "handled gracefully" with guidance): when the target is lost we do BOTH. The creature freezes at its
 * last pose and dissolves over `lostFadeMs` (that is the visible lost state, with the hint "lost-reacquire"),
 * then it is hidden and we keep searching. If the packaging comes back during the fade the creature
 * resumes from where it is (no re-emerge); after it is hidden the creature emerges again. If nothing is
 * recognised for `notRecognisedAfterMs` the hint escalates to "not-recognised" (move closer, better light).
 * We never leave a creature floating in front of the camera while not tracking.
 */
import type { ArHint, TrackPhase } from './types'

export interface TrackConfig {
  /** how long the frozen creature takes to dissolve after tracking is lost */
  lostFadeMs: number
  /** how long it takes to fully emerge after the target is (re)found */
  emergeMs: number
  /** searching this long without a lock escalates the hint */
  notRecognisedAfterMs: number
}

export const DEFAULT_TRACK_CONFIG: TrackConfig = { lostFadeMs: 1200, emergeMs: 650, notRecognisedAfterMs: 8000 }

export interface TrackState {
  phase: TrackPhase
  /** 0 = invisible, 1 = fully present */
  presence: number
  hint: ArHint | null
  everFound: boolean
  searchSince: number
  lastTickAt: number
}

export type TrackInput =
  | { type: 'start'; now: number }
  | { type: 'stop'; now: number }
  | { type: 'found'; now: number }
  | { type: 'lost'; now: number }
  | { type: 'tick'; now: number }

export const initialTrackState = (): TrackState => ({
  phase: 'idle',
  presence: 0,
  hint: null,
  everFound: false,
  searchSince: 0,
  lastTickAt: 0,
})

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v)

export function stepTrack(s: TrackState, input: TrackInput, cfg: TrackConfig = DEFAULT_TRACK_CONFIG): TrackState {
  switch (input.type) {
    case 'start':
      if (s.phase !== 'idle') return s
      return { ...initialTrackState(), phase: 'searching', hint: 'point-at-packaging', searchSince: input.now, lastTickAt: input.now }
    case 'stop':
      return { ...initialTrackState() }
    case 'found':
      if (s.phase === 'idle' || s.phase === 'tracking') return s
      return { ...s, phase: 'tracking', hint: null, everFound: true, lastTickAt: s.lastTickAt || input.now }
    case 'lost':
      if (s.phase !== 'tracking') return s
      return { ...s, phase: 'lost', hint: 'lost-reacquire' }
    case 'tick': {
      if (s.phase === 'idle') return s
      const dt = Math.max(0, input.now - s.lastTickAt)
      const next: TrackState = { ...s, lastTickAt: input.now }
      if (s.phase === 'tracking') {
        next.presence = clamp01(s.presence + dt / cfg.emergeMs)
      } else if (s.phase === 'lost') {
        next.presence = clamp01(s.presence - dt / cfg.lostFadeMs)
        if (next.presence <= 0) {
          next.phase = 'searching'
          next.searchSince = input.now
        }
      } else if (s.phase === 'searching') {
        if (s.hint !== 'not-recognised' && input.now - s.searchSince >= cfg.notRecognisedAfterMs) next.hint = 'not-recognised'
      }
      return next
    }
  }
}

/** Smoothstep alpha for a 0..1 presence value. */
export const presenceAlpha = (p: number): number => {
  const x = clamp01(p)
  return x * x * (3 - 2 * x)
}

/** Slight overshoot pop while emerging: 0.65 -> ~1.05 -> 1. */
export function presenceScale(p: number): number {
  const x = clamp01(p)
  const c1 = 1.70158
  const c3 = c1 + 1
  const easeOutBack = 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2)
  return 0.65 + 0.35 * easeOutBack
}

export const HINT_MESSAGES: Record<ArHint, string> = {
  'point-at-packaging': "Point the camera at the product's printed label and hold steady.",
  'not-recognised': "Can't find the packaging yet. Move the camera closer, fill the frame with the label and avoid glare.",
  'lost-reacquire': 'Lost the packaging. Point the camera back at the label.',
}

export const hintMessage = (hint: ArHint | null): string | null => (hint ? HINT_MESSAGES[hint] : null)
