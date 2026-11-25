import clsx from 'clsx'
import { useEffect, useRef, useState } from 'react'
import { possessionEvents } from '@/state/possession'
import { useReducedMotion } from '@/state/session'

/** Longest the ghost cursor may chase the meter (docs: <= 1.2 s). */
export const ATTRACT_MAX_MS = 1200
const SHAKE_MS = 700
const SEIZED_FLASH_MS = 1200

export const INTERRUPT_LINE = 'Hold on. I have notes.'
export const ESCAPE_LINE = 'I am leaving. Tell the others I said nothing.'
const SEIZED_LINE = 'Possession complete.'

// Fixed, hand-picked offsets: a shake that decays to rest (deterministic, no Math.random).
const SHAKE = [
  [0, 0],
  [-7, 3],
  [6, -4],
  [-5, -2],
  [4, 3],
  [-3, 1],
  [1, -1],
  [0, 0],
] as const

interface Props {
  /** id of the element to shake. It must NOT contain `position: fixed` UI (a transform re-parents fixed children). */
  shakeTargetId?: string
  /** Optional toast hook for the shell: called with the creature's line at 50 and 80. */
  onToast?: (copy: string) => void
}

type Point = { x: number; y: number }

/**
 * Mount ONCE in the app shell. Turns meter thresholds into effects:
 *  50 -> emits `interrupt` (+ toast copy)    80 -> emits `escape` (+ toast copy)
 *  100 -> screen shake (WAAPI, off under reduced motion) + a ghost cursor that drifts to the meter for <= 1.2 s.
 * The real pointer is never moved or captured; any click/key/tab-switch cancels the ghost immediately.
 * Reduced motion / touch: no shake, no cursor pull — a static blood-red frame flash is the cue instead.
 */
export function PossessionEffects({ shakeTargetId = 'possession-shake', onToast }: Props) {
  const reduced = useReducedMotion()
  const reducedRef = useRef(reduced)
  const toastRef = useRef(onToast)
  const mouse = useRef<Point | null>(null)
  const shakeAnim = useRef<Animation | null>(null)
  const seizedTimer = useRef<number | undefined>(undefined)
  const ghostEl = useRef<HTMLDivElement>(null)
  const [ghost, setGhost] = useState<{ from: Point; to: Point } | null>(null)
  const [seized, setSeized] = useState(false)
  const [announce, setAnnounce] = useState('')

  useEffect(() => {
    reducedRef.current = reduced
    toastRef.current = onToast
  }, [reduced, onToast])

  // Last known *mouse* position (touch/pen clears it, so the pull stays off on touch devices).
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      mouse.current = e.pointerType === 'mouse' ? { x: e.clientX, y: e.clientY } : null
    }
    window.addEventListener('pointermove', onMove, { passive: true })
    return () => window.removeEventListener('pointermove', onMove)
  }, [])

  useEffect(() => {
    const say = (line: string) => {
      setAnnounce(line)
      toastRef.current?.(line)
    }
    const attract = () => {
      const from = mouse.current
      const meter = document.querySelector('[data-possession-meter]')
      const finePointer = window.matchMedia?.('(hover: hover) and (pointer: fine)').matches === true
      if (!from || !meter || !finePointer) return
      const r = meter.getBoundingClientRect()
      if (r.width === 0 || r.height === 0) return
      setGhost({ from, to: { x: r.left + r.width / 2, y: r.top + r.height / 2 } })
    }
    const seize = () => {
      setAnnounce(SEIZED_LINE)
      setSeized(true)
      window.clearTimeout(seizedTimer.current)
      seizedTimer.current = window.setTimeout(() => setSeized(false), SEIZED_FLASH_MS)
      if (reducedRef.current) return
      const target = document.getElementById(shakeTargetId) ?? document.querySelector('main')
      shakeAnim.current?.cancel()
      shakeAnim.current =
        target?.animate(
          SHAKE.map(([x, y]) => ({ transform: `translate(${x}px, ${y}px)` })),
          { duration: SHAKE_MS, easing: 'linear' },
        ) ?? null
      attract()
    }

    const off = possessionEvents.on('threshold', (t) => {
      if (t === 50) {
        possessionEvents.emit('interrupt', { line: INTERRUPT_LINE })
        say(INTERRUPT_LINE)
      } else if (t === 80) {
        possessionEvents.emit('escape', { line: ESCAPE_LINE })
        say(ESCAPE_LINE)
      } else seize()
    })
    return () => {
      off()
      window.clearTimeout(seizedTimer.current)
      shakeAnim.current?.cancel()
    }
  }, [shakeTargetId])

  // Ghost cursor flight. Cancelled by any user input, tab hide, or unmount.
  useEffect(() => {
    const el = ghostEl.current
    if (!ghost || !el) return
    const at = (p: Point) => `translate(${p.x}px, ${p.y}px) translate(-50%, -50%)`
    const anim = el.animate(
      [
        { transform: at(ghost.from), opacity: 0 },
        { transform: at(ghost.from), opacity: 1, offset: 0.12 },
        { transform: at(ghost.to), opacity: 1, offset: 0.85 },
        { transform: at(ghost.to), opacity: 0 },
      ],
      { duration: ATTRACT_MAX_MS, easing: 'ease-in', fill: 'forwards' },
    )
    const stop = () => {
      anim.cancel()
      setGhost(null)
    }
    anim.onfinish = stop
    window.addEventListener('pointerdown', stop)
    window.addEventListener('keydown', stop)
    document.addEventListener('visibilitychange', stop)
    return () => {
      window.removeEventListener('pointerdown', stop)
      window.removeEventListener('keydown', stop)
      document.removeEventListener('visibilitychange', stop)
      anim.cancel()
    }
  }, [ghost])

  return (
    <>
      <div
        aria-hidden
        className={clsx(
          'pointer-events-none fixed inset-0 z-[90] shadow-[inset_0_0_0_6px_var(--color-blood)]',
          'transition-opacity duration-300 motion-reduce:transition-none',
          seized ? 'opacity-100' : 'opacity-0',
        )}
      />
      {ghost && (
        <div ref={ghostEl} aria-hidden className="pointer-events-none fixed left-0 top-0 z-[91] opacity-0">
          <svg viewBox="0 0 24 28" className="h-7 w-6">
            <path
              d="M12 1C6 1 2 5.5 2 11v14l3.5-3 3 3L12 22l3.5 3 3-3 3.5 3V11C22 5.5 18 1 12 1Z"
              fill="var(--color-bone)"
              stroke="var(--color-void)"
              strokeWidth="1.5"
              strokeLinejoin="round"
            />
            <circle cx="9" cy="11" r="1.6" fill="var(--color-void)" />
            <circle cx="15" cy="11" r="1.6" fill="var(--color-void)" />
          </svg>
        </div>
      )}
      <p role="status" className="sr-only">
        {announce}
      </p>
    </>
  )
}
