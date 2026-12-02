/**
 * Who is on screen in a given scene. Most reels show every creature in every scene. A Fusion Birth reel with both
 * parents has THREE slots, [parent A, parent B, newborn]: the parents share the table until the seam stitches shut,
 * then only the newborn is left. The rule is pure data (the speaker of the scene), so the preview, the poster frames
 * and the frame-by-frame MP4 export always agree.
 */
import { speakerSlot } from './plan'
import type { ReelPlan, TimelineScene } from './types'

/** slot index of the newborn in a Fusion Birth reel that has both parents */
export const NEWBORN_SLOT = 2

/** a Fusion Birth reel with two parents and a newborn */
export const hasFusionCast = (plan: Pick<ReelPlan, 'script' | 'creatures'>): boolean =>
  plan.script.format === 'fusion_birth' && plan.creatures.length === 3

/** true while the newborn is the one on stage (it is speaking: the seam has already stitched shut) */
export const newbornOnStage = (plan: ReelPlan, scene: TimelineScene): boolean => hasFusionCast(plan) && speakerSlot(plan, scene.speaker) === NEWBORN_SLOT

/** Slot indices drawn in this scene, in slot order. */
export const castIndices = (plan: ReelPlan, scene: TimelineScene): number[] => {
  if (!hasFusionCast(plan)) return plan.creatures.map((_, i) => i)
  return newbornOnStage(plan, scene) ? [NEWBORN_SLOT] : [0, 1]
}

/** Slot indices drawn on the end card: the newborn alone for a fusion with parents, else the first two creatures. */
export const endCardIndices = (plan: ReelPlan): number[] => (hasFusionCast(plan) ? [NEWBORN_SLOT] : plan.creatures.slice(0, 2).map((_, i) => i))

/**
 * The plan and scene as the creature layer should see them: creatures not on stage removed and the speaker re-indexed.
 * Returns the SAME objects when nothing changes, so every other format draws exactly as before.
 */
export const castFor = (plan: ReelPlan, scene: TimelineScene): { plan: ReelPlan; scene: TimelineScene } => {
  if (!hasFusionCast(plan)) return { plan, scene }
  const idx = castIndices(plan, scene)
  const speaker = idx.indexOf(speakerSlot(plan, scene.speaker))
  return {
    plan: { ...plan, creatures: idx.map((i) => plan.creatures[i]!) },
    scene: { ...scene, speaker: speaker < 0 ? 0 : speaker },
  }
}
