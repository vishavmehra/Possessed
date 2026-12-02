import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { cn } from '@/lib/utils'
import { useMidnight, useReducedMotion } from '@/state/session'
import { currentPalette } from '@/styles/tokens'
import { SPIDER } from '@/engine/critters/species'
import { clearCanvas, createRenderer, type Light } from '@/engine/critters/draw'
import { createCameoRenderer } from '@/engine/critters/drawCameo'
import { advanceCameo, createCameo, createScheduler, endCameo, setCameoScale, tickScheduler, type Cameo, type CameoKind, type Stage } from '@/engine/critters/cameo'
import type { Rect } from '@/engine/critters/silk'
import { toPageRect, viewportScale } from '@/engine/critters/view'
import {
  advanceWorld,
  clearPointer,
  createWorld,
  pokePointer,
  poseStill,
  setAnchors,
  setAvoid,
  setBounds,
  setMaxThreads,
  setPointer,
  setScale,
  setView,
  type Mode,
  type World,
} from '@/engine/critters/world'

export type CritterKind = 'spider' | CameoKind

export interface SpiderStats {
  fps: number
  /** mean JS cost of one frame (simulation + drawing of every critter), ms */
  frameMs: number
  /** worst frame in the last sample window, ms */
  worstMs: number
  threads: number
  webs: number
  mode: Mode | Cameo['mode']
  /** the cameo on stage (viewport mode), if any */
  cameo: CameoKind | null
}

export interface SpiderHeroProps {
  /** size multiplier (1 = 56 px spider body, ~150 px leg span). Default: from the stage width (local: about 2.8 at
   *  1440 px; viewport mode: 1.6 at 1440 px, about half that on a phone). Live-tunable. */
  scale?: number
  /** locomotion speed multiplier */
  speed?: number
  /** follow the cursor / touch point (false = she only wanders, still startles) */
  followPointer?: boolean
  /** hard cap on draglines and bridge lines; old silk fades out first */
  maxThreads?: number
  /** 0..2: how often she pins silk and casts bridge lines */
  silkDensity?: number
  /** deterministic behaviour and silk for a given seed */
  seed?: number
  /** drop in on a thread from the top edge when mounted (default true) */
  intro?: boolean
  /** force the reduced-motion still on/off (default: the session setting) */
  reducedMotion?: boolean
  /**
   * One fixed full-window layer for the whole page, portalled to <body> (pointer-events none, z fx: above page
   * content, below the HUD, dialogs and toasts). She roams the visible part of the page, follows the visitor as
   * they scroll and pins silk to `[data-silk-anchor]` elements anywhere on the page; `[data-silk-avoid]` boxes
   * (copy, the primary CTA, the product) are crossed in passing but never sat on. Mount it once per page.
   */
  viewport?: boolean
  /** viewport mode: occasional cameo creatures, one at a time (more often in Midnight Mode, none with reduced motion) */
  cameos?: boolean
  /** local stage (lab): which creature runs, and how many */
  species?: CritterKind
  count?: number
  className?: string
  /** ~2 Hz performance/behaviour readout (lab) */
  onStats?: (s: SpiderStats) => void
}

/** Never settled on: marked boxes (the product), every control and every block of text. Critters may cross them,
 *  never sit or spin on them (the jury rule: a creature never parks on copy or a CTA). */
const KEEP_OUT =
  '[data-silk-avoid],a[href],button,input,select,textarea,[role="button"],[role="tab"],[role="slider"],[role="switch"],p,h1,h2,h3,h4,li,dt,dd,figcaption,blockquote,label'

/** Hero size for a local stage width: ~2.8 at 1440 px, 0.9 floor on phones. */
export const heroScale = (width: number) => Math.min(2.8, Math.max(0.9, width / 515))

/**
 * <SpiderHero/> — living procedural critters on a canvas that never takes clicks.
 * Local mode: the canvas fills its positioned parent and reads the pointer from it (the lab, a hero box).
 * Viewport mode: see `viewport`. Reduced motion: one still frame (the spider at the hub of her web, placed in the
 * clearest spot of the first screen), no loop, no listeners, no cameos.
 */
export function SpiderHero({
  scale,
  speed = 1,
  followPointer = true,
  maxThreads = 140,
  silkDensity = 1,
  seed = 7,
  intro = true,
  reducedMotion,
  viewport = false,
  cameos = false,
  species = 'spider',
  count = 1,
  className,
  onStats,
}: SpiderHeroProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const sessionReduced = useReducedMotion()
  const still = reducedMotion ?? sessionReduced
  const midnight = useMidnight()
  const midnightRef = useRef(midnight)
  const worldsRef = useRef<World[]>([])
  const actorsRef = useRef<Cameo[]>([])
  const statsRef = useRef(onStats)
  const live = useRef({ scale, speed, followPointer, maxThreads, silkDensity })

  useEffect(() => {
    statsRef.current = onStats
    midnightRef.current = midnight
  })

  // live-tunable options without rebuilding the world (silk and pose survive). Declared before the
  // world effect so `live` is current when the world is (re)built.
  useEffect(() => {
    live.current = { scale, speed, followPointer, maxThreads, silkDensity }
    for (const w of worldsRef.current) {
      if (scale !== undefined && w.walker.scale !== scale) setScale(w, scale)
      w.speed = speed
      w.followPointer = followPointer
      w.density = silkDensity
      setMaxThreads(w.silk, maxThreads)
    }
    for (const a of actorsRef.current) {
      if (scale !== undefined) setCameoScale(a, scale)
      a.speed = speed
    }
  }, [scale, speed, followPointer, maxThreads, silkDensity])

  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    const host = viewport ? null : canvas?.parentElement
    if (!canvas || !ctx || (!viewport && !host)) return
    const opts = live.current
    const renderer = createRenderer()
    const cameoRenderer = createCameoRenderer()

    // ── geometry: the stage is the window (page coordinates) or the host box; cached, never read per frame ──
    let hostRect = host?.getBoundingClientRect() ?? new DOMRect()
    let ox = 0
    let oy = 0
    let vw = 1
    let vh = 1
    let dpr = Math.min(2, window.devicePixelRatio || 1)
    const geom = () => {
      if (viewport) {
        vw = document.documentElement.clientWidth || window.innerWidth
        vh = window.innerHeight
        // the still is painted once over the first screen of the page and scrolls away with it
        ox = still ? 0 : window.scrollX
        oy = still ? 0 : window.scrollY
      } else {
        hostRect = host!.getBoundingClientRect()
        vw = hostRect.width
        vh = hostRect.height
      }
    }
    geom()
    const autoScale = (width: number) => (viewport ? viewportScale(width) : heroScale(width))
    const scaleNow = () => live.current.scale ?? autoScale(vw)

    const kind: CritterKind = viewport ? 'spider' : species
    const n = viewport ? 1 : Math.max(1, Math.min(12, Math.round(count)))
    const stage: Stage = { ox, oy, width: vw, height: vh, anchors: [], avoid: [], pointer: { x: 0, y: 0, has: false, poke: false } }
    const worlds: World[] =
      kind === 'spider'
        ? Array.from({ length: n }, (_, i) =>
            createWorld({
              species: SPIDER,
              width: vw,
              height: vh,
              seed: seed + i * 101,
              scale: scaleNow(),
              speed: opts.speed,
              followPointer: opts.followPointer,
              maxThreads: opts.maxThreads,
              silkDensity: opts.silkDensity,
              intro: intro && !still,
              viewport,
              ox,
              oy,
            }),
          )
        : []
    const actors: Cameo[] = kind === 'spider' ? [] : Array.from({ length: n }, (_, i) => createCameo(kind, stage, { seed: seed + i * 31, scale: scaleNow(), roam: true }))
    for (const a of actors) a.speed = opts.speed
    worldsRef.current = worlds
    actorsRef.current = actors

    // ── anchors and keep-out boxes, by element identity (silk pinned to an element follows it, and goes with it) ──
    const ids = new WeakMap<Element, number>()
    let nextId = 1
    const root: ParentNode = viewport ? document : host!
    const measure = (sel: string) => {
      const out: Rect[] = []
      root.querySelectorAll<HTMLElement>(sel).forEach((el) => {
        const r = el.getBoundingClientRect()
        if (r.width <= 0 || r.height <= 0) return
        let id = ids.get(el)
        if (!id) ids.set(el, (id = nextId++))
        out.push(viewport ? toPageRect(r, window.scrollX, window.scrollY, id) : { x: r.left - hostRect.left, y: r.top - hostRect.top, w: r.width, h: r.height, id })
      })
      return out
    }
    const measureAll = () => {
      const a = measure('[data-silk-anchor]')
      const v = measure(KEEP_OUT)
      for (const w of worlds) {
        setAnchors(w, a)
        setAvoid(w, v)
      }
      stage.anchors = a
      stage.avoid = v
    }
    const resize = () => {
      geom()
      dpr = Math.min(2, window.devicePixelRatio || 1)
      canvas.width = Math.max(1, Math.round(vw * dpr))
      canvas.height = Math.max(1, Math.round(vh * dpr))
      if (viewport && still) canvas.style.height = `${vh}px`
      for (const w of worlds) {
        if (viewport) setView(w, ox, oy, vw, vh)
        else setBounds(w, vw, vh)
        if (live.current.scale === undefined) setScale(w, autoScale(vw))
      }
      Object.assign(stage, { ox, oy, width: vw, height: vh })
      for (const a of actors) setCameoScale(a, scaleNow())
      measureAll()
    }
    resize()

    // swarms without a spider still have a lantern: the pointer, or a slow drift
    const lamp: Light = { x: vw / 2, y: vh / 2, k: 0.5 }
    let cameo: Cameo | null = null
    const draw = () => {
      const pal = currentPalette()
      clearCanvas(ctx)
      for (const w of worlds) renderer.draw(ctx, w, dpr, pal)
      const light = worlds[0]?.light ?? lamp
      for (const a of actors) cameoRenderer.draw(ctx, a, stage.ox, stage.oy, dpr, pal, light)
      if (cameo) cameoRenderer.draw(ctx, cameo, stage.ox, stage.oy, dpr, pal, light)
    }

    if (still) {
      for (const w of worlds) poseStill(w)
      draw()
      const ro = new ResizeObserver(() => {
        resize()
        for (const w of worlds) poseStill(w)
        draw()
      })
      ro.observe(viewport ? document.documentElement : host!)
      return () => {
        ro.disconnect()
        renderer.dispose()
        cameoRenderer.dispose()
        worldsRef.current = []
        actorsRef.current = []
      }
    }

    // ── pointer: page (or host) coordinates; the canvas itself never takes events ──
    let rectDirty = false
    let cx = 0
    let cy = 0
    const toLocal = (e: PointerEvent) => {
      cx = e.clientX
      cy = e.clientY
      if (viewport) return [cx + window.scrollX, cy + window.scrollY] as const
      if (rectDirty) {
        hostRect = host!.getBoundingClientRect()
        rectDirty = false
      }
      return [cx - hostRect.left, cy - hostRect.top] as const
    }
    const onMove = (e: PointerEvent) => {
      window.clearTimeout(touchT)
      const [x, y] = toLocal(e)
      for (const w of worlds) setPointer(w, x, y)
      Object.assign(stage.pointer, { x, y, has: true })
    }
    const onDown = (e: PointerEvent) => {
      window.clearTimeout(touchT)
      const [x, y] = toLocal(e)
      for (const w of worlds) pokePointer(w, x, y)
      Object.assign(stage.pointer, { x, y, has: true, poke: true })
    }
    const onLeave = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return
      for (const w of worlds) clearPointer(w)
      stage.pointer.has = false
    }
    const onOut = (e: PointerEvent) => {
      if (!e.relatedTarget) onLeave(e) // left the window
    }
    // a lifted finger is not a cursor: she keeps the last touch point briefly, then goes about her business
    let touchT = 0
    const onUp = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') return
      window.clearTimeout(touchT)
      touchT = window.setTimeout(() => {
        for (const w of worlds) clearPointer(w)
        stage.pointer.has = false
      }, 1500)
    }

    // viewport mode: the page scrolled under the fixed layer
    let deepest = vh
    let entered = false
    let lastMeasure = 0
    let measureTimer = 0
    const onScroll = () => {
      if (!viewport) {
        rectDirty = true
        return
      }
      ox = window.scrollX
      oy = window.scrollY
      for (const w of worlds) setView(w, ox, oy, vw, vh)
      stage.ox = ox
      stage.oy = oy
      if (stage.pointer.has) {
        stage.pointer.x = cx + ox
        stage.pointer.y = cy + oy
      }
      if (oy + vh > deepest + vh * 0.6) {
        deepest = oy + vh
        if (oy > vh * 0.5) entered = true
      }
      // sticky copy and lazy sections move anchors: re-measure a few times a second while scrolling, and once after
      const now = performance.now()
      if (now - lastMeasure > 250) {
        lastMeasure = now
        measureAll()
      }
      window.clearTimeout(measureTimer)
      measureTimer = window.setTimeout(measureAll, 180)
    }

    const target: EventTarget = viewport ? window : host!
    target.addEventListener('pointermove', onMove as EventListener, { passive: true })
    target.addEventListener('pointerdown', onDown as EventListener, { passive: true })
    target.addEventListener('pointerup', onUp as EventListener, { passive: true })
    target.addEventListener('pointercancel', onUp as EventListener, { passive: true })
    if (viewport) document.addEventListener('pointerout', onOut, { passive: true })
    else host!.addEventListener('pointerleave', onLeave, { passive: true })
    window.addEventListener('scroll', onScroll, { passive: true, capture: !viewport })
    const onResize = () => resize()
    if (viewport) window.addEventListener('resize', onResize)

    const ro = new ResizeObserver(() => resize())
    ro.observe(viewport ? document.body : host!)
    root.querySelectorAll('[data-silk-anchor],[data-silk-avoid]').forEach((el) => ro.observe(el))

    // ── cameo director (viewport mode): one visitor at a time ──
    const sched = cameos && viewport ? createScheduler(seed * 7 + 3) : null
    const showCameo = (k: CameoKind | null) => {
      canvas.dataset.cameo = k ?? ''
    }

    // ── loop: one rAF, paused when the tab is hidden (or a local stage is offscreen) ──
    let raf = 0
    let last = 0
    let onscreen = true
    let acc = { frames: 0, ms: 0, worst: 0, t0: performance.now() }
    let lampT = 0
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame)
      const dt = last ? (now - last) / 1000 : 0
      last = now
      const t0 = performance.now()
      for (const w of worlds) advanceWorld(w, dt)
      for (const a of actors) advanceCameo(a, stage, dt)
      if (sched) {
        const k = tickScheduler(sched, dt, { midnight: midnightRef.current, reduced: false, entered })
        entered = false
        if (k) {
          cameo = createCameo(k, stage, { seed: seed * 13 + sched.spawned * 7919, scale: scaleNow() })
          showCameo(k)
        }
        if (cameo) {
          advanceCameo(cameo, stage, dt)
          if (cameo.mode === 'gone') {
            cameo = null
            endCameo(sched, midnightRef.current)
            showCameo(null)
          }
        }
      }
      stage.pointer.poke = false
      if (!worlds.length) {
        lampT += dt
        const lit = stage.pointer.has
        const k = 1 - Math.exp(-dt / (lit ? 0.06 : 0.6))
        lamp.x += ((lit ? stage.pointer.x : stage.ox + vw * (0.5 + 0.4 * Math.sin(lampT * 0.11))) - lamp.x) * k
        lamp.y += ((lit ? stage.pointer.y : stage.oy + vh * (0.42 + 0.32 * Math.sin(lampT * 0.17 + 1))) - lamp.y) * k
        lamp.k += ((lit ? 1 : 0.45) - lamp.k) * (1 - Math.exp(-dt / 0.4))
      }
      draw()
      const cost = performance.now() - t0
      acc.frames++
      acc.ms += cost
      acc.worst = Math.max(acc.worst, cost)
      const span = now - acc.t0
      if (span > 500) {
        const w0 = worlds[0]
        statsRef.current?.({
          fps: (acc.frames * 1000) / span,
          frameMs: acc.ms / acc.frames,
          worstMs: acc.worst,
          threads: worlds.reduce((s, w) => s + w.silk.threads.length, 0),
          webs: worlds.reduce((s, w) => s + w.silk.webs.length, 0),
          mode: w0 ? w0.mode : (actors[0]?.mode ?? 'roam'),
          cameo: cameo?.kind ?? null,
        })
        // the same readout as data attributes (2 Hz), for QA scripts on pages without a lab panel
        canvas.dataset.frameMs = (acc.ms / acc.frames).toFixed(3)
        canvas.dataset.worstMs = acc.worst.toFixed(3)
        canvas.dataset.mode = w0?.mode ?? ''
        acc = { frames: 0, ms: 0, worst: 0, t0: now }
      }
    }
    const sync = () => {
      const run = onscreen && document.visibilityState === 'visible'
      if (run && !raf) {
        last = 0
        acc = { frames: 0, ms: 0, worst: 0, t0: performance.now() }
        raf = requestAnimationFrame(frame)
      } else if (!run && raf) {
        cancelAnimationFrame(raf)
        raf = 0
      }
    }
    const io = viewport
      ? null
      : new IntersectionObserver(([entry]) => {
          onscreen = entry?.isIntersecting ?? true
          if (onscreen) rectDirty = true
          sync()
        })
    io?.observe(host!)
    document.addEventListener('visibilitychange', sync)
    sync()

    return () => {
      cancelAnimationFrame(raf)
      raf = 0
      window.clearTimeout(measureTimer)
      io?.disconnect()
      ro.disconnect()
      document.removeEventListener('visibilitychange', sync)
      target.removeEventListener('pointermove', onMove as EventListener)
      target.removeEventListener('pointerdown', onDown as EventListener)
      target.removeEventListener('pointerup', onUp as EventListener)
      target.removeEventListener('pointercancel', onUp as EventListener)
      window.clearTimeout(touchT)
      if (viewport) document.removeEventListener('pointerout', onOut)
      else host!.removeEventListener('pointerleave', onLeave)
      window.removeEventListener('scroll', onScroll, { capture: !viewport })
      if (viewport) window.removeEventListener('resize', onResize)
      renderer.dispose()
      cameoRenderer.dispose()
      showCameo(null)
      worldsRef.current = []
      actorsRef.current = []
    }
  }, [seed, intro, still, viewport, cameos, species, count])

  if (viewport) {
    const el = (
      <canvas
        ref={canvasRef}
        aria-hidden
        data-critters="viewport"
        className={cn('pointer-events-none top-0 left-0 z-(--z-fx) w-full', still ? 'absolute' : 'fixed h-full', className)}
      />
    )
    return typeof document === 'undefined' ? null : createPortal(el, document.body)
  }
  return <canvas ref={canvasRef} aria-hidden className={cn('pointer-events-none absolute inset-0 h-full w-full', className)} />
}
