/**
 * Creature Codex `/codex` (F36) with the Haunted Calling Card (F48) and Exorcise / Exorcism (F39, F43).
 * URL is the only UI state: ?f=<filter> ?s=<sort> ?c=<creatureId> (detail). Local only: IndexedDB, no network.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router'
import { useAmbience, useSfx } from '@/engine/audio'
import { EmptyState } from '@/components/ui/EmptyState'
import { RitualLoader } from '@/components/ui/RitualLoader'
import { StickerButton } from '@/components/ui/StickerButton'
import { ExorcismHost } from './rites'
import { CodexDetail } from './CodexDetail'
import { CodexShelf } from './CodexShelf'
import { applyFilter, applySort, parseFilter, parseSort, type FilterId, type SortId } from './codexModel'
import { useCodexData } from './useCodexData'

const ACTIVE_KEY = 'possessed.activeCreature' // read by the HUD specimen chip (layout owner; see request R6)

export default function CodexPage() {
  useAmbience('crypt')
  const play = useSfx()
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const location = useLocation()
  const data = useCodexData()
  const filter = parseFilter(params.get('f'))
  const sort = parseSort(params.get('s'))
  const openId = params.get('c')
  const [focusId, setFocusId] = useState<string | null>(null)
  const [backId, setBackId] = useState<string | null>(null)
  const lastOpenId = useRef<string | null>(null)
  const skipRefocus = useRef(false)
  const backTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const update = useCallback(
    (patch: Record<string, string | null>, opts: { replace?: boolean; state?: unknown } = {}) => {
      const next = new URLSearchParams(params)
      for (const [k, v] of Object.entries(patch)) {
        if (v === null) next.delete(k)
        else next.set(k, v)
      }
      setParams(next, { replace: opts.replace, state: opts.state, preventScrollReset: true })
    },
    [params, setParams],
  )

  const open = useCallback(
    (id: string) => {
      play('cardFlip', { intensity: 0.5 })
      update({ c: id }, { replace: Boolean(openId), state: { fromShelf: true } })
      window.scrollTo({ top: 0 })
    },
    [openId, play, update],
  )

  const leaveDetail = useCallback(
    (refocus: boolean) => {
      if (!refocus) skipRefocus.current = true
      if ((location.state as { fromShelf?: boolean } | null)?.fromShelf) navigate(-1)
      else update({ c: null }, { replace: true })
    },
    [location.state, navigate, openId, update],
  )
  const close = useCallback(() => leaveDetail(true), [leaveDetail])

  useEffect(() => {
    if (openId) {
      lastOpenId.current = openId
      return
    }
    const gone = lastOpenId.current
    lastOpenId.current = null
    if (!gone) return
    if (skipRefocus.current) skipRefocus.current = false
    else setFocusId(gone)
  }, [openId])

  useEffect(
    () => () => {
      if (backTimer.current) clearTimeout(backTimer.current)
    },
    [],
  )
  const onResurrected = useCallback((id: string) => {
    setFocusId(id)
    setBackId(id)
    if (backTimer.current) clearTimeout(backTimer.current)
    backTimer.current = setTimeout(() => {
      setBackId(null)
      backTimer.current = null
    }, 2600)
  }, [])

  // Feed the HUD specimen chip (sessionStorage contract of useActiveSpecimen).
  useEffect(() => {
    if (!openId) return
    try {
      sessionStorage.setItem(ACTIVE_KEY, openId)
    } catch {
      /* storage blocked: the chip falls back to the newest creature */
    }
  }, [openId])

  const shelf = useMemo(() => applySort(applyFilter(data.rows, filter, data.now), sort), [data.rows, filter, sort, data.now])
  const row = openId ? (data.rows.find((r) => r.creature.id === openId) ?? null) : null

  let content: ReactNode
  if (openId && data.status !== 'ready')
    content = (
      <div className="grid min-h-[calc(100dvh-var(--shell-inset-top)-var(--shell-inset-bottom))] place-items-center px-(--gutter)">
        <RitualLoader label="Preparing the creature engine…" />
      </div>
    )
  else if (openId && !row)
    content = (
      <div className="px-(--gutter) pt-10">
        <h1 className="sr-only">Specimen not found</h1>
        <EmptyState
          title="Specimen not found"
          description="This creature is not in the Codex on this device. It may have been banished, or the link points somewhere else."
          sigil="codex"
          size="lg"
          actions={
            <StickerButton variant="secondary" onClick={() => update({ c: null }, { replace: true })}>
              Back to the shelf
            </StickerButton>
          }
        />
      </div>
    )
  else if (row)
    content = <CodexDetail row={row} shelf={shelf.some((r) => r.creature.id === row.creature.id) ? shelf : [row, ...shelf]} all={data.rows} onClose={close} onSelect={open} />
  else
    content = (
      <CodexShelf
        status={data.status}
        rows={data.rows}
        counts={data.counts}
        now={data.now}
        filter={filter}
        sort={sort}
        onFilter={(f: FilterId) => update({ f: f === 'all' ? null : f }, { replace: true })}
        onSort={(s: SortId) => update({ s: s === 'newest' ? null : s }, { replace: true })}
        onOpen={open}
        ownCount={data.ownCount}
        createdCount={data.createdCount}
        focusId={focusId}
        backId={backId}
        onFocused={() => setFocusId(null)}
        retry={data.retry}
        retrying={data.retrying}
      />
    )

  // The host stays mounted at the same position across views so a running rite never restarts.
  return (
    <>
      {content}
      <ExorcismHost
        onRitualStart={(id) => {
          // the detail stage unmounts (animation + audio stop) before the rite begins; focus stays on the rite
          if (openId === id) leaveDetail(false)
        }}
        onResurrected={onResurrected}
        onCommitted={(id) => setFocusId(id)}
      />
    </>
  )
}
