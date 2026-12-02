import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { Link, useNavigate } from 'react-router'
import { motion } from 'motion/react'
import gsap from 'gsap'
import { useGSAP } from '@gsap/react'
import { ChevronLeft, ChevronRight, Moon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { GhostLight, GhostLightItem, type GhostLightHandle, type IlluminateSource } from '@/components/interactions'
import { CreatureThumb } from '@/components/creatures/CreatureThumb'
import { StickerButton } from '@/components/ui/StickerButton'
import { IconButton } from '@/components/ui/IconButton'
import { Chip } from '@/components/ui/Chip'
import { CryptHallLayer } from './CryptHallLayer'
import { DemoTag } from '@/components/ui/Stamp'
import { GlitchText } from '@/components/ui/GlitchText'
import { Switch } from '@/components/ui/switch'
import { useMediaQuery } from '@/components/ui/hooks'
import { useImageUrl } from '@/services/images'
import { semitoneRatio, useSfx } from '@/engine/audio'
import { bumpPossession, possessionEvents } from '@/state/possession'
import { useReducedMotion } from '@/state/session'
import { getPersonality } from '@shared/personalities'
import { duration, ease, gsapEase, stagger } from '@/styles/motion'
import {
  auraStrength,
  awakeCount,
  clampPage,
  isRealMove,
  markBumped,
  pageCount,
  pageSlice,
  pushWake,
  recentWakes,
  shelfCols,
  SHELF_ROWS,
  tagTilt,
  wakePan,
  wakePitchSemitones,
  type Counts,
  type CryptFilter,
  type Specimen,
} from './cryptModel'

gsap.registerPlugin(useGSAP)

const LIGHTS_KEY = 'possessed.crypt.lights'
const ARRIVED_KEY = 'possessed.crypt.arrived'
const SPEECH_MS = 2500
const START_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Enter', ' '])
const INSTRUCTIONS =
  'A torch lights part of the crypt. Move the pointer or drag a finger sideways to shine it. With the keyboard, use the arrow keys to move the light and Enter to wake the creature under it, or Tab to a creature and press its Wake button. Every creature is also in the register, which does not need the light.'

const safeSession = () => {
  try {
    return window.sessionStorage
  } catch {
    return null
  }
}
/** In-memory twin of the session set, so blocked storage still bumps each creature only once per page load. */
const bumpedThisLoad = new Set<string>()

/** The arrival beat (shelf starts fully dark, then the dark lifts) plays once per session. */
function arrivalDue(reduced: boolean): boolean {
  if (reduced) return false
  try {
    return !safeSession()?.getItem(ARRIVED_KEY)
  } catch {
    return true // storage blocked: play it, it is short
  }
}
function markArrived() {
  try {
    safeSession()?.setItem(ARRIVED_KEY, '1')
  } catch {
    /* storage blocked */
  }
}

function useLightsOn(): [boolean, (v: boolean) => void] {
  const [on, setOn] = useState(() => {
    try {
      return window.localStorage.getItem(LIGHTS_KEY) === 'on'
    } catch {
      return false
    }
  })
  const set = useCallback((v: boolean) => {
    setOn(v)
    try {
      window.localStorage.setItem(LIGHTS_KEY, v ? 'on' : 'off')
    } catch {
      /* per-viewer convenience only */
    }
  }, [])
  return [on, set]
}

export interface CryptShelfProps {
  specimens: Specimen[]
  counts: Counts
  filter: CryptFilter
  onFilter: (f: CryptFilter) => void
  /** A creature woke up (any source): the page shows it on the specimen label. */
  onWake: (id: string) => void
  /** Compact toolbar (mobile). */
  compact?: boolean
}

export function CryptShelf({ specimens, counts, filter, onFilter, onWake, compact }: CryptShelfProps) {
  const play = useSfx()
  const reduced = useReducedMotion()
  const coarse = useMediaQuery('(pointer: coarse)')
  const [lightsOn, setLightsOn] = useLightsOn()
  const isStatic = reduced || lightsOn

  const ghost = useRef<GhostLightHandle>(null)
  const measureRef = useRef<HTMLDivElement>(null)
  const gridRef = useRef<HTMLDivElement>(null)
  const switchId = useId()
  const [arrival, setArrival] = useState(() => arrivalDue(reduced))
  useEffect(() => {
    if (arrival) markArrived()
  }, [arrival])

  // columns follow the shelf width (paged shelf: the dark area never needs to scroll)
  const [cols, setCols] = useState(6)
  useLayoutEffect(() => {
    const el = measureRef.current
    if (!el) return
    const measure = () => setCols(shelfCols(el.clientWidth))
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const size = cols * SHELF_ROWS
  const [pageState, setPageState] = useState({ filter, page: 0 })
  const page = pageState.filter === filter ? clampPage(pageState.page, specimens.length, size) : 0
  const pages = pageCount(specimens.length, size)
  const visible = pageSlice(specimens, page, size)
  const turn = (to: number) => {
    play('uiPress')
    setPageState({ filter, page: clampPage(to, specimens.length, size) })
  }

  // wake: sound + first words once per creature per visit, meter once per creature per session
  const [wakeOrder, setWakeOrder] = useState<string[]>([])
  const awake = useMemo(() => new Set(wakeOrder), [wakeOrder])
  const recent = useMemo(() => recentWakes(wakeOrder, 2), [wakeOrder])
  const sounded = useRef(new Set<string>())
  const lastWoken = useRef<string | null>(null)
  const visibleRef = useRef(visible)
  visibleRef.current = visible
  const colsRef = useRef(cols)
  colsRef.current = cols

  // first words: the creature's catchphrase on a paper plate for 2.5 s, first wake per visit only
  const [speech, setSpeech] = useState<{ id: string; line: string } | null>(null)
  const speechTimer = useRef(0)
  useEffect(() => () => window.clearTimeout(speechTimer.current), [])

  const onIlluminate = useCallback(
    (id: string, _source: IlluminateSource) => {
      lastWoken.current = id
      setWakeOrder((prev) => (prev[prev.length - 1] === id ? prev : pushWake(prev, id)))
      onWake(id)
      if (!sounded.current.has(id)) {
        sounded.current.add(id)
        const index = visibleRef.current.findIndex((s) => s.creature.id === id)
        play('eyeOpen', {
          pitch: semitoneRatio(wakePitchSemitones(id)),
          pan: wakePan(Math.max(0, index), colsRef.current),
        })
        const line = visibleRef.current[index]?.creature.catchphrase?.trim()
        if (line) {
          setSpeech({ id, line })
          window.clearTimeout(speechTimer.current)
          speechTimer.current = window.setTimeout(() => setSpeech(null), SPEECH_MS)
        }
      }
      if (!bumpedThisLoad.has(id)) {
        bumpedThisLoad.add(id)
        if (markBumped(safeSession(), id)) bumpPossession('poke')
      }
    },
    [onWake, play],
  )

  const woken = awakeCount(specimens, awake)
  const sleepAll = () => {
    ghost.current?.reset()
    setWakeOrder([])
    setSpeech(null)
    sounded.current.clear()
    lastWoken.current = null
  }

  // Arm the light only on a real gesture. A page that appears under a resting cursor (arrival, Back from
  // Possess) gets a synthetic pointer move from the browser; that must not wake anything.
  // Tab focus must not wake either: focus only reveals the Wake button; Enter / Space / Wake wakes.
  // ponytail: GhostLight has no "arm" or "aim without waking" prop; this capture-phase gate does it from outside.
  useEffect(() => {
    const host = measureRef.current
    if (!host) return
    let armed = false
    let start: { x: number; y: number } | null = null
    const gatePointer = (e: PointerEvent) => {
      if (armed) return
      if (e.type === 'pointerdown') {
        armed = true
        return
      }
      if (e.type === 'pointermove' && e.isTrusted) {
        if (!start) start = { x: e.clientX, y: e.clientY }
        else if (isRealMove(start, e.clientX, e.clientY)) {
          armed = true
          return
        }
      }
      e.stopPropagation()
    }
    // Keyboard: focusing the shelf must not light its centre (that woke four creatures at once). The first
    // arrow / Enter / Space starts the light on the first creature instead, by briefly focusing its name link
    // (GhostLightItem aims there), then hands focus straight back to the shelf for the arrow keys.
    let kbStarted = false
    let redirect = false
    const rootEl = () => host.querySelector<HTMLElement>('[data-ghost-light]')
    const onKey = (e: KeyboardEvent) => {
      armed = true
      const root = rootEl()
      if (kbStarted || !root || e.target !== root || root.dataset.ghostLight !== 'dark') return
      if (!START_KEYS.has(e.key) || e.altKey || e.ctrlKey || e.metaKey) return
      const link = root.querySelector<HTMLElement>('[data-ghost-item] a')
      if (!link) return
      kbStarted = true
      e.preventDefault()
      e.stopPropagation()
      redirect = true
      link.focus({ preventScroll: true })
      redirect = false
      root.focus({ preventScroll: true })
    }
    const onFocusOut = (e: FocusEvent) => {
      if (!(e.relatedTarget instanceof Node && host.contains(e.relatedTarget))) kbStarted = false
    }
    // React synthesises onPointerEnter from the `pointerout` of the element the pointer came from (outside
    // the shelf), so that one has to be held back at the window too
    const gateOut = (e: PointerEvent) => {
      if (!armed && e.relatedTarget instanceof Node && host.contains(e.relatedTarget)) e.stopPropagation()
    }
    const gateFocus = (e: FocusEvent) => {
      if (redirect) return
      if (e.target === rootEl() && kbStarted) return
      e.stopPropagation()
    }
    host.addEventListener('pointerover', gatePointer, true)
    host.addEventListener('pointermove', gatePointer, true)
    host.addEventListener('pointerdown', gatePointer, true)
    host.addEventListener('keydown', onKey, true)
    host.addEventListener('focusin', gateFocus, true)
    host.addEventListener('focusout', onFocusOut, true)
    window.addEventListener('pointerout', gateOut, true)
    return () => {
      window.removeEventListener('pointerout', gateOut, true)
      host.removeEventListener('pointerover', gatePointer, true)
      host.removeEventListener('pointermove', gatePointer, true)
      host.removeEventListener('pointerdown', gatePointer, true)
      host.removeEventListener('keydown', onKey, true)
      host.removeEventListener('focusin', gateFocus, true)
      host.removeEventListener('focusout', onFocusOut, true)
    }
  }, [])

  // GhostLight only aims on pointermove, so a wheel scroll would leave the torch behind the cursor.
  // ponytail: re-send the last mouse position on scroll; drop once GhostLight re-aims on scroll itself.
  useEffect(() => {
    const host = measureRef.current
    if (!host || isStatic) return
    let last: { x: number; y: number } | null = null
    const onMove = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') last = { x: e.clientX, y: e.clientY }
    }
    const onLeave = () => (last = null)
    const onScroll = () => {
      const root = host.querySelector('[data-ghost-light]')
      if (last && root)
        root.dispatchEvent(
          new PointerEvent('pointermove', {
            clientX: last.x,
            clientY: last.y,
            pointerType: 'mouse',
            bubbles: true,
          }),
        )
    }
    host.addEventListener('pointermove', onMove)
    host.addEventListener('pointerleave', onLeave)
    window.addEventListener('scroll', onScroll, {
      passive: true,
      capture: true,
    })
    return () => {
      host.removeEventListener('pointermove', onMove)
      host.removeEventListener('pointerleave', onLeave)
      window.removeEventListener('scroll', onScroll, { capture: true })
    }
  }, [isStatic])

  // Possession Meter 50: the creature you woke last breaks in (text, 5 s)
  const [interrupt, setInterrupt] = useState<{
    id: string
    line: string
  } | null>(null)
  useEffect(() => {
    let t = 0
    const off = possessionEvents.on('interrupt', ({ line }) => {
      const id = lastWoken.current ?? visibleRef.current[0]?.creature.id
      if (!id) return
      setInterrupt({ id, line })
      window.clearTimeout(t)
      t = window.setTimeout(() => setInterrupt(null), 5000)
    })
    return () => {
      off()
      window.clearTimeout(t)
    }
  }, [])

  // mount: (first visit this session) the shelf starts fully dark and the dark lifts, then the batch reveal
  // (fan-out): ledges draw in, niches rise. Once per mount, never on page turns.
  useGSAP(
    () => {
      if (reduced) return
      const tl = gsap.timeline({ defaults: { ease: gsapEase.out } })
      if (arrival) {
        tl.to('[data-curtain]', {
          opacity: 0,
          delay: 0.6,
          duration: duration.cinematic,
          ease: gsapEase.inOut,
          onComplete: () => setArrival(false),
        })
      }
      tl.from(
        '[data-ledge]',
        {
          scaleX: 0,
          transformOrigin: '0% 50%',
          duration: duration.section,
          stagger: stagger.tight,
          clearProps: 'transform',
        },
        arrival ? 0.9 : 0,
      ).from(
        '[data-niche]',
        {
          y: 20,
          opacity: 0,
          duration: duration.section,
          stagger: stagger.base,
          clearProps: 'transform,opacity',
        },
        arrival ? 1.02 : 0.12,
      )
    },
    { scope: measureRef },
  )
  const firstPage = useRef(true)
  useEffect(() => {
    firstPage.current = false
  }, [])

  const gridStyle = { gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }
  const alcoves = visible.map((s) => {
    const id = s.creature.id
    const line = interrupt?.id === id ? interrupt.line : speech?.id === id ? speech.line : null
    return (
      <GhostLightItem
        key={id}
        id={id}
        label={s.creature.name}
        // static: a visible Wake button under every tag (the niche gives up the same height, so Lights on does
        // not move the shelf). Dark: the Wake button only shows on focus, over the tag's status row.
        className={cn('group/alcove flex min-w-0 flex-col', isStatic ? 'pb-12 coarse:pb-14' : 'pb-3')}
      >
        {({ awake: isAwake }) => (
          <Alcove
            specimen={s}
            awake={isAwake}
            recent={recent.has(id)}
            isStatic={isStatic}
            reduced={reduced}
            compact={compact}
            line={line}
          />
        )}
      </GhostLightItem>
    )
  })

  // compact: an icon that appears once something is awake (no dead button taking a row on a phone)
  const sleepButton = compact ? (
    awake.size > 0 && (
      <IconButton label="Put them back to sleep" icon={<Moon strokeWidth={1.75} />} size="md" variant="ghost" onClick={sleepAll} />
    )
  ) : (
    <StickerButton
      variant="ghost"
      size={coarse ? 'md' : 'sm'}
      magnetic={false}
      icon={<Moon strokeWidth={1.75} />}
      disabled={awake.size === 0}
      disabledReason="Nothing is awake yet"
      onClick={sleepAll}
    >
      Put them back to sleep
    </StickerButton>
  )

  const pager = pages > 1 && (
    <nav aria-label="Shelves" className="flex items-center gap-2">
      <IconButton
        label="Previous shelf"
        icon={<ChevronLeft strokeWidth={2} />}
        size="sm"
        variant="secondary"
        disabled={page === 0}
        onClick={() => turn(page - 1)}
        className="coarse:size-11"
      />
      <span className="min-w-[4ch] text-center font-mono text-label uppercase tracking-label text-ash tabular-nums" aria-hidden>
        {compact ? `${page + 1}/${pages}` : `Shelf ${page + 1} of ${pages}`}
      </span>
      <IconButton
        label="Next shelf"
        icon={<ChevronRight strokeWidth={2} />}
        size="sm"
        variant="secondary"
        disabled={page >= pages - 1}
        onClick={() => turn(page + 1)}
        className="coarse:size-11"
      />
    </nav>
  )

  const from = specimens.length ? page * size + 1 : 0
  const to = page * size + visible.length
  const statusText = specimens.length
    ? `Showing ${from} to ${to} of ${specimens.length} specimens. Shelf ${page + 1} of ${pages}.`
    : 'No specimens on this shelf.'

  return (
    <div className="flex min-w-0 flex-col">
      {/* toolbar: never inside the darkness */}
      <ShelfToolbar compact={compact}>
        <FilterChips counts={counts} filter={filter} onFilter={onFilter} />
        <div className={cn('flex flex-wrap items-center gap-x-3 gap-y-2', compact ? 'w-full' : 'ml-auto gap-x-4')}>
          {!compact && (
            <span className="font-mono text-label uppercase tracking-label text-ash tabular-nums">
              <span className={woken > 0 ? 'text-ecto' : undefined}>{woken}</span> of {specimens.length} awake
            </span>
          )}
          <label
            htmlFor={switchId}
            className={cn('flex items-center gap-2.5 coarse:min-h-11', reduced ? 'text-dust' : 'cursor-pointer text-bone')}
          >
            <Switch
              id={switchId}
              checked={isStatic}
              disabled={reduced}
              aria-description={reduced ? 'Reduced motion keeps the lights on' : undefined}
              onCheckedChange={(v) => {
                play('uiPress')
                setLightsOn(v)
              }}
              // kit Switch: `outline-none` zeroes the focus-visible ring in Tailwind v4 (request filed); restore it here
              className="focus-visible:outline-solid"
            />
            <span className="text-small font-medium">Lights on</span>
          </label>
          {sleepButton}
          {pager && <div className={cn(compact ? 'ml-auto' : undefined)}>{pager}</div>}
        </div>

        {reduced && <p className="w-full font-mono text-micro uppercase tracking-label text-dust">Reduced motion keeps the lights on.</p>}
      </ShelfToolbar>

      {coarse && !isStatic && <p className="px-3 pt-2 text-small text-ash">Drag a finger along the shelf to wake them.</p>}

      <div ref={measureRef} id="crypt-shelves" tabIndex={-1} className="relative outline-none">
        <GhostLight
          ref={ghost}
          label="Shelves of sleeping creatures"
          instructions={INSTRUCTIONS}
          radius={coarse ? 110 : 120}
          darkness={coarse ? 0.82 : 0.86}
          // the bright core only: one approach wakes one creature, not its neighbours
          reach={0.5}
          staticReveal={lightsOn}
          onIlluminate={onIlluminate}
          // focus-visible:outline-solid restores the ring GhostLight's `outline-none` removes (request filed);
          // touch-pan-y lets a vertical swipe scroll the page while a sideways drag moves the torch
          className={cn('rounded-b-panel focus-visible:outline-solid', !isStatic && 'touch-pan-y', compact ? 'px-1 pt-2 pb-1' : 'px-3 pt-4 pb-2')}
        >
          {/* the Blender hall behind the niches: the torch reveals the room as well as the sleepers */}
          <CryptHallLayer compact={compact} />
          {reduced ? (
            <div key={`${filter}:${page}:${cols}`} ref={gridRef} className="grid gap-y-3" style={gridStyle}>
              {alcoves}
            </div>
          ) : (
            // page turn (Motion owns the wrapper; GSAP only the niches/ledges/curtain at mount)
            <motion.div
              key={`${filter}:${page}:${cols}`}
              ref={gridRef}
              initial={firstPage.current ? false : { opacity: 0, x: 12 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: duration.panel, ease: ease.out }}
              className="grid gap-y-3"
              style={gridStyle}
            >
              {alcoves}
            </motion.div>
          )}
          {arrival && (
            <div aria-hidden data-curtain className="pointer-events-none absolute inset-0 z-(--z-panel) grid place-items-center bg-void">
              <span className="font-mono text-label uppercase tracking-label text-dust">Something is sleeping.</span>
            </div>
          )}
        </GhostLight>
      </div>

      <p role="status" className="sr-only">
        {statusText}
      </p>
    </div>
  )
}

/** The shelf's control strip. Also used above an empty state so the filters never change place. */
export function ShelfToolbar({ compact, children }: { compact?: boolean; children: React.ReactNode }) {
  return (
    <div
      role="group"
      aria-label="Shelf controls"
      className={cn('flex flex-wrap items-center gap-x-5 gap-y-3 border-b border-slab', compact ? 'px-3 py-3' : 'px-5 py-3')}
    >
      {children}
    </div>
  )
}

const FILTER_LABEL: Record<CryptFilter, string> = {
  all: 'All',
  yours: 'Yours',
  demo: 'Demo',
}

export function FilterChips({ counts, filter, onFilter }: { counts: Counts; filter: CryptFilter; onFilter: (f: CryptFilter) => void }) {
  const play = useSfx()
  return (
    <div role="group" aria-label="Show" className="flex flex-wrap gap-2">
      {(['all', 'yours', 'demo'] as const).map((f) => (
        <Chip
          key={f}
          pressed={filter === f}
          onClick={() => {
            if (f !== filter) play('uiPress')
            onFilter(f)
          }}
          className="coarse:h-11"
        >
          {FILTER_LABEL[f]} <span className="font-mono text-micro">{counts[f]}</span>
        </Chip>
      ))}
    </div>
  )
}

interface AlcoveProps {
  specimen: Specimen
  awake: boolean
  /** one of the two newest wakes: fully lit with its lamp. Older wakes stay awake but fade back. */
  recent: boolean
  isStatic: boolean
  reduced: boolean
  compact?: boolean
  /** first words on waking, or the meter-50 interrupt */
  line: string | null
}


/** Sleeping breath behind each creature: a faint violet pool under the darkness, strength varies per creature. */
const aura = (id: string) =>
  `radial-gradient(closest-side, color-mix(in oklab, var(--color-violet) ${auraStrength(id)}%, transparent), transparent)`
/** The lamp that comes on at the feet of a freshly woken creature (energy = alive). */
const LAMP = 'radial-gradient(closest-side, color-mix(in oklab, var(--color-ecto) 42%, transparent), transparent)'

/** true once the thumb canvas has drawn its first frame (the hub sizes the canvas on its first draw). */
function useCanvasPainted(host: React.RefObject<HTMLElement | null>): boolean {
  const [painted, setPainted] = useState(false)
  useEffect(() => {
    const el = host.current
    if (!el || painted) return
    const check = () => {
      const canvas = el.querySelector('canvas')
      // no canvas at all = the still-image fallback, which is already its own picture
      if (!canvas || canvas.width !== 300 || canvas.height !== 150) {
        setPainted(true)
        return true
      }
      return false
    }
    if (check()) return
    const mo = new MutationObserver(() => void check())
    mo.observe(el, { attributes: true, attributeFilter: ['width', 'height'], subtree: true, childList: true })
    return () => mo.disconnect()
  }, [host, painted])
  return painted
}

/**
 * One creature on the shelf: it stands on the plank, a specimen tag hangs from the plank edge (tags sit above
 * the darkness so names stay readable). A freshly woken creature rises above the darkness with a lamp at its
 * feet; older wakes keep their open eyes but fade back, so the torch leaves a fading trail and the crypt stays dark.
 */
function Alcove({ specimen: { creature: c, product: p }, awake, recent, isStatic, reduced, compact, line }: AlcoveProps) {
  const navigate = useNavigate()
  const to = `/possess/${c.id}`
  const persona = getPersonality(c.personalityCardId)
  // touch: the first tap wakes, the next one opens (a tap that woke it must not also navigate)
  const awakeAtDown = useRef(false)
  const nicheRef = useRef<HTMLDivElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const painted = useCanvasPainted(nicheRef)
  const stillUrl = useImageUrl(p.cutout)

  // the wake beat: squash, stretch up, settle (end frame = rest state; skipped under reduced motion)
  const wasAwake = useRef(awake)
  useEffect(() => {
    const el = bodyRef.current
    const rising = awake && !wasAwake.current
    wasAwake.current = awake
    if (!rising || reduced || !el) return
    const tl = gsap
      .timeline()
      .to(el, { scaleX: 1.05, scaleY: 0.94, duration: duration.micro, ease: gsapEase.out })
      .to(el, { scaleX: 0.97, scaleY: 1.05, y: -6, duration: duration.micro, ease: gsapEase.out })
      .to(el, { scaleX: 1, scaleY: 1, y: 0, duration: duration.card, ease: gsapEase.overshoot, clearProps: 'transform' })
    return () => {
      tl.kill()
      gsap.set(el, { clearProps: 'transform' })
    }
  }, [awake, reduced])

  // only the newest wakes rise above the darkness; older ones keep their open eyes and AWAKE tag but sink back
  const lit = awake && !isStatic && recent

  return (
    <>
      <div
        ref={nicheRef}
        data-niche
        onPointerDown={() => (awakeAtDown.current = awake)}
        onClick={() => {
          if (isStatic || awakeAtDown.current) navigate(to)
        }}
        className={cn(
          'relative mx-1',
          compact
            ? 'h-[clamp(68px,8.5dvh,92px)]'
            : isStatic
              ? 'h-[calc(clamp(96px,12dvh,140px)-2.25rem)] md:h-[calc(clamp(112px,14dvh,184px)-2.25rem)]'
              : 'h-[clamp(96px,12dvh,140px)] md:h-[clamp(112px,14dvh,184px)]',
          lit && 'z-(--z-panel)',
          (isStatic || awake) && 'cursor-pointer',
        )}
      >
        {!isStatic && !awake && (
          <span aria-hidden className="pointer-events-none absolute inset-x-[6%] top-[8%] bottom-0" style={{ background: aura(c.id) }} />
        )}
        <span
          aria-hidden
          className={cn(
            'pointer-events-none absolute inset-x-0 -bottom-3 h-12 transition-opacity duration-500 motion-off:transition-none',
            lit ? 'opacity-100' : 'opacity-0',
          )}
          style={{ background: LAMP }}
        />
        <div
          ref={bodyRef}
          className="relative h-full origin-bottom"
        >
          {/* until the living thumb paints its first frame, the still cutout holds the niche (no blank shelf) */}
          {stillUrl && (
            <img
              src={stillUrl}
              alt=""
              aria-hidden
              draggable={false}
              decoding="async"
              className={cn(
                'pointer-events-none absolute inset-[5%] h-[90%] w-[90%] object-contain brightness-75 transition-opacity duration-300',
                painted && 'opacity-0',
              )}
            />
          )}
          <CreatureThumb creature={c} product={p} sleeping={!awake} gaze={awake} fps={awake ? 24 : 8} className="relative" />
        </div>
      </div>
      {/* the plank: neighbouring planks join into one shelf */}
      <span aria-hidden data-ledge className="relative block h-3 border-t border-rune border-b-4 border-b-ink bg-tomb" />
      <div className="relative z-(--z-panel) flex min-w-0 flex-1 justify-center px-1.5">
        {/* first words: a paper slip pinned over the creature's own tag (never over the creature or a neighbour),
            full line, no clamp; the tag's facts return when it falls away */}
        {line && (
          <p
            role="status"
            className="paper absolute inset-x-1 top-2 z-(--z-panel) rounded-sticker border-2 border-ink px-2.5 py-1.5 text-small leading-snug font-medium break-words text-void shadow-hard-sm"
          >
            <span className="sr-only">{c.name} says: </span>
            {line}
          </p>
        )}
        <div
          style={{ '--tilt': `${tagTilt(c.id)}deg` } as CSSProperties}
          className={cn(
            // a specimen tag on a string: crooked while asleep, it straightens when the creature wakes
            'relative mt-3 flex w-full max-w-[11.5rem] min-w-0 origin-top rotate-(--tilt) flex-col gap-0.5 rounded-stamp border border-slab bg-crypt px-2.5 pt-3.5 pb-2 shadow-hard-sm',
            'transition-[rotate,border-color] duration-500 ease-out group-data-awake/alcove:rotate-0 group-data-awake/alcove:border-ecto/45 motion-off:transition-none',
            'before:absolute before:-top-3 before:left-1/2 before:h-4 before:w-px before:bg-rune after:absolute after:top-1.5 after:left-1/2 after:size-1.5 after:-translate-x-1/2 after:rounded-full after:bg-void after:ring-1 after:ring-rune',
          )}
        >
          <Link
            to={to}
            aria-label={`Open ${c.name} in the Possession Studio`}
            // the padding is the touch target (44 px on coarse pointers); the clamp lives on the inner span
            className="-my-1 block rounded-[3px] py-1 text-small leading-tight font-semibold break-words text-bone underline-offset-2 hover:underline coarse:-my-3 coarse:py-3"
          >
            <span className="line-clamp-2">{c.name}</span>
          </Link>
          {/* phones: name + status only, so a 2x2 shelf fits; the personality is in the register tab */}
          {!compact && <span className="line-clamp-2 font-mono text-micro tracking-[0.04em] break-words text-ash uppercase">{persona.name}</span>}
          <span className="mt-auto flex items-center justify-between gap-2 pt-0.5 group-has-[button:focus-visible]/alcove:invisible">
            <GlitchText
              // static: the Wake button under the tag already says Wake / Awake, so the tag does not repeat it
              text={isStatic ? '' : awake ? 'Awake' : 'Asleep'}
              className="font-mono text-micro uppercase tracking-label text-dust group-data-awake/alcove:text-ecto"
            />
            {c.isDemo && <QuietDemoTag />}
          </span>
          {(c.isFusion || c.cursedVariant) && (
            <span className="mt-1 flex flex-wrap gap-1">
              {c.isFusion && (
                <Chip size="sm" tone="violet">
                  Fused
                </Chip>
              )}
              {c.cursedVariant && (
                <Chip size="sm" tone="blood">
                  Cursed
                </Chip>
              )}
            </span>
          )}
        </div>
      </div>
    </>
  )
}

/**
 * The per-item demo label: still the kit DemoTag (text + sr explanation + title), with the rubber-stamp frame,
 * rotation, ink texture and warning colour removed. The one full candy stamp lives on the section note, so a
 * shelf of 12 demo specimens is not 12 warning marks (design law: at most 2 stamps per view).
 */
export function QuietDemoTag({ className }: { className?: string }) {
  return <DemoTag className={cn('transform-none border-0 p-0 text-ash outline-0 [-webkit-mask-image:none] [mask-image:none]', className)} />
}
