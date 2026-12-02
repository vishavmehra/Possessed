import { useEffect, useState } from 'react'
import { loadReelLogo } from '@/engine/reel/brandKit'
import type { ReelLogo } from '@/engine/reel'

/**
 * The brand kit's logo as a decoded bitmap the reel renderer can draw, loaded ONCE per stored blob before the plan is
 * built (the plan then carries it, so the preview and the exported MP4 draw the same pixels). A missing blob, a
 * corrupt image or an unsupported browser resolves `undefined` and the reel keeps the wordmark.
 */
const decoded = new Map<string, ReelLogo>()

const readStored = async (blobId: string): Promise<Blob | undefined> => (await (await import('@/services/db')).db.blobs.get(blobId))?.blob

export async function loadBrandLogo(blobId: string, read: (id: string) => Promise<Blob | undefined> = readStored): Promise<ReelLogo | undefined> {
  const hit = decoded.get(blobId)
  if (hit) return hit
  try {
    const blob = await read(blobId)
    const logo = blob ? await loadReelLogo(blob) : undefined
    if (logo) decoded.set(blobId, logo)
    return logo
  } catch {
    return undefined
  }
}

/** Forget cached bitmaps (tests). */
export const clearBrandLogoCache = () => decoded.clear()

export function useBrandLogo(blobId: string | undefined): { logo: ReelLogo | undefined; pending: boolean } {
  const [done, setDone] = useState<{ id: string; logo: ReelLogo | undefined } | null>(null)
  useEffect(() => {
    if (!blobId) return
    let alive = true
    void loadBrandLogo(blobId).then((logo) => {
      if (alive) setDone({ id: blobId, logo })
    })
    return () => {
      alive = false
    }
  }, [blobId])
  if (!blobId) return { logo: undefined, pending: false }
  const hit = decoded.get(blobId)
  if (hit) return { logo: hit, pending: false }
  return done?.id === blobId ? { logo: done.logo, pending: false } : { logo: undefined, pending: true }
}
