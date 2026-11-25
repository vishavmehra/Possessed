/**
 * The LIVING creature as the AR creature: the same CreatureView + rig animator the Possess studio uses
 * (blink, breathing, idle saccades, emotions, lip-sync from a SpeechHandle), standing on the tracked packaging.
 *
 *   ar.start({ mode: 'track', target, creature: livingCreatureFactory({ product, creature, getSpeech: () => voice.current }) })
 *
 * Browser-only (needs a decoded image + WebGL). Layout contract of ArCreatureNode: root is 1 unit wide, origin at
 * the bottom-centre, +y up. CreatureView is 1 unit TALL, so it is scaled by 1/width. It fades in by SCALE (its shader
 * materials have no opacity), and is hidden while presence is ~0 so nothing floats when the packaging is lost.
 */
import { Group } from 'three'
import type { Creature, Emotion, Product } from '@shared/schemas'
import type { SpeechHandle } from '@/engine/contracts'
import { CreatureView } from '@/engine/creature/CreatureView'
import { createAnimator } from '@/engine/rig/animator'
import { motionFor } from '@/engine/rig/motion'
import { loadImage } from '@/services/images'
import type { ArCreatureFactory, ArCreatureNode, ArFrameContext } from './types'
import { speechInputFor } from './speechInput'
import { presenceScale } from './tracking'

export interface LivingCreatureOptions {
  product: Pick<Product, 'cutout' | 'faceAnchor'>
  creature: Creature
  /** read every frame: return the utterance that is playing (or null) so the mouth follows it */
  getSpeech?: () => SpeechHandle | null | undefined
  getEmotion?: () => Emotion | undefined
  quality?: 'high' | 'low'
}

export function livingCreatureFactory(o: LivingCreatureOptions): ArCreatureFactory {
  return async (): Promise<ArCreatureNode> => {
    const image = await loadImage(o.product.cutout)
    const view = new CreatureView({ image, faceAnchor: o.product.faceAnchor, appearance: o.creature.appearance, quality: o.quality ?? 'low' })
    const animator = createAnimator({
      seed: o.creature.id,
      motion: motionFor(o.creature.personalityCardId, o.creature.sliders),
      eyeStyle: o.creature.appearance.eyeStyle,
      mouthStyle: o.creature.appearance.mouthStyle,
    })
    const width = view.size.width > 0 ? view.size.width : 1
    view.scale.setScalar(1 / width)
    const root = new Group()
    root.name = 'ar-living-creature'
    root.add(view)
    const started = { v: null as number | null }
    let t0: number | null = null
    return {
      root,
      aspect: width,
      update(f: ArFrameContext) {
        root.visible = f.presence > 0.01
        const s = presenceScale(f.presence)
        root.scale.set(s, s, s)
        if (!root.visible) return
        t0 ??= f.tMs
        view.setPose(
          animator.update(f.tMs - t0, {
            pointer: { x: 0, y: 0 }, // stares out of the packaging, at whoever holds the phone
            emotion: o.getEmotion?.(),
            awake: true,
            cursed: o.creature.cursedVariant,
            speech: speechInputFor(o.getSpeech?.(), f.tMs, started),
            reducedMotion: f.reducedMotion,
          }),
        )
      },
      dispose() {
        view.dispose()
      },
    }
  }
}
