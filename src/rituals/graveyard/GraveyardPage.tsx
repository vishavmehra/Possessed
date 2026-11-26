import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { useSearchParams } from 'react-router'
import { GRAVEYARD, Graveyard as GraveyardRegister, getGhost, type GhostProduct } from '@shared/graveyard'
import { useSession, useReducedMotion } from '@/state/session'
import { useAmbience, useSfx } from '@/engine/audio'
import { EmptyState } from '@/components/ui/EmptyState'
import { Panel } from '@/components/ui/Panel'
import { ErrorState } from '@/components/ui/ErrorState'
import { SectionHeading } from '@/components/ui/SectionHeading'
import { StickerButton } from '@/components/ui/StickerButton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useMediaQuery } from '@/components/ui/hooks'
import { COPY } from './copy'
import { GhostFigure, GraveyardDefs } from './GhostFigure'
import { GraveStone } from './GraveStone'
import { GraveyardAtmosphere, GraveyardScene } from './GraveyardScene'
import { HeadstoneRecord, SpeakBar, Transcript } from './GraveyardPanels'
import { buildGhostArt, type GhostArt } from './ghostShapes'
import { layoutSlots, risePath, stoneFor, type StoneShape, type StoneSlot } from './graveyardLayout'
import { useMemoir, type MemoirLanguage } from './useMemoir'
import './graveyard.css'

/**
 * /graveyard: F49 Product Graveyard. Eight invented, discontinued products rest as translucent ghosts under a moon.
 * Choosing a grave raises its ghost in front of the moon; the ghost then tells its memoir line by line, with captions
 * and the browser's voice. Everything here is local: no camera, no network, no AI call. Plan and score: docs/_screens/graveyard.md.
 */

const REGISTER_OK = GraveyardRegister.safeParse(GRAVEYARD).success

interface Plot {
  ghost: GhostProduct
  art: GhostArt
  slot: StoneSlot
  shape: StoneShape
  rise: { dx: number; dy: number }
}

const PLOTS: Plot[] = (() => {
  const slots = layoutSlots(GRAVEYARD.length)
  return GRAVEYARD.map((ghost, i) => ({ ghost, art: buildGhostArt(ghost), slot: slots[i], shape: stoneFor(ghost.id, i), rise: risePath(slots[i], false) }))
})()

export default function GraveyardPage() {
  if (!REGISTER_OK) {
    return (
      <div className="px-(--gutter) py-8">
        <ErrorState title={COPY.dataError.title} whatFailed={COPY.dataError.whatFailed} dataSafe suggestions={[COPY.dataError.suggestion]} announce={false} />
      </div>
    )
  }
  return <Graveyard />
}

function Graveyard() {
  const [params, setParams] = useSearchParams()
  const reduced = useReducedMotion()
  const muted = useSession((s) => s.muted)
  const wide = useMediaQuery('(min-width: 1024px)')
  const play = useSfx()
  useAmbience('crypt')

  const wanted = params.get('ghost')
  const ghost = wanted ? (getGhost(wanted) ?? null) : null
  const badParam = Boolean(wanted) && !ghost
  const plot = ghost ? PLOTS.find((p) => p.ghost.id === ghost.id) : undefined
  const index = plot ? plot.slot.index : -1

  const [requested, setRequested] = useState<MemoirLanguage>('en')
  const [tab, setTab] = useState<'memoir' | 'record'>('memoir')
  const memoir = useMemoir(ghost, requested)

  // an unknown ?ghost= value is dropped (and said so) rather than silently ignored
  useEffect(() => {
    if (badParam) setParams({}, { replace: true })
  }, [badParam, setParams])

  const choose = useCallback(
    (id: string | null, sound = true) => {
      setParams(id ? { ghost: id } : {}, { replace: true })
      if (id && sound) play('liftOff')
    },
    [setParams, play],
  )
  const step = (delta: number) => choose(PLOTS[(index + delta + PLOTS.length) % PLOTS.length].ghost.id)
  const lower = () => {
    const id = ghost?.id
    choose(null, false)
    if (id) requestAnimationFrame(() => document.getElementById(`gy-plot-${id}`)?.focus())
  }

  // the mouth follows the speech engine, once per frame, only while a line is being spoken
  const mouthRef = useRef<SVGSVGElement>(null)
  const speaking = memoir.snap.status === 'speaking'
  useEffect(() => {
    const el = mouthRef.current
    if (!el) return
    if (!speaking) {
      el.style.setProperty('--mouth', '0')
      return
    }
    let raf = 0
    const tick = () => {
      el.style.setProperty('--mouth', String(memoir.handleRef.current?.sampleNow().mouthOpen ?? 0))
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(raf)
      el.style.setProperty('--mouth', '0')
    }
  }, [speaking, ghost?.id, memoir.handleRef])

  // phone rail: bring the chosen grave to the middle
  const plotsRef = useRef<HTMLUListElement>(null)
  useEffect(() => {
    const list = plotsRef.current
    if (!list || !ghost || list.scrollWidth <= list.clientWidth + 2) return
    const li = document.getElementById(`gy-plot-${ghost.id}`)?.parentElement
    if (li) list.scrollTo({ left: li.offsetLeft - (list.clientWidth - li.offsetWidth) / 2, behavior: reduced ? 'auto' : 'smooth' })
  }, [ghost, reduced])

  const onPlotsKey = (e: KeyboardEvent<HTMLUListElement>) => {
    const keys = ['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp', 'Home', 'End']
    if (!keys.includes(e.key)) return
    const buttons = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('.gy-plot__btn'))
    const at = buttons.findIndex((b) => b === document.activeElement)
    if (at < 0) return
    e.preventDefault()
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? buttons.length - 1 : (at + (e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length
    buttons[next]?.focus()
  }

  const heading = useMemo(
    () => (
      <header className="gy-title">
        <SectionHeading level={1} title={COPY.title} kinetic />
        <p className="gy-title__intro font-sans text-small text-ash">{COPY.intro}</p>
        <p className="gy-title__invented font-mono text-label uppercase tracking-label text-bone">
          <span className="gy-long">{COPY.inventedLine}</span>
          <span className="gy-short" aria-hidden>
            {COPY.inventedShort}
          </span>
        </p>
      </header>
    ),
    [],
  )

  const record = ghost && (
    <HeadstoneRecord ghost={ghost} language={memoir.language} onPrev={() => step(-1)} onNext={() => step(1)} onLower={lower} />
  )
  const speak = ghost && <SpeakBar ghost={ghost} memoir={memoir} muted={muted} />
  const transcript = ghost && <Transcript ghost={ghost} memoir={memoir} requested={requested} onLanguage={setRequested} muted={muted} />

  return (
    <div className="px-(--gutter) pt-2 pb-8 lg:pt-4">
      <GraveyardDefs />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(340px,430px)] lg:items-start">
        <section aria-label={COPY.fieldLabel} className="gy-stage" data-reduced={reduced ? '' : undefined} data-raised={ghost ? '' : undefined}>
          <GraveyardScene />
          {heading}
          <ul ref={plotsRef} className="gy-plots" aria-label={COPY.fieldHint} onKeyDown={onPlotsKey}>
            {PLOTS.map((p) => (
              <GraveStone key={p.ghost.id} ghost={p.ghost} art={p.art} slot={p.slot} shape={p.shape} rise={p.rise} selected={ghost?.id === p.ghost.id} onChoose={() => choose(p.ghost.id)} />
            ))}
          </ul>
          {ghost && plot && (
            <div
              key={ghost.id}
              className="gy-appar"
              role="img"
              aria-label={`The ghost of ${ghost.name}, a fictional ${ghost.productType}. ${ghost.epitaph}`}
              style={{ '--dxw': plot.rise.dx, '--dyw': plot.rise.dy } as CSSProperties}
            >
              <div className="gy-appar__rise">
                <div className="gy-appar__aura" />
                <div className="gy-appar__float">
                  <GhostFigure art={plot.art} awake svgRef={mouthRef} className="gy-appar__art" />
                </div>
              </div>
            </div>
          )}
          <GraveyardAtmosphere />
          {ghost && (memoir.snap.status === 'speaking' || memoir.snap.status === 'paused') && (
            <Panel key={`${ghost.id}-${memoir.language}-${memoir.snap.index}`} variant="specimen" padding="sm" tape="tl" className="gy-slip" aria-hidden>
              <p className="mb-1 font-mono text-label uppercase tracking-label text-void/70">{ghost.name}</p>
              <p className="gy-slip__line font-sans font-medium text-void">{memoir.lines[Math.max(0, memoir.snap.index)]}</p>
            </Panel>
          )}
        </section>

        <aside className="flex min-w-0 flex-col gap-5 max-lg:contents" aria-label={ghost ? ghost.name : COPY.title}>
          {badParam && (
            <p role="status" className="rounded-control border border-candy/40 bg-candy/10 px-3 py-2 font-sans text-small text-candy">
              {COPY.badParam}
            </p>
          )}
          {!ghost ? (
            <>
              <EmptyState
                layout="stack"
                size="lg"
                sigil="crypt"
                slotLabel={COPY.empty.slot}
                title={COPY.empty.title}
                description={COPY.empty.description}
                actions={
                  <StickerButton variant="primary" size="lg" onClick={() => choose(PLOTS[0].ghost.id)}>
                    {COPY.empty.action}
                  </StickerButton>
                }
                className="hidden rounded-panel border border-slab bg-crypt px-5 py-8 lg:flex"
              />
              <div className="flex flex-col gap-3 rounded-panel border border-slab bg-crypt p-4 lg:hidden">
                <h2 className="font-sans text-heading text-bone">{COPY.empty.title}</h2>
                <p className="font-sans text-small text-ash">{COPY.empty.short}</p>
                <StickerButton variant="primary" size="lg" block onClick={() => choose(PLOTS[0].ghost.id)}>
                  {COPY.empty.action}
                </StickerButton>
              </div>
            </>
          ) : wide ? (
            <>
              {record}
              {speak}
              {transcript}
            </>
          ) : (
            <>
              {speak}
              <Tabs value={tab} onValueChange={(v) => setTab(v === 'record' ? 'record' : 'memoir')}>
                <TabsList aria-label="Ghost details">
                  <TabsTrigger value="memoir">{COPY.memoir.transcript}</TabsTrigger>
                  <TabsTrigger value="record">{COPY.record.heading}</TabsTrigger>
                </TabsList>
                <TabsContent value="memoir">{transcript}</TabsContent>
                <TabsContent value="record">{record}</TabsContent>
              </Tabs>
            </>
          )}
        </aside>
      </div>
    </div>
  )
}
