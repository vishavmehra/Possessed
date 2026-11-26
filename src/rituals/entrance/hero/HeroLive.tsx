/**
 * The live hero layer (lazy, mounted after load + idle): the real demo creature in the doorway, the GLB door on capable
 * desktops, the GSAP door sequence, poke lines. Renders into slots owned by HeroStatic through portals, so the static
 * first paint never re-lays out (CLS) when this layer arrives.
 */
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { createPortal } from 'react-dom'
import gsap from 'gsap'
import { CreatureStage } from '@/components/creatures/CreatureStage'
import { hasWebGL, useCreatureImage } from '@/components/creatures/useCreatureImage'
import { useQualityTier } from '@/components/fx3d/quality'
import { RitualLoader } from '@/components/ui/RitualLoader'
import { useMediaQuery } from '@/components/ui/hooks'
import { useSfx } from '@/engine/audio'
import { cn } from '@/lib/utils'
import { bumpPossession } from '@/state/possession'
import { useReducedMotion } from '@/state/session'
import { getPersonality, renderLine } from '@shared/personalities'
import type { Creature, Product } from '@shared/schemas'
import { COPY } from '../copy'
import { HERO } from '../heroSpecimen'
import type { CssDoorHandle } from '../door/CssDoor'
import type { DoorApi } from '../door/DoorStage'
import type { IntroController } from '../EntrancePage'
import { useDemoCrypt } from '../useDemoCrypt'
import { useNearViewport } from '../useIntro'
import { LiveBoundary } from '../LiveBoundary'
import type { HeroSlots, IntroPhase } from './HeroStatic'

const DoorStage = lazy(() => import('../door/DoorStage'))

/**
 * Patience milestones after this layer mounts: show the loader (0.8 s), stop waiting for the GLB (1.2 s),
 * open the door on the portrait even if the creature engine is still compiling (1.2 s), give up on it (9 s).
 * The door must not stay shut while WebGL compiles: the creature simply wakes when it is ready.
 */
const MILESTONES = [800, 1200, 1200, 9000] as const
const LOADER = 1
const GLB_LATE = 2
const FORCE = 3
const GAVE_UP = 4
/** the CSS leaf transition (entrance.css `.door__leaf`, 1.7 s) */
const LEAF_OPEN_MS = 1700

interface Props {
  slots: HeroSlots
  phase: IntroPhase
  setPhase: Dispatch<SetStateAction<IntroPhase>>
  onFinish: () => void
  setDoorMode: (m: 'css' | 'glb') => void
  setPortraitHidden: (h: boolean) => void
  doorHandle: CssDoorHandle
  controller: React.RefObject<IntroController | null>
  /** timeline cue: the leaves have parted (the spider's entrance) */
  onDoorOpen?: () => void
  /** when the page opened the door without a timeline (performance.now()); null = open since first paint */
  openedAt: React.RefObject<number | null>
}

export default function HeroLive(props: Props) {
  const demo = useDemoCrypt()
  if (demo.status !== 'ready') return null
  const hero = demo.crypt.pair(HERO.slug)
  if (!hero) return null
  return <HeroLiveInner {...props} creature={hero.creature} product={hero.product} />
}

function HeroLiveInner({ slots, phase, setPhase, onFinish, setDoorMode, setPortraitHidden, doorHandle, controller, onDoorOpen, openedAt, creature, product }: Props & { creature: Creature; product: Product }) {
  const play = useSfx()
  const reduced = useReducedMotion()
  const desktop = useMediaQuery('(min-width: 1024px)')
  const tier = useQualityTier().tier
  const [webgl] = useState(() => hasWebGL())
  const image = useCreatureImage(product.cutout)
  const stageRef = useRef<HTMLElement | null>(slots.backdrop)
  const stageNear = useNearViewport(stageRef, '100% 0px')

  const wantGlb = desktop && webgl && tier !== 'low'
  const [glb, setGlb] = useState<'loading' | 'ready' | 'failed'>('loading')
  const door = useRef<DoorApi | null>(null)
  const [creatureReady, setCreatureReady] = useState(false)
  const [liveFailed, setLiveFailed] = useState(false)
  const [patience, setPatience] = useState(0)
  const [awake, setAwake] = useState(phase === 'done')
  const [mode, setMode] = useState<'css' | 'glb'>('css')
  const [lineIndex, setLineIndex] = useState<number | null>(phase === 'done' ? 0 : null)
  const started = useRef(false)
  const tl = useRef<gsap.core.Timeline | null>(null)

  const lines = useMemo(() => {
    const p = getPersonality(creature.personalityCardId)
    const vars = { name: creature.name, product: product.category.toLowerCase() }
    const sample = p.sampleLines.en.filter((l) => !l.includes('{fact}')).map((l) => renderLine(l, vars))
    // open on a sample line, shortest first so the bubble never buries the doorway on a phone; the Possess exhibit
    // below opens on a catchphrase, so the page never says one line twice in a row
    const catchphrases = [creature.catchphrase ?? p.catchphrases.en[0], ...p.catchphrases.en.filter((c) => c !== creature.catchphrase)]
    return [...[...sample].sort((a, b) => a.length - b.length), ...catchphrases].filter((l): l is string => Boolean(l))
  }, [creature, product])

  useEffect(() => {
    const timers = MILESTONES.map((ms, i) => window.setTimeout(() => setPatience((p) => Math.max(p, i + 1)), ms))
    return () => timers.forEach((t) => window.clearTimeout(t))
  }, [])

  // null until the intro ends; false = the CSS door for the rest of the session (see the lock effect below)
  const [glbLocked, setGlbLocked] = useState<boolean | null>(phase === 'done' ? false : null)
  const glbActive = wantGlb && stageNear && glb !== 'failed' && glbLocked !== false
  const onDoorReady = useCallback((api: DoorApi) => {
    door.current = api
    setGlb('ready')
  }, [])
  const onDoorFail = useCallback(() => {
    door.current = null
    setGlb('failed')
  }, [])

  // the stage scrolled far away: drop the door canvas (WebGL context budget), CSS door takes over
  useEffect(() => {
    if (!stageNear && mode === 'glb') {
      door.current = null
      setGlb('loading')
      setMode('css')
      setDoorMode('css')
    }
  }, [stageNear, mode, setDoorMode])

  // The door type is decided once, when the intro ends: the GLB only if it played the intro or was ready by then.
  // Otherwise the CSS door stays for the session, so the hero never changes identity in front of the visitor.
  useEffect(() => {
    if (phase === 'done' && glbLocked === null) setGlbLocked(mode === 'glb' || glb === 'ready')
  }, [phase, mode, glb, glbLocked])

  // a GLB that was ready when the intro ended (or that the stage dropped while scrolled away) slides back in, already open
  useEffect(() => {
    if (phase !== 'done' || glbLocked !== true || glb !== 'ready' || mode === 'glb' || !door.current) return
    door.current.setOpen(1)
    door.current.setLamps(1)
    setMode('glb')
    setDoorMode('glb')
  }, [phase, glb, mode, setDoorMode])

  const imageFailed = image.status === 'error'
  const canLive = !imageFailed && !liveFailed
  const creatureSettled = creatureReady || !webgl || !canLive || patience >= FORCE

  // ---------- the door sequence ----------
  const finishIntro = useCallback(() => {
    setAwake(true)
    setLineIndex((i) => i ?? 0)
    controller.current = null
    onFinish()
  }, [controller, onFinish])

  const start = useCallback(
    (useGlb: boolean) => {
      started.current = true
      const t = gsap.timeline({ paused: true, onComplete: finishIntro })
      t.addLabel('knock', 0).addLabel('open', 0.75).addLabel('wake', 1.8).addLabel('settle', 2.6)
      t.call(() => play('summonWhoosh'), [], 0.2)
      const slot = slots.creature
      if (useGlb && door.current) {
        const api = door.current
        setMode('glb')
        setDoorMode('glb')
        setPortraitHidden(true)
        if (slot) t.set(slot, { opacity: 0 }, 0)
        const proxy = { open: 0, lamps: 0.25 }
        t.to(proxy, { lamps: 1, duration: 0.5, ease: 'steps(5)', onUpdate: () => api.setLamps(proxy.lamps) }, 0.05)
        t.to(proxy, { open: 1, duration: 2.4, ease: 'none', onUpdate: () => api.setOpen(proxy.open) }, 0.2)
        t.call(() => api.glitch(), [], 0.9)
        if (slot) t.to(slot, { opacity: 1, duration: 0.7, ease: 'power2.out' }, 1.15)
      } else {
        const { leafL, leafR, glow, root } = doorHandle
        // the CSS side of "open" (seam fades, lamps flicker, keystone eye turns) follows the timeline
        if (root) t.call(() => root.setAttribute('data-open', ''), [], 'open')
        const leaves = [leafL, leafR].filter(Boolean) as HTMLElement[]
        if (leaves.length) t.set(leaves, { transition: 'none' }, 0)
        if (glow) t.set(glow, { transition: 'none' }, 0)
        if (leafL) t.to(leafL, { rotateY: 12, duration: 0.3, ease: 'power2.out' }, 0.25)
        if (leafR) t.to(leafR, { rotateY: -12, duration: 0.3, ease: 'power2.out' }, 0.32)
        if (leafL) t.to(leafL, { rotateY: 78, duration: 1.7, ease: 'power3.inOut' }, 'open')
        if (leafR) t.to(leafR, { rotateY: -78, duration: 1.7, ease: 'power3.inOut' }, 'open+=0.06')
        if (glow) t.to(glow, { opacity: 1, duration: 1.3, ease: 'power2.out' }, 'open')
      }
      // the leaves part: the spider drops in on her thread before the creature wakes (skip suppresses this call)
      if (onDoorOpen) t.call(onDoorOpen, [], 'open+=0.15')
      t.call(() => setAwake(true), [], 'wake')
      t.call(() => play('eyeOpen'), [], 2.2)
      t.call(() => setLineIndex(0), [], 2.3)
      t.to({}, { duration: 0.4 }, 'settle')
      tl.current = t
      controller.current = {
        skip: () => {
          t.progress(1, true) // jump to the end frame, silently (no whoosh, no eye-open sting)
          finishIntro()
        },
      }
      setPhase('playing')
      t.play(0)
    },
    [controller, doorHandle, finishIntro, onDoorOpen, play, setDoorMode, setPhase, setPortraitHidden, slots.creature],
  )

  useEffect(() => {
    if (phase !== 'waiting' || started.current || reduced) return
    const glbDecided = !glbActive || glb !== 'loading' || patience >= GLB_LATE
    // never hold the door shut for a slow engine: after FORCE it opens on the portrait
    if (glbDecided && creatureSettled) start(glbActive && glb === 'ready')
  }, [phase, reduced, glbActive, glb, patience, creatureSettled, start])

  useEffect(
    () => () => {
      tl.current?.kill()
      tl.current = null
      controller.current = null
    },
    [controller],
  )

  // crossfade the static portrait away once the live creature exists
  useEffect(() => {
    if (creatureReady && (mode === 'css' || awake)) setPortraitHidden(true)
  }, [creatureReady, mode, awake, setPortraitHidden])
  useEffect(() => () => setPortraitHidden(false), [setPortraitHidden])

  // The page can finish the intro on its own (slow engine, Esc before the timeline existed, or before this layer even
  // mounted). The CSS leaves then take LEAF_OPEN_MS to swing open from `openedAt`: the creature wakes as they part
  // and speaks only once they are open, never behind a shut door. Reduced motion has no swing, a finished timeline
  // already opened them, and a repeat visit paints them open, so those wake at once.
  useEffect(() => {
    if (phase !== 'done') return
    const since = openedAt.current
    if (reduced || started.current || mode === 'glb' || since === null) {
      setAwake(true)
      setLineIndex((i) => i ?? 0)
      return
    }
    const elapsed = performance.now() - since
    const wake = window.setTimeout(() => setAwake(true), Math.max(0, LEAF_OPEN_MS / 2 - elapsed))
    const speak = window.setTimeout(() => setLineIndex((i) => i ?? 0), Math.max(0, LEAF_OPEN_MS - elapsed))
    return () => {
      window.clearTimeout(wake)
      window.clearTimeout(speak)
    }
  }, [phase, reduced, mode, openedAt])

  const onPoke = useCallback(() => {
    play('poke')
    bumpPossession('poke')
    setLineIndex((i) => ((i ?? 0) + 1) % lines.length)
  }, [lines.length, play])

  const line = lineIndex === null ? null : lines[lineIndex]
  const showLoader = canLive && webgl && !creatureReady && patience >= LOADER && patience < GAVE_UP
  const showError = imageFailed || liveFailed || (webgl && !creatureReady && patience >= GAVE_UP)

  return (
    <>
      {glbActive && slots.backdrop &&
        createPortal(
          <div className="entrance-door-mask absolute inset-0 transition-opacity duration-500 motion-off:transition-none" style={{ opacity: mode === 'glb' ? 1 : 0 }}>
            <Suspense fallback={null}>
              <DoorStage onReady={onDoorReady} onFail={onDoorFail} />
            </Suspense>
          </div>,
          slots.backdrop,
        )}
      {canLive && slots.creature &&
        createPortal(
          <LiveBoundary
            fallback={null}
            onError={() => {
              setLiveFailed(true)
              setCreatureReady(false)
              setPortraitHidden(false)
            }}
          >
          <CreatureStage
            creature={creature}
            product={product}
            sleeping={!awake}
            onPoke={onPoke}
            quality={desktop ? 'high' : 'low'}
            framing={{ align: 0, padding: 0.02 }}
            onReady={() => setCreatureReady(true)}
            className="pointer-events-auto absolute! inset-0"
          />
          </LiveBoundary>,
          slots.creature,
        )}
      {line &&
        createPortal(
          <Caption line={line} name={creature.name} side={desktop ? 'desktop' : 'mobile'} />,
          desktop ? (slots.overlay ?? document.body) : (slots.caption ?? document.body),
        )}
      {slots.status &&
        createPortal(
          showError ? (
            <p role="status" className="max-w-[18rem] rounded-panel border-2 border-candy/60 bg-crypt/90 px-3 py-2 text-small text-bone">
              {COPY.stageError}
            </p>
          ) : showLoader ? (
            <RitualLoader size="sm" layout="inline" label={COPY.stageLoading} className="rounded-panel bg-crypt/80 px-3 py-2" />
          ) : null,
          slots.status,
        )}
    </>
  )
}

function Caption({ line, name, side }: { line: string; name: string; side: 'desktop' | 'mobile' }) {
  return (
    <div className={side === 'desktop' ? 'hero-caption' : ''} data-side={side}>
      <div role="status" aria-live="polite">
        <p key={line} className={cn('caption-pop hero-caption__bubble paper rounded-sticker border-2 border-ink px-4 py-3 text-small leading-snug font-medium text-void shadow-hard', side === 'mobile' && 'px-3 py-2 text-[0.8125rem] leading-tight')}>
          <span className="mb-1 block font-mono text-micro font-bold text-void/60 uppercase tracking-label">{name}</span>
          {line}
        </p>
      </div>
    </div>
  )
}
