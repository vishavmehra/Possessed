import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { useMediaQuery } from '@/components/ui/hooks'
import { useAmbience } from '@/engine/audio'
import { useReducedMotion } from '@/state/session'
import { HeroStatic, type HeroSlots, type IntroPhase } from './hero/HeroStatic'
import { LiveBoundary } from './LiveBoundary'
import type { CssDoorHandle } from './door/CssDoor'
import { markIntroSeen, readIntroSeen, useAfterLoadIdle, useOnline } from './useIntro'
import './entrance.css'

// Heavy layers are separate chunks: the route chunk paints the hero from static HTML (docs/10 §2.2).
const HeroLive = lazy(() => import('./hero/HeroLive'))
const RiteStory = lazy(() => import('./story/RiteStory'))
// Canvas 2D critter (no three): fetched with the live layer, mounted on the door-open cue so her drop reads.
const loadSpider = () => import('@/components/critters/SpiderHero').then((m) => ({ default: m.SpiderHero }))
const SpiderHero = lazy(loadSpider)

export interface IntroController {
  skip: () => void
}

/**
 * If the live layer has not taken over by then (chunk failure, slow device), open the CSS door anyway. HeroLive then
 * wakes the creature as the leaves part and lets it speak only once they are open.
 */
const WAIT_LIMIT_MS = 1500
const LIVE_GRACE_MS = 1500

/**
 * The Entrance (`/`, bare route). A door opens on a sleeping demo creature under a huge hero line; below it the five
 * rituals are five live exhibits, then the way into the Crypt. CLAUDE.md §8.1, F58, F59.
 */
export default function EntrancePage() {
  const reduced = useReducedMotion()
  const desktop = useMediaQuery('(min-width: 1024px)')
  const online = useOnline()
  const [phase, setPhase] = useState<IntroPhase>(() => (reduced || readIntroSeen() ? 'done' : 'waiting'))
  const [doorMode, setDoorMode] = useState<'css' | 'glb'>('css')
  const [portraitHidden, setPortraitHidden] = useState(false)
  const doorHandle = useRef<CssDoorHandle>({ leafL: null, leafR: null, glow: null, root: null })
  const slots = useRef<HeroSlots>({ backdrop: null, creature: null, overlay: null, status: null, caption: null })
  const controller = useRef<IntroController | null>(null)
  // when the page itself opened the door (performance.now()); null = it was open from the first paint (repeat visit)
  const openedAt = useRef<number | null>(null)
  const liveReady = useAfterLoadIdle(300)
  const [spiderCue, setSpiderCue] = useState(false)
  const cueSpider = useCallback(() => setSpiderCue(true), [])
  const showSpider = liveReady && (spiderCue || phase === 'done')

  useEffect(() => {
    if (liveReady) void loadSpider().catch(() => {})
  }, [liveReady])

  useAmbience('lab')

  const finish = useCallback(() => {
    openedAt.current ??= performance.now()
    markIntroSeen()
    setPhase('done')
  }, [])

  const skip = useCallback(() => {
    if (controller.current) controller.current.skip()
    else finish()
  }, [finish])

  // reduced motion switched on mid-intro: jump to the end state
  useEffect(() => {
    if (reduced && phase !== 'done') skip()
  }, [reduced, phase, skip])

  // Esc skips while the intro runs
  useEffect(() => {
    if (phase === 'done') return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') skip()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [phase, skip])

  useEffect(() => {
    if (phase !== 'waiting') return
    // once the live layer has mounted it gets LIVE_GRACE_MS of its own to start the timeline (its own patience opens
    // the door on the portrait after 1.2 s); before that, WAIT_LIMIT_MS from first paint
    const t = window.setTimeout(() => {
      if (!controller.current) finish()
    }, liveReady ? LIVE_GRACE_MS : WAIT_LIMIT_MS)
    return () => window.clearTimeout(t)
  }, [phase, finish, liveReady])

  return (
    <div data-intro={phase} className="relative">
      <HeroStatic
        phase={phase}
        doorOpen={phase === 'done'}
        doorMode={doorMode}
        portraitHidden={portraitHidden}
        doorHandle={doorHandle}
        slots={slots}
        online={online}
        onSkip={skip}
        spider={
          showSpider && (
            // last child of the hero section; pointer-events none, reads the pointer from the section
            <LiveBoundary fallback={null}>
              <Suspense fallback={null}>
                {/* Her canvas fills its host and she wanders inside it, so the host is the keep-out rule: the arch
                    beside the doorway, clear of the h1, the copy, the CTAs, the product, the caption and the specimen
                    label (DESIGN §11, jury blocker 3). She reads the pointer from the host, so it takes pointer
                    events; nothing interactive sits under it. Reduced motion draws one still frame in the same box. */}
                <div
                  aria-hidden
                  data-spider-host
                  className="absolute top-[19dvh] right-2 z-(--z-fx) h-[28dvh] w-[30%] lg:top-[37%] lg:right-4 lg:h-[34%] lg:w-[20%]"
                >
                  <SpiderHero scale={desktop ? 1.5 : 0.9} />
                </div>
              </Suspense>
            </LiveBoundary>
          )
        }
      />
      {liveReady && (
        <LiveBoundary fallback={null} onError={finish}>
        <Suspense fallback={null}>
          <HeroLive
            slots={slots.current}
            phase={phase}
            setPhase={setPhase}
            onFinish={finish}
            setDoorMode={setDoorMode}
            setPortraitHidden={setPortraitHidden}
            doorHandle={doorHandle.current}
            controller={controller}
            onDoorOpen={cueSpider}
            openedAt={openedAt}
          />
        </Suspense>
        </LiveBoundary>
      )}
      {liveReady && (
        // a failed chunk (offline before it was cached) must not take the hero down
        <LiveBoundary fallback={null}>
          <Suspense fallback={<div className="min-h-dvh" aria-hidden />}>
            <RiteStory />
          </Suspense>
        </LiveBoundary>
      )}
    </div>
  )
}
