/**
 * Live wall (feature N8): polls the Spirit Router's GET /whispers every 5 s while Live is on and the tab is visible,
 * stores new real questions in Dexie and reports which ids arrived this session. The poller, schedule, sanitising and
 * demo/live partitioning are the engine's (`@shared/whispers/live`); this hook only wires it to the browser.
 * Demo rows can never arrive (the engine rejects them) and never share a Dexie id with a live row.
 *
 * Two kinds of wall, one hook each (the page runs both and enables the one that fits the scope):
 *   'private'  your own products. Needs the router key; new questions are stored in Dexie (the dashboard counts them).
 *   'public'   the Demo Crypt products. The router lets anyone read these, so no key is ever sent; rows are only held
 *              in memory (other visitors' demo questions must not enter this browser's own Whispers), and the wall
 *              lists everything on the router, not only what arrived since the page opened.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Whisper } from '@shared/schemas'
import { createLiveWhispers, demoIdCollisions, mergeWhispers, type LiveArrival, type LiveFetchResult, type LiveStatus, type LiveWhispers } from '@shared/whispers/live'
import { db } from '@/services/db'
import { spirit } from '@/services/spirit'
import { C } from './copy'
import { keyFor, mergePublicRows, pickPollIds } from './view'

/** per product, per poll (the router caps GET /whispers at 50) */
const LIMIT = 50
/** arrivals kept on the wall */
const KEEP = 40
/**
 * The first poll of a Live session asks every product once, so questions that were already on the router are never
 * announced as new. Later polls ask at most LIVE_IDS_PER_POLL products (view.pickPollIds).
 * ponytail: a Crypt with more products than this sweeps only the first ones; their older rows could read as new on
 * a later poll. Add a router batch read (GET /whispers?productIds=) if Crypts grow that large.
 */
const FIRST_SWEEP_MAX = 24
/** a router row this close in time to a local row with the same product and question is that row (asked on this device) */
const SAME_ASK_MS = 2 * 60_000
const norm = (q: string) => q.toLowerCase().replace(/\s+/g, ' ').trim()

const OFF: LiveStatus = { phase: 'off', enabled: false, visible: true, failures: 0, source: 'none', lastOkAtMs: null, lastError: null, nextPollInMs: null }

export interface LiveWall {
  /** the user's switch (Live can still be held off by `allowed`) */
  on: boolean
  setOn: (on: boolean) => void
  status: LiveStatus
  /** questions that arrived during this Live session (newest 40) */
  arrivals: LiveArrival[]
  /** what the wall lists: the arrivals (private) or everything the router holds for the demo products (public) */
  rows: LiveArrival[]
  arrivedIds: ReadonlySet<string>
  token: string
  setToken: (t: string) => void
  /** re-arm after a wrong key (the engine blocks until Live is switched off and on) */
  retryKey: () => void
  saveError: boolean
  /** the latest poll hit the router's per-product cap (50 newest) */
  truncated: boolean
}

export function useLiveWall({
  kind = 'private',
  productIds,
  liveRows,
  demoRows,
  allowed,
  announce,
}: {
  kind?: 'public' | 'private'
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
  const [recent, setRecent] = useState<LiveArrival[]>([])
  const [token, setToken] = useState('')
  const [saveError, setSaveError] = useState(false)
  const [truncated, setTruncated] = useState(false)
  const cursor = useRef(0)

  // Read by the long-lived poller without re-creating it.
  const ref = useRef({ productIds, liveRows, demoRows, token, announce })
  useEffect(() => {
    ref.current = { productIds, liveRows, demoRows, token, announce }
  }, [productIds, liveRows, demoRows, token, announce])
  const pollerRef = useRef<LiveWhispers | null>(null)

  useEffect(() => {
    const fetchAll = async (): Promise<LiveFetchResult> => {
      const all = ref.current.productIds
      const typed = ref.current.token.trim() || undefined
      if (all.length === 0) return { ok: false, reason: 'no_products' }
      const first = (pollerRef.current?.getSession()?.polls ?? 0) === 0
      const hot = new Set(ref.current.liveRows.map((w) => w.productId))
      const ids = first ? all.slice(0, FIRST_SWEEP_MAX) : pickPollIds(all, hot, cursor.current++)
      const rows: unknown[] = []
      let truncated = false
      for (const pid of ids) {
        // the key only ever goes with a product that needs it: demo products are public
        const r = await spirit.listWhispers(pid, { token: keyFor(kind, pid, typed), limit: LIMIT })
        if (r.mode !== 'live') {
          const fatal = r.fallbackReason === 'http_401' || r.fallbackReason === 'http_403'
          // slowed down mid-round: keep what arrived, the rest is asked on a later round (never on the first sweep)
          if (r.fallbackReason === 'rate_limited' && !first && rows.length > 0) break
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
      // public wall: the visitor's own shared question is on the wall too, so nothing is "already known"
      knownLiveIds: kind === 'public' ? [] : ref.current.liveRows.map((w) => w.id),
      visible: document.visibilityState === 'visible',
    })
    pollerRef.current = poller
    const unsub = poller.subscribe((e) => {
      if (e.type === 'status') {
        setStatus(e.status)
        return
      }
      if (e.truncated) setTruncated(true)
      if (kind === 'public') {
        setRecent((prev) => mergePublicRows(prev, e.rows, e.arrivals, Date.now(), KEEP))
        if (e.arrivals.length > 0) {
          setArrivals((prev) => [...e.arrivals, ...prev].slice(0, KEEP))
          ref.current.announce(C.live.arrived(e.arrivals.length))
        }
        return
      }
      // Never overwrite a local row: a question asked on this device keeps its stored answer (router rows carry none).
      const liveRows = ref.current.liveRows
      const local = new Set(liveRows.map((w) => w.id))
      const clash = new Set(demoIdCollisions(mergeWhispers(e.rows, ref.current.demoRows)))
      // the same ask under a local id (Haunt re-keys to the router id, this covers a re-key that has not landed or failed)
      const sameAsk = (w: Whisper) =>
        liveRows.some((l) => l.productId === w.productId && norm(l.question) === norm(w.question) && Math.abs(Date.parse(l.createdAt) - Date.parse(w.createdAt)) < SAME_ASK_MS)
      const put = e.rows.filter((w) => !local.has(w.id) && !clash.has(w.id) && !sameAsk(w))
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
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `kind` is fixed for the life of a wall
  }, [])

  const enabled = on && allowed
  useEffect(() => {
    pollerRef.current?.setEnabled(enabled)
    if (!enabled) setTruncated(false)
  }, [enabled])

  const retryKey = useCallback(() => {
    const p = pollerRef.current
    if (!p) return
    p.setEnabled(false)
    p.setEnabled(true)
  }, [])

  const arrivedIds = useMemo(() => new Set(arrivals.map((a) => a.id)), [arrivals])
  return { on, setOn, status: enabled ? status : { ...OFF, visible: status.visible }, arrivals, rows: kind === 'public' ? recent : arrivals, arrivedIds, token, setToken, retryKey, saveError, truncated: enabled && truncated }
}
