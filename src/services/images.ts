import { useEffect, useState } from 'react'
import type { ImageRef } from '@shared/schemas'

/**
 * Reads a stored blob. `@/services/db` (and so Dexie, ~31 kB gz) is imported on first use, not at module load,
 * because the shell (SpecimenChip) imports this file on the startup path. Same pattern as `dexieStorage` in state/crypt.
 */
async function readBlob(blobId: string): Promise<Blob | undefined> {
  const { db } = await import('@/services/db')
  return (await db.blobs.get(blobId))?.blob
}

/** Resolve an ImageRef to a usable URL (object URLs are revoked on unmount / change). */
export function useImageUrl(ref: ImageRef | undefined | null): string | null {
  const [url, setUrl] = useState<string | null>(ref?.kind === 'url' ? ref.url : null)
  const key = ref ? (ref.kind === 'url' ? ref.url : ref.blobId) : ''
  useEffect(() => {
    if (!ref) return setUrl(null)
    if (ref.kind === 'url') return setUrl(ref.url)
    let objectUrl: string | null = null
    let cancelled = false
    readBlob(ref.blobId)
      .then((blob) => {
        if (cancelled || !blob) return
        objectUrl = URL.createObjectURL(blob)
        setUrl(objectUrl)
      })
      // storage unavailable: no image (callers already render their no-image state for a null url)
      .catch(() => undefined)
    return () => {
      cancelled = true
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return url
}

/** Load an ImageRef as a decoded HTMLImageElement (for canvas / WebGL textures). */
export async function loadImage(ref: ImageRef): Promise<HTMLImageElement> {
  let src: string
  if (ref.kind === 'url') src = ref.url
  else {
    const blob = await readBlob(ref.blobId)
    if (!blob) throw new Error(`missing blob ${ref.blobId}`)
    // ponytail: object URL intentionally kept alive (textures may re-upload later); one per loaded creature.
    src = URL.createObjectURL(blob)
  }
  const img = new Image()
  img.decoding = 'async'
  img.src = src
  await img.decode()
  return img
}
