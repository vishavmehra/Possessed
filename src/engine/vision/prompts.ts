/**
 * Refinement taps (docs/06 §4.4: add / remove / re-tap / reset). The screen owns a `Prompt[]` and re-runs
 * runSummonPipeline with it; these three helpers are the whole refinement model. Pure, no DOM.
 */
import type { Prompt } from './types'
import { clamp } from './types'

/** Every tap is one model run (cached per tap), so the list is bounded to keep refinement snappy. */
export const MAX_PROMPTS = 16

/**
 * Appends a tap. The first tap is always 'add' (a "not this" with nothing selected means nothing); later taps use
 * `mode`. Coordinates are clamped to 0..1. At MAX_PROMPTS the list is returned unchanged.
 */
export function addTap(prompts: readonly Prompt[], x: number, y: number, mode: Prompt['kind'] = 'add'): Prompt[] {
  if (prompts.length >= MAX_PROMPTS) return prompts.slice()
  const kind: Prompt['kind'] = prompts.length === 0 ? 'add' : mode
  return [...prompts, { x: clamp(x, 0, 1), y: clamp(y, 0, 1), kind }]
}

/** Removes the most recent tap. Because removes can only follow an add, the result never starts with a remove. */
export const undoTap = (prompts: readonly Prompt[]): Prompt[] => prompts.slice(0, -1)

/** Reset = clear every tap. The original capture is never touched (the screen keeps it). */
export const resetTaps = (): Prompt[] => []
