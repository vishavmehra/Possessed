import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { Download, ListFilter } from 'lucide-react'
import type { InformationGap, Suggestion } from '@shared/whispers'
import { draftWhisperFix, type WhisperFix } from '@shared/whispers/fix'
import {
  DemoTag,
  EmptyState,
  ErrorState,
  Panel,
  RitualLoader,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  Sigil,
  Stamp,
  StickerButton,
  StickerLink,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  toast,
  useMediaQuery,
} from '@/components/ui'
import { useActiveSpecimen } from '@/components/layout/SpecimenChip'
import { useSfx } from '@/engine/audio'
import { useCrypt } from '@/state/crypt'
import { C } from './copy'
import { EvidenceSheet, type Evidence } from './EvidenceSheet'
import { exportCsv } from './exportCsv'
import { FixSheet } from './FixSheet'
import { FocalBand } from './FocalBand'
import { GapList } from './GapList'
import { demoCreatureIdFor } from '@shared/whispers/publicDemo'
import { LiveWall } from './LiveWall'
import { AskedBoard, ConcernList } from './Lists'
import { MoreDetail } from './MethodNotes'
import { RouterSync } from './RouterSync'
import { ScopePanel, type ProductOption } from './ScopePanel'
import { SuggestionBoard } from './SuggestionBoard'
import { SummaryLedger } from './SummaryLedger'
import { TopicBars } from './TopicBars'
import { useLiveWall } from './useLiveWall'
import { useOnline, useWhispersData, type WhispersData } from './useWhispersData'
import { VolumeChart } from './VolumeChart'
import { WhisperTicker } from './WhisperTicker'
import { focalInsight, freshByTopic, isUiCategory, pickDataset, toConcernRows, wallScope, type Dataset, type UiCategory } from './view'

type Ready = Extract<WhispersData, { status: 'ready' }>

export default function WhispersPage() {
  const data = useWhispersData()
  if (data.status === 'loading') {
    return (
      <div className="px-(--gutter)">
        <h1 className="sr-only">Whispers</h1>
        <RitualLoader fullscreen label={C.loader.label} steps={[...C.loader.steps]} activeStep={data.step} />
      </div>
    )
  }
  if (data.status === 'error') {
    return (
      <div className="mx-auto max-w-3xl px-(--gutter) py-10">
        <h1 className="sr-only">Whispers</h1>
        <ErrorState title={C.error.title} whatFailed={C.error.crashWhat} dataSafe={C.error.dataSafe} suggestions={[...C.error.suggestions]} onRetry={data.retry} code={data.message.slice(0, 80)} severity="recoverable" />
      </div>
    )
  }
  return <Dashboard data={data} />
}

function useBreakpoint(): 'mobile' | 'tablet' | 'desktop' {
  const mobile = useMediaQuery('(max-width: 767px)')
  const desktop = useMediaQuery('(min-width: 1024px)')
  return mobile ? 'mobile' : desktop ? 'desktop' : 'tablet'
}

function Dashboard({ data }: { data: Ready }) {
  const [params, setParams] = useSearchParams()
  const bp = useBreakpoint()
  const online = useOnline()
  const play = useSfx()
  const specimen = useActiveSpecimen()
  const creatures = useCrypt((s) => s.creatures)
  const [status, setStatus] = useState('')
  const [evidence, setEvidence] = useState<Evidence | null>(null)
  const [fix, setFix] = useState<WhisperFix | null>(null)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [stamped, setStamped] = useState(false)
  const stampTimer = useRef<number>(0)
  const openerRef = useRef<HTMLElement | null>(null)
  const show = (ev: Evidence) => {
    openerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setEvidence(ev)
  }
  const announce = useCallback((m: string) => setStatus(m), [])

  /* ───────── scope from the URL ───────── */
  const { dataset, fellBack } = pickDataset(params.get('data'), data.live.total, data.demo.total)
  const source = dataset === 'live' ? data.live : data.demo
  const rawProduct = params.get('product')
  const productKnown = rawProduct !== null && (Object.hasOwn(data.products, rawProduct) || source.productIds.includes(rawProduct))
  const productId = productKnown ? (rawProduct as string) : undefined
  const catParam = params.get('cat')
  const category: UiCategory | null = isUiCategory(catParam) ? catParam : null

  const setScope = useCallback(
    (patch: { data?: Dataset | null; product?: string | null; cat?: string | null }) =>
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev)
          for (const [k, v] of Object.entries(patch)) {
            if (v === null || v === undefined) next.delete(k)
            else next.set(k, v)
          }
          return next
        },
        { replace: true },
      ),
    [setParams],
  )

  // An unknown product id in the URL is dropped silently.
  useEffect(() => {
    if (rawProduct !== null && !productKnown) setScope({ product: null })
  }, [rawProduct, productKnown, setScope])

  const ins = useMemo(() => source.reader.insights(productId), [source, productId])
  const focal = useMemo(() => focalInsight(ins, productId), [ins, productId])
  const allIns = useMemo(() => source.reader.insights(), [source])

  const productName = productId ? (data.products[productId]?.name ?? 'Unlisted product') : null
  const options: ProductOption[] = useMemo(() => {
    const list = allIns.byProduct
      .map((b) => ({ id: b.productId, name: data.products[b.productId]?.name ?? 'Unlisted product', count: b.total, product: data.products[b.productId] }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    if (productId && !list.some((o) => o.id === productId)) list.push({ id: productId, name: productName ?? productId, count: 0, product: data.products[productId] })
    return list
  }, [allIns, data.products, productId, productName])

  // Announce scope changes (not the first render).
  const firstRun = useRef(true)
  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false
      return
    }
    setStatus(productName ? C.scope.status.product(productName, ins.totals.questions) : dataset === 'demo' ? C.scope.status.source('demo', source.total, allIns.totals.products) : C.scope.status.source('live', source.total, allIns.totals.products))
  }, [dataset, productId]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => () => window.clearTimeout(stampTimer.current), [])

  /* ───────── actions ───────── */
  const pickData = (d: Dataset) => {
    const target = d === 'live' ? data.live : data.demo
    setScope({ data: d, product: productId && target.productIds.includes(productId) ? productId : null })
  }

  const openGap = (g: InformationGap) =>
    show({ title: g.topicLabel, subtitle: data.products[g.productId]?.name, questions: source.reader.questionsForEvidence(g) })
  // Whisper-to-Fix: drafted against the product's own facts (verified and unverified; unverified values are never repeated).
  const openFix = (g: InformationGap) => {
    openerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setFix(draftWhisperFix(g, { facts: data.products[g.productId]?.facts ?? [] }))
  }
  const openSuggestion = (s: Suggestion) =>
    show({ title: s.topicLabel, subtitle: s.productId ? data.products[s.productId]?.name : C.fixes.allProducts, questions: source.reader.questionsForEvidence({ topicId: s.topicId, productId: s.productId ?? productId }) })
  const openTopic = (id: string, label: string) => show({ title: label, subtitle: productName ?? C.scope.allProducts, questions: source.reader.questionsFor(id, productId) })
  const seeFocal =
    focal.kind === 'gap' && focal.gap ? () => openGap(focal.gap as InformationGap) : focal.topicId ? () => openTopic(focal.topicId as string, focal.gap?.topicLabel ?? ins.topics.find((t) => t.id === focal.topicId)?.label ?? 'Questions') : null

  const doExport = (scope: 'topics' | 'whispers') => {
    try {
      const out = exportCsv(source.reader, { scope, dataset, productId })
      toast.success(C.export.saved, { description: out.filename })
      play('successChime')
      announce(`${C.export.saved}. ${out.filename}`)
      setStamped(true)
      window.clearTimeout(stampTimer.current)
      stampTimer.current = window.setTimeout(() => setStamped(false), 3000)
    } catch {
      toast.error(C.export.failed, { description: C.export.failedDesc })
      play('uiError')
      announce(`${C.export.failed} ${C.export.failedDesc}`)
    }
  }

  /* ───────── shared pieces ───────── */
  const empty = ins.status === 'empty' || ins.totals.questions === 0
  const nothing = C.export.nothing
  const exportButtons = (primary: boolean, size: 'md' | 'sm' = 'md', withStamp = true) => {
    const short = size === 'sm'
    return (
    <>
      <StickerButton
        variant={primary ? 'primary' : 'ghost'}
        size={size}
        icon={<Download strokeWidth={1.75} />}
        sound={false}
        disabled={empty}
        disabledReason={nothing}
        className={size === 'sm' ? 'min-h-11' : undefined}
        aria-label={C.export.topics}
        onClick={() => doExport('topics')}
      >
        {short ? C.export.topicsShort : C.export.topics}
      </StickerButton>
      <StickerButton variant="ghost" size={size} sound={false} disabled={empty} disabledReason={nothing} className={size === 'sm' ? 'min-h-11' : undefined} aria-label={C.export.questions} onClick={() => doExport('whispers')}>
        {short ? C.export.questionsShort : C.export.questions}
      </StickerButton>
      {withStamp && stamped && (
        <Stamp tone="ecto" animate rotate={-5} aria-hidden>
          {C.export.stamp}
        </Stamp>
      )}
    </>
    )
  }

  const allProductIds = useMemo(() => Object.keys(data.products), [data.products])
  // Two walls. The PUBLIC one listens to the Demo Crypt products, which the router lets anyone read: no key, and it
  // works even when local storage is blocked. The PRIVATE one listens to your own products and needs the router key.
  const ws = useMemo(() => wallScope(dataset, productId, allProductIds), [dataset, productId, allProductIds])
  const routerReason = dataset !== 'live' ? C.router.disabledDemo : !online ? C.router.disabledOffline : data.storageError ? C.router.disabledStorage : ws.privateIds.length === 0 ? C.router.disabledPublic : null
  const privateReason = !online ? C.router.disabledOffline : data.storageError ? C.router.disabledStorage : null
  const publicReason = !online ? C.router.disabledOffline : null
  const privateWall = useLiveWall({ kind: 'private', productIds: ws.privateIds, liveRows: data.live.rows, demoRows: data.demo.rows, allowed: !ws.publicScope && privateReason === null, announce })
  const publicWall = useLiveWall({ kind: 'public', productIds: ws.publicIds, liveRows: data.live.rows, demoRows: data.demo.rows, allowed: ws.publicScope && publicReason === null, announce })
  const wall = ws.publicScope ? publicWall : privateWall
  const wallReason = ws.publicScope ? publicReason : privateReason
  const scope = (layout: 'rail' | 'row' | 'sheet') => (
    <ScopePanel
      layout={layout}
      dataset={dataset}
      liveCount={data.live.total}
      demoCount={data.demo.total}
      liveDisabledReason={data.storageError ? C.scope.liveDisabled : undefined}
      onDataset={pickData}
      productId={productId}
      options={options}
      allCount={source.total}
      onProduct={(id) => setScope({ product: id ?? null })}
    >
      <RouterSync disabledReason={routerReason} productIds={ws.privateIds} announce={announce} token={privateWall.token} onToken={privateWall.setToken} />
    </ScopePanel>
  )

  const gapIds = useMemo(() => new Set(ins.gaps.map((g) => g.topicId)), [ins])
  const lexicon = useMemo(() => ins.topics.filter((t) => t.kind === 'lexicon'), [ins])
  const fresh = useMemo(
    () => (dataset === 'live' && privateWall.arrivedIds.size > 0 ? freshByTopic(lexicon.flatMap((t) => source.reader.questionsFor(t.id, productId)), privateWall.arrivedIds) : undefined),
    [dataset, privateWall.arrivedIds, lexicon, source, productId],
  )
  const clusters = useMemo(() => ins.topics.filter((t) => t.kind !== 'lexicon'), [ins])
  // Demo rows only ever live in the demo reader; allDemo is checked too so a demo-only scope is always badged.
  const demo = dataset === 'demo' || ins.totals.allDemo

  /* ───────── blocks ───────── */
  // "Ask a creature now": a real route into Haunt (new tab), so a visitor can put a live question on this wall.
  const askCreature = specimen.creature ?? creatures[0] ?? null
  const askHref = askCreature ? `/h/${askCreature.id}` : null
  const notes = (
    <>
      {!online && (
        <Panel role="note" padding="sm" className="px-4 py-3 text-small text-bone">
          {C.offline}
        </Panel>
      )}
      {data.storageError && dataset === 'demo' && (
        <Panel role="note" padding="sm" className="px-4 py-3 text-small text-candy">
          {C.error.storageNote}{' '}
          <button type="button" onClick={data.retry} className="text-bone underline underline-offset-4">
            Retry
          </button>
        </Panel>
      )}
    </>
  )

  const emptyBlock = (() => {
    if (dataset === 'live' && data.storageError) {
      return (
        <ErrorState
          announce={false}
          title={C.error.title}
          whatFailed={C.error.what}
          dataSafe={C.error.dataSafe}
          suggestions={[...C.error.suggestions]}
          onRetry={data.retry}
          secondaryAction={
            <StickerButton variant="secondary" onClick={() => pickData('demo')}>
              {C.empty.seeDemo}
            </StickerButton>
          }
        />
      )
    }
    if (productId && source.total > 0) {
      return (
        <EmptyState
          sigil="whispers"
          size="lg"
          title={C.empty.noProduct(productName ?? 'this product')}
          description={C.empty.noProductBody}
          actions={
            <StickerButton variant="secondary" onClick={() => setScope({ product: null })}>
              {C.empty.allProducts}
            </StickerButton>
          }
        />
      )
    }
    return (
      <EmptyState
        sigil="whispers"
        size="lg"
        slotLabel="No whispers"
        title={ins.emptyMessage ?? C.empty.noLiveTitle}
        description={C.empty.noLiveBody}
        actions={
          <>
            <StickerLink to={specimen.creature ? `/haunt/${specimen.creature.id}` : '/crypt'} variant="primary" icon={<Sigil name="haunt" size={18} strokeWidth={1.75} />}>
              {C.empty.haunt}
            </StickerLink>
            {askHref && (
              <StickerLink to={askHref} target="_blank" rel="noopener" variant="special" icon={<Sigil name="whispers" size={18} strokeWidth={1.75} />}>
                {C.live.ask}
              </StickerLink>
            )}
            <StickerButton variant="secondary" onClick={() => pickData('demo')}>
              {C.empty.seeDemo}
            </StickerButton>
          </>
        }
      />
    )
  })()

  const focalBand = (
    <FocalBand
      focal={focal}
      dataset={demo ? 'demo' : dataset}
      scopeTotal={ins.totals.questions}
      datasetTotal={source.total}
      product={focal.productId ? data.products[focal.productId] : undefined}
      productTotal={focal.productId ? (ins.byProduct.find((b) => b.productId === focal.productId)?.total ?? 0) : 0}
      actions={bp === 'mobile' ? null : exportButtons(true)}
      onSeeQuestions={seeFocal}
      onDraftFix={focal.kind === 'gap' && focal.gap ? () => openFix(focal.gap as InformationGap) : null}
      fallbackHaunt={fellBack && !data.storageError ? (specimen.creature ? `/haunt/${specimen.creature.id}` : '/crypt') : null}
      compact={bp === 'mobile'}
      creature={focal.productId ? creatures.find((c) => c.productId === focal.productId) : undefined}
    />
  )

  const gaps = (
    <GapList
      gaps={ins.gaps}
      focalIsGap={focal.kind === 'gap'}
      suggestions={ins.suggestions}
      products={data.products}
      repeatedQuestions={ins.totals.repeatedQuestions}
      demo={demo}
      onOpen={openGap}
      onDraft={openFix}
    />
  )
  const fixes = (
    <SuggestionBoard
      suggestions={ins.suggestions}
      products={data.products}
      creatures={creatures}
      demo={demo}
      tabsVariant={bp === 'mobile' ? 'line' : 'tray'}
      onOpen={openSuggestion}
      announce={announce}
    />
  )
  const topics = (
    <TopicBars topics={lexicon} gapTopicIds={gapIds} category={category} onCategory={(c) => setScope({ cat: c })} onOpen={openTopic} fresh={fresh} />
  )
  const concernRows = useMemo(() => toConcernRows(ins.concerns, ins.emergingTopicIds), [ins])
  const concerns = <ConcernList rows={concernRows} demo={demo} onOpen={openTopic} />
  const asked = <AskedBoard faqs={ins.faqs} recent={ins.recent} products={data.products} demo={demo} />
  const volume = <VolumeChart points={ins.timeline.points} unit={ins.timeline.unit} />
  const more = <MoreDetail ins={ins} clusters={clusters} demo={demo} onOpen={openTopic} />
  const ledger = <SummaryLedger ins={ins} grid={bp === 'mobile'} />
  // Live wall, in both data sources. Hand-written demo rows never reach it; the sample count sits outside its figures.
  // The public wall's "ask" link goes to a Demo Crypt creature, because only those questions land on the public wall.
  const demoCreatureId = demoCreatureIdFor(ws.publicIds[0] ?? '')
  const liveWall = (
    <LiveWall
      kind={ws.publicScope ? 'public' : 'private'}
      wall={wall}
      liveTotal={data.live.total}
      demoTotal={data.demo.total}
      products={data.products}
      disabledReason={wallReason}
      askHref={ws.publicScope ? (demoCreatureId ? `/h/${demoCreatureId}` : null) : askHref}
    />
  )

  const filterCount = productId ? 1 : 0

  return (
    <div className="px-(--gutter) pt-6 pb-20 lg:pt-8" data-dataset={dataset}>
      <p role="status" aria-label={C.status} className="sr-only">
        {status}
      </p>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-x-8 gap-y-8 lg:grid-cols-[minmax(240px,290px)_minmax(0,1fr)]">
        {bp === 'desktop' && <aside className="lg:sticky lg:top-[calc(var(--shell-inset-top)+16px)] lg:max-h-[calc(100dvh-var(--shell-inset-top)-32px)] lg:self-start lg:overflow-y-auto lg:pr-1 lg:pb-1">{scope('rail')}</aside>}

        <div className="flex min-w-0 flex-col gap-10 lg:gap-12">
          {bp === 'tablet' && <div role="group" aria-label="Scope">{scope('row')}</div>}
          {bp === 'mobile' && (
            <div className="flex items-center gap-3">
              <StickerButton variant="ghost" size="sm" icon={<ListFilter strokeWidth={1.75} />} onClick={() => {
                  openerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
                  setFiltersOpen(true)
                }} className="coarse:min-h-11">
                {C.filters.open}
                {filterCount > 0 ? ` (${filterCount})` : ''}
              </StickerButton>
              <p className="min-w-0 truncate text-small text-ash">
                {demo ? C.scope.demo : C.scope.live}
                {productName ? `, ${productName}` : `, ${C.scope.allProducts}`}
              </p>
            </div>
          )}
          {notes}

          {empty ? (
            <>
              <h1 className="sr-only">Whispers</h1>
              {demo && (
                <div className="flex flex-wrap items-center gap-3">
                  <DemoTag label={C.demo.tag} />
                  <p role="note" className="text-small text-bone">{C.demo.banner(source.total)}</p>
                </div>
              )}
              {emptyBlock}
              {liveWall}
              <div className="flex flex-wrap items-center gap-3">
                {exportButtons(false)}
                <p className="text-small text-ash">{nothing}.</p>
              </div>
            </>
          ) : (
            <>
              {focalBand}
              <WhisperTicker recent={ins.recent} demo={demo} />
              <div className="grid grid-cols-[minmax(0,1fr)] gap-x-8 gap-y-10 xl:grid-cols-[minmax(0,1fr)_minmax(300px,360px)]">
                {bp === 'mobile' ? (
                  <div className="flex min-w-0 flex-col gap-8 xl:col-span-2">
                    {liveWall}
                    {ledger}
                    <Tabs defaultValue="gaps">
                      <TabsList className="grid w-full grid-cols-4" aria-label="Sections">
                        <TabsTrigger value="gaps" className="coarse:min-h-11 px-2">
                          {C.mobile.gaps}
                        </TabsTrigger>
                        <TabsTrigger value="fixes" className="coarse:min-h-11 px-2">
                          {C.mobile.fixes}
                        </TabsTrigger>
                        <TabsTrigger value="topics" className="coarse:min-h-11 px-2">
                          {C.mobile.topics}
                        </TabsTrigger>
                        <TabsTrigger value="asked" className="coarse:min-h-11 px-2">
                          {C.mobile.asked}
                        </TabsTrigger>
                      </TabsList>
                      <TabsContent value="gaps" className="flex flex-col gap-8">
                        {gaps}
                        {concerns}
                      </TabsContent>
                      <TabsContent value="fixes">{fixes}</TabsContent>
                      <TabsContent value="topics" className="flex flex-col gap-8">
                        {topics}
                      </TabsContent>
                      <TabsContent value="asked" className="flex flex-col gap-8">
                        {asked}
                        {volume}
                        {more}
                      </TabsContent>
                    </Tabs>
                  </div>
                ) : (
                  <>
                    <div className="flex min-w-0 flex-col gap-10">
                      {/* live: arrivals sit above the fold, next to the gaps they feed */}
                      {dataset === 'live' && liveWall}
                      {gaps}
                      {fixes}
                    </div>
                    <div className="flex min-w-0 flex-col gap-10">
                      {dataset !== 'live' && liveWall}
                      {ledger}
                      {topics}
                      {concerns}
                    </div>
                    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-x-8 gap-y-10 xl:col-span-2 xl:grid-cols-2">
                      {asked}
                      {volume}
                    </div>
                    <div className="min-w-0 xl:col-span-2">{more}</div>
                  </>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {bp === 'mobile' && !empty && (
        <div className="sticky bottom-(--shell-inset-bottom) z-(--z-hud) -mx-(--gutter) mt-8 flex min-w-0 flex-wrap items-center gap-2 border-t border-slab bg-void px-(--gutter) py-3">
          {exportButtons(true, 'sm', false)}
        </div>
      )}

      <FixSheet fix={fix} products={data.products} creatures={creatures} side={bp === 'mobile' ? 'bottom' : 'right'} onClose={() => setFix(null)} returnFocusTo={openerRef} announce={announce} />
      <EvidenceSheet evidence={evidence} products={data.products} side={bp === 'mobile' ? 'bottom' : 'right'} onClose={() => setEvidence(null)} returnFocusTo={openerRef} />

      {bp === 'mobile' && (
        <Sheet open={filtersOpen} onOpenChange={setFiltersOpen}>
          <SheetContent
            side="bottom"
            onCloseAutoFocus={(ev) => {
              ev.preventDefault()
              openerRef.current?.focus()
            }}
          >
            <SheetHeader>
              <SheetTitle className="font-sans text-heading">{C.filters.title}</SheetTitle>
              <SheetDescription>{C.filters.desc}</SheetDescription>
            </SheetHeader>
            <div className="min-h-0 flex-1 overflow-y-auto px-5">{scope('sheet')}</div>
            <SheetFooter>
              <StickerButton variant="secondary" onClick={() => setFiltersOpen(false)} block>
                {C.filters.done}
              </StickerButton>
            </SheetFooter>
          </SheetContent>
        </Sheet>
      )}
    </div>
  )
}

