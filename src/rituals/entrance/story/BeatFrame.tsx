import type { ReactNode } from 'react'
import { ArrowRight } from 'lucide-react'
import { Sigil, type SigilName } from '@/components/ui/Sigil'
import { StickerLink } from '@/components/ui/StickerButton'
import { cn } from '@/lib/utils'
import { COPY } from '../copy'
import { LiveBoundary } from '../LiveBoundary'

export type RitualId = 'summon' | 'possess' | 'stitch' | 'unleash' | 'haunt'

/**
 * One beat of the rite: a live exhibit and its copy. The h2 is the focus target of the in-page rail.
 * - default: exhibit 7 cols (8 at >=1440) + sticky copy 5 cols (4 at >=1440), sides alternating with `flip`.
 * - below lg every beat stacks copy first, then the exhibit (DOM order = reading order).
 * - `wide`: copy above (left, or right when flipped), exhibit spans the row below and its top corner tucks under the copy.
 * Every beat carries `.beat[data-ritual]` for its environment light pool (story.css).
 */
export function BeatFrame({
  id,
  title,
  lead,
  fact,
  link,
  to,
  flip,
  wide,
  center,
  footer,
  children,
  sectionRef,
}: {
  id: RitualId
  title: string
  lead: string
  fact: string
  link: string
  to: string
  flip?: boolean
  wide?: boolean
  /** exhibit height never changes: centre the copy against it instead of sticking it to the top (no dead column under it) */
  center?: boolean
  /** a full-width row under the exhibit, still inside the beat (the rail keeps this ritual current while it is on screen) */
  footer?: ReactNode
  children: ReactNode
  sectionRef?: (el: HTMLElement | null) => void
}) {
  const exhibit = (
    <LiveBoundary
      fallback={
        <p role="status" className="rounded-panel border border-slab bg-crypt px-5 py-8 text-small text-ash">
          {COPY.exhibitFailed}
        </p>
      }
    >
      {children}
    </LiveBoundary>
  )
  const copy = (
    <>
      <Sigil name={id as SigilName} size={40} strokeWidth={1.5} className="text-violet" />
      <h2 id={`rite-${id}-title`} data-silk-anchor tabIndex={-1} className="mt-4 font-display text-title text-bone outline-none focus-visible:underline focus-visible:decoration-ecto focus-visible:underline-offset-8">
        {title}
      </h2>
      <p data-silk-avoid className="mt-3 max-w-[40ch] text-lead text-ash">{lead}</p>
      <p data-silk-avoid className="mt-4 max-w-[48ch] font-mono text-label text-ash uppercase tracking-label">{fact}</p>
      <StickerLink to={to} data-silk-anchor variant="ghost" size="sm" className="mt-6 coarse:min-h-11" trailingIcon={<ArrowRight aria-hidden className="size-4" strokeWidth={1.75} />}>
        {link}
      </StickerLink>
    </>
  )

  return (
    <section
      ref={sectionRef}
      id={`rite-${id}`}
      data-ritual={id}
      data-flip={flip ? 'true' : undefined}
      data-wide={wide ? 'true' : undefined}
      aria-labelledby={`rite-${id}-title`}
      className="beat relative isolate scroll-mt-10 flex flex-col py-12 md:py-16 lg:grid lg:grid-cols-12 lg:items-start lg:gap-x-10 lg:py-14"
    >
      {wide ? (
        <>
          {/* copy first in the DOM and on screen (above-left, or above-right when flipped). The exhibit is offset one
              column the other way and its top corner slides under the copy's link row; the copy sits one layer up (z fx token). */}
          <div className={cn('relative mb-8 lg:row-start-1 lg:mb-0 lg:col-span-5 lg:z-(--z-fx)', flip ? 'lg:col-start-8 lg:pl-4' : 'lg:col-start-1')}>{copy}</div>
          <div className={cn('relative lg:row-start-2 lg:col-span-11 lg:-mt-10', flip ? 'lg:col-start-1' : 'lg:col-start-2')}>{exhibit}</div>
        </>
      ) : (
        <>
          {/* copy first in the DOM (reading order: heading, copy, exhibit on every width); at lg the order classes put
              the exhibit left and the copy right, or swap them when flipped */}
          <div
            className={cn(
              'relative mb-8 lg:col-span-5 lg:mb-0 min-[1440px]:col-span-4',
              center ? 'lg:self-center' : 'lg:sticky lg:top-28',
              flip ? 'lg:order-1 lg:pr-4' : 'lg:order-2 lg:pl-4',
            )}
          >
            {copy}
          </div>
          <div className={cn('relative lg:col-span-7 min-[1440px]:col-span-8', flip ? 'lg:order-2' : 'lg:order-1')}>{exhibit}</div>
        </>
      )}
      {footer && <div className="relative mt-14 lg:order-3 lg:col-span-12 lg:mt-16">{footer}</div>}
    </section>
  )
}
