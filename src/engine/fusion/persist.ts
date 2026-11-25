/**
 * Persist a successful FusionResult. runFusion itself never writes: only call this after the user accepts the result.
 * Writes blobs -> product -> creature -> fusion; if any step throws, everything written so far is removed again
 * (the parents are never touched either way) and the original error is rethrown.
 * The default store is Dexie + the Crypt store, loaded lazily so this module stays importable in node tests.
 */
import type { Creature, Fusion, Product } from '@shared/schemas'
import type { FusionResult } from './runFusion'

export type FusionStoreKind = 'blob' | 'product' | 'creature' | 'fusion'

export interface FusionStore {
  putBlob(id: string, blob: Blob): Promise<void>
  putProduct(p: Product): Promise<void>
  putCreature(c: Creature): Promise<void>
  putFusion(f: Fusion): Promise<void>
  remove(kind: FusionStoreKind, id: string): Promise<void>
}

async function dexieStore(): Promise<FusionStore> {
  const [{ db, nowIso }, { useCrypt }] = await Promise.all([import('@/services/db'), import('@/state/crypt')])
  return {
    putBlob: async (id, blob) => {
      await db.blobs.put({ id, blob, mime: blob.type || 'image/png', createdAt: nowIso() })
    },
    putProduct: (p) => useCrypt.getState().upsertProduct(p),
    putCreature: (c) => useCrypt.getState().upsertCreature(c),
    putFusion: async (f) => {
      await db.fusions.put(f)
    },
    remove: async (kind, id) => {
      if (kind === 'blob') await db.blobs.delete(id)
      else if (kind === 'fusion') await db.fusions.delete(id)
      else if (kind === 'creature') await useCrypt.getState().removeCreature(id)
      else {
        await db.products.delete(id)
        useCrypt.setState((s) => ({ products: Object.fromEntries(Object.entries(s.products).filter(([k]) => k !== id)) }))
      }
    },
  }
}

export async function persistFusion(r: FusionResult, store?: FusionStore): Promise<void> {
  const st = store ?? (await dexieStore())
  const done: Array<[FusionStoreKind, string]> = []
  const step = async (kind: FusionStoreKind, id: string, write: () => Promise<void>) => {
    await write()
    done.push([kind, id])
  }
  try {
    await step('blob', r.cutoutBlobId, () => st.putBlob(r.cutoutBlobId, r.cutoutBlob))
    await step('blob', r.maskBlobId, () => st.putBlob(r.maskBlobId, r.maskBlob))
    await step('product', r.product.id, () => st.putProduct(r.product))
    await step('creature', r.creature.id, () => st.putCreature(r.creature))
    await step('fusion', r.fusion.id, () => st.putFusion(r.fusion))
  } catch (e) {
    for (const [kind, id] of done.reverse()) await st.remove(kind, id).catch(() => undefined)
    throw e
  }
}
