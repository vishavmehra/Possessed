import { useEffect, useRef } from 'react'
import { cn } from '@/lib/utils'
import { useReducedMotion } from '@/state/session'
import { currentPalette } from '@/styles/tokens'
import { SPIDER } from '@/engine/critters/species'
import { createRenderer } from '@/engine/critters/draw'
import type { Rect } from '@/engine/critters/silk'
import {
  advanceWorld,
  clearPointer,
  createWorld,
  pokePointer,
  poseStill,
  setAnchors,
  setBounds,
  setMaxThreads,
  setPointer,
  setScale,
  type Mode,
  type World,
} from '@/engine/critters/world'

export interface SpiderStats {
  fps: number
  /** mean JS cost of one frame (simulation + drawing), ms */
  frameMs: number
  /** worst frame in the last sample window, ms */
  worstMs: number
  threads: number
  webs: number
  mode: Mode
}

export interface SpiderHeroProps {
  /** size multiplier (1 = 56 px body, ~150 px leg span). Default: hero size from the parent's width
   *  (about 2.8 at 1440 px, never below 0.9 on phones). */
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
  className?: string
  /** ~2 Hz performance/behaviour readout (lab) */
  onStats?: (s: SpiderStats) => void
}

/**
 * <SpiderHero/> — a living procedural spider on a canvas overlay that fills its positioned parent.
 * She follows the pointer (pointer events are read from the parent; the canvas itself never takes clicks),
 * wanders when ignored, and slings silk between the parent's `[data-silk-anchor]` elements.
 * Reduced motion: one still frame (spider at the hub of her web), no loop, no listeners.
 */
/** Hero size for a stage width: ~2.8 at 1440 px, 0.9 floor on phones. */
export const heroScale = (width: number) => Math.min(2.8, Math.max(0.9, width / 515))

export function SpiderHero({
  scale,
  speed = 1,
  followPointer = true,
  maxThreads = 140,
  silkDensity = 1,
  seed = 7,
  intro = true,
  reducedMotion,
  className,
  onStats,
}: SpiderHeroProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const sessionReduced = useReducedMotion()
  const still = reducedMotion ?? sessionReduced
  const worldRef = useRef<World | null>(null)
  const statsRef = useRef(onStats)
  const live = useRef({ scale, speed, followPointer, maxThreads, silkDensity })

  useEffect(() => {
    statsRef.current = onStats
  })

  // live-tunable options without rebuilding the world (silk and pose survive). Declared before the
  // world effect so `live` is current when the world is (re)built.
  useEffect(() => {
    live.current = { scale, speed, followPointer, maxThreads, silkDensity }
    const w = worldRef.current
    if (!w) return
    if (scale !== undefined && w.walker.scale !== scale) setScale(w, scale)
    w.speed = speed
    w.followPointer = followPointer
    w.density = silkDensity
    setMaxThreads(w.silk, maxThreads)
  }, [scale, speed, followPointer, maxThreads, silkDensity])

  useEffect(() => {
    const canvas = canvasRef.current
    const host = canvas?.parentElement
    const ctx = canvas?.getContext('2d')
    if (!canvas || !host || !ctx) return
    const opts = live.current
    const renderer = createRenderer()
    let hostRect = host.getBoundingClientRect()
    let dpr = Math.min(2, window.devicePixelRatio || 1)
    const world = createWorld({
      species: SPIDER,
      width: hostRect.width,
      height: hostRect.height,
      seed,
      scale: opts.scale ?? heroScale(hostRect.width),
      speed: opts.speed,
      followPointer: opts.followPointer,
      maxThreads: opts.maxThreads,
      silkDensity: opts.silkDensity,
      intro: intro && !still,
    })
    worldRef.current = world

    // ── geometry: cached; refreshed on resize / scroll, never read per frame ──
    const measureAnchors = () => {
      const rects: Rect[] = []
      host.querySelectorAll<HTMLElement>('[data-silk-anchor]').forEach((el) => {
        const r = el.getBoundingClientRect()
        if (r.width > 0 && r.height > 0) rects.push({ x: r.left - hostRect.left, y: r.top - hostRect.top, w: r.width, h: r.height })
      })
      setAnchors(world, rects)
    }
    const resize = () => {
      hostRect = host.getBoundingClientRect()
      dpr = Math.min(2, window.devicePixelRatio || 1)
      canvas.width = Math.max(1, Math.round(hostRect.width * dpr))
      canvas.height = Math.max(1, Math.round(hostRect.height * dpr))
      setBounds(world, hostRect.width, hostRect.height)
      if (live.current.scale === undefined) setScale(world, heroScale(hostRect.width))
      measureAnchors()
    }
    resize()

    const draw = () => renderer.draw(ctx, world, dpr, currentPalette())

    if (still) {
      poseStill(world)
      draw()
      const ro = new ResizeObserver(() => {
        resize()
        poseStill(world)
        draw()
      })
      ro.observe(host)
      return () => {
        ro.disconnect()
        renderer.dispose()
        worldRef.current = null
      }
    }

    let rectDirty = false
    const toLocal = (e: PointerEvent) => {
      if (rectDirty) {
        hostRect = host.getBoundingClientRect()
        rectDirty = false
      }
      return [e.clientX - hostRect.left, e.clientY - hostRect.top] as const
    }
    const onMove = (e: PointerEvent) => {
      const [x, y] = toLocal(e)
      setPointer(world, x, y)
    }
    const onDown = (e: PointerEvent) => {
      const [x, y] = toLocal(e)
      pokePointer(world, x, y)
    }
    const onLeave = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') clearPointer(world)
    }
    const onScroll = () => {
      rectDirty = true
    }
    host.addEventListener('pointermove', onMove, { passive: true })
    host.addEventListener('pointerdown', onDown, { passive: true })
    host.addEventListener('pointerleave', onLeave, { passive: true })
    window.addEventListener('scroll', onScroll, { passive: true, capture: true })

    const ro = new ResizeObserver(resize)
    ro.observe(host)
    host.querySelectorAll('[data-silk-anchor]').forEach((el) => ro.observe(el))

    // ── loop: one rAF, paused when hidden or offscreen ──
    let raf = 0
    let last = 0
    let onscreen = true
    let acc = { frames: 0, ms: 0, worst: 0, t0: performance.now() }
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame)
      const dt = last ? (now - last) / 1000 : 0
      last = now
      const t0 = performance.now()
      advanceWorld(world, dt)
      draw()
      const cost = performance.now() - t0
      acc.frames++
      acc.ms += cost
      acc.worst = Math.max(acc.worst, cost)
      const span = now - acc.t0
      if (span > 500) {
        statsRef.current?.({
          fps: (acc.frames * 1000) / span,
          frameMs: acc.ms / acc.frames,
          worstMs: acc.worst,
          threads: world.silk.threads.length,
          webs: world.silk.webs.length,
          mode: world.mode,
        })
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
    const io = new IntersectionObserver(([entry]) => {
      onscreen = entry?.isIntersecting ?? true
      if (onscreen) rectDirty = true
      sync()
    })
    io.observe(host)
    document.addEventListener('visibilitychange', sync)
    sync()

    return () => {
      cancelAnimationFrame(raf)
      raf = 0
      io.disconnect()
      ro.disconnect()
      document.removeEventListener('visibilitychange', sync)
      host.removeEventListener('pointermove', onMove)
      host.removeEventListener('pointerdown', onDown)
      host.removeEventListener('pointerleave', onLeave)
      window.removeEventListener('scroll', onScroll, { capture: true })
      renderer.dispose()
      worldRef.current = null
    }
  }, [seed, intro, still])

  return <canvas ref={canvasRef} aria-hidden className={cn('pointer-events-none absolute inset-0 h-full w-full', className)} />
}
