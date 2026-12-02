/**
 * Deterministic FusionCutPlan v1 builder (moved out of fuse.ts unchanged; fuse.ts re-exports it). The worker uses it
 * on the live path too: the model only supplies a concept and a cut hint, the plan itself is always this code.
 */
import type { FusionCutPlan, NormPoint } from '../schemas'
import { makeRng } from './rng'

/* ───────────────────────── cut plan ───────────────────────── */

export interface CutHint {
  /** which half of the child body parent A provides */
  aRegion: 'top' | 'bottom' | 'left' | 'right'
  /** share of the body taken by parent A, 0.3..0.7 */
  proportionA: number
}

const OPPOSITE: Record<CutHint['aRegion'], string> = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' }
const round2 = (n: number) => Math.round(n * 100) / 100
const clamp01 = (n: number) => Math.min(1, Math.max(0, n))

/**
 * Deterministic FusionCutPlan v1: a wavy seam splitting the body in two halves. `proportion` is each parent's share of
 * the body, so proportionA + proportionB = 1. Both transforms are identity (the geometry agent composes the halves).
 */
export function buildCutPlan(hint: CutHint, seed: string): FusionCutPlan {
  const rng = makeRng('cutplan', seed)
  const pA = round2(Math.min(0.7, Math.max(0.3, hint.proportionA)))
  const vertical = hint.aRegion === 'left' || hint.aRegion === 'right'
  // seam position measured from the top/left edge: if A is bottom/right it occupies the far side
  const at = hint.aRegion === 'top' || hint.aRegion === 'left' ? pA : 1 - pA
  const amp = 0.015 + rng.next() * 0.025
  const phase = rng.next() * Math.PI * 2
  const waves = 1.5 + rng.next() * 1.5
  const steps = 12
  const seamPath: NormPoint[] = []
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    const wobble = Math.sin(phase + t * waves * Math.PI * 2) * amp
    const p = clamp01(at + wobble)
    seamPath.push(vertical ? { x: round2(p), y: round2(t) } : { x: round2(t), y: round2(p) })
  }
  const identity = { x: 0, y: 0, scale: 1, rotation: 0 }
  return {
    version: 1,
    sourceA: { region: hint.aRegion, proportion: pA, transform: { ...identity } },
    sourceB: { region: OPPOSITE[hint.aRegion], proportion: round2(1 - pA), transform: { ...identity } },
    seamPath,
  }
}

/** deterministic hint for a pair of parents */
export function defaultCutHint(seed: string): CutHint {
  const rng = makeRng('cuthint', seed)
  const regions: CutHint['aRegion'][] = ['top', 'bottom', 'left', 'right']
  return { aRegion: rng.pick(regions), proportionA: round2(0.4 + rng.next() * 0.2) }
}

