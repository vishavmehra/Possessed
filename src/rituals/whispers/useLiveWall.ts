/**
 * Live wall (feature N8): polls the Spirit Router's GET /whispers every 5 s while Live is on and the tab is visible,
 * stores new real questions in Dexie and reports which ids arrived this session. The poller, schedule, sanitising and
 * demo/live partitioning are the engine's (`@shared/whispers/live`); this hook only wires it to the browser.
 * Demo rows can never arrive (the engine rejects them) and never share a Dexie id with a live row.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Whisper } from '@shared/schemas'
import { createLiveWhispers, demoIdCollisions, mergeWhispers, type LiveArrival, type LiveFetchResult, type LiveStatus, type LiveWhispers } from '@shared/whispers/live'
import { db } from '@/services/db'
import { spirit } from '@/services/spirit'
import { C } from './copy'

/** per product, per poll (the router caps GET /whispers at 50) */
const LIMIT = 50
/** arrivals kept on the wall */
const KEEP = 40

const OFF: LiveStatus = { phase: 'off', enabled: false, visible: true, failures: 0, source: 'none', lastOkAtMs: null, lastError: null, nextPollInMs: null }

export interface LiveWall {
  /** the user's switch (Live can still be held off by `allowed`) */
  on: boolean
  setOn: (on: boolean) => void
  status: LiveStatus
  arrivals: LiveArrival[]
  arrivedIds: ReadonlySet<string>
  token: string
  setToken: (t: string) => void
  /** re-arm after a wrong key (the engine blocks until Live is switched off and on) */
  retryKey: () => void
  saveError: boolean
}

export function useLiveWall({
  productIds,
  liveRows,
  demoRows,
  allowed,
  announce,
}: {
  productIds: readonly string[]
  liveRows: readonly Whisper[]
  demoRows: readonly Whisper[]
  /** false in the demo dataset, offline, or when storage is blocked */
  allowed: boolean
  announce: (m: string) => void
}): LiveWall {
  // On by default: the wall is the point of the live source. It still only polls when llowed (live source, online, storage open).
  const [on, setOn] = useState(true)
  const [status, setStatus] = useState<LiveStatus>(OFF)
  const [arrivals, setArrivals] = useState<LiveArrival[]>([])
  const [token, setToken] = useState('')
  const [saveError, setSaveError] = useState(false)

  // Read by the long-lived poller without re-creating it.
  const ref = useRef({ productIds, liveRows, demoRows, token, announce })
  useEffect(() => {
    ref.current = { productIds, liveRows, demoRows, token, announce }
  }, [productIds, liveRows, demoRows, token, announce])
  const pollerRef = useRef<LiveWhispers | null>(null)

  useEffect(() => {
    const fetchAll = async (): Promise<LiveFetchResult> => {
      const ids = ref.current.productIds
      const tok = ref.current.token.trim() || undefined
      if (ids.length === 0) return { ok: false, reason: 'no_products' }
      const rows: unknown[] = []
      let truncated = false
      for (const pid of ids) {
        const r = await spirit.listWhispers(pid, { token: tok, limit: LIMIT })
        if (r.mode !== 'live') {
          const fatal = r.fallbackReason === 'http_401' || r.fallbackReason === 'http_403'
          return { ok: false, reason: r.fallbackReason ?? 'offline', fatal }
        }
        rows.push(...r.data.whispers)
        truncated ||= r.data.truncated
      }
      return { ok: true, rows, truncated }
    }
    const poller = createLiveWhispers({
      fetch: fetchAll,
      timers: { setTimeout: (fn, ms) => window.setTimeout(fn, ms), clearTimeout: (h) => window.clearTimeout(h as number) },
      now: Date.now,
      knownLiveIds: ref.current.liveRows.map((w) => w.id),
      visible: document.visibilityState === 'visible',
    })
    pollerRef.current = poller
    const unsub = poller.subscribe((e) => {
      if (e.type === 'status') {
        setStatus(e.status)
        return
      }
      // Never overwrite a local row: a question asked on this device keeps its stored answer (router rows carry none).
      const local = new Set(ref.current.liveRows.map((w) => w.id))
      const clash = new Set(demoIdCollisions(mergeWhispers(e.rows, ref.current.demoRows)))
      const put = e.rows.filter((w) => !local.has(w.id) && !clash.has(w.id))
      if (put.length > 0) {
        db.whispers.bulkPut(put).then(
          () => setSaveError(false),
          () => {
            setSaveError(true)
            ref.current.announce(C.live.saveFailed)
          },
        )
      }
      if (e.arrivals.length > 0) {
        setArrivals((prev) => [...e.arrivals, ...prev].slice(0, KEEP))
        ref.current.announce(C.live.arrived(e.arrivals.length))
      }
    })
    const vis = () => poller.setVisible(document.visibilityState === 'visible')
    document.addEventListener('visibilitychange', vis)
    return () => {
      document.removeEventListener('visibilitychange', vis)
      unsub()
      poller.stop()
      pollerRef.current = null
    }
  }, [])

  const enabled = on && allowed
  useEffect(() => {
    pollerRef.current?.setEnabled(enabled)
  }, [enabled])

  const retryKey = useCallback(() => {
    const p = pollerRef.current
    if (!p) return
    p.setEnabled(false)
    p.setEnabled(true)
  }, [])

  const arrivedIds = useMemo(() => new Set(arrivals.map((a) => a.id)), [arrivals])
  return { on, setOn, status: enabled ? status : { ...OFF, visible: status.visible }, arrivals, arrivedIds, token, setToken, retryKey, saveError }
}
