import { useEffect, useState } from 'react'
import type { ImageRef } from '@shared/schemas'
import { db } from '@/services/db'

/** Resolve an ImageRef to a usable URL (object URLs are revoked on unmount / change). */
export function useImageUrl(ref: ImageRef | undefined | null): string | null {
  const [url, setUrl] = useState<string | null>(ref?.kind === 'url' ? ref.url : null)
  const key = ref ? (ref.kind === 'url' ? ref.url : ref.blobId) : ''
  useEffect(() => {
    if (!ref) return setUrl(null)
    if (ref.kind === 'url') return setUrl(ref.url)
    let objectUrl: string | null = null
    let cancelled = false
    db.blobs.get(ref.blobId).then((rec) => {
      if (cancelled || !rec) return
      objectUrl = URL.createObjectURL(rec.blob)
      setUrl(objectUrl)
    })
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
    const rec = await db.blobs.get(ref.blobId)
    if (!rec) throw new Error(`missing blob ${ref.blobId}`)
    // ponytail: object URL intentionally kept alive (textures may re-upload later); one per loaded creature.
    src = URL.createObjectURL(rec.blob)
  }
  const img = new Image()
  img.decoding = 'async'
  img.src = src
  await img.decode()
  return img
}
