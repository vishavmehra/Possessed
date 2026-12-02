/**
 * Owner side of "Publish to the shelf": one small state machine over services/publish.ts.
 * The unpublish key (deleteToken) is kept in db.settings on THIS device only (publishRecordKey).
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { Creature, Product } from '@shared/schemas'
import {
  PublishError,
  clearPublishRecord,
  prepareCutout,
  publishClient,
  readPublishRecord,
  writePublishRecord,
  type PublishRecord,
} from '@/services/publish'
import { buildPublishInput } from './publishLib'

export type PublishPhase =
  /** reading the local record (a moment) */
  | { kind: 'checking' }
  | { kind: 'idle'; /** the record said published, the shelf says it is gone */ vanished?: boolean }
  /** step: 0 shrinking the cut-out, 1 uploading */
  | { kind: 'working'; step: 0 | 1; update: boolean; record: PublishRecord | null }
  | { kind: 'published'; record: PublishRecord }
  | { kind: 'unpublishing'; record: PublishRecord }
  | { kind: 'error'; error: PublishError; during: 'publish' | 'update' | 'unpublish'; record: PublishRecord | null }

const asPublishError = (e: unknown): PublishError => (e instanceof PublishError ? e : new PublishError('INVALID_INPUT', e instanceof Error && e.message ? e.message : 'The shelf could not take this creature.'))

export function usePublish(creature: Creature, product: Product, enabled = true) {
  const [phase, setPhase] = useState<PublishPhase>({ kind: 'checking' })
  const busy = useRef(false)
  const creatureId = creature.id

  // read the record once. The local record is the best knowledge until the shelf answers; if the shelf says the copy is
  // gone (a redeploy, a wiped bucket), the record is dropped and the owner is told, never left believing it is live.
  useEffect(() => {
    if (!enabled) return
    const ctl = new AbortController()
    ;(async () => {
      const record = await readPublishRecord(creatureId).catch(() => null)
      if (ctl.signal.aborted) return
      if (!record) return setPhase({ kind: 'idle' })
      setPhase({ kind: 'published', record })
      try {
        await publishClient.get(record.id, { signal: ctl.signal })
      } catch (e) {
        if (ctl.signal.aborted || !(e instanceof PublishError && e.code === 'NOT_FOUND')) return // offline: keep the record
        await clearPublishRecord(creatureId).catch(() => undefined)
        // only if nothing else (an unpublish, an update) moved the phase while the shelf was being asked
        setPhase((p) => (p.kind === 'published' && p.record.id === record.id ? { kind: 'idle', vanished: true } : p))
      }
    })()
    return () => ctl.abort()
  }, [creatureId, enabled])

  /** first publish, or (with a record) an in-place update that keeps the printed link working */
  const publish = useCallback(
    async (factKeys: string[], existing?: PublishRecord): Promise<boolean> => {
      if (busy.current) return false
      busy.current = true
      const update = Boolean(existing)
      try {
        setPhase({ kind: 'working', step: 0, update, record: existing ?? null })
        const cutout = await prepareCutout(product.cutout)
        const input = buildPublishInput(creature, product, factKeys, { w: cutout.w, h: cutout.h })
        setPhase({ kind: 'working', step: 1, update, record: existing ?? null })
        const r = await publishClient.publish(input, cutout.blob, existing ? { update: { id: existing.id, deleteToken: existing.deleteToken } } : {})
        const record: PublishRecord = { id: r.creature.id, deleteToken: r.deleteToken, publishedAt: new Date().toISOString(), factKeys: input.product.facts.map((f) => f.key) }
        try {
          await writePublishRecord(creatureId, record)
        } catch {
          // without the key nobody could ever take this copy down: do not leave it public
          if (!existing) await publishClient.unpublish(r.creature.id, r.deleteToken).catch(() => undefined)
          throw new PublishError('INVALID_INPUT', 'This browser would not save the unpublish key, so nothing was published.')
        }
        setPhase({ kind: 'published', record })
        return true
      } catch (e) {
        setPhase({ kind: 'error', error: asPublishError(e), during: update ? 'update' : 'publish', record: existing ?? null })
        return false
      } finally {
        busy.current = false
      }
    },
    [creature, product, creatureId],
  )

  const unpublish = useCallback(
    async (record: PublishRecord): Promise<boolean> => {
      if (busy.current) return false
      busy.current = true
      setPhase({ kind: 'unpublishing', record })
      try {
        try {
          await publishClient.unpublish(record.id, record.deleteToken)
        } catch (e) {
          // already gone counts as done
          if (!(e instanceof PublishError && e.code === 'NOT_FOUND')) throw e
        }
        await clearPublishRecord(creatureId)
        setPhase({ kind: 'idle' })
        return true
      } catch (e) {
        setPhase({ kind: 'error', error: asPublishError(e), during: 'unpublish', record })
        return false
      } finally {
        busy.current = false
      }
    },
    [creatureId],
  )

  /** leaves the error state: back to what is true (published when a record exists, else idle) */
  const dismiss = useCallback(() => setPhase((p) => (p.kind === 'error' ? (p.record ? { kind: 'published', record: p.record } : { kind: 'idle' }) : p)), [])

  return { phase, publish, unpublish, dismiss, record: phase.kind === 'published' || phase.kind === 'unpublishing' || phase.kind === 'working' || phase.kind === 'error' ? phase.record : null }
}
