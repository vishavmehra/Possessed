import { useEffect, useRef } from 'react'
import { useReducedMotion } from '@/state/session'
import { useFinePointer } from '@/components/ui/hooks'

const COUNT = 9

/**
 * GhostCursor — an ectoplasm trail that follows the mouse (CLAUDE.md §4.10). The real cursor is NEVER
 * hidden. Off for touch/coarse pointers and reduced motion. The rAF loop only runs while the trail moves
 * and stops itself when settled; tab-hidden stops it too. Colour follows --color-ecto (Midnight aware).
 */
export function GhostCursor() {
  const reduced = useReducedMotion()
  const fine = useFinePointer()
  const enabled = fine && !reduced
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!enabled || !root.current) return
    const dots = Array.from(root.current.children) as HTMLElement[]
    const pts = dots.map(() => ({ x: -100, y: -100 }))
    const target = { x: -100, y: -100 }
    let raf = 0
    let lastMove = 0
    let seeded = false

    const tick = (now: number) => {
      let moving = false
      for (let i = 0; i < pts.length; i++) {
        const lead = i === 0 ? target : pts[i - 1]
        const p = pts[i]
        const k = i === 0 ? 0.42 : 0.36
        p.x += (lead.x - p.x) * k
        p.y += (lead.y - p.y) * k
        if (Math.abs(lead.x - p.x) + Math.abs(lead.y - p.y) > 0.3) moving = true
        dots[i].style.transform = `translate3d(${p.x}px, ${p.y}px, 0)`
      }
      const idle = now - lastMove > 650
      root.current?.setAttribute('data-idle', idle ? 'true' : 'false')
      raf = moving || !idle ? requestAnimationFrame(tick) : 0
    }

    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return
      target.x = e.clientX
      target.y = e.clientY
      if (!seeded) {
        for (const p of pts) Object.assign(p, target)
        seeded = true
      }
      lastMove = performance.now()
      if (!raf) raf = requestAnimationFrame(tick)
    }
    const onLeave = () => root.current?.setAttribute('data-idle', 'true')
    const onVisibility = () => {
      if (document.hidden && raf) {
        cancelAnimationFrame(raf)
        raf = 0
      }
    }

    window.addEventListener('pointermove', onMove, { passive: true })
    document.documentElement.addEventListener('pointerleave', onLeave)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('pointermove', onMove)
      document.documentElement.removeEventListener('pointerleave', onLeave)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [enabled])

  if (!enabled) return null

  return (
    <div
      ref={root}
      aria-hidden
      data-idle="true"
      className="pointer-events-none fixed inset-0 z-(--z-cursor) opacity-100 transition-opacity duration-500 data-[idle=true]:opacity-0"
    >
      {Array.from({ length: COUNT }, (_, i) => {
        const size = 12 - i * 1.05
        return (
          <span
            key={i}
            className="absolute top-0 left-0 rounded-full mix-blend-screen will-change-transform"
            style={{
              width: size,
              height: size,
              margin: -size / 2,
              opacity: 0.55 - i * 0.055,
              background: `radial-gradient(circle, var(--color-ecto) 0%, color-mix(in oklab, var(--color-ecto) 55%, transparent) 45%, transparent 72%)`,
            }}
          />
        )
      })}
    </div>
  )
}
