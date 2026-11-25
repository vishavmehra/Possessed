import type { ComponentProps, CSSProperties } from 'react'
import { cn } from '@/lib/utils'

/**
 * Stamp — a rotated rubber-stamp label in worn ink. For states that deserve a mark: CURSED, FUSED,
 * POSSESSED, DEMO, FICTIONAL PROPOSAL, EXPORTED. Max one or two per view (it is punctuation, not decor).
 *
 *   <Stamp tone="blood">Cursed</Stamp>    <Stamp tone="ecto" animate>Possessed</Stamp>
 */
export type StampTone = 'blood' | 'ecto' | 'violet' | 'candy' | 'bone'

export interface StampProps extends ComponentProps<'span'> {
  tone?: StampTone
  size?: 'sm' | 'md' | 'lg'
  /** degrees; default -4 */
  rotate?: number
  /** "thunk" in when mounted (skipped under reduced motion) */
  animate?: boolean
}

const TONE: Record<StampTone, string> = {
  blood: 'var(--color-blood)',
  ecto: 'var(--color-ecto)',
  violet: 'color-mix(in oklab, var(--color-violet) 70%, var(--color-bone))',
  candy: 'var(--color-candy)',
  bone: 'var(--color-bone)',
}

export function Stamp({ tone = 'blood', size = 'sm', rotate = -4, animate, className, style, children, ...rest }: StampProps) {
  return (
    <span
      {...rest}
      className={cn('stamp', className)}
      data-size={size}
      data-animate={animate ? '' : undefined}
      style={{ '--stamp-color': TONE[tone], '--stamp-rot': `${rotate}deg`, ...style } as CSSProperties}
    >
      {children}
    </span>
  )
}

/**
 * DemoTag — the mandatory label for demo data (AGENT_BRIEF honesty rule: isDemo → labelled "demo" in UI).
 * Text-based, never colour-only.
 */
export function DemoTag({ className, label = 'Demo', title = 'Demo data: illustrative, not from real users' }: { className?: string; label?: string; title?: string }) {
  return (
    <Stamp tone="candy" size="sm" rotate={-3} className={className} title={title}>
      {label}
      <span className="sr-only"> ({title})</span>
    </Stamp>
  )
}
