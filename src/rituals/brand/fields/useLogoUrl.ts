import { useEffect, useState } from 'react'
import { useImageUrl } from '@/services/images'
import type { LogoDraft } from '../brandDraft'

/**
 * A displayable URL for a logo that is either already stored (blob id) or freshly chosen (in-memory Blob).
 * The object URL is created inside the effect so React StrictMode's mount, unmount, mount cannot leave a revoked URL behind.
 */
export function useLogoUrl(logo: LogoDraft | null): string | null {
  const storedUrl = useImageUrl(logo && 'blobId' in logo ? { kind: 'blob', blobId: logo.blobId } : null)
  const pending = logo && 'blob' in logo ? logo.blob : null
  const [pendingUrl, setPendingUrl] = useState<string | null>(null)
  useEffect(() => {
    if (!pending) {
      setPendingUrl(null)
      return
    }
    const url = URL.createObjectURL(pending)
    setPendingUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [pending])
  return pending ? pendingUrl : storedUrl
}
