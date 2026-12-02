import { useCallback, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router'
import { WifiOff } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useCrypt } from '@/state/crypt'
import { useReducedMotion } from '@/state/session'
import { useAmbience, useSfx } from '@/engine/audio'
import { hasWebGL } from '@/components/creatures/useCreatureImage'
import { SectionHeading } from '@/components/ui/SectionHeading'
import { Panel } from '@/components/ui/Panel'
import { RitualLoader } from '@/components/ui/RitualLoader'
import { ErrorState } from '@/components/ui/ErrorState'
import { EmptyState } from '@/components/ui/EmptyState'
import { StickerButton, StickerLink } from '@/components/ui/StickerButton'
import { Chip } from '@/components/ui/Chip'
import { DemoTag } from '@/components/ui/Stamp'
import { Sigil } from '@/components/ui/Sigil'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useMediaQuery } from '@/components/ui/hooks'
import { buildSpecimens, countsOf, filterSpecimens, parseFilter, type CryptFilter } from './cryptModel'
import { CryptShelf, FilterChips, ShelfToolbar } from './CryptShelf'
import { CryptHallLayer } from './CryptHallLayer'
import { Register, SpecimenLabel } from './Register'

/**
 * The Crypt (/crypt): F59 Demo Crypt, F58 hub, F46 Ghost Light. 100% local: Dexie + static demo cutouts.
 * No camera, no mic, no Spirit call. Plan + states: docs/_screens/crypt.md.
 */
const subscribeOnline = (notify: () => void) => {
  window.addEventListener('online', notify)
  window.addEventListener('offline', notify)
  return () => {
    window.removeEventListener('online', notify)
    window.removeEventListener('offline', notify)
  }
}

export default function CryptPage() {
  const ready = useCrypt((s) => s.ready)
  const creatures = useCrypt((s) => s.creatures)
  const products = useCrypt((s) => s.products)
  const play = useSfx()
  const reduced = useReducedMotion()
  const wide = useMediaQuery('(min-width: 768px)')
  const coarse = useMediaQuery('(pointer: coarse)')
  const online = useSyncExternalStore(
    subscribeOnline,
    () => navigator.onLine,
    () => true,
  )
  const [webgl] = useState(hasWebGL)
  useAmbience('crypt')

  // the shell already starts load(); the page owns the failure + retry (the store has no error field)
  const [failed, setFailed] = useState(false)
  const [retrying, setRetrying] = useState(false)
  const load = useCallback(() => {
    setRetrying(true)
    useCrypt
      .getState()
      .load()
      .then(() => setFailed(false))
      .catch(() => {
        setFailed(true)
        play('uiError')
      })
      .finally(() => setRetrying(false))
  }, [play])
  useEffect(() => {
    if (!useCrypt.getState().ready) load()
  }, [load])

  const [params, setParams] = useSearchParams()
  const filter = parseFilter(params.get('show'))
  const setFilter = useCallback(
    (f: CryptFilter) =>
      setParams(
        (p) => {
          const next = new URLSearchParams(p)
          if (f === 'all') next.delete('show')
          else next.set('show', f)
          return next
        },
        { replace: true },
      ),
    [setParams],
  )

  const { list, hidden } = useMemo(() => buildSpecimens(creatures, products), [creatures, products])
  const counts = countsOf(list)
  const view = useMemo(() => filterSpecimens(list, filter), [list, filter])
  const [focusId, setFocusId] = useState<string | null>(null)
  // the label only shows a specimen that is on screen under the current filter
  const focusIndex = view.some((s) => s.creature.id === focusId) ? list.findIndex((s) => s.creature.id === focusId) : -1
  const focused = focusIndex >= 0 ? list[focusIndex] : null
  const empty = ready && view.length === 0

  const intro = empty
    ? 'Nothing sleeps on these shelves yet. Summon a product and it will wait here.'
    : reduced
    ? 'The lights are on. Press Wake under any creature, or open it from the register.'
    : coarse
      ? 'The Crypt is quiet. Something is sleeping. Drag a finger across the shelf to shine your light.'
      : 'The Crypt is quiet. Something is sleeping. Shine your light on a shelf to wake what sleeps on it.'

  const heading = (
    <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-2">
      <SectionHeading level={1} size="display" kinetic title="The Crypt" />
      <p className="max-w-[44ch] min-w-[16rem] flex-1 basis-[20rem] pb-1 text-lead text-ash">{intro}</p>
    </div>
  )

  let stage: ReactNode
  if (failed && !ready) {
    stage = (
      <ErrorState
        title="The Crypt would not open."
        whatFailed="This browser would not let Possessed use local storage."
        dataSafe="Nothing was changed or deleted."
        suggestions={['Leave private browsing and try again.', 'Allow site data for this page.']}
        onRetry={load}
        retrying={retrying}
        secondaryAction={
          <StickerLink to="/" variant="ghost" magnetic={false}>
            Back to the entrance
          </StickerLink>
        }
      />
    )
  } else if (!ready) {
    stage = (
      <Panel variant="inset" className="grid min-h-[min(60dvh,560px)] place-items-center">
        <RitualLoader label="Opening the Crypt…" layout="stack" />
      </Panel>
    )
  } else if (view.length === 0) {
    stage = (
      <Panel variant="inset" padding="none" className="relative isolate flex flex-col">
        {/* bare shelves: the hall stands empty behind the message, steel shelves and specimen jars at its sides */}
        <CryptHallLayer compact={!wide} />
        {/* same toolbar slot as the shelf, so the filters never move when a filter empties the shelf */}
        {counts.all > 0 && (
          <ShelfToolbar compact={!wide}>
            <FilterChips counts={counts} filter={filter} onFilter={setFilter} />
          </ShelfToolbar>
        )}
        <div className="grid min-h-[min(52dvh,480px)] place-items-center p-6 md:p-10">
        {/* a solid plate: the hall behind it is scenery, the message must stay readable */}
        <div className="rounded-panel border border-slab bg-void/85 p-2 shadow-hard-sm">
        {filter === 'yours' ? (
          <EmptyState
            sigil="summon"
            size="lg"
            title="Nothing of yours is sleeping here yet."
            description="Summon a product and it will wait on this shelf."
            actions={
              <>
                <StickerLink to="/summon" variant="special" icon={<Sigil name="summon" size={18} />}>
                  Summon a specimen
                </StickerLink>
                <StickerButton variant="ghost" onClick={() => setFilter('demo')}>
                  Show the demo specimens
                </StickerButton>
              </>
            }
          />
        ) : (
          <EmptyState
            sigil="crypt"
            size="lg"
            title="The shelves are bare."
            description="No specimen is stored on this device yet. Summon a product to fill the first niche."
            actions={
              <StickerLink to="/summon" variant="special" icon={<Sigil name="summon" size={18} />}>
                Summon a specimen
              </StickerLink>
            }
          />
        )}
        </div>
        </div>
      </Panel>
    )
  } else {
    stage = (
      <Panel variant="inset" padding="none">
        <CryptShelf specimens={view} counts={counts} filter={filter} onFilter={setFilter} onWake={setFocusId} compact={!wide} />
      </Panel>
    )
  }

  const notes = ready && (
    <>
      {wide && counts.yours === 0 && counts.demo > 0 && (
        // the row keeps its height under every filter (invisible, not unmounted), so the stage never jumps
        <p
          aria-hidden={filter !== 'all' || undefined}
          className={cn('flex flex-wrap items-center gap-x-3 gap-y-1 text-small text-ash', filter !== 'all' && 'invisible')}
        >
          <DemoTag />
          <span>These are demo specimens. Summon your own and it will wait on this shelf too.</span>
          <Link to="/summon" tabIndex={filter !== 'all' ? -1 : undefined} className="font-medium text-bone underline underline-offset-4 hover:text-ecto">
            Summon a specimen
          </Link>
        </p>
      )}
      {!online && (
        <Panel padding="sm" className="flex items-center gap-3 border-candy/40">
          <WifiOff className="size-5 shrink-0 text-candy" strokeWidth={1.75} aria-hidden />
          <p className="text-small text-bone">You are offline. The Crypt still works: every creature is stored on this device.</p>
        </Panel>
      )}
      {!webgl && (
        <Chip tone="candy" className="self-start">
          Still portraits: 3D is unavailable here
        </Chip>
      )}
    </>
  )


  // the shelf announces its own pages; this covers the filter that empties it (the shelf unmounts then)
  const emptyStatus = (
    <p role="status" className="sr-only">
      {ready && view.length === 0 ? (filter === 'yours' ? 'Nothing of yours is sleeping here yet.' : 'No specimens on this shelf.') : ''}
    </p>
  )

  if (!wide) {
    return (
      <div className="flex flex-col gap-3 px-(--gutter) pt-3 pb-3">
        {/* mobile: the shelf comes first; the touch hint above the shelf carries the instruction */}
        <div className="flex items-center justify-between gap-3">
          <SectionHeading level={1} size="display" kinetic title="The Crypt" />
          {ready && counts.yours === 0 && counts.demo > 0 && <DemoTag className="shrink-0" />}
        </div>
        {empty && <p className="text-body text-ash">{intro}</p>}
        {notes}
        <Tabs defaultValue="shelves" className="gap-3">
          <TabsList className="self-start coarse:h-auto">
            <TabsTrigger value="shelves" className="coarse:h-11!">
              Shelves
            </TabsTrigger>
            <TabsTrigger value="register" className="coarse:h-11!">
              Register
            </TabsTrigger>
          </TabsList>
          <TabsContent value="shelves">{stage}</TabsContent>
          <TabsContent value="register" className="flex flex-col gap-5">
            {ready && (
              <>
                <SpecimenLabel specimen={focused} position={focusIndex + 1} total={list.length} compact className="mx-1" />
                <Register specimens={view} counts={counts} hidden={hidden} onPreview={setFocusId} footerCta={false} skipToShelves={false} />
              </>
            )}
          </TabsContent>
        </Tabs>
        {emptyStatus}
        {/* the empty state carries its own summon action; one call to summon per view */}
        {!empty && (
        <div className="sticky bottom-(--shell-inset-bottom) z-(--z-hud) -mx-(--gutter) bg-void/85 px-(--gutter) py-3 backdrop-blur-sm">
          <StickerLink to="/summon" block icon={<Sigil name="summon" size={20} />}>
            Summon a new specimen
          </StickerLink>
        </div>
        )}
      </div>
    )
  }

  return (
    <div className="px-(--gutter) pt-3 pb-6">
      <a
        href="#crypt-register"
        onClick={(e) => {
          e.preventDefault()
          document.getElementById('crypt-register')?.focus()
        }}
        className="sr-only focus:not-sr-only focus:absolute focus:z-(--z-skip) focus:rounded-control focus:bg-bone focus:px-3 focus:py-2 focus:text-small focus:text-void"
      >
        Skip to the register
      </a>
      <div className={cn('grid gap-8', !empty && 'xl:grid-cols-[minmax(0,1fr)_minmax(300px,340px)] 2xl:grid-cols-[minmax(0,1fr)_360px]')}>
        <div className="flex min-w-0 flex-col gap-4">
          {heading}
          {notes}
          {stage}
          {emptyStatus}
        </div>
        {/* an empty shelf has nothing to register or label: the empty state takes the whole stage */}
        {ready && !empty && (
          <div className="grid content-start gap-6 xl:gap-4 md:grid-cols-2 md:items-start xl:sticky xl:items-stretch xl:top-[calc(var(--shell-inset-top)+16px)] xl:flex xl:h-[calc(100dvh-var(--shell-inset-top)-1.25rem)] xl:flex-col xl:self-start">
            <SpecimenLabel specimen={focused} position={focusIndex + 1} total={list.length} className="shrink-0 xl:mt-2" />
            {/* the list scrolls, the footer CTA stays in view */}
            <Register
              specimens={view}
              counts={counts}
              hidden={hidden}
              onPreview={setFocusId}
              className="xl:min-h-0 xl:flex-1"
              listClassName="max-h-[28rem] min-h-[7.5rem] xl:max-h-none xl:flex-1"
            />
          </div>
        )}
      </div>
    </div>
  )
}
