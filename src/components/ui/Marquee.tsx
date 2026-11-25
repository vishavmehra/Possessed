import type { CSSProperties, ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { useReducedMotion } from '@/state/session'

/**
 * Marquee — a ticker band (max ONE per page). Content is duplicated once for a seamless loop; the copy is
 * aria-hidden. Pauses on hover/focus. Reduced motion → a static, wrapping row (nothing is hidden).
 *
 *   <Marquee label="The five rituals" duration={36}>{items}</Marquee>
 */
export function Marquee({
  children,
  label,
  duration = 40,
  direction = 'left',
  gap = '2.5rem',
  className,
}: {
  children: ReactNode
  /** accessible name of the band */
  label: string
  /** seconds per loop */
  duration?: number
  direction?: 'left' | 'right'
  gap?: string
  className?: string
}) {
  const reduced = useReducedMotion()
  if (reduced) {
    return (
      <div role="group" aria-label={label} className={cn('flex flex-wrap items-center', className)} style={{ gap }}>
        {children}
      </div>
    )
  }
  return (
    <div role="group" aria-label={label} className={cn('marquee', className)} data-direction={direction} style={{ '--marquee-duration': `${duration}s` } as CSSProperties}>
      <div className="marquee__track">
        <div className="flex shrink-0 items-center" style={{ gap, paddingRight: gap }}>
          {children}
        </div>
        <div className="flex shrink-0 items-center" style={{ gap, paddingRight: gap }} aria-hidden>
          {children}
        </div>
      </div>
    </div>
  )
}
