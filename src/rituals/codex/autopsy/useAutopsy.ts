import { useEffect, useState } from 'react'
import type { Creature, Product } from '@shared/schemas'
import type { AutopsyModel } from '@/engine/autopsy'
import type { RigMesh } from '@/engine/rig/mesh'
import { loadImage } from '@/services/images'

export type AutopsyState = { kind: 'idle' } | { kind: 'loading' } | { kind: 'ready'; model: AutopsyModel } | { kind: 'error'; message: string }

/**
 * Builds the Product Autopsy model once per creature (and again when the live rig arrives, so the wireframe is the
 * mesh being rendered). Decodes the stored cutout's alpha with the same preset the stage uses. The engine is
 * lazy-loaded: the scrub costs nothing until the detail view asks for it (`enabled`).
 */
export function useAutopsy(opts: { creature: Creature; product: Product | null; rig: RigMesh | null; quality: 'high' | 'low'; enabled: boolean }): AutopsyState {
  const { creature, product, rig, quality, enabled } = opts
  const [state, setState] = useState<AutopsyState>({ kind: 'idle' })

  useEffect(() => {
    if (!enabled) return
    let live = true
    // keep the current model while the live rig refines it; a different creature starts from scratch
    setState((s) => (s.kind === 'ready' && s.model.creatureId === creature.id ? s : { kind: 'loading' }))
    ;(async () => {
      const [autopsy, source] = await Promise.all([import('@/engine/autopsy'), import('@/engine/creature/source')])
      let alphaMask = null
      if (product) {
        try {
          const img = await loadImage(product.cutout)
          alphaMask = source.extractAlphaMask(img, autopsy.CREATURE_RIG_PRESETS[quality].maskMaxDim)
        } catch {
          // an undecodable cutout is reported by the model as missing layers, never drawn
          alphaMask = null
        }
      }
      const model = autopsy.buildAutopsy({ product, creature, alphaMask, rig, quality })
      if (live) setState({ kind: 'ready', model })
    })().catch((e: unknown) => {
      if (live) setState({ kind: 'error', message: e instanceof Error ? e.message : 'The autopsy could not be prepared.' })
    })
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, creature.id, creature.updatedAt, product?.id, rig, quality])

  return state
}
