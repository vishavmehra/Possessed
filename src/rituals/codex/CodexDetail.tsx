import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from 'react'
import { Link } from 'react-router'
import { ArrowLeft, ChevronDown, ChevronLeft, ChevronRight, Ellipsis } from 'lucide-react'
import type { Fusion } from '@shared/schemas'
import { describeVoice, getCardView, getPersonality, STAT_LABELS, type StatKey } from '@shared/personalities'
import { CreatureStage } from '@/components/creatures/CreatureStage'
import { hasWebGL } from '@/components/creatures/useCreatureImage'
import { Chip } from '@/components/ui/Chip'
import { IconButton } from '@/components/ui/IconButton'
import { Panel } from '@/components/ui/Panel'
import { RitualLoader } from '@/components/ui/RitualLoader'
import { Sigil } from '@/components/ui/Sigil'
import { DemoTag, Stamp } from '@/components/ui/Stamp'
import { StickerButton, StickerLink } from '@/components/ui/StickerButton'
import { toast } from '@/components/ui/Toaster'
import { useMediaQuery } from '@/components/ui/hooks'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Slider } from '@/components/ui/slider'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useSfx } from '@/engine/audio'
import type { RigMesh } from '@/engine/rig/mesh'
import { db } from '@/services/db'
import { useImageUrl } from '@/services/images'
import { cn } from '@/lib/utils'
import { CallingCardDialog, PitchPackDialog, requestExorcise, useArchive, useExorciseBusy } from './rites'
import { filedOn } from './rites/callingCard'
import { bornFromParents, type CodexRow, type ParentRef } from './codexModel'
import { AutopsyPlate } from './autopsy/AutopsyPlate'
import { clampStop, describeLayer, scrubRuler, scrubStops, scrubValueText, type AvailableLayer, type RulerStop } from './autopsy/autopsyView'
import { useAutopsy } from './autopsy/useAutopsy'

const KEYS = Object.keys(STAT_LABELS) as StatKey[]
const LANG = { en: 'English', hi: 'Hindi', hinglish: 'Hinglish' } as const

export const shortId = (id: string) => id.replace(/^demo_creature_/, '').replace(/^creature_/, '').toUpperCase()

export interface CodexDetailProps {
  row: CodexRow
  /** the shelf in its current filter + sort (rail, previous / next) */
  shelf: CodexRow[]
  /** every row, for parent names */
  all: CodexRow[]
  onClose: () => void
  onSelect: (id: string) => void
}

export function CodexDetail({ row, shelf, all, onClose, onSelect }: CodexDetailProps) {
  const { creature: c, product, archived } = row
  const view = getCardView(c.personalityCardId, c.voiceConfig.language, c.cursedVariant)
  const lg = useMediaQuery('(min-width: 1024px)')
  const md = useMediaQuery('(min-width: 768px)')
  const busy = useExorciseBusy()
  const play = useSfx()
  const [cardOpen, setCardOpen] = useState(false)
  const [pitchOpen, setPitchOpen] = useState(false)
  const [moreOpen, setMoreOpen] = useState(false)
  const [awake, setAwake] = useState(false)
  const [extras, setExtras] = useState<{ reels: number; fusions: Fusion[] } | null>(null)
  const [webgl] = useState(hasWebGL)
  // the live rig of the mounted stage (so the autopsy wireframe is the mesh being rendered) and the "stage ready" flag
  const [liveRig, setLiveRig] = useState<{ id: string; rig: RigMesh } | null>(null)
  const [settledId, setSettledId] = useState<string | null>(null)
  const [scrub, setScrub] = useState<{ id: string; stop: number; note: string | null; moved: boolean }>({ id: c.id, stop: 0, note: null, moved: false })
  const cardBtnRef = useRef<HTMLButtonElement>(null)
  const pitchBtnRef = useRef<HTMLButtonElement>(null)
  const moreBtnRef = useRef<HTMLButtonElement>(null)
  const nameRef = useRef<HTMLHeadingElement>(null)
  const stageReady = !webgl || !product || settledId === c.id
  const autopsy = useAutopsy({ creature: c, product, rig: liveRig?.id === c.id ? liveRig.rig : null, quality: lg ? 'high' : 'low', enabled: Boolean(product) })
  const model = autopsy.kind === 'ready' && (autopsy.model.creatureId === c.id || autopsy.model.creatureId === null) ? autopsy.model : null
  const stops = model ? scrubStops(model) : []
  const ruler = model ? scrubRuler(model) : []
  const mine = scrub.id === c.id
  const stop = mine && stops.length ? clampStop(scrub.stop, stops.length) : 0
  const layer = stops[stop]
  const layerText = layer && layer.id !== 'creature' ? describeLayer(layer, c.name) : null
  const scrubStatus = autopsy.kind === 'error' ? 'error' : model ? 'ready' : 'loading'
  // the Calling card opener lives in the More sheet on mobile (it closes), so focus returns to the sticky bar's More button there
  const returnFocusRef: RefObject<HTMLElement | null> = md ? cardBtnRef : moreBtnRef
  const pitchReturnRef: RefObject<HTMLElement | null> = md ? pitchBtnRef : moreBtnRef
  const i = shelf.findIndex((r) => r.creature.id === c.id)
  const prev = i > 0 ? shelf[i - 1] : null
  const next = i >= 0 && i < shelf.length - 1 ? shelf[i + 1] : null
  const nameOf = (id: string) => all.find((r) => r.creature.id === id)?.creature.name ?? null
  const children = all.filter((r) => r.creature.parentCreatureIds.includes(c.id))
  const lang = c.voiceConfig.language === 'hi' ? 'hi' : undefined

  // the creature wakes a beat after the detail opens (flutter + stretch); archived ones keep sleeping
  useEffect(() => {
    setAwake(false)
    const t = setTimeout(() => setAwake(true), 150)
    return () => clearTimeout(t)
  }, [c.id])

  // the stage reports ready through onReady; if it never does (image error), stop showing the loader after a while
  useEffect(() => {
    const t = setTimeout(() => setSettledId(c.id), 8000)
    return () => clearTimeout(t)
  }, [c.id])

  // opening a specimen (or stepping to another) moves focus to its name; later renders (the Exorcise rite) never do
  useEffect(() => {
    nameRef.current?.focus({ preventScroll: true })
  }, [c.id])

  useEffect(() => {
    let live = true
    setExtras(null)
    Promise.all([db.reels.toArray(), db.fusions.toArray()])
      .then(([reels, fusions]) => {
        if (!live) return
        setExtras({
          reels: reels.filter((r) => r.creatureIds.includes(c.id)).length,
          fusions: fusions.filter((f) => f.creatureAId === c.id || f.creatureBId === c.id || f.resultingCreatureId === c.id),
        })
      })
      .catch(() => live && setExtras({ reels: 0, fusions: [] }))
    return () => {
      live = false
    }
  }, [c.id])

  // Escape returns to the shelf (dialogs, menus and the ritual handle their own Escape first)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      if (document.querySelector('[role="dialog"], [role="menu"], [role="listbox"]')) return
      onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const wake = async () => {
    try {
      await useArchive.getState().restore(c.id)
      play('eyeOpen')
      toast.success(`${c.name} is awake again.`)
    } catch {
      play('uiError')
      toast.error(`${c.name} would not wake. Nothing changed.`)
    }
  }
  const exorcise = () => {
    setMoreOpen(false)
    requestExorcise(c.id)
  }
  const noProduct = 'This specimen lost its product image'
  const stats = KEYS.map((k) => ({ k, v: Math.round(c.sliders[k]) }))
  const caption = `${c.name}, a possessed ${product?.name ?? 'product'}. Personality ${view.name}. ${stats.map((s) => `${STAT_LABELS[s.k]} ${s.v}`).join(', ')}.`
  const captionFull = layerText ? `${caption} Autopsy layer: ${layerText}` : caption

  const facts = (
    <SpecimenFacts
      rows={[
        ['Specimen', shortId(c.id)],
        ['Filed', filedOn(c.createdAt)],
        ['From', product?.name ?? 'Product missing'],
        ['Kind', product?.category ?? 'Unknown'],
        ['Personality', view.name],
        ['Voice', `${describeVoice(getPersonality(c.personalityCardId), c.voiceConfig.rate, c.voiceConfig.pitch)} · ${LANG[c.voiceConfig.language]}`],
        ['Face', `${c.appearance.eyeStyle} eyes · ${c.appearance.mouthStyle} mouth`],
        ['Origin', c.isFusion ? `Fused from ${c.parentCreatureIds.map((id) => nameOf(id) ?? 'Lost specimen').join(' + ')}` : 'Original specimen'],
        ['Reels', extras === null ? 'Counting…' : extras.reels ? `${extras.reels} saved` : 'None yet'],
        ['Haunt', !product ? 'Unavailable' : product.trackingTarget ? 'Tracking target ready' : 'No tracking target yet. Haunt makes one.'],
      ]}
      stats={stats}
      demo={c.isDemo}
      archived={archived}
    />
  )
  const history = (
    <History
      id={c.id}
      fusions={extras?.fusions ?? null}
      kids={children.map((r) => ({ id: r.creature.id, name: r.creature.name }))}
      born={extras ? bornFromParents(c, extras.fusions, nameOf) : null}
      nameOf={nameOf}
      onSelect={onSelect}
    />
  )

  const moreItems: Array<{ key: string; label: string; icon: ReactNode; to?: string; onClick?: () => void; disabled?: string }> = [
    { key: 'stitch', label: 'Take to Stitch', icon: <Sigil name="stitch" size={18} />, to: `/stitch?creature=${encodeURIComponent(c.id)}` },
    { key: 'reel', label: 'Create a reel', icon: <Sigil name="unleash" size={18} />, to: `/unleash?creature=${encodeURIComponent(c.id)}` },
    { key: 'haunt', label: 'Open Haunt', icon: <Sigil name="haunt" size={18} />, to: `/haunt/${encodeURIComponent(c.id)}`, disabled: product ? undefined : noProduct },
  ]

  return (
    <article className="grid gap-6 px-(--gutter) pt-4 pb-[calc(var(--shell-inset-bottom)+6rem)] md:pb-16 lg:grid-cols-[minmax(200px,232px)_minmax(0,1fr)_minmax(290px,340px)] lg:pt-6 2xl:grid-cols-[minmax(240px,280px)_minmax(0,1fr)_minmax(320px,380px)]">
      {/* rail */}
      <aside className="hidden flex-col gap-4 self-start lg:sticky lg:top-4 lg:flex">
        <StickerButton variant="ghost" size="sm" icon={<ArrowLeft className="size-4" strokeWidth={1.75} />} onClick={onClose} className="self-start">
          Back to the shelf
        </StickerButton>
        <nav aria-label="Specimens on this shelf" className="max-h-[calc(100dvh-var(--shell-inset-top)-9rem)] overflow-y-auto pr-1">
          <ul className="flex flex-col gap-1">
            {shelf.map((r) => (
              <RailItem key={r.creature.id} row={r} active={r.creature.id === c.id} onSelect={onSelect} />
            ))}
          </ul>
        </nav>
      </aside>

      {/* stage */}
      <section className="flex min-w-0 flex-col gap-5" aria-labelledby="specimen-name">
        <div className="flex items-center justify-between gap-3 lg:hidden">
          <StickerButton variant="ghost" icon={<ArrowLeft className="size-4" strokeWidth={1.75} />} onClick={onClose}>
            Shelf
          </StickerButton>
          <span className="font-mono text-micro uppercase text-dust tabular-nums">{i >= 0 ? `${i + 1} of ${shelf.length}` : ''}</span>
        </div>

        <figure className="relative" aria-label={captionFull}>
          <Panel variant="inset" padding="none" className="relative h-[44dvh] min-h-[300px] overflow-hidden md:h-[56dvh] md:min-h-[320px] lg:h-[min(52dvh,560px)]">
            <OperatingPlate />
            {product ? (
              <CreatureStage
                key={c.id}
                creature={c}
                product={product}
                sleeping={archived || !awake}
                framing={{ align: 0.22, zoom: 1.12 }}
                quality={lg ? 'high' : 'low'}
                className="absolute! inset-0 rounded-panel"
                onReady={(v) => {
                  setLiveRig({ id: c.id, rig: v.rig })
                  setSettledId(c.id)
                }}
              />
            ) : (
              <p className="absolute inset-0 grid place-items-center p-6 text-center text-small text-ash">{noProduct}.</p>
            )}
            {product && !stageReady && (
              <div className="pointer-events-none absolute inset-0 grid place-items-center">
                <RitualLoader label="Preparing the creature engine…" size="sm" />
              </div>
            )}
            {/* the autopsy plate hides the live stage but never unmounts it; stop 0 (alive) draws nothing */}
            {product && layer && layer.id !== 'creature' && <AutopsyPlate layer={layer} product={product} />}
            {!lg && (
              <>
                {prev && (
                  <IconButton
                    label={`Previous: ${prev.creature.name}`}
                    icon={<ChevronLeft className="size-5" strokeWidth={1.75} />}
                    variant="secondary"
                    onClick={() => onSelect(prev.creature.id)}
                    className="absolute top-1/2 left-3 -translate-y-1/2"
                  />
                )}
                {next && (
                  <IconButton
                    label={`Next: ${next.creature.name}`}
                    icon={<ChevronRight className="size-5" strokeWidth={1.75} />}
                    variant="secondary"
                    onClick={() => onSelect(next.creature.id)}
                    className="absolute top-1/2 right-3 -translate-y-1/2"
                  />
                )}
              </>
            )}
            {product && !webgl && (
              <p className="absolute inset-x-3 bottom-3 rounded-control border border-candy/60 bg-void/85 px-3 py-2 text-small text-candy">
                3D stage unavailable. Showing the flat specimen.
              </p>
            )}
          </Panel>
          <figcaption className="sr-only">{captionFull}</figcaption>
          <div className="relative -mt-9 flex flex-wrap items-end gap-x-4 gap-y-2 pr-4 pl-4 md:-mt-11 md:pl-6">
            <h1
              id="specimen-name"
              ref={nameRef}
              tabIndex={-1}
              className={cn(
                'max-w-full font-display text-bone text-balance break-words outline-none focus-visible:outline-none [text-shadow:3px_3px_0_var(--color-ink)]',
                c.name.length > 20 ? 'text-heading' : 'text-title',
              )}
            >
              {c.name}
            </h1>
            <div className="flex flex-wrap items-center gap-2 pb-1.5">
              {c.isDemo && <DemoTag />}
              {c.cursedVariant ? <Stamp tone="blood">Cursed</Stamp> : c.isFusion ? <Stamp tone="violet">Fused</Stamp> : null}
              {archived && (
                <Chip tone="bone" size="sm">
                  Asleep
                </Chip>
              )}
            </div>
          </div>
        </figure>

        {product && (
          <AutopsyScrub
            status={scrubStatus}
            ruler={ruler}
            stops={stops}
            stop={stop}
            note={mine ? scrub.note : null}
            announce={mine && scrub.moved && layer ? describeLayer(layer, c.name) : ''}
            onStop={(n) => setScrub({ id: c.id, stop: clampStop(n, stops.length), note: null, moved: true })}
            onMissing={(reason) => setScrub({ id: c.id, stop, note: reason, moved: mine ? scrub.moved : false })}
          />
        )}

        <div className="flex flex-col gap-1.5 pl-4 md:pl-6">
          {c.catchphrase ? (
            <p lang={lang} className="max-w-[52ch] text-lead text-bone">
              “{c.catchphrase}”
            </p>
          ) : (
            <p className="text-body text-ash">No catchphrase yet. Give it one in the Possession Studio.</p>
          )}
          <p className="font-mono text-label uppercase text-dust">
            {view.name} · from {product?.name ?? 'a lost product'}
          </p>
        </div>

        {/* actions: tablet + desktop */}
        {md && (
          <div className="flex flex-wrap items-center gap-3 pt-1">
            {archived && (
              <StickerButton icon={<Sigil name="crypt" size={18} />} onClick={() => void wake()} sound={false}>
                Wake it
              </StickerButton>
            )}
            <StickerLink to={`/possess/${encodeURIComponent(c.id)}`} variant={archived ? 'secondary' : 'primary'} icon={<Sigil name="possess" size={18} />}>
              Open Possession Studio
            </StickerLink>
            <StickerButton
              ref={cardBtnRef}
              variant="secondary"
              icon={<Sigil name="specimen" size={18} />}
              onClick={() => setCardOpen(true)}
              disabled={!product}
              disabledReason={product ? undefined : noProduct}
            >
              Calling card
            </StickerButton>
            <StickerButton
              ref={pitchBtnRef}
              variant="secondary"
              icon={<Sigil name="brand" size={18} />}
              onClick={() => setPitchOpen(true)}
              disabled={!product}
              disabledReason={product ? undefined : noProduct}
            >
              Press a pitch pack
            </StickerButton>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <StickerButton variant="ghost" trailingIcon={<ChevronDown className="size-4" strokeWidth={1.75} />} aria-label="More rituals">
                  More
                </StickerButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                {moreItems.map((m) => (
                  <DropdownMenuItem key={m.key} asChild={!m.disabled} disabled={Boolean(m.disabled)}>
                    {m.disabled ? (
                      <span>
                        {m.icon}
                        {m.label}
                      </span>
                    ) : (
                      <Link to={m.to ?? '#'}>
                        {m.icon}
                        {m.label}
                      </Link>
                    )}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
            <StickerButton
              variant="danger"
              icon={<Sigil name="exorcise" size={18} />}
              onClick={exorcise}
              disabled={busy}
              disabledReason={busy ? 'Finish the current exorcism first' : undefined}
              className="md:ml-auto"
              sound={false}
            >
              Exorcise
            </StickerButton>
          </div>
        )}
      </section>

      {/* facts + history */}
      {md ? (
        <aside className="flex flex-col gap-8 md:grid md:grid-cols-2 md:items-start lg:flex lg:pt-2">
          {facts}
          {history}
        </aside>
      ) : (
        <Tabs defaultValue="specimen" className="gap-5">
          <TabsList className="self-start">
            <TabsTrigger value="specimen" className="min-h-11">
              Specimen
            </TabsTrigger>
            <TabsTrigger value="history" className="min-h-11">
              History
            </TabsTrigger>
          </TabsList>
          <TabsContent value="specimen">{facts}</TabsContent>
          <TabsContent value="history">{history}</TabsContent>
        </Tabs>
      )}

      {/* mobile sticky action bar, above the dock */}
      {!md && (
        <div className="sticky bottom-[calc(var(--shell-inset-bottom)+0.75rem)] z-(--z-hud) -mx-1 flex items-center gap-3 rounded-panel border border-slab bg-crypt p-2 shadow-lift">
          {archived ? (
            <StickerButton icon={<Sigil name="crypt" size={18} />} onClick={() => void wake()} block className="flex-1" sound={false}>
              Wake it
            </StickerButton>
          ) : (
            <StickerLink to={`/possess/${encodeURIComponent(c.id)}`} icon={<Sigil name="possess" size={18} />} block className="flex-1">
              Possess
            </StickerLink>
          )}
          <StickerButton ref={moreBtnRef} variant="secondary" icon={<Ellipsis className="size-4" strokeWidth={1.75} />} onClick={() => setMoreOpen(true)} aria-label="More rituals">
            More
          </StickerButton>
        </div>
      )}
      <Sheet open={moreOpen} onOpenChange={setMoreOpen}>
        <SheetContent side="bottom" className="gap-3 pb-[calc(env(safe-area-inset-bottom)+1.5rem)]">
          <SheetHeader>
            <SheetTitle>{c.name}</SheetTitle>
            <SheetDescription>More rituals for this specimen.</SheetDescription>
          </SheetHeader>
          <div className="flex flex-col gap-3 px-4">
            {archived && (
              <StickerButton block icon={<Sigil name="crypt" size={18} />} onClick={() => void wake().then(() => setMoreOpen(false))} sound={false}>
                Wake it
              </StickerButton>
            )}
            {archived && (
              <StickerLink to={`/possess/${encodeURIComponent(c.id)}`} variant="secondary" block icon={<Sigil name="possess" size={18} />}>
                Open Possession Studio
              </StickerLink>
            )}
            <StickerButton variant="secondary" block icon={<Sigil name="specimen" size={18} />} disabled={!product} disabledReason={product ? undefined : noProduct} onClick={() => {
              setMoreOpen(false)
              setCardOpen(true)
            }}>
              Calling card
            </StickerButton>
            <StickerButton variant="secondary" block icon={<Sigil name="brand" size={18} />} disabled={!product} disabledReason={product ? undefined : noProduct} onClick={() => {
              setMoreOpen(false)
              setPitchOpen(true)
            }}>
              Press a pitch pack
            </StickerButton>
            {moreItems.map((m) =>
              m.disabled ? (
                <StickerButton key={m.key} variant="secondary" block icon={m.icon} disabled disabledReason={m.disabled}>
                  {m.label}
                </StickerButton>
              ) : (
                <StickerLink key={m.key} to={m.to ?? '#'} variant="secondary" block icon={m.icon}>
                  {m.label}
                </StickerLink>
              ),
            )}
            <StickerButton variant="danger" block icon={<Sigil name="exorcise" size={18} />} onClick={exorcise} disabled={busy} disabledReason={busy ? 'Finish the current exorcism first' : undefined} sound={false}>
              Exorcise
            </StickerButton>
          </div>
        </SheetContent>
      </Sheet>

      {product && <CallingCardDialog creature={c} product={product} open={cardOpen} onOpenChange={setCardOpen} returnFocusRef={returnFocusRef} />}
      {product && <PitchPackDialog creature={c} product={product} open={pitchOpen} onOpenChange={setPitchOpen} returnFocusRef={pitchReturnRef} />}
    </article>
  )
}

function RailItem({ row, active, onSelect }: { row: CodexRow; active: boolean; onSelect: (id: string) => void }) {
  const src = useImageUrl(row.product?.cutout)
  const ref = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (active) ref.current?.scrollIntoView({ block: 'nearest' })
  }, [active])
  return (
    <li>
      <button
        ref={ref}
        type="button"
        onClick={() => onSelect(row.creature.id)}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
          e.preventDefault()
          const li = e.currentTarget.parentElement
          const sib = (e.key === 'ArrowDown' ? li?.nextElementSibling : li?.previousElementSibling)?.querySelector('button')
          sib?.focus()
        }}
        aria-current={active ? 'true' : undefined}
        className={cn(
          'flex min-h-14 w-full items-center gap-3 rounded-control border px-2 py-1.5 text-left transition-colors',
          active ? 'border-violet bg-tomb text-bone' : 'border-transparent text-ash hover:bg-tomb/60 hover:text-bone',
        )}
      >
        <span className={cn('grid size-11 shrink-0 place-items-center overflow-hidden rounded-[8px] bg-void', row.archived && 'opacity-50 saturate-0')}>
          {src && <img src={src} alt="" className="size-full object-contain p-1" draggable={false} />}
        </span>
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-small font-semibold">{row.creature.name}</span>
          <span className="truncate font-mono text-micro uppercase text-dust">{getCardView(row.creature.personalityCardId, 'en', row.creature.cursedVariant).name}</span>
        </span>
      </button>
    </li>
  )
}

function SpecimenFacts({ rows, stats, demo, archived }: { rows: Array<[string, string]>; stats: Array<{ k: StatKey; v: number }>; demo: boolean; archived: boolean }) {
  return (
    <Panel as="section" variant="specimen" tape="top" padding="md" className="rotate-[0.8deg]" aria-labelledby="facts-title">
      <div className="flex items-baseline justify-between gap-3 border-b-2 border-ink/80 pb-2">
        <h2 id="facts-title" className="font-mono text-label font-bold uppercase tracking-label">
          Specimen label
        </h2>
        <span className="font-mono text-micro uppercase">{demo ? 'Demo data' : archived ? 'Asleep' : 'Your specimen'}</span>
      </div>
      <dl className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-x-3 gap-y-2 pt-3 text-small">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="font-mono text-micro uppercase leading-5 text-void/70">{k}</dt>
            <dd className="leading-5 font-medium break-words">{v}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-4 grid gap-2 border-t-2 border-dashed border-ink/50 pt-3">
        {stats.map((s) => (
          <div key={s.k} className="grid grid-cols-[6.5rem_minmax(0,1fr)_2rem] items-center gap-3">
            <span className="font-mono text-micro uppercase text-void/70">{STAT_LABELS[s.k]}</span>
            <span className="h-2 overflow-hidden rounded-pill bg-void/15">
              <span className="block h-full rounded-pill bg-void" style={{ width: `${s.v}%` }} />
            </span>
            <span className="text-right font-mono text-label font-bold tabular-nums">{s.v}</span>
          </div>
        ))}
      </div>
    </Panel>
  )
}

function History({
  id,
  fusions,
  kids,
  born,
  nameOf,
  onSelect,
}: {
  id: string
  fusions: Fusion[] | null
  kids: Array<{ id: string; name: string }>
  /** parents of a fusion with no log row of its own (see bornFromParents) */
  born: ParentRef[] | null
  nameOf: (id: string) => string | null
  onSelect: (id: string) => void
}) {
  const link = (cid: string) => {
    const n = nameOf(cid)
    return n ? (
      <button type="button" onClick={() => onSelect(cid)} className="font-semibold text-bone underline decoration-violet decoration-2 underline-offset-4 hover:text-violet">
        {n}
      </button>
    ) : (
      <span className="text-dust">Lost specimen</span>
    )
  }
  const entries = (fusions ?? []).map((f) => {
    const date = filedOn(f.createdAt)
    if (f.resultingCreatureId === id)
      return (
        <li key={f.id}>
          Born {date} from {link(f.creatureAId)} + {link(f.creatureBId)} as {f.concept.name}.
        </li>
      )
    const other = f.creatureAId === id ? f.creatureBId : f.creatureAId
    return (
      <li key={f.id}>
        Stitched {date} with {link(other)} into {link(f.resultingCreatureId)}.
      </li>
    )
  })
  const listed = new Set((fusions ?? []).map((f) => f.resultingCreatureId))
  if (born)
    entries.unshift(
      <li key="born-from">
        Born from{' '}
        {born.map((p, n) => (
          <span key={`${p.id}-${n}`}>
            {n > 0 && ' + '}
            {link(p.id)}
          </span>
        ))}
        .
      </li>,
    )
  for (const k of kids) if (!listed.has(k.id)) entries.push(<li key={`kid-${k.id}`}>Parent of {link(k.id)}.</li>)

  return (
    <section className="flex flex-col gap-3" aria-labelledby="history-title">
      <h2 id="history-title" className="font-sans text-heading text-bone">
        Fusion history
      </h2>
      {fusions === null ? (
        <p className="text-small text-ash">Reading the operating table log…</p>
      ) : entries.length ? (
        <ul className="flex list-none flex-col gap-2 border-l-2 border-violet/60 pl-4 text-small text-ash">{entries}</ul>
      ) : (
        <div className="flex flex-col items-start gap-3 rounded-panel border border-dashed border-rune p-4">
          <p className="text-small text-ash">No fusions yet. Two objects, one questionable experiment.</p>
          <StickerLink to={`/stitch?creature=${encodeURIComponent(id)}`} variant="ghost" size="sm" icon={<Sigil name="stitch" size={18} />}>
            Take it to the operating table
          </StickerLink>
        </div>
      )}
    </section>
  )
}

/** Stitch marks (cross stitches) around the plate edge, as points on the plate ellipse in a 400 x 150 box. */
const STITCHES: ReadonlyArray<readonly [number, number]> = [
  [382, 91],
  [18, 91],
  [18, 59],
  [382, 59],
  [294, 129],
  [106, 129],
  [106, 21],
  [294, 21],
]

/** The painted operating plate: a lit floor pool, a stitched edge and a soft contact shadow under the creature. Decorative. */
function OperatingPlate() {
  const pool = useId()
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0">
      {/* the overhead lab lamp: a faint cone of light falling onto the plate */}
      <div className="absolute inset-x-0 top-0 h-[88%] bg-linear-to-b from-bone/9 via-bone/3 to-transparent [clip-path:polygon(40%_0,60%_0,94%_100%,6%_100%)]" />
      <svg viewBox="0 0 400 150" className="absolute inset-x-[4%] bottom-[-3%] h-auto w-[92%]">
        <defs>
          <radialGradient id={pool} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="var(--color-bone)" stopOpacity="0.2" />
            <stop offset="55%" stopColor="var(--color-bone)" stopOpacity="0.07" />
            <stop offset="100%" stopColor="var(--color-bone)" stopOpacity="0" />
          </radialGradient>
        </defs>
        <ellipse cx="200" cy="75" rx="198" ry="73" fill={`url(#${pool})`} />
        <ellipse cx="200" cy="75" rx="120" ry="42" fill={`url(#${pool})`} />
        <ellipse cx="200" cy="75" rx="182" ry="62" fill="none" stroke="var(--color-bone)" strokeOpacity="0.32" strokeWidth="1.5" strokeDasharray="7 6" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        <ellipse cx="200" cy="75" rx="150" ry="50" fill="none" stroke="var(--color-bone)" strokeOpacity="0.14" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        {STITCHES.map(([x, y]) => (
          <path key={`${x}-${y}`} d={`M${x - 4} ${y - 4}L${x + 4} ${y + 4}M${x + 4} ${y - 4}L${x - 4} ${y + 4}`} stroke="var(--color-bone)" strokeOpacity="0.45" strokeWidth="1.5" strokeLinecap="round" fill="none" vectorEffect="non-scaling-stroke" />
        ))}
      </svg>
      <div className="absolute bottom-[8%] left-1/2 h-[5%] w-[42%] -translate-x-1/2 rounded-[50%] bg-ink/70 blur-md" />
    </div>
  )
}

interface AutopsyScrubProps {
  status: 'loading' | 'error' | 'ready'
  ruler: RulerStop[]
  stops: AvailableLayer[]
  stop: number
  /** why a missing stop is unavailable, after the user tried it */
  note: string | null
  /** text for the polite live region (empty until the user has moved the scrub) */
  announce: string
  onStop: (index: number) => void
  onMissing: (reason: string) => void
}

/** The labelled scrub under the stage: Radix slider (arrows) plus a ruler of >= 44px stop buttons (no drag needed). */
function AutopsyScrub({ status, ruler, stops, stop, note, announce, onStop, onMissing }: AutopsyScrubProps) {
  const labelId = useId()
  const n = stops.length
  return (
    <div role="group" aria-labelledby={labelId} data-autopsy-scrub className="flex max-w-[36rem] flex-col gap-1 pl-4 md:pl-6">
      <div className="flex items-baseline justify-between gap-3">
        <span id={labelId} className="font-mono text-label uppercase tracking-label text-ash">
          Peel the specimen
        </span>
        {status === 'loading' && (
          <span role="status" className="font-mono text-micro uppercase text-dust">
            Reading the specimen…
          </span>
        )}
      </div>
      {status === 'error' ? (
        <p role="status" className="rounded-control border border-candy/60 px-3 py-2 text-small text-candy">
          The autopsy could not be prepared. The specimen itself is untouched.
        </p>
      ) : (
        <>
          <Slider
            aria-label="Peel the specimen"
            tone="violet"
            min={0}
            max={Math.max(1, n - 1)}
            step={1}
            value={[stop]}
            disabled={status !== 'ready' || n < 2}
            onValueChange={(v) => onStop(v[0] ?? 0)}
            getAriaValueText={(v) => scrubValueText(stops[v], v, n)}
          />
          {ruler.length === 0 && status === 'loading' && <div aria-hidden className="min-h-11 max-md:min-h-[5.75rem]" />}
          {ruler.length > 0 && (
            <ol className="flex flex-wrap gap-1" aria-label="Autopsy layers">
              {ruler.map((r) => {
                const idx = r.index
                const active = idx !== null && idx === stop
                return (
                  <li key={r.id}>
                    <button
                      type="button"
                      aria-pressed={idx === null ? undefined : active}
                      aria-disabled={idx === null ? true : undefined}
                      title={r.reason ?? undefined}
                      onClick={() => (idx === null ? onMissing(r.reason ?? 'This layer was not kept.') : onStop(idx))}
                      className={cn(
                        'min-h-11 min-w-11 rounded-control border px-3 font-mono text-micro uppercase tracking-label transition-colors',
                        active
                          ? 'border-violet bg-tomb font-bold text-bone'
                          : idx === null
                            ? 'border-dashed border-rune text-dust'
                            : 'border-rune text-ash hover:bg-tomb/60 hover:text-bone',
                      )}
                    >
                      {r.label}
                      {idx === null && <span className="sr-only">{`, unavailable. ${r.reason ?? ''}`}</span>}
                    </button>
                  </li>
                )
              })}
            </ol>
          )}
          {note && (
            <p role="status" className="text-small text-ash">
              Not available: {note}
            </p>
          )}
        </>
      )}
      <div className="sr-only" role="status" aria-live="polite">
        {announce}
      </div>
    </div>
  )
}
