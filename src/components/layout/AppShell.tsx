import { Suspense, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Link, Outlet, ScrollRestoration, useLocation, useMatches, useNavigation } from 'react-router'
import { MotionConfig } from 'motion/react'
import '@/styles/fonts'
import { useMidnight, useReducedMotion } from '@/state/session'
import { useCrypt } from '@/state/crypt'
import { possessionEvents } from '@/state/possession'
import { useJourney } from '@/state/journey'
import { playMeterThreshold, SoundUnlock } from '@/engine/audio'
import { PossessionMeter } from '@/components/possession/PossessionMeter'
import { PossessionEffects } from '@/components/possession/PossessionEffects'
import { RitualLoader } from '@/components/ui/RitualLoader'
import { Sigil } from '@/components/ui/Sigil'
import { Toaster, toast } from '@/components/ui/Toaster'
import { TooltipProvider, WithTooltip } from '@/components/ui/tooltip'
import { GrainOverlay } from '@/components/effects/GrainOverlay'
import { GhostCursor } from '@/components/effects/GhostCursor'
import { EasterEggs } from '@/components/effects/EasterEggs'
import { cn } from '@/lib/utils'
import { currentRoom, isBareRoute, ROOMS, titleFor } from './nav'
import { RitualRail } from './RitualRail'
import { RitualDock } from './RitualDock'
import { SpecimenChip, useActiveSpecimen } from './SpecimenChip'
import { UtilityCluster } from './UtilityCluster'
import { JourneyTicket } from './JourneyTicket'

/**
 * The Possession Lab shell. Desktop: ritual rail (left) + HUD (rooms, Possession Meter, session toggles).
 * Mobile: compact HUD + ritual dock with a "More" sheet. Bare routes (Entrance, shopper AR, arena voter)
 * render full-bleed with only the session toggles. Screens position against --shell-inset-* (tokens.css).
 */
export function AppShell() {
  const { pathname } = useLocation()
  const bare = isBareRoute(pathname)
  const reduced = useReducedMotion()
  const midnight = useMidnight()
  const specimen = useActiveSpecimen()
  const mainRef = useRef<HTMLElement>(null)
  const scrolled = useScrolled()

  // Mirror session state onto <html> so CSS (tokens, motion-off:, midnight:) can follow it.
  useLayoutEffect(() => {
    const html = document.documentElement
    html.dataset.theme = midnight ? 'midnight' : 'default'
    html.dataset.motion = reduced ? 'reduced' : 'full'
    html.dataset.shell = bare ? 'bare' : 'full'
  }, [midnight, reduced, bare])

  useEffect(() => {
    void useCrypt
      .getState()
      .load()
      .catch(() => toast.error('The Crypt could not be opened.', { description: 'Local storage is unavailable in this browser session.' }))
  }, [])

  useEffect(() => {
    document.title = titleFor(pathname)
  }, [pathname])

  // Each Possession Meter threshold (fires once per session) gets its sting; the engine no-ops while muted/locked.
  useEffect(() => possessionEvents.on('threshold', (t) => void playMeterThreshold(t)), [])

  // Judge's Path: the creature named by the route is the one the next-rite link carries (no-op while the path is off).
  const routeCreatureId = specimen.routeCreatureId
  useEffect(() => {
    if (routeCreatureId) useJourney.getState().setCreature(routeCreatureId)
  }, [routeCreatureId])
  const pathActive = useJourney((s) => s.status === 'active')

  const showChip = Boolean(specimen.creature) && (Boolean(specimen.routeCreatureId) || pathname.startsWith('/unleash'))

  return (
    <MotionConfig reducedMotion={reduced ? 'always' : 'never'}>
      <TooltipProvider>
        <SoundUnlock />
        <SkipLink target={mainRef} />
        <div aria-hidden className="atmos -z-1" />

        {!bare && <RitualRail pathname={pathname} creatureId={specimen.creature?.id ?? null} />}

        {!bare ? (
          <header
            data-scrolled={scrolled || undefined}
            className={cn(
              'pointer-events-none fixed top-0 right-0 left-(--shell-inset-left) z-(--z-shell) flex h-(--shell-inset-top) items-center gap-3 px-3 transition-colors duration-200 lg:px-6',
              // below lg the page scrolls under a narrow HUD: once scrolled it gets a solid crypt band so the mark,
              // meter and account sticker stay legible over creature art (desktop keeps the transparent HUD)
              'border-b border-transparent max-lg:data-scrolled:border-slab max-lg:data-scrolled:bg-void',
            )}
          >
            <Link to="/" aria-label="Possessed, back to the Entrance" className="pointer-events-auto grid size-10 shrink-0 place-items-center text-ecto lg:hidden">
              <Sigil name="mark" size={28} strokeWidth={1.6} />
            </Link>
            <div className="pointer-events-auto flex min-w-0 items-center gap-2">
              {showChip && specimen.creature && (
                <>
                  <span className={pathActive ? 'hidden min-[1760px]:inline-flex' : 'hidden sm:inline-flex'}>
                    <SpecimenChip creature={specimen.creature} product={specimen.product} />
                  </span>
                  {/* while the path is on, the ticket shares the HUD's free left space: the chip goes thumbnail-only below 1760px (common laptop widths), and on phones the ticket takes its slot */}
                  <span className={pathActive ? 'hidden sm:inline-flex min-[1760px]:hidden' : 'inline-flex sm:hidden'}>
                    <SpecimenChip creature={specimen.creature} product={specimen.product} compact />
                  </span>
                </>
              )}
              <JourneyTicket />
            </div>
            <div className="pointer-events-auto ml-auto flex items-center gap-3 lg:gap-4">
              <RoomsNav pathname={pathname} />
              <PossessionMeter />
              {/* below md only the account sticker shows (the toggles live in the dock's More sheet there) */}
              <UtilityCluster size="sm" compact />
            </div>
          </header>
        ) : (
          <div className="fixed top-3 right-3 z-(--z-shell) md:top-5 md:right-5">
            <UtilityCluster size="sm" className="rounded-panel border border-slab bg-crypt/80 p-1 backdrop-blur-sm" />
          </div>
        )}

        <NavigationPending />

        <main
          id="possession-shake"
          ref={mainRef}
          tabIndex={-1}
          className={cn(
            'relative min-h-dvh pt-(--shell-inset-top) pb-(--shell-inset-bottom) pl-(--shell-inset-left) outline-none',
            // phones/tablets: breathing room above the dock (its ink shadow overhangs 4px), so no page ends under it
            !bare && 'max-lg:pb-[calc(var(--shell-inset-bottom)+--spacing(6))]',
          )}
        >
          <RouteStage mainRef={mainRef}>
            <Suspense fallback={<RitualLoader fullscreen label="Opening the next chamber…" />}>
              <Outlet />
            </Suspense>
          </RouteStage>
        </main>

        {!bare && <RitualDock pathname={pathname} creatureId={specimen.creature?.id ?? null} />}

        <PossessionEffects onToast={(line) => toast(line)} />
        <Toaster />
        <GhostCursor />
        <EasterEggs />
        <GrainOverlay animated={pathname === '/'} />
        <ScrollRestoration />
      </TooltipProvider>
    </MotionConfig>
  )
}

/**
 * Secondary rooms (desktop HUD). Eight rooms: icons + labels from 1920px, icons with tooltips below (tighter below xl), so on
 * laptop widths (1024 to 1536) the nav never covers the specimen chip or the Judge's Path tag. Mobile: the dock's More sheet.
 */
function RoomsNav({ pathname }: { pathname: string }) {
  const active = currentRoom(pathname)
  return (
    <nav aria-label="Rooms" className="hidden items-center rounded-pill border border-slab bg-crypt/85 p-1 backdrop-blur-sm lg:flex">
      {ROOMS.map((room) => {
        const current = active?.id === room.id
        return (
          <WithTooltip key={room.id} label={room.hint} side="bottom">
            <Link
              to={room.to}
              aria-current={current ? 'page' : undefined}
              aria-label={room.label}
              className={cn(
                'flex h-9 items-center gap-2 rounded-pill px-2 text-small font-medium transition-colors duration-150 xl:px-3',
                current ? 'bg-bone text-void' : 'text-ash hover:bg-tomb hover:text-bone',
              )}
            >
              <Sigil name={room.sigil} size={18} />
              <span className="hidden min-[1920px]:inline">{room.label}</span>
            </Link>
          </WithTooltip>
        )
      })}
    </nav>
  )
}

/** Honest loading cue while a lazy route chunk is fetched (real router state, not a timer). */
function NavigationPending() {
  const navigation = useNavigation()
  const pending = navigation.state !== 'idle'
  if (!pending) return null
  return (
    <div role="status" aria-label="Loading the next chamber" className="fixed top-0 right-0 left-(--shell-inset-left) z-(--z-cinematic) h-[3px] overflow-hidden">
      <span className="indeterminate-bar block h-full w-1/3 bg-ecto" />
    </div>
  )
}

/**
 * Route change: the next chamber is revealed behind a possession scan band (~420 ms), or a short fade
 * under reduced motion. Keyed by route id (not pathname) so /possess/a → /possess/b does not remount.
 * Moves focus to <main> after in-app navigation (not on first load).
 */
function RouteStage({ children, mainRef }: { children: ReactNode; mainRef: React.RefObject<HTMLElement | null> }) {
  const matches = useMatches()
  const routeId = matches.at(-1)?.id ?? 'root'
  const reduced = useReducedMotion()
  const first = useRef(true)
  const [enter, setEnter] = useState<'none' | 'wipe' | 'fade' | 'fade-in'>('none')

  useLayoutEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    setEnter(reduced ? 'fade' : 'wipe')
    mainRef.current?.focus({ preventScroll: true })
    // reduced motion: start transparent, then fade in on the next frame (a transition survives reduced motion)
  }, [routeId]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (enter !== 'fade') return
    const id = requestAnimationFrame(() => setEnter('fade-in'))
    return () => cancelAnimationFrame(id)
  }, [enter])

  return (
    <>
      <div key={routeId} className="route-stage" data-enter={enter === 'none' ? undefined : enter}>
        {children}
      </div>
      {enter === 'wipe' && <div key={`scan-${routeId}`} aria-hidden className="route-scan" />}
    </>
  )
}

/** True once the window has scrolled past the first few pixels (passive listener, state flips only on change). */
function useScrolled(threshold = 8) {
  const [scrolled, setScrolled] = useState(false)
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > threshold)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [threshold])
  return scrolled
}

function SkipLink({ target }: { target: React.RefObject<HTMLElement | null> }) {
  return (
    <a
      href="#possession-shake"
      onClick={(e) => {
        e.preventDefault()
        target.current?.focus()
      }}
      className="sr-only z-(--z-skip) focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:rounded-sticker focus:border-2 focus:border-ink focus:bg-ecto focus:px-4 focus:py-3 focus:font-sans focus:text-small focus:font-bold focus:text-void focus:uppercase focus:shadow-[4px_4px_0_0_var(--color-bone)]"
    >
      Skip to the ritual
    </a>
  )
}
