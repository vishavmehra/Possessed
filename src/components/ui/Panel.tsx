import type { CSSProperties, HTMLAttributes, ReactNode } from 'react'
import { cn } from '@/lib/utils'

/**
 * Panel — the laboratory's surfaces. Pick by material, not by mood:
 *  plain    dark painted metal: workspaces, side panels (DEFAULT; no outline — panels are not stickers)
 *  sticker  a featured object: bone die-cut edge + hard slab (accent = slab colour)
 *  specimen aged paper label: identity facts, notes, captions on the stage
 *  inset    a recessed well: camera viewports, stages, drop zones
 *  glass    specimen glass over imagery — sparingly, never stacked
 * `tape` sticks a strip of tape on it; `annotation` clips a small paper label to the top edge.
 */
export type PanelVariant = 'plain' | 'sticker' | 'specimen' | 'inset' | 'glass'

export interface PanelProps extends HTMLAttributes<HTMLElement> {
  as?: 'div' | 'section' | 'article' | 'aside' | 'figure'
  variant?: PanelVariant
  padding?: 'none' | 'sm' | 'md' | 'lg'
  accent?: 'rune' | 'ecto' | 'violet' | 'candy' | 'blood'
  tape?: 'top' | 'tl' | 'tr'
  annotation?: ReactNode
}

const PAD = { none: '', sm: 'p-3', md: 'p-5 md:p-6', lg: 'p-6 md:p-8' } as const

const VARIANT: Record<PanelVariant, string> = {
  plain: 'rounded-panel border border-slab bg-crypt shadow-[inset_0_1px_0_0_rgb(255_255_255/0.04)]',
  sticker: 'rounded-card border-[3px] border-bone bg-crypt shadow-[6px_6px_0_0_var(--panel-slab)]',
  specimen: 'paper rounded-stamp border-2 border-ink text-void shadow-hard',
  inset: 'rounded-panel border border-slab bg-void/70 shadow-[inset_0_2px_14px_rgb(0_0_0/0.55)]',
  glass:
    'rounded-panel border border-bone/12 bg-crypt/55 shadow-[inset_0_1px_0_0_rgb(255_255_255/0.08)] backdrop-blur-md supports-[not(backdrop-filter:blur(1px))]:bg-crypt/95',
}

export function Panel({ as: Tag = 'div', variant = 'plain', padding = 'md', accent = 'rune', tape, annotation, className, style, children, ...rest }: PanelProps) {
  return (
    <Tag
      {...rest}
      className={cn('relative', VARIANT[variant], PAD[padding], className)}
      style={{ '--panel-slab': `var(--color-${accent})`, ...style } as CSSProperties}
    >
      {tape && <span className="tape" data-pos={tape} aria-hidden />}
      {annotation && <PanelAnnotation>{annotation}</PanelAnnotation>}
      {children}
    </Tag>
  )
}

/** The small specimen label clipped to a panel's top edge. Usable on its own (position it yourself). */
export function PanelAnnotation({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        'paper absolute -top-3 left-5 z-[2] inline-flex -rotate-2 items-center gap-1.5 rounded-[3px] border-2 border-ink px-2 py-[3px]',
        'font-mono text-micro font-bold uppercase leading-none tracking-label text-void shadow-hard-sm',
        className,
      )}
    >
      {children}
    </span>
  )
}
