import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type HTMLAttributes,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type Ref,
} from 'react'
import { cn } from '@/lib/utils'
import { StickerButton } from '@/components/ui/StickerButton'
import { useReducedMotion } from '@/state/session'
import {
  diffLit,
  litItems,
  moveLight,
  rectCenter,
  smoothToward,
  toLocalRect,
  type HitItem,
  type LightDirection,
} from '@/engine/interactions/ghostLight'

/**
 * Ghost Light - a flashlight over a dark crypt. CLAUDE.md §4.10, docs/06 §10.7.
 *
 *   <GhostLight label="The Crypt" onIlluminate={(id) => wake(id)}>
 *     <GhostLightItem id="mug" label="Grandpa Mug" className="...">
 *       {({ lit, awake }) => <Creature asleep={!awake} />}
 *     </GhostLightItem>
 *   </GhostLight>
 *
 * - The darkness is a pointer-events:none overlay with a CSS radial mask (~140 px) that follows the pointer
 *   (mouse hover, finger drag / press-and-hold, or arrow keys). Content underneath stays in the DOM, in the
 *   tab order and in the accessibility tree: the light is a reveal effect, NEVER the only way to find things.
 * - Items touched by the light fire `onIlluminate(id, 'light')` (once per id by default). Enter wakes the
 *   item under the keyboard light; every item also has a real "Wake" button (visible when reduced motion
 *   is on, revealed on keyboard focus otherwise).
 * - Reduced motion (or `staticReveal`): no darkness, no animation, everything visible, a visible Wake button.
 */

export type IlluminateSource = 'light' | 'keyboard' | 'button'

export interface GhostLightHandle {
  /** Forget which items were woken so they can be discovered again. */
  reset(): void
}

export interface GhostLightProps {
  /** Light radius in px. Spec value: 140. */
  radius?: number
  /** Opacity of the darkness, 0..1. */
  darkness?: number
  /** Fraction of the radius that counts as lit (default 0.7 = the bright core). The soft rim is too dark to "discover" anything. */
  reach?: number
  /** Fire `onIlluminate` only the first time the LIGHT reaches an item (default true). Keyboard / button always fire. */
  once?: boolean
  /** Force the static variant regardless of the OS / in-app motion setting. */
  staticReveal?: boolean
  /** Accessible name of the whole area. */
  label?: string
  instructions?: string
  onIlluminate?: (id: string, source: IlluminateSource) => void
  /** An item stopped being lit (the light moved away). */
  onDarken?: (id: string) => void
  className?: string
  children: ReactNode
  ref?: Ref<GhostLightHandle>
}

interface GhostCtx {
  register(id: string, label: string, el: HTMLElement): () => void
  lit: ReadonlySet<string>
  awake: ReadonlySet<string>
  isStatic: boolean
  wake(id: string): void
  focusItem(id: string): void
}
const Ctx = createContext<GhostCtx | null>(null)

const EMPTY: ReadonlySet<string> = new Set()
const POS_TAU = 70 // ms: the torch lags the pointer a little, like a hand
const ON_TAU = 130
const TOUCH_OFFSET = -56 // lift the light above the fingertip so the finger does not hide it
const TOUCH_LINGER_MS = 450
const ARROWS: Record<string, LightDirection> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' }
const easeOut = (t: number) => 1 - (1 - t) * (1 - t)

const MASK =
  'radial-gradient(circle var(--gl-r, 0.5px) at var(--gl-x, -999px) var(--gl-y, -999px), transparent 0, transparent calc(var(--gl-r, 0.5px) * 0.5), #000 var(--gl-r, 0.5px))'
const GLOW =
  'radial-gradient(circle var(--gl-r, 0.5px) at var(--gl-x, -999px) var(--gl-y, -999px), color-mix(in oklab, var(--color-violet) 18%, transparent), transparent 85%)'

function focusVisible(el: Element): boolean {
  try {
    return el.matches(':focus-visible')
  } catch {
    return true
  }
}

export function GhostLight({
  radius = 140,
  darkness = 0.94,
  reach = 0.7,
  once = true,
  staticReveal = false,
  label = 'Dark crypt',
  instructions = 'A torch lights part of the crypt. Move the pointer or drag a finger to shine it. With the keyboard, use the arrow keys to move the light and Enter to wake the creature under it, or Tab to a creature and press its Wake button.',
  onIlluminate,
  onDarken,
  className,
  children,
  ref,
}: GhostLightProps) {
  const reduced = useReducedMotion()
  const isStatic = staticReveal || reduced
  const descId = useId()
  const rootRef = useRef<HTMLDivElement>(null)
  const items = useRef(new Map<string, HTMLElement>())
  const labels = useRef(new Map<string, string>())
  const fired = useRef(new Set<string>())
  const [lit, setLit] = useState<ReadonlySet<string>>(EMPTY)
  const [awake, setAwake] = useState<ReadonlySet<string>>(EMPTY)
  const [announce, setAnnounce] = useState('')

  const props = useRef({ radius, reach, once, onIlluminate, onDarken })
  useEffect(() => {
    props.current = { radius, reach, once, onIlluminate, onDarken }
  })

  // light state lives in a ref: pointer moves write CSS variables directly, React never re-renders per move.
  const L = useRef({ tx: 0, ty: 0, cx: 0, cy: 0, on: 0, targetOn: 0, last: 0, raf: 0, running: false, lit: EMPTY as ReadonlySet<string> })
  const input = useRef({ hover: false, touch: false, kb: false, linger: 0 })
  const kickRef = useRef<() => void>(() => {})
  const measureRef = useRef<() => HitItem[]>(() => [])

  const fire = useCallback((id: string, source: IlluminateSource) => {
    if (source === 'light' && props.current.once && fired.current.has(id)) return
    fired.current.add(id)
    setAwake((prev) => (prev.has(id) ? prev : new Set(prev).add(id)))
    setAnnounce(`${labels.current.get(id) ?? id} wakes up.`)
    props.current.onIlluminate?.(id, source)
  }, [])

  useImperativeHandle(ref, () => ({
    reset() {
      fired.current.clear()
      setAwake(EMPTY)
      setAnnounce('')
    },
  }))

  // The animation loop only runs while something is moving.
  useEffect(() => {
    const root = rootRef.current
    if (!root || isStatic) return
    const s = L.current

    const measure = (): HitItem[] => {
      const origin = root.getBoundingClientRect()
      const out: HitItem[] = []
      for (const [id, el] of items.current) out.push({ id, rect: toLocalRect(el.getBoundingClientRect(), origin) })
      return out
    }
    measureRef.current = measure

    const frame = (now: number) => {
      const dt = Math.min(64, s.last ? now - s.last : 16)
      s.last = now
      s.cx = smoothToward(s.cx, s.tx, dt, POS_TAU)
      s.cy = smoothToward(s.cy, s.ty, dt, POS_TAU)
      s.on = smoothToward(s.on, s.targetOn, dt, ON_TAU)
      if (Math.abs(s.on - s.targetOn) < 0.004) s.on = s.targetOn
      const r = props.current.radius * easeOut(s.on)

      // reads first (rects), writes after
      const hitR = r < 4 ? 0 : r * props.current.reach
      const next = new Set(litItems(hitR > 0 ? measure() : [], { x: s.cx, y: s.cy }, hitR).map((l) => l.id))
      root.style.setProperty('--gl-x', `${s.cx.toFixed(1)}px`)
      root.style.setProperty('--gl-y', `${s.cy.toFixed(1)}px`)
      root.style.setProperty('--gl-r', `${Math.max(0.5, r).toFixed(1)}px`)

      const d = diffLit(s.lit, next)
      if (d.changed) {
        s.lit = next
        setLit(next)
        for (const id of d.entered) fire(id, 'light')
        for (const id of d.left) props.current.onDarken?.(id)
      }

      const settled = Math.hypot(s.cx - s.tx, s.cy - s.ty) < 0.4 && s.on === s.targetOn
      if (settled) {
        s.running = false
        s.last = 0
      } else s.raf = requestAnimationFrame(frame)
    }

    const kick = () => {
      if (s.running) return
      s.running = true
      s.raf = requestAnimationFrame(frame)
    }
    kickRef.current = kick

    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(kick) : null
    ro?.observe(root)
    return () => {
      cancelAnimationFrame(s.raf)
      s.running = false
      s.last = 0
      ro?.disconnect()
      kickRef.current = () => {}
    }
  }, [isStatic, fire])

  const updateOn = () => {
    const i = input.current
    L.current.targetOn = i.hover || i.touch || i.kb ? 1 : 0
    kickRef.current()
  }
  const aim = (clientX: number, clientY: number, touch: boolean) => {
    const root = rootRef.current
    if (!root) return
    const rect = root.getBoundingClientRect()
    const s = L.current
    s.tx = clientX - rect.left
    s.ty = clientY - rect.top + (touch ? TOUCH_OFFSET : 0)
    if (s.on === 0 && !s.running) {
      s.cx = s.tx // appear under the pointer instead of sweeping in from the corner
      s.cy = s.ty
    }
  }

  const onPointerEnter = (e: ReactPointerEvent) => {
    if (e.pointerType === 'touch') return
    input.current.hover = true
    aim(e.clientX, e.clientY, false)
    updateOn()
  }
  const onPointerMove = (e: ReactPointerEvent) => {
    if (e.pointerType === 'touch') {
      if (!input.current.touch) return
      aim(e.clientX, e.clientY, true)
    } else {
      input.current.hover = true
      aim(e.clientX, e.clientY, false)
    }
    updateOn()
  }
  const onPointerLeave = (e: ReactPointerEvent) => {
    if (e.pointerType === 'touch') return
    input.current.hover = false
    updateOn()
  }
  const onPointerDown = (e: ReactPointerEvent) => {
    if (e.pointerType !== 'touch') return
    window.clearTimeout(input.current.linger)
    input.current.touch = true
    aim(e.clientX, e.clientY, true)
    updateOn()
  }
  const endTouch = (e: ReactPointerEvent) => {
    if (e.pointerType !== 'touch') return
    window.clearTimeout(input.current.linger)
    input.current.linger = window.setTimeout(() => {
      input.current.touch = false
      updateOn()
    }, TOUCH_LINGER_MS)
  }

  const startKeyboard = () => {
    const root = rootRef.current
    if (!root) return
    const s = L.current
    if (!input.current.kb && s.on === 0) {
      const r = root.getBoundingClientRect()
      s.tx = s.cx = r.width / 2
      s.ty = s.cy = r.height / 2
    }
    input.current.kb = true
    updateOn()
  }
  const onFocus = (e: React.FocusEvent<HTMLDivElement>) => {
    if (e.target === e.currentTarget && focusVisible(e.currentTarget)) startKeyboard()
  }
  const onBlur = (e: React.FocusEvent<HTMLDivElement>) => {
    if (e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)) return
    input.current.kb = false
    updateOn()
  }
  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget || e.altKey || e.ctrlKey || e.metaKey) return
    const dir = ARROWS[e.key]
    if (dir) {
      e.preventDefault()
      startKeyboard()
      const r = e.currentTarget.getBoundingClientRect()
      const p = moveLight({ x: L.current.tx, y: L.current.ty }, dir, e.shiftKey ? 120 : 40, { width: r.width, height: r.height })
      L.current.tx = p.x
      L.current.ty = p.y
      kickRef.current()
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      const hit = litItems(measureRef.current(), { x: L.current.tx, y: L.current.ty }, props.current.radius * props.current.reach)[0]
      if (hit) fire(hit.id, 'keyboard')
      else setAnnounce('Nothing here. Move the light with the arrow keys.')
    }
  }

  const register = useCallback((id: string, itemLabel: string, el: HTMLElement) => {
    items.current.set(id, el)
    labels.current.set(id, itemLabel)
    kickRef.current()
    return () => {
      if (items.current.get(id) === el) items.current.delete(id)
      labels.current.delete(id)
    }
  }, [])

  const focusItem = useCallback((id: string) => {
    const root = rootRef.current
    const el = items.current.get(id)
    if (!root || !el || isStatic) return
    const c = rectCenter(toLocalRect(el.getBoundingClientRect(), root.getBoundingClientRect()))
    const s = L.current
    s.tx = c.x
    s.ty = c.y
    if (s.on === 0 && !s.running) {
      s.cx = c.x
      s.cy = c.y
    }
    input.current.kb = true
    updateOn()
  }, [isStatic])

  const ctx = useMemo<GhostCtx>(
    () => ({ register, lit, awake, isStatic, wake: (id) => fire(id, 'button'), focusItem }),
    [register, lit, awake, isStatic, fire, focusItem],
  )

  const dark: CSSProperties = {
    background: `color-mix(in oklab, var(--color-void) ${Math.round(darkness * 100)}%, transparent)`,
    maskImage: MASK,
    WebkitMaskImage: MASK,
  }

  return (
    <div
      ref={rootRef}
      role="group"
      aria-label={label}
      aria-describedby={descId}
      tabIndex={isStatic ? undefined : 0}
      data-ghost-light={isStatic ? 'static' : 'dark'}
      className={cn(
        'relative isolate overflow-hidden outline-none focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ecto',
        !isStatic && 'touch-none',
        className,
      )}
      onPointerEnter={onPointerEnter}
      onPointerMove={onPointerMove}
      onPointerLeave={onPointerLeave}
      onPointerDown={onPointerDown}
      onPointerUp={endTouch}
      onPointerCancel={endTouch}
      onFocus={onFocus}
      onBlur={onBlur}
      onKeyDown={onKeyDown}
    >
      <Ctx.Provider value={ctx}>{children}</Ctx.Provider>
      {!isStatic && (
        <>
          <div aria-hidden className="pointer-events-none absolute inset-0 z-(--z-fx) mix-blend-screen" style={{ background: GLOW }} />
          <div aria-hidden className="pointer-events-none absolute inset-0 z-(--z-fx)" style={dark} />
        </>
      )}
      <p id={descId} className="sr-only">
        {instructions}
      </p>
      <p role="status" aria-live="polite" className="sr-only">
        {announce}
      </p>
    </div>
  )
}

export interface GhostLightItemProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
  /** Unique id passed to `onIlluminate`. */
  id: string
  /** Accessible name ("Grandpa Mug"); also used in the Wake button and the live announcement. */
  label: string
  children: ReactNode | ((state: { lit: boolean; awake: boolean }) => ReactNode)
}

/** A sleeping thing inside a <GhostLight>. Gets `data-lit` / `data-awake` and a real Wake button. */
export function GhostLightItem({ id, label, children, className, ...rest }: GhostLightItemProps) {
  const ctx = useContext(Ctx)
  if (!ctx) throw new Error('GhostLightItem must be rendered inside <GhostLight>')
  const { register, lit, awake, isStatic, wake, focusItem } = ctx
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => (ref.current ? register(id, label, ref.current) : undefined), [register, id, label])
  const isLit = lit.has(id)
  const isAwake = awake.has(id)
  return (
    <div
      {...rest}
      ref={ref}
      role="group"
      aria-label={label}
      data-ghost-item={id}
      data-lit={isLit || undefined}
      data-awake={isAwake || undefined}
      className={cn('relative', className)}
      onFocus={(e) => {
        rest.onFocus?.(e)
        if (focusVisible(e.target)) focusItem(id)
      }}
    >
      {typeof children === 'function' ? children({ lit: isLit, awake: isAwake }) : children}
      <div
        className={cn(
          'absolute inset-x-0 bottom-2 z-(--z-panel) flex justify-center',
          !isStatic && 'pointer-events-none opacity-0 focus-within:pointer-events-auto focus-within:opacity-100',
        )}
      >
        <StickerButton
          size="sm"
          variant={isAwake ? 'ghost' : 'secondary'}
          magnetic={false}
          aria-pressed={isAwake}
          aria-label={isAwake ? `${label} is awake` : `Wake ${label}`}
          onClick={() => wake(id)}
        >
          {isAwake ? 'Awake' : 'Wake'}
        </StickerButton>
      </div>
    </div>
  )
}
