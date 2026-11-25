import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { KineticTitle } from './KineticTitle'

/**
 * SectionHeading — title (Unbounded) + optional description + actions. No kicker/eyebrow above the
 * title: if a section needs a lab mark, pass `annotation` and it is stuck BESIDE the title as a paper
 * label (one per view at most).
 *
 *   <SectionHeading level={1} title="Choose its spirit" description="Twelve personalities…" />
 *   <SectionHeading level={2} title="Specimen" annotation="No. 014" actions={<StickerButton …/>} />
 */
export interface SectionHeadingProps {
  title: ReactNode
  level?: 1 | 2 | 3
  /** Visual size, independent from semantics. Defaults: h1 → display, h2 → title, h3 → heading. */
  size?: 'hero' | 'display' | 'title' | 'heading'
  description?: ReactNode
  annotation?: ReactNode
  actions?: ReactNode
  align?: 'start' | 'center'
  /** Letter-rise reveal (string titles only). */
  kinetic?: boolean
  id?: string
  className?: string
}

const DEFAULT_SIZE = { 1: 'display', 2: 'title', 3: 'heading' } as const
const SIZE_CLASS = {
  hero: 'font-display text-hero',
  display: 'font-display text-display',
  title: 'font-display text-title',
  heading: 'font-sans text-heading',
} as const

export function SectionHeading({ title, level = 2, size, description, annotation, actions, align = 'start', kinetic, id, className }: SectionHeadingProps) {
  const Tag = `h${level}` as const
  const s = size ?? DEFAULT_SIZE[level]
  const titleNode =
    kinetic && typeof title === 'string' && s !== 'heading' ? (
      <KineticTitle as={Tag} text={title} size={s} id={id} />
    ) : (
      <Tag id={id} className={cn(SIZE_CLASS[s], 'text-bone')}>
        {title}
      </Tag>
    )

  return (
    <header className={cn('flex flex-col gap-3', align === 'center' && 'items-center text-center', className)}>
      <div className={cn('flex flex-wrap items-end gap-x-4 gap-y-2', align === 'center' && 'justify-center')}>
        {titleNode}
        {annotation && (
          <span className="paper mb-[0.35em] inline-flex -rotate-3 items-center rounded-[3px] border-2 border-ink px-2 py-[3px] font-mono text-micro font-bold uppercase leading-none tracking-label text-void shadow-hard-sm">
            {annotation}
          </span>
        )}
      </div>
      {description && <div className={cn('max-w-[62ch] text-lead text-ash', align === 'center' && 'mx-auto')}>{description}</div>}
      {actions && <div className={cn('mt-2 flex flex-wrap items-center gap-3', align === 'center' && 'justify-center')}>{actions}</div>}
    </header>
  )
}
