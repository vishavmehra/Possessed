import { useState } from 'react'
import { Link } from 'react-router'
import { ArrowRight } from 'lucide-react'
import { CreatureThumb } from '@/components/creatures/CreatureThumb'
import { Sigil } from '@/components/ui/Sigil'
import { DemoTag } from '@/components/ui/Stamp'
import { StickerLink } from '@/components/ui/StickerButton'
import { cn } from '@/lib/utils'
import { getPersonality } from '@shared/personalities'
import { COPY } from '../copy'
import { JudgesPathLink } from '../JudgesPathLink'
import { SHELF_SLUGS, demoCutout } from '../heroSpecimen'
import type { DemoCrypt } from '../useDemoCrypt'
import { LiveBoundary } from '../LiveBoundary'
import { AppDownload } from './AppDownload'

/** Shelf rhythm: vertical drop, well height and tag tilt per slot (md and up; mobile is a scroll row). */
const SHELF_LAYOUT = [
  { drop: '', well: 'h-56', tag: 'rotate-[-1deg]' },
  { drop: 'md:mt-12', well: 'h-44', tag: 'rotate-[1.5deg]' },
  { drop: 'md:mt-4', well: 'h-52', tag: 'rotate-[-1deg]' },
  { drop: 'md:mt-16', well: 'h-40', tag: 'rotate-[1.5deg]' },
] as const

/** Closing band: the line, the summon CTA again, the Crypt, and four demo creatures on an offset shelf: the first is awake, the rest wake on hover/focus. */
export function FinalBand({ crypt }: { crypt: DemoCrypt | null }) {
  // one creature is awake at rest (the first); hover or focus wakes another and puts the first back to sleep
  const [hovered, setHovered] = useState<string | null>(null)
  const firstId = crypt?.pair(SHELF_SLUGS[0])?.creature.id ?? null
  return (
    <section aria-labelledby="entrance-final" className="pt-16 pb-28 md:pt-24 lg:pb-36">
      <h2 id="entrance-final" data-silk-anchor className="max-w-[16ch] font-display text-display text-bone">
        {COPY.final.title}
      </h2>
      <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:gap-4">
        <StickerLink to="/summon" data-silk-anchor data-silk-avoid size="lg" icon={<Sigil name="summon" size={22} />} className="w-full sm:w-auto">
          {COPY.primaryCta}
        </StickerLink>
        <StickerLink
          to="/crypt"
          data-silk-anchor
          variant="secondary"
          size="lg"
          className="w-full sm:w-auto"
          aria-describedby="entrance-final-hint"
          trailingIcon={<ArrowRight aria-hidden className="size-5" strokeWidth={1.75} />}
        >
          {COPY.secondaryCta}
        </StickerLink>
      </div>
      <p id="entrance-final-hint" data-silk-avoid className="mt-3 font-mono text-label text-ash uppercase tracking-label">
        {COPY.secondaryHint}
      </p>
      <JudgesPathLink className="mt-6" />

      {crypt && (
        <div className="mt-14">
          <p className="font-mono text-label text-ash uppercase tracking-label">{COPY.final.shelf}</p>
          {/* an offset shelf, not a row: alternating drops and well heights, tags taped on at a tilt */}
          <ul data-silk-anchor className="mt-4 flex snap-x snap-mandatory items-start gap-4 overflow-x-auto pb-4 [scrollbar-width:thin] md:grid md:grid-cols-4 md:gap-5 md:overflow-visible md:pb-0">
            {SHELF_SLUGS.map((slug, i) => {
              const p = crypt.pair(slug)
              if (!p) return null
              const id = p.creature.id
              const persona = getPersonality(p.creature.personalityCardId)
              const isAwake = (hovered ?? firstId) === id
              const shelf = SHELF_LAYOUT[i % SHELF_LAYOUT.length] ?? SHELF_LAYOUT[0]
              return (
                <li key={slug} className={cn('w-[min(15rem,64vw)] shrink-0 snap-start md:w-auto', shelf.drop)}>
                  <Link
                    to={`/possess/${id}`}
                    // Label in Name: the visible words in order (Demo tag, name, personality), then where it goes
                    aria-label={`Demo, ${p.creature.name}, ${persona.name}. Demo specimen: open it in the Possession Studio.`}
                    data-awake={isAwake ? 'true' : 'false'}
                    className="shelf-item group block rounded-card border-2 border-slab bg-crypt p-3 transition-colors hover:border-violet/70 focus-visible:border-violet"
                    onPointerEnter={() => setHovered(id)}
                    onPointerLeave={() => setHovered((a) => (a === id ? null : a))}
                    onFocus={() => setHovered(id)}
                    onBlur={() => setHovered((a) => (a === id ? null : a))}
                  >
                    <span className={cn('relative block rounded-panel bg-void/70 shadow-[inset_0_2px_14px_color-mix(in_oklab,var(--color-ink)_70%,transparent)]', shelf.well)}>
                      <span className="shelf-thumb absolute inset-3 block">
                        <LiveBoundary fallback={<img src={demoCutout(slug)} alt="" className="h-full w-full object-contain" />}>
                          <CreatureThumb creature={p.creature} product={p.product} sleeping={!isAwake} className="h-full w-full" />
                        </LiveBoundary>
                      </span>
                      <span aria-hidden className="absolute top-2 right-2">
                        <DemoTag />
                      </span>
                    </span>
                    {/* the {' '} text nodes keep the label's words apart for axe's Label-in-Name check (it joins sibling text with no separator) */}{' '}
                    <span className={cn('paper mt-3 block w-fit max-w-full rounded-stamp px-3 py-2 shadow-hard-sm', shelf.tag)}>
                      <span className="block font-display text-heading leading-tight font-[650] text-void">{p.creature.name}</span>{' '}
                      <span className="mt-1 block font-mono text-micro text-void/70 uppercase tracking-label">{persona.name}</span>
                    </span>
                  </Link>
                </li>
              )
            })}
          </ul>
        </div>
      )}
      <AppDownload />
      <p className="mt-16 max-w-[62ch] border-t border-slab pt-5 text-small text-dust">{COPY.final.colophon}</p>
    </section>
  )
}
