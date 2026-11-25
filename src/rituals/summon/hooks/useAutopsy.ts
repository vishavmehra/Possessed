/**
 * Product Autopsy data for the Summon specimen label (feature-109). Everything here comes from this session's real
 * pipeline result: the cutout and mask blobs, the polygon, the face anchor and the original photo bitmap.
 *
 * Two stages, so typing in the dossier never rebuilds the heavy parts:
 *  1. assets (once per isolation result): blob URLs, the photo cropped to the cutout box, the decoded cutout alpha.
 *  2. model (once per anchor or personality change): `buildAutopsy`, memoised.
 * The engine is imported lazily so the mesh and tracer code stays out of the Summon entry chunk.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import type { Creature, FaceAnchor, PersonalityId } from '@shared/schemas'
import type { AlphaMask } from '@/engine/rig/mesh'
import type { AutopsyModel } from '@/engine/autopsy'
import type { SummonResult } from '@/engine/vision'
import { buildCreature, buildProduct, type Draft } from '../lib/draft'
import { clampBox } from '../lib/autopsy'
import type { SummonController } from '../state/useSummon'

type Engine = typeof import('@/engine/autopsy')

interface Assets {
  engine: Engine
  alpha: AlphaMask
  accent: string
  urls: { cutout: string; mask: string; photo: string }
  size: { w: number; h: number }
  polygon: SummonResult['polygon']
}

export type AutopsyData =
  | { status: 'building' }
  | { status: 'failed'; message: string }
  | { status: 'ready'; model: AutopsyModel; urls: Assets['urls']; size: Assets['size'] }

/** The photo, cropped to the cutout box, as a JPEG blob. Reads the working-size bitmap the pipeline ran on. */
async function cropPhoto(bitmap: ImageBitmap, box: SummonResult['cutoutBox']): Promise<Blob> {
  const c = clampBox(box, { w: bitmap.width, h: bitmap.height })
  const canvas = document.createElement('canvas')
  canvas.width = c.w
  canvas.height = c.h
  const g = canvas.getContext('2d')
  if (!g) throw new Error('The photo could not be cropped.')
  g.drawImage(bitmap, c.x, c.y, c.w, c.h, 0, 0, c.w, c.h)
  return new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('The photo could not be cropped.'))), 'image/jpeg', 0.88))
}

/** Stage 1. `enabled` stays false during the lift-off so the decode never competes with the signature moment. */
function useAssets(enabled: boolean, result: SummonResult | null, bitmap: ImageBitmap | null): Assets | 'failed' | null {
  const [assets, setAssets] = useState<Assets | 'failed' | null>(null)
  useEffect(() => {
    if (!enabled || !result || !bitmap) return setAssets(null)
    let cancelled = false
    const urls: string[] = []
    const url = (b: Blob) => {
      const u = URL.createObjectURL(b)
      urls.push(u)
      return u
    }
    void (async () => {
      try {
        const [engine, source] = await Promise.all([import('@/engine/autopsy'), import('@/engine/creature/source')])
        const cut = await createImageBitmap(result.cutoutBlob)
        const alpha = source.extractAlphaMask(cut, engine.CREATURE_RIG_PRESETS.high.maskMaxDim)
        cut.close()
        const photo = await cropPhoto(bitmap, result.cutoutBox)
        if (cancelled) return
        setAssets({
          engine,
          alpha,
          accent: result.accent,
          urls: { cutout: url(result.cutoutBlob), mask: url(result.maskBlob), photo: url(photo) },
          size: result.size,
          polygon: result.polygon,
        })
      } catch {
        if (!cancelled) setAssets('failed')
      }
    })()
    return () => {
      cancelled = true
      urls.forEach((u) => URL.revokeObjectURL(u))
    }
  }, [enabled, result, bitmap])
  return assets
}

/**
 * `isDemo` follows the photo source (the bundled example is demo data). Name edits never rebuild the model: the
 * screen shows the live name itself.
 */
export function useAutopsy(ctl: SummonController, d: Draft, enabled: boolean): AutopsyData {
  const { state } = ctl
  const assets = useAssets(enabled, state.result, state.source?.img.bitmap ?? null)
  const dRef = useRef(d)
  dRef.current = d
  const isDemo = state.source?.kind === 'example'
  const anchor: FaceAnchor = d.anchor
  const personalityId: PersonalityId = d.personalityId

  return useMemo<AutopsyData>(() => {
    if (!assets) return { status: 'building' }
    if (assets === 'failed') return { status: 'failed', message: 'The cutout could not be read back.' }
    try {
      const now = new Date(0).toISOString()
      // a throwaway record with the same recipe as the save path; a blank category must not break the autopsy
      const base = dRef.current
      const safe: Draft = base.fields.category.value.trim() ? base : { ...base, fields: { ...base.fields, category: { ...base.fields.category, value: 'specimen' } } }
      const product = buildProduct(
        { ...safe, anchor },
        {
          id: 'summon_autopsy',
          now,
          cutout: { kind: 'url', url: assets.urls.cutout },
          mask: { kind: 'url', url: assets.urls.mask },
          original: { kind: 'url', url: assets.urls.photo },
          size: assets.size,
          isDemo,
        },
      )
      const creature: Creature = buildCreature({ ...dRef.current, name: 'specimen', personalityId }, { id: 'summon_autopsy_creature', productId: product.id, now, accent: assets.accent, isDemo })
      const model = assets.engine.buildAutopsy({ product, creature, alphaMask: assets.alpha, polygon: assets.polygon })
      return { status: 'ready', model, urls: assets.urls, size: assets.size }
    } catch (e) {
      return { status: 'failed', message: e instanceof Error ? e.message : 'The autopsy failed.' }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assets, anchor, personalityId, isDemo])
}
