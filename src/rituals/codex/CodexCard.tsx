import type { CSSProperties } from 'react'
import { getCardView, STAT_LABELS, type StatKey } from '@shared/personalities'
import { CreatureThumb } from '@/components/creatures/CreatureThumb'
import { HoloCard } from '@/cards/HoloCard'
import { Chip } from '@/components/ui/Chip'
import { Stamp } from '@/components/ui/Stamp'
import { cn } from '@/lib/utils'
import { filedOn } from './rites/callingCard'
import type { CodexRow } from './codexModel'

const SHORT: Record<StatKey, string> = { drama: 'DRA', sass: 'SAS', energy: 'ENG', spookiness: 'SPK' }
const KEYS = Object.keys(STAT_LABELS) as StatKey[]

export interface CodexCardProps {
  row: CodexRow
  /** "Madame Squeez + Zapzilla" for fusions ("Lost specimen" for a missing parent) */
  parents: string | null
  isNew?: boolean
  /** this card was just woken or restored: show the "Back" stamp (the page clears it after a moment) */
  back?: boolean
  onOpen: (id: string) => void
}

/** One collectible Codex entry: living thumbnail, identity, stats, filing date. The whole card opens the detail. */
export function CodexCard({ row, parents, isNew, back, onOpen }: CodexCardProps) {
  const { creature: c, product, archived } = row
  const view = getCardView(c.personalityCardId, c.voiceConfig.language, c.cursedVariant)
  const [a, , deep] = view.palette
  const stats = KEYS.map((k) => ({ k, v: Math.round(c.sliders[k]) }))
  const language = c.voiceConfig.language === 'hinglish' ? 'Hinglish' : c.voiceConfig.language === 'hi' ? 'Hindi' : 'English'
  // WCAG 2.5.3 Label in Name: the accessible name opens with the card's visible text in drawing order (axe
  // label-content-name-mismatch), then spells out what the abbreviations and badges mean.
  const label = [
    [
      !product && 'Product missing',
      c.isDemo && 'Demo',
      isNew && 'New',
      back && 'Back',
      c.cursedVariant ? 'Cursed' : archived ? 'Asleep' : c.isFusion ? 'Fused' : false,
      c.name,
      `From ${product?.name ?? 'a lost product'}`,
      view.name,
      c.isFusion && parents,
      stats.map((s) => `${SHORT[s.k]} ${s.v}`).join(' '),
      `Filed ${filedOn(c.createdAt)}`,
      language,
    ]
      .filter(Boolean)
      .join(', '),
    c.isFusion && parents ? `Fused from ${parents}.` : '',
    `${stats.map((s) => `${STAT_LABELS[s.k]} ${s.v}`).join(', ')}. Open specimen.`,
  ]
    .filter(Boolean)
    .join('. ')

  return (
    <HoloCard
      onClick={() => onOpen(c.id)}
      aria-label={label}
      data-card-id={c.id}
      accent={c.appearance.accent}
      foil={view.foil}
      rarity={view.holoRarity}
      maxTilt={7}
      className="max-w-72 [&:not([data-active])_.holo\_\_foil]:opacity-[0.07]!"
    >
      <span className="@container flex aspect-[5/7.6] flex-col md:aspect-[5/7]" aria-hidden>
        <span
          className={cn('relative mx-2 mt-2 min-h-0 flex-[1.75] overflow-hidden rounded-[13px] border-2 border-ink', archived && 'saturate-[0.35]')}
          style={{ background: `radial-gradient(85% 55% at 50% 100%, color-mix(in oklab, ${c.appearance.accent} 22%, transparent), transparent 72%), color-mix(in oklab, ${deep} 38%, var(--color-void))` } as CSSProperties}
        >
          <span className="absolute inset-x-0 top-3 bottom-0">
            {product ? (
              <CreatureThumb creature={c} product={product} sleeping={archived} fps={archived ? 8 : undefined} />
            ) : (
              <span className="grid h-full place-items-center px-3 text-center font-mono text-micro uppercase text-bone/80">Product missing</span>
            )}
          </span>
          {(c.isDemo || isNew) && (
            <span className="absolute top-2 left-2 flex items-center gap-1.5">
              {/* subtle per-card mark; the section heading carries the one DemoTag stamp */}
              {c.isDemo && <span className="rounded-stamp bg-void/70 px-1.5 py-0.5 font-mono text-micro uppercase tracking-label text-bone/80">Demo</span>}{' '}
              {isNew && <span className="rounded-pill border-2 border-ink bg-ecto px-1.5 py-px font-mono text-micro font-bold uppercase text-void">New</span>}
            </span>
          )}{' '}
          {back && (
            <span className="absolute top-2 right-2">
              <Stamp tone="ecto" rotate={5} animate>
                Back
              </Stamp>
            </span>
          )}{' '}
          {(c.cursedVariant || c.isFusion || archived) && (
            <span className="absolute right-2 bottom-2">
              <Chip size="sm" variant="solid" tone={c.cursedVariant ? 'blood' : archived ? 'bone' : 'violet'} className="font-mono text-micro uppercase">
                {c.cursedVariant ? 'Cursed' : archived ? 'Asleep' : 'Fused'}
              </Chip>
            </span>
          )}
        </span>{' '}
        {/* the {' '} text nodes between the card's parts keep its words apart: axe's Label-in-Name check joins sibling text with no separator */}
        <span className="block px-3 pt-2.5">
          {/* card name: text-small on narrow cards, text-body once the card is wide enough (container query) */}
          <span className="line-clamp-2 block font-display text-small leading-[1.15] font-semibold text-bone @min-[13rem]:text-body">{c.name}</span>{' '}
          <span className="mt-1 line-clamp-2 block font-mono text-micro uppercase text-dust">From {product?.name ?? 'a lost product'}</span>
        </span>{' '}
        <span className="flex min-w-0 items-center gap-1.5 px-3 pt-1.5 text-small font-medium text-ash">
          <span className="size-2 shrink-0 rounded-full border border-ink" style={{ background: a }} />
          <span className="truncate">{view.name}</span>
        </span>{' '}
        {c.isFusion && <span className="truncate px-3 pt-1 font-mono text-micro uppercase text-violet">{parents}</span>}{' '}

        <span className="mt-auto grid grid-cols-2 gap-x-3 gap-y-1 px-3 pt-2 pb-2 @min-[13rem]:grid-cols-4 @min-[13rem]:gap-y-1.5">
          {stats.map((s) => (
            <span key={s.k} className="flex flex-col gap-1">
              <span className="flex items-baseline justify-between font-mono text-micro leading-none">
                <span className="text-dust">{SHORT[s.k]}</span>{' '}
                <span className="text-bone tabular-nums">{s.v}</span>
              </span>
              <span className="hidden h-1 overflow-hidden rounded-pill bg-slab @min-[13rem]:block">
                <span className="block h-full rounded-pill" style={{ width: `${s.v}%`, background: a }} />
              </span>{' '}
            </span>
          ))}
        </span>{' '}
        <span className="flex items-center justify-between border-t border-slab/80 px-3 py-1.5 font-mono text-micro uppercase text-dust">
          <span>Filed {filedOn(c.createdAt)}</span>{' '}
          <span className="hidden @min-[13rem]:inline">{language}</span>
        </span>
      </span>
    </HoloCard>
  )
}
