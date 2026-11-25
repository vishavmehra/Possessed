import { Link } from 'react-router'
import { cn } from '@/lib/utils'
import { Panel } from '@/components/ui/Panel'
import { StickerLink } from '@/components/ui/StickerButton'
import { Chip } from '@/components/ui/Chip'
import { DemoTag } from '@/components/ui/Stamp'
import { GlitchText } from '@/components/ui/GlitchText'
import { Sigil } from '@/components/ui/Sigil'
import { ROOMS } from '@/components/layout/nav'
import { useImageUrl } from '@/services/images'
import { useMediaQuery } from '@/components/ui/hooks'
import { getPersonality } from '@shared/personalities'
import type { Language } from '@shared/schemas'
import { summaryLine, type Counts, type Specimen } from './cryptModel'
import { QuietDemoTag } from './CryptShelf'

const LANGUAGE: Record<Language, string> = {
  en: 'English',
  hi: 'Hindi',
  hinglish: 'Hinglish',
}
const MORE_ROOMS = ROOMS.filter((r) => r.id === 'codex' || r.id === 'seance')

export function Marks({ specimen: { creature: c }, quiet }: { specimen: Specimen; quiet?: boolean }) {
  return (
    <>
      {c.isDemo && (quiet ? <QuietDemoTag /> : <DemoTag />)}
      {c.isFusion && (
        <Chip size="sm" tone="violet">
          Fused
        </Chip>
      )}
      {c.cursedVariant && (
        <Chip size="sm" tone="blood">
          Cursed
        </Chip>
      )}
    </>
  )
}

function Row({ specimen, onPreview }: { specimen: Specimen; onPreview: (id: string) => void }) {
  const { creature: c, product: p } = specimen
  const url = useImageUrl(p.cutout)
  const preview = () => onPreview(c.id)
  return (
    <li className="flex items-center gap-2 rounded-control pr-2 transition-colors hover:bg-tomb">
      <Link
        to={`/possess/${c.id}`}
        onFocus={preview}
        onPointerEnter={preview}
        className="flex min-w-0 flex-1 items-center gap-3 rounded-control px-2 py-1 coarse:min-h-14 coarse:py-1.5"
      >
        <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-stamp bg-void/70 coarse:size-11">
          {url && <img src={url} alt="" draggable={false} loading="lazy" decoding="async" className="max-h-8 max-w-8 object-contain coarse:max-h-10 coarse:max-w-10" />}
        </span>
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-small font-semibold text-bone">{c.name}</span>
          <span className="truncate font-mono text-micro uppercase tracking-label text-ash">{getPersonality(c.personalityCardId).name}</span>
        </span>
      </Link>
      <span className="flex shrink-0 items-center gap-1">
        <Marks specimen={specimen} quiet />
      </span>
    </li>
  )
}

export interface RegisterProps {
  specimens: Specimen[]
  counts: Counts
  hidden: number
  onPreview: (id: string) => void
  /** desktop: the one primary CTA lives in the register footer; mobile has a sticky one instead */
  footerCta?: boolean
  className?: string
  listClassName?: string
  /** desktop only: on mobile the shelves live in another tab */
  skipToShelves?: boolean
}

/** The lit register: every creature as a plain list. The way in that never needs the light. */
export function Register({ specimens, counts, hidden, onPreview, footerCta = true, className, listClassName, skipToShelves = true }: RegisterProps) {
  const coarse = useMediaQuery('(pointer: coarse)')
  return (
    <Panel as="section" padding="none" aria-labelledby="crypt-register-title" className={cn('flex min-w-0 flex-col', className)}>
      {/* the other rooms sit in the header row; on xl the shell HUD already lists them, so the list (the real path) gets the height */}
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2 px-4 pt-4 pb-3">
        <div id="crypt-register" tabIndex={-1} className="flex min-w-0 flex-col gap-1 outline-none">
          <h2 id="crypt-register-title" className="font-sans text-heading text-bone">
            Register
          </h2>
          <span className="font-mono text-micro uppercase tracking-label text-dust">{summaryLine(counts)}</span>
        </div>
        <nav aria-label="More rooms" className="flex flex-wrap gap-1.5 xl:hidden">
          {MORE_ROOMS.map((r) => (
            <StickerLink key={r.id} to={r.to} variant="ghost" size={coarse ? 'md' : 'sm'} magnetic={false} icon={<Sigil name={r.sigil} size={16} />}>
              {r.label}
            </StickerLink>
          ))}
        </nav>
      </div>
      {skipToShelves && (
        <a
          href="#crypt-shelves"
          onClick={(e) => {
            e.preventDefault()
            document.getElementById('crypt-shelves')?.focus()
          }}
          className="sr-only focus:not-sr-only focus:mx-4 focus:mb-2 focus:rounded-control focus:bg-bone focus:px-3 focus:py-2 focus:text-small focus:text-void"
        >
          Skip to the shelves
        </a>
      )}
      {specimens.length > 0 ? (
        <ul className={cn('flex flex-col gap-0.5 overflow-y-auto overscroll-contain border-t border-slab px-2 py-2', listClassName)}>
          {specimens.map((s) => (
            <Row key={s.creature.id} specimen={s} onPreview={onPreview} />
          ))}
        </ul>
      ) : (
        <p className="border-t border-slab px-4 py-4 text-small text-ash">Nothing in the register for this filter.</p>
      )}
      {hidden > 0 && (
        <p className="px-4 pb-2 font-mono text-micro uppercase tracking-label text-dust">
          {hidden} {hidden === 1 ? 'specimen is' : 'specimens are'} hidden because {hidden === 1 ? 'its product record is' : 'their product records are'}{' '}
          missing.
        </p>
      )}
      {footerCta && (
        <div className="border-t border-slab p-4">
          <StickerLink to="/summon" block icon={<Sigil name="summon" size={20} />}>
            Summon a new specimen
          </StickerLink>
        </div>
      )}
    </Panel>
  )
}

export interface SpecimenLabelProps {
  specimen: Specimen | null
  /** position in the full list, 1-based */
  position: number
  total: number
  compact?: boolean
  className?: string
}

const WAYS: Array<[string, string]> = [
  ['Mouse', 'move over a shelf'],
  ['Keyboard', 'focus the shelf, arrow keys, Enter'],
  ['Touch', 'drag a finger across the shelf'],
  ['No light', 'switch Lights on, or use the register'],
]

/**
 * Aged-paper facts for the creature you last woke (real fields only). Fixed height on xl so the register
 * under it never jumps while you hover its rows.
 */
export function SpecimenLabel({ specimen, position, total, compact, className }: SpecimenLabelProps) {
  const shell = cn('-rotate-1 flex flex-col', !compact && 'xl:h-[22rem]', className)
  if (!specimen) {
    return (
      // dimmed until something wakes, so the shelf is the brightest thing at rest
      <Panel as="aside" variant="specimen" tape="top" aria-label="Specimen label" className={cn(shell, 'opacity-65')}>
        <p className="font-mono text-label uppercase tracking-label text-void/70">Specimen label</p>
        <p className="mt-2 font-display text-heading leading-tight text-void">No specimen lit yet.</p>
        <p className="mt-1 text-small text-void/80">Shine your light on a shelf, or pick one from the register.</p>
        {!compact && (
          <dl className="mt-4 flex flex-col gap-2 border-t-2 border-dashed border-void/25 pt-3">
            {WAYS.map(([k, v]) => (
              <div key={k} className="grid grid-cols-[6.5rem_1fr] gap-3">
                <dt className="font-mono text-micro uppercase tracking-label text-void/65">{k}</dt>
                <dd className="text-small text-void">{v}</dd>
              </div>
            ))}
          </dl>
        )}
      </Panel>
    )
  }
  const { creature: c, product: p } = specimen
  const persona = getPersonality(c.personalityCardId)
  const created = new Date(c.createdAt)
  const createdText = Number.isNaN(created.getTime())
    ? null
    : created.toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      })
  const facts: Array<[string, string | null]> = [
    ['Spirit', persona.name],
    ['Product type', p.identity.category || p.category],
  ]
  const lineage = [LANGUAGE[c.voiceConfig.language] ? `Speaks ${LANGUAGE[c.voiceConfig.language]}` : null, createdText]
    .filter(Boolean)
    .join(' / ')

  return (
    <Panel as="aside" variant="specimen" tape="top" aria-label="Specimen label" className={shell}>
      <div className="flex items-start justify-between gap-3">
        <p className="font-mono text-label uppercase tracking-label text-void/70">
          Specimen {String(position).padStart(2, '0')} of {String(total).padStart(2, '0')}
        </p>
        <span className="flex shrink-0 flex-wrap justify-end gap-1">
          <Marks specimen={specimen} />
        </span>
      </div>
      <GlitchText as="p" text={c.name} className="mt-1 line-clamp-2 font-display text-title leading-[1.05] text-void" />
      <p className="mt-1 line-clamp-2 text-small text-void/80">A possessed {p.name}</p>
      {!compact && (
        <>
          <dl className="mt-2.5 grid grid-cols-2 gap-x-4 gap-y-1.5 border-t-2 border-dashed border-void/25 pt-3">
            {facts.map(([k, v]) =>
              v ? (
                <div key={k} className="flex min-w-0 flex-col">
                  <dt className="font-mono text-micro uppercase tracking-label text-void/65">{k}</dt>
                  <dd className="line-clamp-2 text-small leading-snug break-words text-void">{v}</dd>
                </div>
              ) : null,
            )}
            {lineage && <p className="col-span-2 font-mono text-micro uppercase tracking-label text-void/70">{lineage}</p>}
          </dl>
          {c.catchphrase && (
            <blockquote className="mt-3 line-clamp-2 border-l-4 border-void/80 pl-3 text-body leading-snug text-void italic">“{c.catchphrase}”</blockquote>
          )}
        </>
      )}
      <StickerLink
        to={`/possess/${c.id}`}
        variant="secondary"
        size="sm"
        magnetic={false}
        className="mt-3 self-start xl:mt-auto"
        icon={<Sigil name="possess" size={16} />}
      >
        Open in the Possession Studio
      </StickerLink>
    </Panel>
  )
}
