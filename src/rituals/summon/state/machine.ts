/**
 * Summon phase machine: one pure reducer, so the "never build from a bad mask" rule is testable.
 * intro -> camera? -> review -> select -> isolating -> refine -> lifting -> specimen -> saving -> (navigate)
 * Errors are a field: the photo, taps and draft survive every failure.
 */
import type { LoadedImage, Prompt, SummonResult } from '@/engine/vision'
import { createDraft, firstMissing, type Draft, type Missing } from '../lib/draft'

export type Phase = 'intro' | 'camera' | 'review' | 'select' | 'isolating' | 'refine' | 'lifting' | 'specimen' | 'saving'
export type SourceKind = 'camera' | 'upload' | 'example'

export interface Source {
  id: number
  img: LoadedImage
  kind: SourceKind
  name: string
  bytes?: number
}

export type ErrorWhere = 'upload' | 'camera' | 'isolate' | 'save'
export interface SummonError {
  where: ErrorWhere
  code: string
  message: string
}

export interface IdentifyState {
  status: 'idle' | 'loading' | 'done'
  /** source id the last identify ran for: identify runs once per photo */
  forSource: number
  retryAfterSec?: number
}

export interface SummonState {
  phase: Phase
  source: Source | null
  prompts: Prompt[]
  tapMode: Prompt['kind']
  /** id of the pipeline run whose events are accepted; -1 = none */
  runId: number
  activeStep: number
  stageDetail?: string
  result: SummonResult | null
  accepted: boolean
  error: SummonError | null
  identify: IdentifyState
  draft: Draft | null
  seq: number
}

export const initialState: SummonState = {
  phase: 'intro',
  source: null,
  prompts: [],
  tapMode: 'add',
  runId: -1,
  activeStep: 0,
  result: null,
  accepted: false,
  error: null,
  identify: { status: 'idle', forSource: -1 },
  draft: null,
  seq: 0,
}

export type SummonEvent =
  | { type: 'camera-open' }
  | { type: 'camera-close' }
  | { type: 'source-loaded'; img: LoadedImage; kind: SourceKind; name: string; bytes?: number }
  | { type: 'source-cleared' }
  | { type: 'use-photo' }
  | { type: 'tap-mode'; mode: Prompt['kind'] }
  | { type: 'run-start'; runId: number; prompts: Prompt[] }
  | { type: 'run-progress'; runId: number; step: number; detail?: string }
  | { type: 'run-done'; runId: number; result: SummonResult }
  | { type: 'run-failed'; runId: number; code: string; message: string }
  | { type: 'prompts-reset' }
  | { type: 'accept' }
  | { type: 'lift-done' }
  | { type: 'back-to-refine' }
  | { type: 'identify-start' }
  | { type: 'identify-done'; retryAfterSec?: number }
  | { type: 'draft'; update: (d: Draft) => Draft }
  | { type: 'save-start' }
  | { type: 'save-failed'; message: string }
  | { type: 'error'; where: ErrorWhere; code: string; message: string }
  | { type: 'error-dismiss' }

export function reduce(s: SummonState, e: SummonEvent): SummonState {
  switch (e.type) {
    case 'camera-open':
      return s.phase === 'saving' || s.phase === 'lifting' ? s : { ...s, phase: 'camera', error: null }
    case 'camera-close':
      return s.phase !== 'camera' ? s : { ...s, phase: s.source ? 'review' : 'intro' }
    case 'source-loaded': {
      if (s.phase === 'saving' || s.phase === 'lifting') return s
      const seq = s.seq + 1
      return {
        ...initialState,
        identify: s.identify,
        seq,
        phase: 'review',
        source: { id: seq, img: e.img, kind: e.kind, name: e.name, bytes: e.bytes },
      }
    }
    case 'source-cleared':
      return s.phase === 'saving' ? s : { ...initialState, identify: s.identify, seq: s.seq }
    case 'use-photo':
      return s.phase === 'review' && s.source ? { ...s, phase: 'select', error: null } : s
    case 'tap-mode':
      return { ...s, tapMode: e.mode }
    case 'run-start':
      if (!s.source || !['select', 'isolating', 'refine'].includes(s.phase)) return s
      return { ...s, phase: 'isolating', prompts: e.prompts, runId: e.runId, activeStep: 0, stageDetail: undefined, error: null }
    case 'run-progress':
      if (e.runId !== s.runId || s.phase !== 'isolating') return s
      return { ...s, activeStep: Math.max(s.activeStep, e.step), stageDetail: e.detail ?? s.stageDetail }
    case 'run-done': {
      if (e.runId !== s.runId || s.phase !== 'isolating') return s
      // the engine's own validation is permissive; a sliver or a blank frame is never offered as a specimen
      const bad = unusableMask(e.result)
      if (bad) return { ...s, phase: 'select', result: null, runId: -1, error: { where: 'isolate', ...bad } }
      return { ...s, phase: 'refine', result: e.result, runId: -1, error: null }
    }
    case 'run-failed':
      if (e.runId !== s.runId) return s
      // never keep a result that no longer matches the taps: no bad mask can reach "Looks right"
      return { ...s, phase: 'select', result: null, runId: -1, error: { where: 'isolate', code: e.code, message: e.message } }
    case 'prompts-reset':
      if (!s.source || !['select', 'isolating', 'refine'].includes(s.phase)) return s
      return { ...s, phase: 'select', prompts: [], result: null, runId: -1, error: null }
    case 'accept':
      if (s.phase !== 'refine' || !s.result) return s
      return {
        ...s,
        phase: 'lifting',
        accepted: true,
        error: null,
        // the draft survives "Back to isolation": only the measured parts follow the new mask
        draft: s.draft ? { ...s.draft, colors: s.result.colors, anchor: s.result.faceAnchor, anchorStatus: 'suggested' } : createDraft(s.result),
      }
    case 'lift-done':
      return s.phase === 'lifting' ? { ...s, phase: 'specimen' } : s
    case 'back-to-refine':
      return s.phase === 'specimen' ? { ...s, phase: 'refine', accepted: false } : s
    case 'identify-start':
      return s.source ? { ...s, identify: { status: 'loading', forSource: s.source.id } } : s
    case 'identify-done':
      return { ...s, identify: { ...s.identify, status: 'done', retryAfterSec: e.retryAfterSec } }
    case 'draft':
      return s.draft ? { ...s, draft: e.update(s.draft) } : s
    case 'save-start':
      return canSave(s) ? { ...s, phase: 'saving', error: null } : s
    case 'save-failed':
      return s.phase === 'saving' ? { ...s, phase: 'specimen', error: { where: 'save', code: 'save-failed', message: e.message } } : s
    case 'error':
      return { ...s, error: { where: e.where, code: e.code, message: e.message } }
    case 'error-dismiss':
      return { ...s, error: null }
  }
}

/* ───────────── mask gate ───────────── */

/** Below this share of the photo the cutout is too small to carry a face (the engine floor is 0.4 %). */
export const MIN_SPECIMEN_AREA = 0.03
/** Luminance standard deviation (0..255) under which the photo is one flat colour: there is no product in it. */
export const FLAT_FRAME_STD = 8

/** Summon's stricter gate on a finished isolation: null when usable, else the error to show (AC12). */
export function unusableMask(r: Pick<SummonResult, 'areaFraction' | 'quality'>): { code: string; message: string } | null {
  if (r.quality && r.quality.exposure.stdDev < FLAT_FRAME_STD) {
    return { code: 'bad-mask:flat-frame', message: 'The photo is one flat colour, so there is no product to cut out. Photograph the product itself.' }
  }
  if (!(r.areaFraction >= MIN_SPECIMEN_AREA)) {
    return { code: 'bad-mask:too-small', message: 'The selection is too small to be a specimen. Tap the middle of the product, or move closer.' }
  }
  return null
}

/* ───────────── selectors ───────────── */

export const missingStep = (s: SummonState): Missing | null =>
  firstMissing(s.draft, { accepted: s.accepted && !!s.result, identifying: s.identify.status === 'loading' })

export const canSave = (s: SummonState): boolean => s.phase === 'specimen' && !!s.result && missingStep(s) === null

/** a photo is on the table and has not been saved yet (leave guard) */
export const hasUnsavedWork = (s: SummonState): boolean => !!s.source && s.phase !== 'saving'

export type PrimaryAction = 'summon' | 'capture' | 'use-photo' | 'select-centre' | 'none' | 'looks-right' | 'skip' | 'save'
export function primaryAction(s: SummonState): PrimaryAction {
  switch (s.phase) {
    case 'intro':
      return 'summon'
    case 'camera':
      return 'capture'
    case 'review':
      return 'use-photo'
    case 'select':
      return 'select-centre'
    case 'isolating':
      return 'none'
    case 'refine':
      return 'looks-right'
    case 'lifting':
      return 'skip'
    case 'specimen':
    case 'saving':
      return 'save'
  }
}
