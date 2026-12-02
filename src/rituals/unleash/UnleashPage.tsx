/**
 * Unleash (Reel Ritual) /unleash?creature=<id>&with=<id>&format=<ReelFormat>
 * Focal point: the 9:16 preview. Left = who + format + brief, centre = stage + one primary, right = script/sound/export.
 * Tablet: stage on top, two columns below. Mobile: stage, one tab at a time, sticky primary above the dock.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useSearchParams } from 'react-router'
import { ReelFormat } from '@shared/schemas'
import { useActiveSpecimen } from '@/components/layout/SpecimenChip'
import { Chip, DemoTag, EmptyState, Panel, RitualLoader, SectionHeading, StickerLink, Tabs, TabsContent, TabsList, TabsTrigger, useMediaQuery } from '@/components/ui'
import { useCrypt } from '@/state/crypt'
import { LearnNote } from './components/LearnNote'
import { ActionBar, ExportTab, SoundPanel } from './components/OutputPanels'
import { ReelDeck } from './components/ReelDeck'
import { ReelStage } from './components/ReelStage'
import { ScriptPanel } from './components/ScriptPanel'
import { BriefPanel, CreatureRow, FormatDeck, FusionCast, RivalPicker } from './components/SetupPanels'
import { defaultFormatFor, isOpen } from './formats'
import { parentsOfFusion, parseIncomingBrief, qaUnlocked, type IncomingBrief } from './reelOps'
import { useUnleash, type Entry } from './useUnleash'

export default function UnleashPage() {
  const ready = useCrypt((s) => s.ready)
  const load = useCrypt((s) => s.load)
  const creatures = useCrypt((s) => s.creatures)
  const products = useCrypt((s) => s.products)
  const [failed, setFailed] = useState(false)
  const [params, setParams] = useSearchParams()
  const active = useActiveSpecimen()
  const location = useLocation()
  // a brief handed over from Whispers rides in router state; read it once and keep it for this visit
  const [incoming, setIncoming] = useState<IncomingBrief | null>(() => parseIncomingBrief(location.state))

  useEffect(() => {
    void load().catch(() => setFailed(true))
  }, [load])

  const all = useMemo(
    () => creatures.flatMap((c) => (products[c.productId] ? [{ creature: c, product: products[c.productId]! }] : [])),
    [creatures, products],
  )
  const pair = (id: string | null | undefined) => (id ? (all.find((p) => p.creature.id === id) ?? null) : null)

  const asked = params.get('creature')
  const byProduct = incoming?.productId ? (all.find((p) => p.product.id === incoming.productId) ?? null) : null
  const main = pair(asked) ?? pair(incoming?.creatureId) ?? byProduct ?? pair(active.creature?.id) ?? all.at(-1) ?? null
  // the brief belongs to one product: switching to another creature sets it aside
  const brief =
    incoming && main && (incoming.creatureId === main.creature.id || incoming.productId === main.product.id || (!incoming.creatureId && !incoming.productId))
      ? incoming
      : null
  const qa = qaUnlocked(brief)
  const fusion = main?.creature.isFusion === true
  const parsedFormat = ReelFormat.safeParse(params.get('format'))
  const handed = brief?.format && isOpen(brief.format, { qa, fusion }) ? brief.format : null
  const format = parsedFormat.success && isOpen(parsedFormat.data, { qa, fusion }) ? parsedFormat.data : (handed ?? defaultFormatFor({ isFusion: fusion }))
  // Fusion Birth shows the parents on the table: both must still be in the Crypt, else the newborn tells it alone
  const parents = useMemo(() => (main ? parentsOfFusion(main, all) : null), [main, all])
  const rivalId = params.get('with')
  const rival = rivalId && rivalId !== main?.creature.id ? pair(rivalId) : null

  const patch = useCallback(
    (next: Record<string, string | null>) =>
      setParams(
        (p) => {
          const n = new URLSearchParams(p)
          for (const [k, v] of Object.entries(next)) v ? n.set(k, v) : n.delete(k)
          return n
        },
        { replace: true },
      ),
    [setParams],
  )

  if (failed) {
    return (
      <div className="px-(--gutter) py-10">
        <EmptyState sigil="crypt" title="The Crypt would not open." description="This browser blocked local storage, so creatures cannot load here. Try a normal window." />
      </div>
    )
  }
  if (!ready) {
    return (
      <div className="grid min-h-[calc(100dvh-var(--shell-inset-top)-var(--shell-inset-bottom))] place-items-center">
        <RitualLoader label="Opening the Crypt…" />
      </div>
    )
  }
  if (!main) {
    return (
      <div className="px-(--gutter) py-10">
        <SectionHeading level={1} title="Unleash" size="display" />
        <EmptyState
          className="mt-8"
          sigil="unleash"
          size="lg"
          title="Your reel needs a star."
          description="Summon a specimen or open the Crypt. Demo creatures work too."
          actions={
            <>
              <StickerLink to="/summon">Summon a specimen</StickerLink>
              <StickerLink to="/crypt" variant="secondary">
                Open the Crypt
              </StickerLink>
            </>
          }
        />
      </div>
    )
  }

  return (
    <UnleashScreen
      key={main.creature.id}
      main={main}
      rival={rival}
      parents={parents}
      all={all}
      format={format}
      explicit={{ format: params.has('format') || !!brief, rival: params.has('with') || !!brief }}
      incoming={brief}
      onDropIncoming={() => {
        setIncoming(null)
        if (format === 'customer_qa') patch({ format: null })
      }}
      notice={asked && !pair(asked) ? `That creature is not in your Crypt. Showing ${main.creature.name} instead.` : null}
      patch={patch}
    />
  )
}

function UnleashScreen({
  main,
  rival,
  parents,
  all,
  format,
  explicit,
  notice,
  patch,
  incoming,
  onDropIncoming,
}: {
  main: Entry
  rival: Entry | null
  parents: [Entry, Entry] | null
  all: Entry[]
  format: ReelFormat
  explicit: { format: boolean; rival: boolean }
  notice: string | null
  patch: (p: Record<string, string | null>) => void
  incoming: IncomingBrief | null
  onDropIncoming: () => void
}) {
  const wide = useMediaQuery('(min-width: 768px)')
  const [current, setCurrent] = useState(0)
  const [safeArea, setSafeArea] = useState(false)
  const [tab, setTab] = useState<string>(wide ? 'script' : 'format')
  const scriptH = useRef<HTMLHeadingElement>(null)
  const fileH = useRef<HTMLHeadingElement>(null)
  const doneH = useRef<HTMLHeadingElement>(null)
  const reviewH = useRef<HTMLHeadingElement>(null)
  const explicitRef = useRef(explicit)

  const u = useUnleash({
    main,
    rival,
    parents,
    format,
    mobile: !wide,
    incoming,
    onRestore: (d) => {
      const next: Record<string, string | null> = {}
      if (!explicitRef.current.format) next.format = d.format
      if (!explicitRef.current.rival) next.with = d.rivalId
      patch(next)
    },
    onWritten: () => {
      setTab('script')
      requestAnimationFrame(() => scriptH.current?.focus({ preventScroll: true }))
    },
    onExported: () => {
      // the success beat lands on the stage: focus its heading there, never scroll the page to a side column
      if (wide) setTab('export')
      requestAnimationFrame(() => (doneH.current ?? fileH.current)?.focus({ preventScroll: true }))
    },
    onReview: () => {
      setTab('export')
      // the tab panel mounts on the next frame; then bring the decision into view
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          reviewH.current?.focus({ preventScroll: true })
          reviewH.current?.scrollIntoView({ block: 'center' })
        }),
      )
    },
  })

  const setFormat = (f: ReelFormat) => patch({ format: f })
  const setRival = (id: string | null) => patch({ with: id })
  const setCreature = (id: string) => patch({ creature: id, with: null })

  const noticeEl = notice && (
    <p role="status" className="rounded-panel border border-candy/40 bg-candy/8 px-3 py-2 text-small text-bone">
      {notice}
    </p>
  )
  const safeToggle = u.plan && (
    <Chip pressed={safeArea} onClick={() => setSafeArea((s) => !s)} size="md" className="h-11">
      Safe area
    </Chip>
  )
  const setup = (
    <>
      <CreatureRow u={u} all={all} onChange={setCreature} />
      {format === 'roast_battle' && <RivalPicker u={u} all={all} rivalId={rival?.creature.id ?? null} onChange={setRival} />}
      {format === 'fusion_birth' && <FusionCast u={u} />}
    </>
  )
  const formatSection = (
    <section aria-labelledby="unleash-format-h" className="flex flex-col gap-3">
      <h2 id="unleash-format-h" className="font-sans text-heading font-semibold text-bone">
        Format
      </h2>
      <LearnNote
        format={format}
        qa={qaUnlocked(incoming)}
        fusion={main.creature.isFusion}
        disabled={u.writing || u.exp.status === 'running'}
        onTake={(f, h) => {
          if (f !== format) setFormat(f)
          u.takeLearned(f, h)
        }}
      />
      <FormatDeck value={format} onChange={setFormat} qa={qaUnlocked(incoming)} fusion={main.creature.isFusion} disabled={u.writing || u.exp.status === 'running'} />
    </section>
  )
  const briefSection = (
    <section aria-labelledby="unleash-brief-h" className="flex flex-col gap-3">
      <h2 id="unleash-brief-h" className="font-sans text-heading font-semibold text-bone">
        Brief
      </h2>
      <BriefPanel u={u} onDropIncoming={onDropIncoming} />
    </section>
  )

  if (!wide) {
    return (
      <div className="flex flex-col gap-4 px-(--gutter) pt-3">
        <div className="flex flex-col gap-1">
          <SectionHeading level={1} title="Unleash" size="title" />
          <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-small text-ash">
            <span className="font-semibold text-bone">{main.creature.name}</span>
            <span className="min-w-0 truncate">{main.product.name}</span>
            {(main.creature.isDemo || main.product.isDemo) && <DemoTag />}
          </p>
        </div>
        {noticeEl}
        <ReelStage u={u} current={current} onScene={setCurrent} safeArea={safeArea} compact doneRef={doneH} />
        <ReelDeck u={u} layout="row" />
        {safeToggle && <div className="flex justify-end">{safeToggle}</div>}
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList aria-label="Reel controls" className="h-auto w-full justify-between">
            {['Format', 'Script', 'Sound', 'Export'].map((t) => (
              <TabsTrigger key={t} value={t.toLowerCase()} className="min-h-11 flex-1">
                {t}
              </TabsTrigger>
            ))}
          </TabsList>
          <TabsContent value="format" className="flex flex-col gap-6 pt-2">
            {setup}
            {formatSection}
            {briefSection}
          </TabsContent>
          <TabsContent value="script" className="pt-2">
            <ScriptPanel u={u} current={current} headingRef={scriptH} />
          </TabsContent>
          <TabsContent value="sound" className="pt-2">
            <SoundPanel u={u} />
          </TabsContent>
          <TabsContent value="export" className="pt-2">
            <ExportTab u={u} fileHeadingRef={fileH} reviewHeadingRef={reviewH} showVoice />
          </TabsContent>
        </Tabs>
        <div className="sticky bottom-(--shell-inset-bottom) z-(--z-hud) -mx-(--gutter) border-t border-slab bg-void px-(--gutter) py-2.5">
          <ActionBar u={u} compact />
        </div>
      </div>
    )
  }

  const deskTab = tab === 'format' ? 'script' : tab
  return (
    <div className="grid gap-x-6 gap-y-10 px-(--gutter) pb-16 pt-4 md:grid-cols-2 lg:grid-cols-[minmax(260px,300px)_minmax(0,1fr)_minmax(280px,320px)] 2xl:grid-cols-[minmax(280px,340px)_minmax(0,1fr)_minmax(320px,400px)] lg:items-start">
      <div className="flex min-w-0 flex-col gap-8 md:order-2 lg:order-none">
        <div className="flex flex-col gap-5">
          <SectionHeading level={1} title="Unleash" size="display" description="Your creature is ready for its close-up." />
          {noticeEl}
          {setup}
        </div>
        {formatSection}
        {briefSection}
      </div>

      <div className="flex min-w-0 flex-col gap-4 md:order-1 md:col-span-2 lg:sticky lg:top-[calc(var(--shell-inset-top)+12px)] lg:order-none lg:col-span-1">
        <ReelStage
          u={u}
          current={current}
          onScene={setCurrent}
          safeArea={safeArea}
          doneRef={doneH}
          aside={
            <>
              {safeToggle && <div>{safeToggle}</div>}
              <ActionBar u={u} stacked />
            </>
          }
        />
      </div>

      <Tabs value={deskTab} onValueChange={setTab} className="min-w-0 md:order-3 lg:order-none">
        <TabsList aria-label="Reel details">
          <TabsTrigger value="script">Script</TabsTrigger>
          <TabsTrigger value="sound">Sound</TabsTrigger>
          <TabsTrigger value="export">Export</TabsTrigger>
        </TabsList>
        <Panel variant="plain" padding="md" className="mt-1">
          <TabsContent value="script">
            <ScriptPanel u={u} current={current} headingRef={scriptH} />
          </TabsContent>
          <TabsContent value="sound">
            <SoundPanel u={u} />
          </TabsContent>
          <TabsContent value="export">
            <ExportTab u={u} fileHeadingRef={fileH} reviewHeadingRef={reviewH} />
          </TabsContent>
        </Panel>
      </Tabs>
    </div>
  )
}
