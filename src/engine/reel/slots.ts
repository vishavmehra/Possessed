/**
 * Real creatures -> reel slots. For the Unleash screen: pass Crypt records, get renderers backed by the shared
 * WebGL creature renderer (src/engine/creature/frameRenderer). Call `dispose()` when the reel screen unmounts.
 */
import type { Creature, Product } from '@shared/schemas'
import { loadImage } from '@/services/images'
import type { ReelCreatureSlot } from './types'

export interface ReelSlotSet {
  slots: ReelCreatureSlot[]
  dispose: () => void
}

export const createReelSlots = async (entries: { creature: Creature; product: Product }[]): Promise<ReelSlotSet> => {
  if (entries.length === 0) throw new Error('A reel needs at least one creature.')
  // lazy: three.js + the creature rig load only when a reel is actually built
  const { createCreatureFrameRenderer } = await import('@/engine/creature/frameRenderer')
  const slots: ReelCreatureSlot[] = []
  try {
    for (const { creature, product } of entries.slice(0, 4)) {
      const image = await loadImage(product.cutout)
      slots.push({
        id: creature.id,
        name: creature.name,
        accent: creature.appearance.accent,
        personality: creature.personalityCardId,
        renderer: createCreatureFrameRenderer(product, creature, image, { align: 0, padding: 0.03 }),
      })
    }
  } catch (e) {
    slots.forEach((s) => s.renderer.dispose())
    throw e
  }
  return { slots, dispose: () => slots.forEach((s) => s.renderer.dispose()) }
}
