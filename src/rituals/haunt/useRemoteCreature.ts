/**
 * Shopper side: a creature that is not in this device's Crypt but may be on the shelf. Fetches the public snapshot and
 * its cut-out picture and turns them into a Creature + Product (publishLib.snapshotToSubject). Nothing is stored on this
 * device, so an unpublished creature disappears on the next scan instead of lingering in a cache.
 */
import { useCallback, useEffect, useState } from 'react'
import type { Creature, Product } from '@shared/schemas'
import { PublishError, publishClient } from '@/services/publish'
import { snapshotToSubject } from './publishLib'

export type RemoteState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; creature: Creature; product: Product }
  /** unpublished by its owner, or never published */
  | { status: 'gone' }
  | { status: 'offline' }
  | { status: 'error'; message: string }

export function useRemoteCreature(id: string, enabled: boolean) {
  const [state, setState] = useState<RemoteState>({ status: 'idle' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!enabled) return setState({ status: 'idle' })
    const ctl = new AbortController()
    let objectUrl: string | null = null
    setState({ status: 'loading' })
    ;(async () => {
      try {
        const pc = await publishClient.get(id, { signal: ctl.signal })
        const blob = await publishClient.image(id, { signal: ctl.signal, version: pc.createdAt })
        if (ctl.signal.aborted) return
        // a blob URL is same-origin to the page, so the tracker can read its pixels whatever origin serves the API
        objectUrl = URL.createObjectURL(blob)
        setState({ status: 'ready', ...snapshotToSubject(pc, objectUrl) })
      } catch (e) {
        if (ctl.signal.aborted) return
        if (e instanceof PublishError && e.code === 'NOT_FOUND') return setState({ status: 'gone' })
        // a phone with no signal and a server with no shelf look the same to a shopper: out of reach, try again
        if (e instanceof PublishError && (e.code === 'OFFLINE' || e.code === 'UNAVAILABLE')) return setState({ status: 'offline' })
        setState({ status: 'error', message: e instanceof PublishError ? e.message : 'The shelf could not be read.' })
      }
    })()
    return () => {
      ctl.abort()
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [id, enabled, attempt])

  const retry = useCallback(() => setAttempt((n) => n + 1), [])
  return { state, retry }
}
