import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { cursedUnlockProgress } from '@shared/personalities'
import { secondsLeft, RESURRECTION_MS } from '@/engine/possession/exorcise'
import { EmptyState } from '@/components/ui/EmptyState'
import { ErrorState } from '@/components/ui/ErrorState'
import { Meter } from '@/components/ui/Meter'
import { Panel } from '@/components/ui/Panel'
import { RitualLoader } from '@/components/ui/RitualLoader'
import { SectionHeading } from '@/components/ui/SectionHeading'
import { Sigil } from '@/components/ui/Sigil'
import { DemoTag, Stamp } from '@/components/ui/Stamp'
import { StickerButton, StickerLink } from '@/components/ui/StickerButton'
import { VisuallyHidden } from '@/components/ui/VisuallyHidden'
import { useMediaQuery } from '@/components/ui/hooks'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useReducedMotion } from '@/state/session'
import { duration, ease, stagger } from '@/styles/motion'
import { cn } from '@/lib/utils'
import { undoExorcise, useExorciseSession } from './rites'
import type { ExorciseSnapshot } from './rites'
import { CodexCard } from './CodexCard'
import { applyFilter, applySort, FILTERS, SORTS, type CodexRow, type FilterId, type SortId } from './codexModel'
import { isDropped, successorIds, tiltFor } from './shelfLayout'

export const TITLE_ID = 'codex-title'

export interface CodexShelfProps {
  status: 'loading' | 'error' | 'ready'
  rows: CodexRow[]
  counts: Record<FilterId, number>
  now: number
  filter: FilterId
  sort: SortId
  onFilter: (f: FilterId) => void
  onSort: (s: SortId) => void
  onOpen: (id: string) => void
  ownCount: number
  /** the Crypt store's monotonic "creatures ever created" counter */
  createdCount: number
  focusId: string | null
  /** the creature that was just restored (Undo or Wake): its card wears a "Back" stamp while this is set */
  backId?: string | null
  onFocused: () => void
  retry: () => void
  retrying: boolean
}

export function parentsLabel(row: CodexRow, rows: readonly CodexRow[]): string | null {
  if (!row.creature.isFusion) return null
  const names = row.creature.parentCreatureIds.map((id) => rows.find((r) => r.creature.id === id)?.creature.name ?? 'Lost specimen')
  return names.length ? names.join(' + ') : 'Lost specimen'
}

export function CodexShelf(p: CodexShelfProps) {
  const { status, rows, counts, now, filter, sort } = p
  const reduced = useReducedMotion()
  const md = useMediaQuery('(min-width: 768px)')
  const lg = useMediaQuery('(min-width: 1024px)')
  const xl = useMediaQuery('(min-width: 1280px)')
  const cols = xl ? 5 : lg ? 4 : md ? 3 : 2
  const session = useExorciseSession()
  const visible = useMemo(() => applySort(applyFilter(rows, filter, now), sort), [rows, filter, sort, now])
  const newest = useMemo(
    () => rows.filter((r) => !r.creature.isDemo && !r.archived).reduce<CodexRow | null>((best, r) => (!best || r.creature.createdAt > best.creature.createdAt ? r : best), null)?.creature.id,
    [rows],
  )
  const seal = cursedUnlockProgress(p.createdCount)
  const mine = useMemo(() => visible.filter((r) => !r.creature.isDemo), [visible])
  const demo = useMemo(() => visible.filter((r) => r.creature.isDemo), [visible])
  const grid = (list: CodexRow[]) => (
    // keyed on filter + sort: a new order fans in fresh instead of cards sliding across each other
    <ul key={`${filter}:${sort}`} className="grid grid-cols-2 gap-x-4 gap-y-8 md:grid-cols-3 lg:grid-cols-4 lg:gap-x-6 lg:gap-y-10 xl:grid-cols-5">
      <AnimatePresence mode="popLayout" initial={!reduced}>
        {list.map((row, i) => {
          const pending = session.id === row.creature.id && session.state.phase !== 'idle'
          const body = pending ? (
            <GhostSlot snap={session} />
          ) : (
            // rotation lives on this inner element; the motion.li only animates position, so layout never mixes with tilt
            <div
              className="mx-auto max-w-72 rotate-(--tilt) transition-[rotate] duration-300 hover:rotate-0 focus-within:rotate-0 motion-off:rotate-0"
              style={{ '--tilt': `${tiltFor(row.creature.id)}deg` } as CSSProperties}
            >
              <CodexCard row={row} parents={parentsLabel(row, rows)} isNew={row.creature.id === newest} back={row.creature.id === p.backId} onOpen={p.onOpen} />
            </div>
          )
          const cls = cn('relative', isDropped(i, cols) && 'top-5 md:top-10')
          // reduced motion: plain list items (no entrance, no layout animation, no Motion at all)
          return reduced ? (
            <li key={row.creature.id} className={cls}>
              {body}
            </li>
          ) : (
            <motion.li
              key={row.creature.id}
              layout="position"
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.94 }}
              transition={{ duration: duration.card, ease: ease.out, delay: i < 12 ? i * stagger.tight : 0 }}
              className={cls}
            >
              {body}
            </motion.li>
          )
        })}
      </AnimatePresence>
    </ul>
  )

  const onFocused = useRef(p.onFocused)
  onFocused.current = p.onFocused

  // Remember, for every card that leaves the shelf, which card sits next to it, so focus can move there.
  const visibleIds = useMemo(() => visible.map((r) => r.creature.id), [visible])
  const prevIds = useRef<readonly string[]>([])
  const successors = useRef(new Map<string, string | null>())
  useEffect(() => {
    if (status !== 'ready') return
    const map = successors.current
    for (const [gone, next] of successorIds(prevIds.current, visibleIds)) map.set(gone, next)
    for (const id of visibleIds) map.delete(id)
    if (map.size > 64) map.clear()
    prevIds.current = visibleIds
  }, [visibleIds, status])

  // Return focus to the card we came from. If that card is gone (banished or asleep) focus its neighbour; the title
  // is the fallback only for an empty shelf. Never jumps to the page top.
  const phase = session.state.phase
  useEffect(() => {
    const id = p.focusId
    if (!id || status !== 'ready') return
    const raf = requestAnimationFrame(() => {
      const find = (cardId: string) => document.querySelector<HTMLElement>(`[data-card-id="${CSS.escape(cardId)}"]`)
      let card = find(id)
      let moved = false
      if (!card) {
        // still in the list but drawn as a ghost slot: wait for the window to end (this effect re-runs on phase)
        if (visibleIds.includes(id)) return
        const next = successors.current.get(id)
        card = (next ? find(next) : null) ?? (visibleIds[0] ? find(visibleIds[0]) : null)
        moved = true
      }
      if (card) {
        card.style.scrollMarginTop = 'calc(var(--shell-inset-top) + 1rem)'
        card.style.scrollMarginBottom = 'calc(var(--shell-inset-bottom) + 1rem)'
        card.focus({ preventScroll: true })
        card.scrollIntoView({ block: moved ? 'center' : 'nearest' })
      } else {
        const title = document.getElementById(TITLE_ID)
        title?.setAttribute('tabindex', '-1')
        title?.focus()
      }
      onFocused.current()
    })
    return () => cancelAnimationFrame(raf)
  }, [p.focusId, status, visibleIds, phase])

  // Mobile tab strip: keep the selected tab in view, and show a right-edge cue while more tabs hide off to the right.
  const tabsRef = useRef<HTMLDivElement>(null)
  const [moreRight, setMoreRight] = useState(false)
  useEffect(() => {
    const list = tabsRef.current
    if (!list) return
    const update = () => setMoreRight(list.scrollWidth > list.clientWidth + 1 && list.scrollLeft + list.clientWidth < list.scrollWidth - 1)
    const tab = list.querySelector<HTMLElement>('[role=tab][aria-selected=true]')
    if (tab) {
      const l = list.getBoundingClientRect()
      const t = tab.getBoundingClientRect()
      if (t.right > l.right) list.scrollTo({ left: list.scrollLeft + (t.right - l.right) + 8, behavior: 'auto' })
      else if (t.left < l.left) list.scrollTo({ left: list.scrollLeft - (l.left - t.left) - 8, behavior: 'auto' })
    }
    update()
    list.addEventListener('scroll', update, { passive: true })
    const ro = new ResizeObserver(update)
    ro.observe(list)
    return () => {
      list.removeEventListener('scroll', update)
      ro.disconnect()
    }
  }, [filter, status, counts, md])

  const renderSort = (className: string) => (
    <Select value={sort} onValueChange={(v) => p.onSort(v as SortId)}>
      <SelectTrigger aria-label="Sort specimens" className={cn('min-h-11 shrink-0', className)}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {SORTS.map((s) => (
          <SelectItem key={s.id} value={s.id}>
            {s.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )

  return (
    <div className="flex flex-col gap-4 px-(--gutter) pt-3 pb-16 md:gap-8 md:pt-8 lg:gap-8">
      <header className="grid items-end gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(280px,340px)] lg:gap-6">
        <div className="flex flex-col gap-4 md:gap-5">
          <SectionHeading
            id={TITLE_ID}
            level={1}
            size="display"
            title="The Codex"
            description={
              status === 'ready' && p.ownCount === 0 ? (
                <>
                  {/* mobile folds the "nothing filed yet" note into the description so the shelf starts higher */}
                  <span className="md:hidden">Nothing of yours is filed yet. These cards are demo data.</span>
                  <span className="max-md:hidden">Every specimen you have woken, filed in order of arrival.</span>
                </>
              ) : (
                'Every specimen you have woken, filed in order of arrival.'
              )
            }
          />
          {status === 'ready' && p.ownCount === 0 && (
            <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:gap-5">
              <StickerLink to="/summon" icon={<Sigil name="summon" size={18} />} className="shrink-0">
                Summon your first specimen
              </StickerLink>
              <p className="max-w-[40ch] text-small text-ash max-md:hidden">Nothing of yours is filed yet. These cards are demo data.</p>
            </div>
          )}
        </div>
        {md && <CursedSeal have={seal.have} need={seal.need} unlocked={seal.unlocked} compact={false} />}
      </header>

      {status === 'error' ? (
        <ErrorState
          title="The archive would not open"
          whatFailed="Local storage is unavailable in this browser session."
          dataSafe
          onRetry={p.retry}
          retrying={p.retrying}
          suggestions={['Leave private browsing, or allow site data for this page.']}
        />
      ) : (
        <Tabs value={filter} onValueChange={(v) => p.onFilter(v as FilterId)} className="min-w-0 gap-4 md:gap-6">
          {!md && (
            <div className="flex items-end gap-3">
              <div className="min-w-0 flex-1">
                <CursedSeal have={seal.have} need={seal.need} unlocked={seal.unlocked} compact />
              </div>
              {renderSort('w-40')}
            </div>
          )}
          <div className="flex min-w-0 flex-col gap-3 md:flex-row md:items-end md:justify-between md:gap-6">
            <div className="relative -mx-1 min-w-0 max-w-full">
              {/* padding keeps the focus ring inside the scrolling strip; the cue fades out the tabs that hide to the right */}
              <TabsList ref={tabsRef} variant="line" aria-label="Filter specimens" className="max-w-full min-w-0 p-1 pb-1.5">
                {FILTERS.map((f) => (
                  <TabsTrigger key={f.id} value={f.id} className="min-h-11 after:-bottom-1.5">
                    {f.label}
                    <span className="font-mono text-micro text-dust tabular-nums">{status === 'ready' ? counts[f.id] : ''}</span>
                  </TabsTrigger>
                ))}
              </TabsList>
              <span
                aria-hidden
                className={cn(
                  'pointer-events-none absolute inset-y-0 right-0 w-12 bg-linear-to-l from-void to-transparent transition-opacity duration-150',
                  moreRight ? 'opacity-100' : 'opacity-0',
                )}
              />
            </div>
            {md && renderSort('w-52')}
          </div>

          <TabsContent value={filter} className="flex flex-col gap-4 md:gap-6" tabIndex={-1}>
            {filter === 'archived' && counts.archived > 0 && (
              <p className="max-w-[62ch] text-small text-ash">
                Sleeping creatures stay here until you wake them. Other rooms may still list them for now.
              </p>
            )}
            {status === 'loading' ? (
              <ShelfSkeleton cols={cols} />
            ) : visible.length === 0 ? (
              <FilterEmpty filter={filter} have={seal.have} onFilter={p.onFilter} />
            ) : (
              <>
                <VisuallyHidden aria-live="polite">{`${visible.length} specimens shown`}</VisuallyHidden>
                {mine.length > 0 && (
                  <section aria-labelledby="codex-mine" className="flex flex-col gap-4">
                    <h2 id="codex-mine" className="font-mono text-label uppercase tracking-label text-ash">
                      Your specimens <span className="text-dust tabular-nums">{mine.length}</span>
                    </h2>
                    {grid(mine)}
                  </section>
                )}
                {demo.length > 0 && (
                  <section aria-labelledby="codex-demo" className={cn('flex flex-col gap-4', mine.length > 0 && 'pt-4 md:pt-8')}>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                      <h2 id="codex-demo" className="font-sans text-heading text-bone">
                        Demo Crypt specimens <span className="font-mono text-label text-dust tabular-nums">{demo.length}</span>
                      </h2>
                      <DemoTag title="Demo data: seeded in every copy of the app, not made by you" />
                      <p className="text-small text-ash">Seeded in every copy of the app. Banished ones return on reload.</p>
                    </div>
                    {grid(demo)}
                  </section>
                )}
              </>
            )}
          </TabsContent>
        </Tabs>
      )}

      <p className="flex items-center gap-2 pt-4 font-mono text-micro uppercase text-dust">
        <Sigil name="crypt" size={16} aria-hidden />
        Everything here lives on this device. No account, no network.
      </p>
    </div>
  )
}

function CursedSeal({ have, need, unlocked, compact }: { have: number; need: number; unlocked: boolean; compact: boolean }) {
  if (compact)
    return <Meter label="Cursed seal" value={have} max={need} kind="meter" tone="blood" size="sm" valueText={unlocked ? 'Seal broken' : `${have} of ${need} made`} />
  const text = `${have} of ${need} creatures made`
  return (
    <Panel variant="specimen" tape="tr" padding="sm" className="relative -rotate-[1.5deg] lg:mb-2">
      <div className="flex items-baseline justify-between gap-3 pb-2">
        <span className="font-mono text-label font-bold uppercase tracking-label">Cursed seal</span>
        <span className="font-mono text-label tabular-nums">
          {have} / {need}
        </span>
      </div>
      <Meter label="Cursed seal" hideLabel value={have} max={need} kind="meter" tone="blood" size="sm" valueText={unlocked ? 'Seal broken' : text} />
      <p className="pt-2 text-small leading-snug text-void/80">
        {unlocked ? 'Cursed variants are unlocked in the Possession Studio.' : `Cursed variants wake after ${need} creatures made on this device.`}
      </p>
      {unlocked && (
        <span className="absolute -top-3 right-8">
          <Stamp tone="blood" rotate={6}>
            Seal broken
          </Stamp>
        </span>
      )}
    </Panel>
  )
}

function GhostSlot({ snap }: { snap: ExorciseSnapshot }) {
  const ref = useRef<HTMLButtonElement>(null)
  const ms = snap.state.phase === 'exorcising' ? snap.state.remainingMs : 0
  const exorcising = snap.state.phase === 'exorcising'
  const secs = secondsLeft(snap.state)
  const banish = snap.mode === 'banish'
  const label = !exorcising ? (banish ? 'Gone' : 'Asleep') : banish ? 'Exorcised' : 'Drifting off'
  useEffect(() => ref.current?.focus(), [])
  return (
    <div
      role="status"
      className="mx-auto flex aspect-[5/7] max-w-72 flex-col items-center justify-center gap-3 rounded-card border-2 border-dashed border-rune bg-crypt/50 p-4 text-center"
    >
      <Sigil name="exorcise" size={32} className={banish ? 'text-blood' : 'text-violet'} aria-hidden />
      <div className="flex flex-col items-center gap-1">
        <p className="font-mono text-label uppercase tracking-label text-bone">{label}</p>
        {exorcising && (
          <>
            <span aria-hidden className="font-mono text-title leading-none text-bone tabular-nums">
              {secs}
            </span>
            <VisuallyHidden>{`Undo in ${secs} ${secs === 1 ? 'second' : 'seconds'}`}</VisuallyHidden>
          </>
        )}
      </div>
      <Meter label="Resurrection window" hideLabel value={ms} max={RESURRECTION_MS} tone={banish ? 'blood' : 'violet'} size="sm" valueText={`${secs} seconds left`} className="w-full" />
      <StickerButton ref={ref} variant="special" size="sm" className="min-h-11" onClick={() => void undoExorcise()} disabled={!exorcising} sound={false}>
        Undo
      </StickerButton>
      <VisuallyHidden>{snap.name}</VisuallyHidden>
    </div>
  )
}

function ShelfSkeleton({ cols }: { cols: number }) {
  return (
    <div aria-busy="true" className="flex flex-col gap-6">
      <RitualLoader size="sm" layout="inline" label="Opening the Codex…" />
      <ul aria-hidden className="grid grid-cols-2 gap-x-4 gap-y-8 md:grid-cols-3 lg:grid-cols-4 lg:gap-x-6 xl:grid-cols-5">
        {Array.from({ length: cols * 2 }, (_, i) => (
          <li key={i} className="mx-auto aspect-[5/7] w-full max-w-72 animate-pulse rounded-card border-[3px] border-slab bg-crypt motion-off:animate-none" />
        ))}
      </ul>
    </div>
  )
}

function FilterEmpty({ filter, have, onFilter }: { filter: FilterId; have: number; onFilter: (f: FilterId) => void }) {
  const map: Record<FilterId, { title: string; description: string; to?: string; cta?: string }> = {
    all: { title: 'The shelf is bare.', description: 'Summon a product and it will be filed here.', to: '/summon', cta: 'Summon a specimen' },
    original: { title: 'The shelf is bare.', description: 'Every original specimen starts with a summon.', to: '/summon', cta: 'Summon a specimen' },
    fused: { title: 'Nothing has been stitched yet.', description: 'Two objects. One questionable experiment.', to: '/stitch', cta: 'Open the operating table' },
    brand: { title: 'No brand creatures yet.', description: 'Possess a product for a brand and its creatures gather here.', to: '/brand', cta: 'Set up a brand' },
    cursed: { title: 'No cursed creatures.', description: `${have} of 10 made. Cursed variants wake after ten.`, to: '/summon', cta: have === 0 ? 'Summon a specimen' : 'Summon another' },
    recent: { title: 'Nothing new this week.', description: 'Creatures filed in the last seven days appear here.', to: '/summon', cta: 'Summon a specimen' },
    archived: { title: 'Nothing is sleeping here.', description: 'Creatures you send to sleep wait here until you wake them.' },
  }
  const e = map[filter]
  return (
    <EmptyState
      title={e.title}
      description={e.description}
      sigil={filter === 'fused' ? 'stitch' : filter === 'archived' ? 'crypt' : 'codex'}
      actions={
        e.to ? (
          <StickerLink to={e.to} variant="secondary" size="sm" className="min-h-11">
            {e.cta}
          </StickerLink>
        ) : filter === 'archived' ? (
          <StickerButton variant="secondary" size="sm" className="min-h-11" onClick={() => onFilter('all')}>
            Back to all specimens
          </StickerButton>
        ) : undefined
      }
    />
  )
}
