import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { useBlocker } from 'react-router'
import gsap from 'gsap'
import { useGSAP } from '@gsap/react'
import { Megaphone, MessageSquareText, Plus, Square } from 'lucide-react'
import { Chip } from '@/components/ui/Chip'
import { EmptyState } from '@/components/ui/EmptyState'
import { IconButton } from '@/components/ui/IconButton'
import { Panel } from '@/components/ui/Panel'
import { RitualLoader } from '@/components/ui/RitualLoader'
import { SectionHeading } from '@/components/ui/SectionHeading'
import { Stamp } from '@/components/ui/Stamp'
import { StickerButton, StickerLink } from '@/components/ui/StickerButton'
import { toast } from '@/components/ui/Toaster'
import { VisuallyHidden } from '@/components/ui/VisuallyHidden'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { useMediaQuery } from '@/components/ui/hooks'
import { useAmbience, useDuck } from '@/engine/audio'
import type { OrderMode, SeanceMode } from '@/engine/seance'
import { useSpiritStatus } from '@/services/spirit'
import { useReducedMotion } from '@/state/session'
import { gsapEase } from '@/styles/motion'
import { cn } from '@/lib/utils'
import { COPY, endDisabledReason, statusLabel, tableStatusLine, type TransportAction } from './copy'
import { CreaturePicker } from './CreaturePicker'
import { InterjectForm, ModeratorPanel, RulesEditor, TopicEditor, TransportMain, focusTransportSoon } from './ModeratorBar'
import { MobileStage } from './MobileStage'
import type { SeatHandlers } from './Seat'
import type { FlameState } from './TableArt'
import { TableStage } from './TableStage'
import { SrLog, Transcript } from './Transcript'
import { transcriptToText } from './transcriptExport'
import { useSeanceTable, type TableOptions } from './useSeanceTable'
import './seance.css'

gsap.registerPlugin(useGSAP)

export interface SeanceRoomProps {
  options: TableOptions
  notices: string[]
  onConvene(next: { ids: string[]; topic: string; mode: SeanceMode; orderMode: OrderMode }): void
  /** focus the table after "Convene a new séance" */
  focusTable?: boolean
}

export function SeanceRoom({ options, notices, onConvene, focusTable }: SeanceRoomProps) {
  const table = useSeanceTable(options)
  const { session, stage, seats } = table
  const reduced = useReducedMotion()
  const isMd = useMediaQuery('(min-width: 768px)')
  const isLg = useMediaQuery('(min-width: 1024px)')
  const spiritStatus = useSpiritStatus()
  const roomRef = useRef<HTMLElement>(null)
  const [picker, setPickerState] = useState(false)
  // the picker has no trigger element (it opens from several buttons), so remember who opened it and give focus back on close
  const openerRef = useRef<HTMLElement | null>(null)
  const setPicker = useCallback((open: boolean) => {
    if (open && document.activeElement instanceof HTMLElement && document.activeElement !== document.body) openerRef.current = document.activeElement
    setPickerState(open)
  }, [])
  const [sayOpen, setSayOpen] = useState(false)
  const [railOpen, setRailOpen] = useState(false)

  const ended = session.status === 'ended'
  const roundOver = table.roundEnd !== null && session.status === 'idle'
  const flame: FlameState = ended ? 'out' : session.status === 'running' ? 'lit' : session.status === 'paused' ? 'low' : session.round > 0 ? 'low' : 'unlit'
  const canAdd = table.canAdd
  const addReason = ended ? COPY.moderator.ended : session.creatures.length >= table.maxSeats ? COPY.tableFull : undefined

  useAmbience('seance')
  useDuck(stage.speakingId !== null)

  /* ───────── the begin ritual: GSAP owns only the SVG ring, the candle and the dimmer ───────── */
  useGSAP(
    () => {
      if (!table.ritualKey || reduced) return
      const tl = gsap.timeline()
      // the room goes dark, the ring is drawn, the candle catches, then the dark lifts and the eyes open (the conductor
      // holds the first speaker until RITUAL_MS, so a frame at 0.6 s differs from both idle and running)
      tl.fromTo('.seance-dim', { opacity: 0.85 }, { opacity: 0, duration: 1.2, ease: gsapEase.inOut }, 0)
        .fromTo('.seance-ring-draw', { strokeDashoffset: 1 }, { strokeDashoffset: 0, duration: 0.8, ease: gsapEase.drawer }, 0.05)
        .fromTo('.seance-candle', { scale: 0.6, opacity: 0.2 }, { scale: 1, opacity: 1, duration: 0.5, ease: gsapEase.overshoot, transformOrigin: '50% 100%' }, 0.45)
        .fromTo('.seance-ring-pulse', { opacity: 0.9 }, { opacity: 0, duration: 0.6, ease: gsapEase.out }, 0.85)
    },
    { scope: roomRef, dependencies: [table.ritualKey, reduced], revertOnUpdate: true },
  )

  useEffect(() => {
    if (focusTable && table.ready) roomRef.current?.querySelector<HTMLElement>('[data-seance-stage]')?.focus({ preventScroll: true })
  }, [focusTable, table.ready])

  /* ───────── leaving with an unsaved transcript ───────── */
  const blocker = useBlocker(({ currentLocation, nextLocation }) => table.dirty && currentLocation.pathname !== nextLocation.pathname)

  /* ───────── transcript export ───────── */
  const plain = useCallback(() => transcriptToText(session, new Date()), [session])
  const copy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(plain())
      table.markExported()
      toast.success(COPY.transcript.copied)
    } catch {
      toast.error(COPY.transcript.copyFailed)
    }
  }, [plain, table])
  const save = useCallback(() => {
    try {
      const url = URL.createObjectURL(new Blob([plain()], { type: 'text/plain;charset=utf-8' }))
      const a = document.createElement('a')
      a.href = url
      a.download = `seance-transcript-${new Date().toISOString().slice(0, 10)}.txt`
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 4000)
      table.markExported()
      toast.success(COPY.transcript.saved)
    } catch {
      toast.error(COPY.transcript.copyFailed)
    }
  }, [plain, table])

  /* ───────── seat actions (latest table through a ref: handlers stay stable) ───────── */
  const tableRef = useRef(table)
  tableRef.current = table
  const handlers: SeatHandlers = useMemo(
    () => ({
      onCue: (id) => {
        const r = tableRef.current.actions.cue(id)
        if (!r.ok) toast(r.message)
      },
      onVoiceMute: (id, on) => tableRef.current.actions.muteVoice(id, on),
      onHush: (id, on) => tableRef.current.actions.hush(id, on),
      onMove: (id, dir) => tableRef.current.actions.move(id, dir),
      onRemove: (id) => {
        const list = tableRef.current.seats
        const i = list.findIndex((s) => s.id === id)
        const next = list[i + 1] ?? list[i - 1]
        tableRef.current.actions.remove(id)
        requestAnimationFrame(() => requestAnimationFrame(() => document.querySelector<HTMLElement>(next ? `[data-seat-menu="${next.id}"]` : '[data-empty-chair]')?.focus()))
      },
    }),
    [],
  )

  const onTransport = useCallback(
    (a: TransportAction) => {
      const act = tableRef.current.actions
      if (a === 'begin' || a === 'again') act.begin()
      else if (a === 'pause') act.pause()
      else if (a === 'resume') act.resume()
      else {
        const cur = tableRef.current.session
        onConvene({ ids: cur.creatures.map((c) => c.id), topic: cur.topic, mode: cur.config.mode, orderMode: cur.config.orderMode })
      }
    },
    [onConvene],
  )

  const pick = useCallback(
    async (id: string) => {
      setPicker(false)
      const r = await tableRef.current.actions.add(id)
      if (!r.ok) toast(r.message)
    },
    [setPicker],
  )

  /* ───────── pieces ───────── */
  const spiritLabel =
    spiritStatus.lastMode === 'offline' ? COPY.offline.chip : spiritStatus.lastMode === 'live' ? COPY.offline.live : spiritStatus.lastMode === 'cache' ? COPY.offline.cached : COPY.offline.unasked

  const headerActions = (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <Chip size="sm" tone={session.status === 'running' ? 'ecto' : session.status === 'paused' ? 'violet' : 'neutral'} data-status-chip>
        {statusLabel(session.status, roundOver)}
      </Chip>
      <p
        className={cn('font-mono text-label uppercase tracking-label', spiritStatus.lastMode === 'offline' ? 'text-candy' : 'text-ash')}
        data-seated-count
        data-spirit={spiritStatus.lastMode === 'offline' ? 'offline' : spiritStatus.lastMode === 'live' ? 'live' : spiritStatus.lastMode === 'cache' ? 'cache' : 'none'}
      >
        {tableStatusLine(session.creatures.length, table.maxSeats, spiritLabel)}
      </p>
      <StickerButton variant="secondary" size="sm" icon={<Plus />} disabled={!canAdd} disabledReason={addReason} onClick={() => setPicker(true)} sound={false} data-add-seat className="max-md:hidden">
        {COPY.seatAChair}
      </StickerButton>
    </div>
  )

  const notesBlock =
    notices.length > 0 ? (
      <div role="status" className="flex flex-col gap-1 rounded-panel border border-dashed border-candy/50 px-4 py-3 text-small text-candy" data-table-notice>
        {notices.map((n) => (
          <p key={n}>{n}</p>
        ))}
      </div>
    ) : null

  // the engine marks a line cut when it plans the next turn, so the live bubble only says "cut off" once someone is lining up to cut in
  const cutIn = seats.some((s) => s.interrupting)
  const bubble = stage.bubble && stage.bubble.cut && !cutIn ? { ...stage.bubble, cut: false } : stage.bubble
  const stagePieces = {
    session,
    seats,
    bubble,
    pops: stage.pops,
    speech: table.speech,
    flame,
    canAdd,
    handlers,
    onSeat: () => setPicker(true),
  }

  const needsCompany = table.ready && session.creatures.length < 2 && !ended
  const moderator = {
    session,
    roundOver,
    onTransport,
    onEnd: table.actions.end,
    onInterject: table.actions.interject,
    onTopic: table.actions.setTopic,
    onConfig: table.actions.setConfig,
  }

  const transcript = (
    <Transcript session={session} notes={table.notes} entryVoice={stage.entryVoice} onCopy={copy} onSave={save} offline={spiritStatus.lastMode === 'offline'} className="h-full" />
  )

  return (
    <section ref={roomRef} aria-labelledby="seance-title" className="seance-room relative" data-status={session.status} data-round={session.round}>
      <SrLog items={table.srLog} />
      <div className="grid min-h-[calc(100dvh-var(--shell-inset-top)-var(--shell-inset-bottom))] gap-6 px-(--gutter) pb-6 pt-1 lg:grid-cols-[minmax(0,1fr)_clamp(280px,26vw,380px)]">
        <div className="flex min-w-0 flex-col gap-4 lg:gap-5">
          <div className="flex flex-col gap-2 md:gap-3">
            <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2 md:gap-y-3">
              <SectionHeading id="seance-title" level={1} size="title" title={COPY.title} />
              {headerActions}
            </div>
            <p className="hidden max-w-[62ch] text-lead text-ash md:block [@media(max-height:940px)]:sr-only">{COPY.description}</p>
          </div>
          {notesBlock}

          {!table.ready ? (
            <div className="grid min-h-80 place-items-center rounded-panel border border-slab bg-void/70">
              <RitualLoader label={COPY.seating} size="md" />
            </div>
          ) : (
            <div className="relative" style={{ '--stage-h': needsCompany ? '44dvh' : 'clamp(22rem, calc(100dvh - var(--shell-inset-top) - 25rem), 57dvh)' } as CSSProperties}>
              {isMd ? <TableStage {...stagePieces} speakingId={stage.speakingId} /> : <MobileStage {...stagePieces} />}
              {ended && (
                <Stamp tone="violet" size={isMd ? 'lg' : 'md'} animate className="pointer-events-none absolute right-5 top-5 z-50 max-md:right-2 max-md:top-6">
                  {COPY.stamp}
                </Stamp>
              )}
            </div>
          )}

          {table.ready && isMd && (
            <>
              <ModeratorPanel
                {...moderator}
                empty={
                  needsCompany ? (
                    <EmptyState
                      sigil="seance"
                      title={COPY.empty.title}
                      description={COPY.empty.description}
                      actions={
                        <>
                          <StickerButton icon={<Plus />} onClick={() => setPicker(true)} sound={false}>
                            {COPY.seatAChair}
                          </StickerButton>
                          <StickerLink to="/crypt" variant="secondary">{COPY.empty.openCrypt}</StickerLink>
                          <StickerLink to="/summon" variant="ghost">{COPY.empty.summon}</StickerLink>
                        </>
                      }
                    />
                  ) : undefined
                }
              />
              {!isLg && (
                <div>
                  <StickerButton variant="secondary" icon={<MessageSquareText />} onClick={() => setRailOpen(true)} sound={false}>
                    {`${COPY.transcript.title} (${session.transcript.length})`}
                  </StickerButton>
                </div>
              )}
            </>
          )}

          {table.ready && !isMd && needsCompany && (
            <Panel padding="md">
              <EmptyState
                sigil="seance"
                layout="stack"
                title={COPY.empty.title}
                description={COPY.empty.description}
                actions={
                  <>
                    <StickerButton icon={<Plus />} onClick={() => setPicker(true)} sound={false}>
                      {COPY.seatAChair}
                    </StickerButton>
                    <StickerLink to="/crypt" variant="secondary">{COPY.empty.openCrypt}</StickerLink>
                  </>
                }
              />
            </Panel>
          )}
        </div>

        {isLg && (
          <aside className="min-w-0 lg:sticky lg:top-(--shell-inset-top) lg:max-h-[calc(100dvh-var(--shell-inset-top)-1.5rem)] lg:self-start">
            <Panel className="flex h-[calc(100dvh-var(--shell-inset-top)-2rem)] max-h-[44rem] flex-col" padding="md">
              {transcript}
            </Panel>
          </aside>
        )}
      </div>

      {/* phones: a sticky moderator bar above the dock */}
      {table.ready && !isMd && (
        <div className="sticky bottom-(--shell-inset-bottom) z-(--z-hud) border-t-2 border-bone/70 bg-crypt/95 px-(--gutter) py-2.5 backdrop-blur-sm" data-mobile-bar>
          <div className="flex items-center gap-2">
            <div className="min-w-0 flex-1">
              <TransportMain session={session} roundOver={roundOver} onTransport={onTransport} size="md" block short />
            </div>
            <StickerButton
              variant="ghost"
              size="md"
              icon={<Square />}
              sound={false}
              disabled={!!endDisabledReason(session.status, session.round)}
              disabledReason={endDisabledReason(session.status, session.round)}
              aria-label={COPY.transport.endLabel}
              onClick={() => {
                table.actions.end()
                focusTransportSoon()
              }}
            >
              {COPY.transport.end}
            </StickerButton>
            <IconButton label={COPY.moderator.sayLabel} icon={<Megaphone />} variant="secondary" onClick={() => setSayOpen(true)} />
            <IconButton label={`${COPY.transcript.title} (${session.transcript.length})`} icon={<MessageSquareText />} variant="secondary" onClick={() => setRailOpen(true)} />
          </div>
        </div>
      )}

      <Sheet open={sayOpen && !isMd} onOpenChange={setSayOpen}>
        <SheetContent side="bottom" className="max-h-[88dvh] overflow-y-auto pb-5">
          <SheetHeader>
            <SheetTitle>{COPY.candleAnnotation}</SheetTitle>
            <SheetDescription>{COPY.moderator.sheetDescription}</SheetDescription>
          </SheetHeader>
          <div className="flex flex-col gap-6 px-5">
            <InterjectForm session={session} onInterject={table.actions.interject} onSent={() => setSayOpen(false)} />
            <TopicEditor session={session} onTopic={table.actions.setTopic} idPrefix="m-say" />
            <RulesEditor session={session} onConfig={table.actions.setConfig} />
          </div>
        </SheetContent>
      </Sheet>

      <Sheet open={railOpen && !isLg} onOpenChange={setRailOpen}>
        <SheetContent side={isMd ? 'right' : 'bottom'} className={isMd ? '' : 'h-[80dvh]'}>
          <SheetHeader>
            <VisuallyHidden>
              <SheetTitle>{COPY.transcript.title}</SheetTitle>
              <SheetDescription>{COPY.description}</SheetDescription>
            </VisuallyHidden>
          </SheetHeader>
          <div className="min-h-0 flex-1 px-5 pb-5 pt-1">{transcript}</div>
        </SheetContent>
      </Sheet>

      <CreaturePicker
        open={picker}
        onOpenChange={setPicker}
        seatedIds={new Set(session.creatures.map((c) => c.id))}
        canAdd={canAdd}
        reason={addReason}
        onPick={pick}
        onCloseAutoFocus={(e) => {
          const back = openerRef.current?.isConnected ? openerRef.current : document.querySelector<HTMLElement>('[data-add-seat]:not([disabled]), [data-empty-chair], [data-transport]')
          if (back) {
            e.preventDefault()
            back.focus()
          }
        }}
      />

      <Dialog
        open={blocker.state === 'blocked'}
        onOpenChange={(o) => {
          if (!o && blocker.state === 'blocked') blocker.reset()
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{COPY.leave.title}</DialogTitle>
            <DialogDescription>{COPY.leave.description}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <StickerButton variant="secondary" onClick={() => blocker.state === 'blocked' && blocker.reset()}>
              {COPY.leave.stay}
            </StickerButton>
            <StickerButton variant="ghost" onClick={() => blocker.state === 'blocked' && blocker.proceed()}>
              {COPY.leave.leave}
            </StickerButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  )
}
