/**
 * Thumbnail hub: many living creature thumbnails, ONE WebGL context (the shared frame renderer), ONE rAF loop.
 * Each thumb is a plain 2D <canvas>; only visible thumbs in a visible tab are redrawn, throttled to `fps`.
 * Every thumb follows the global pointer, so a whole Crypt grid turns to look at the cursor.
 */
import type { Creature, Product } from '@shared/schemas'
import { createAnimator, type Animator } from '../rig/animator'
import { motionFor } from '../rig/motion'
import { clampDisk } from '../rig/math'
import { createCreatureFrameRenderer, type CreatureFrameRendererEx } from './frameRenderer'
import type { CreatureImageSource } from './source'

export interface ThumbOptions {
  canvas: HTMLCanvasElement
  product: Product
  creature: Creature
  image: CreatureImageSource
  sleeping?: boolean
  /** follow the pointer (default true) */
  gaze?: boolean
  reducedMotion?: boolean
  midnight?: boolean
  fps?: number
}

interface Entry {
  opts: ThumbOptions
  renderer: CreatureFrameRendererEx
  animator: Animator
  visible: boolean
  last: number
  t0: number
  poke: boolean
  drawnOnce: boolean
  /** shaders compiled (or gave up waiting): drawing will not stall the main thread on them */
  compiled: boolean
}

/** a thumb whose compile has not reported back by then draws anyway (compiling on first use, as before) */
const COMPILE_WAIT_MS = 4000

const entries = new Set<Entry>()
let raf = 0
let pointer: { x: number; y: number } | null = null
let pointerAt = 0
let io: IntersectionObserver | null = null
const byCanvas = new WeakMap<Element, Entry>()

const onPointer = (e: PointerEvent) => {
  pointer = { x: e.clientX, y: e.clientY }
  pointerAt = performance.now()
}

function ensureLoop(): void {
  if (raf || entries.size === 0) return
  const tick = (now: number) => {
    raf = 0
    if (entries.size === 0) return
    if (!document.hidden) {
      const fresh = pointer && now - pointerAt < 4000 ? pointer : null
      for (const e of entries) {
        if (!e.compiled) continue
        if (!e.visible && e.drawnOnce) continue
        const interval = 1000 / (e.opts.fps ?? 24)
        if (now - e.last < interval && e.drawnOnce) continue
        e.last = now
        draw(e, now, fresh)
      }
    }
    raf = requestAnimationFrame(tick)
  }
  raf = requestAnimationFrame(tick)
}

function draw(e: Entry, now: number, ptr: { x: number; y: number } | null): void {
  const c = e.opts.canvas
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  const cw = Math.max(1, Math.round(c.clientWidth * dpr))
  const ch = Math.max(1, Math.round(c.clientHeight * dpr))
  if (c.width !== cw || c.height !== ch) {
    c.width = cw
    c.height = ch
  }
  const ctx = c.getContext('2d')
  if (!ctx) return
  let look: { x: number; y: number } | null = null
  if (ptr && e.opts.gaze !== false) {
    const r = c.getBoundingClientRect()
    const R = Math.max(260, r.width * 1.6)
    look = clampDisk((ptr.x - (r.left + r.width / 2)) / R, (ptr.y - (r.top + r.height * 0.42)) / R, 1)
  }
  const pose = e.animator.update(now - e.t0, {
    pointer: look,
    awake: !e.opts.sleeping,
    cursed: !!e.opts.midnight || e.opts.creature.cursedVariant,
    poke: e.poke ? 1 : undefined,
    reducedMotion: e.opts.reducedMotion,
  })
  e.poke = false
  ctx.clearRect(0, 0, cw, ch)
  e.renderer.draw(ctx, { x: 0, y: 0, w: cw, h: ch }, pose)
  e.drawnOnce = true
}

export interface ThumbHandle {
  update(opts: Partial<Pick<ThumbOptions, 'sleeping' | 'reducedMotion' | 'midnight' | 'gaze' | 'fps'>>): void
  poke(): void
  unregister(): void
}

export function registerThumb(opts: ThumbOptions): ThumbHandle {
  const renderer = createCreatureFrameRenderer(opts.product, opts.creature, opts.image, { quality: 'low', padding: 0.05 })
  const animator = createAnimator({
    seed: opts.creature.id,
    motion: motionFor(opts.creature.personalityCardId, opts.creature.sliders),
    eyeStyle: opts.creature.appearance.eyeStyle,
    mouthStyle: opts.creature.appearance.mouthStyle,
    reducedMotion: opts.reducedMotion,
  })
  const entry: Entry = { opts: { ...opts }, renderer, animator, visible: true, last: 0, t0: performance.now(), poke: false, drawnOnce: false, compiled: false }
  // the first draw waits for the shaders instead of stalling the page on their compile (a whole grid at once)
  const compiled = () => {
    entry.compiled = true
  }
  try {
    renderer.compile().then(compiled, compiled)
  } catch {
    compiled()
  }
  window.setTimeout(compiled, COMPILE_WAIT_MS)
  entries.add(entry)
  byCanvas.set(opts.canvas, entry)
  if (entries.size === 1) window.addEventListener('pointermove', onPointer, { passive: true })
  if (typeof IntersectionObserver !== 'undefined') {
    io ??= new IntersectionObserver((list) => {
      for (const it of list) {
        const en = byCanvas.get(it.target)
        if (en) en.visible = it.isIntersecting
      }
    })
    io.observe(opts.canvas)
  }
  ensureLoop()
  return {
    update(o) {
      Object.assign(entry.opts, o)
    },
    poke() {
      entry.poke = true
    },
    unregister() {
      if (!entries.has(entry)) return
      entries.delete(entry)
      io?.unobserve(opts.canvas)
      renderer.dispose()
      if (entries.size === 0) {
        window.removeEventListener('pointermove', onPointer)
        if (raf) cancelAnimationFrame(raf)
        raf = 0
      }
    },
  }
}
