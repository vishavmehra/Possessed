import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { Sigil, type SigilName } from './Sigil'

/**
 * EmptyState — nothing here yet, and exactly what to do next. A dashed "missing specimen" outline holds
 * the ritual's sigil; copy speaks in the world but the action is plain.
 *
 *   <EmptyState sigil="stitch" title="Two objects. One questionable experiment."
 *     description="Place two creatures on the table to begin." actions={<StickerLink to="/crypt">Open the Crypt</StickerLink>} />
 */
export interface EmptyStateProps {
  title: ReactNode
  description?: ReactNode
  sigil?: SigilName
  actions?: ReactNode
  /** mono label inside the outline */
  slotLabel?: string
  layout?: 'row' | 'stack'
  size?: 'md' | 'lg'
  className?: string
}

export function EmptyState({ title, description, sigil = 'specimen', actions, slotLabel = 'Slot empty', layout = 'row', size = 'md', className }: EmptyStateProps) {
  return (
    <section
      className={cn(
        'flex gap-6',
        layout === 'row' ? 'flex-col items-start sm:flex-row sm:items-center' : 'flex-col items-center text-center',
        className,
      )}
    >
      <div
        aria-hidden
        className={cn(
          'relative grid shrink-0 -rotate-2 place-items-center rounded-card border-2 border-dashed border-rune bg-void/50',
          size === 'lg' ? 'h-40 w-32' : 'h-32 w-26',
        )}
      >
        <Sigil name={sigil} size={size === 'lg' ? 44 : 36} strokeWidth={1.5} className="text-dust" />
        <span className="absolute bottom-2.5 font-mono text-micro uppercase tracking-label text-dust">{slotLabel}</span>
        <span className="absolute -top-1.5 -right-1.5 size-3 rounded-full border-2 border-rune bg-void" />
      </div>
      <div className={cn('flex max-w-[52ch] flex-col gap-2', layout === 'stack' && 'items-center')}>
        <h3 className={cn('text-bone', size === 'lg' ? 'font-display text-title' : 'font-sans text-heading')}>{title}</h3>
        {description && <p className="text-body text-ash">{description}</p>}
        {actions && <div className={cn('mt-3 flex flex-wrap gap-3', layout === 'stack' && 'justify-center')}>{actions}</div>}
      </div>
    </section>
  )
}
