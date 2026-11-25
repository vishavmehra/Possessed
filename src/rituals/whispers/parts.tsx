import { useEffect, useId, useState, type ComponentProps, type ReactNode } from 'react'
import { motion } from 'motion/react'
import type { Language, Product } from '@shared/schemas'
import { Chip, Sigil } from '@/components/ui'
import { useImageUrl } from '@/services/images'
import { useReducedMotion } from '@/state/session'
import { duration, ease, stagger } from '@/styles/motion'
import { cn } from '@/lib/utils'
import { LANG_LONG, LANG_SHORT, fmtDay, langAttr } from './view'

/** Product cutout in a recessed square. Decorative (the name always sits beside it). */
export function ProductThumb({ product, size = 32, className }: { product: Product | undefined; size?: number; className?: string }) {
  const src = useImageUrl(product?.cutout)
  return (
    <span aria-hidden className={cn('grid shrink-0 place-items-center overflow-hidden rounded-stamp bg-tomb', className)} style={{ width: size, height: size }}>
      {src ? <img src={src} alt="" loading="lazy" decoding="async" className="size-full object-contain p-0.5" /> : <Sigil name="specimen" size={Math.round(size * 0.55)} strokeWidth={1.5} className="text-dust" />}
    </span>
  )
}

/** A real shopper question: untrusted text, rendered as a text node, language-tagged for screen readers. */
export function QuestionText({ question, language, className }: { question: string; language: Language | string | undefined; className?: string }) {
  return (
    <p lang={language === undefined ? undefined : langAttr(language)} className={cn('font-mono text-small leading-snug text-bone [overflow-wrap:anywhere]', className)}>
      {question}
    </p>
  )
}

export function LangChip({ language }: { language: Language }) {
  return (
    <Chip size="sm" variant="outline" title={LANG_LONG[language]}>
      <span aria-hidden>{LANG_SHORT[language]}</span>
      <span className="sr-only">{LANG_LONG[language]}</span>
    </Chip>
  )
}

/** Quoted example questions with a left rule. Every string comes from the engine's evidence, never from this file. */
export function QuoteList({ items, language, className }: { items: readonly string[]; language?: Language | string; className?: string }) {
  if (items.length === 0) return null
  return (
    <ul className={cn('flex list-none flex-col gap-1.5', className)}>
      {items.map((q) => (
        <li key={q} className="border-l-2 border-rune pl-3">
          {/* evidence examples arrive without a language: inherit rather than mislabel Hindi as English */}
          <QuestionText question={q} language={language} />
        </li>
      ))}
    </ul>
  )
}

export function DateText({ iso, className }: { iso: string; className?: string }) {
  return <time dateTime={iso} className={cn('font-mono text-micro uppercase tracking-label text-dust', className)}>{fmtDay(iso)}</time>
}

/** One labelled section. The h2 names the region for assistive tech. */
export function Section({ title, sub, actions, children, className, id }: { title: string; sub?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; id?: string }) {
  const hid = useId()
  return (
    <section id={id} aria-labelledby={hid} className={cn('flex min-w-0 flex-col gap-4', className)}>
      <header className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-col gap-1">
          <h2 id={hid} className="font-sans text-heading text-bone">
            {title}
          </h2>
          {sub && <p className="max-w-[62ch] text-small text-ash">{sub}</p>}
        </div>
        {actions}
      </header>
      {children}
    </section>
  )
}

/** Fan-in for batches (cards, rows). Reduced motion: appear at once. */
export function FanIn({ index, children, className }: { index: number; children: ReactNode; className?: string }) {
  const reduced = useReducedMotion()
  if (reduced) return <div className={className}>{children}</div>
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: Math.min(index, 8) * stagger.base, duration: duration.card, ease: ease.out }}
    >
      {children}
    </motion.div>
  )
}

/** Renders `true` one frame after mount (bars grow from the baseline); true immediately when motion is reduced. */
export function useGrown(): boolean {
  const reduced = useReducedMotion()
  const [grown, setGrown] = useState(reduced)
  useEffect(() => {
    if (reduced) {
      setGrown(true)
      return
    }
    const id = requestAnimationFrame(() => setGrown(true))
    return () => cancelAnimationFrame(id)
  }, [reduced])
  return grown
}

/** Low-emphasis action (a link-weight button): "See all 2 questions". Stickers are for the one action that matters. */
export function TextButton({ className, ...rest }: ComponentProps<'button'>) {
  return (
    <button
      type="button"
      {...rest}
      className={cn('inline-flex min-h-9 items-center self-start text-small text-ash underline decoration-rune underline-offset-4 transition-colors hover:text-bone hover:decoration-bone coarse:min-h-11', className)}
    />
  )
}
