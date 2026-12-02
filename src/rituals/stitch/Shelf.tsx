/**
 * Choosing the two souls: the specimen shelf (drag, tap, or the per-row "slot A / slot B" buttons), the slot wells on
 * the table (drop targets that open the picker) and the picker sheet. Drag is an enhancement only; every placement
 * has a tap and a keyboard path that lands in the same state.
 */
import { memo, useState, type DragEvent, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { Link } from 'react-router'
import { getPersonality } from '@shared/personalities'
import { CreatureThumb } from '@/components/creatures/CreatureThumb'
import { Chip, DemoTag, EmptyState, IconButton, Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, Sigil, StickerLink } from '@/components/ui'
import { cn } from '@/lib/utils'
import { COPY, type SlotId, type SourceStatus, type Specimen, type SpecimenKind } from './model'

const DND = 'application/x-possessed-creature'

export function useDrop(onDrop: (id: string, e: DragEvent) => void, enabled = true) {
  const [over, setOver] = useState(false)
  const accepts = (e: DragEvent) => enabled && Array.from(e.dataTransfer.types).includes(DND)
  return {
    over,
    props: {
      onDragOver: (e: DragEvent) => {
        if (!accepts(e)) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'copy'
        setOver(true)
      },
      onDragLeave: () => setOver(false),
      onDrop: (e: DragEvent) => {
        setOver(false)
        if (!accepts(e)) return
        const id = e.dataTransfer.getData(DND)
        if (!id) return
        e.preventDefault()
        e.stopPropagation()
        onDrop(id, e)
      },
    },
  }
}

const KIND_LABEL: Record<SpecimenKind | 'all', string> = { all: 'All', mine: 'Mine', demo: 'Demo', fused: 'Fused' }

function StatusChip({ status }: { status: SourceStatus | undefined }) {
  if (status === 'missing') return <Chip size="sm" tone="candy">{COPY.missingCutout}</Chip>
  if (!status || status === 'checking') return <Chip size="sm" variant="outline">Checking…</Chip>
  return null
}

/**
 * The living thumbnail only mounts once the screen's own decode said the cutout is readable (CreatureThumb then
 * hits the browser's warm cache). Until then: a still specimen silhouette, so a row is never an empty hole; a
 * missing cutout keeps the silhouette, crossed out.
 */
function Thumb({ spec, status, fps, gaze }: { spec: Specimen; status?: SourceStatus; fps: number; gaze?: boolean }) {
  if (status === 'ready') return <CreatureThumb creature={spec.creature} product={spec.product} fps={fps} gaze={gaze} className="h-full w-full" />
  return (
    <span className={cn('grid h-full w-full place-items-center rounded-control border border-dashed', status === 'missing' ? 'border-candy/60 text-candy' : 'border-rune text-dust motion-safe:animate-pulse')}>
      <Sigil name={status === 'missing' ? 'exorcise' : 'specimen'} size={20} strokeWidth={1.5} />
    </span>
  )
}

/** `demo="text"`: the shelf already carries one DemoTag in its heading, so rows say "Demo" in plain mono */
function Identity({ spec, status, slot, demo = 'tag' }: { spec: Specimen; status?: SourceStatus; slot?: SlotId | null; demo?: 'tag' | 'text' }) {
  const p = getPersonality(spec.creature.personalityCardId)
  return (
    <span className="flex min-w-0 flex-col gap-1">
      {/* the {' '} text nodes keep the row's words apart for axe's Label-in-Name check (it joins sibling text with no separator) */}
      <span className="truncate font-sans text-small font-semibold text-bone">{spec.creature.name}</span>{' '}
      <span className="line-clamp-2 break-words font-mono text-micro uppercase tracking-label text-dust">{spec.kind === 'fused' ? 'Stitched hybrid' : spec.product.name}</span>{' '}
      <span className="flex flex-wrap items-center gap-1.5">
        <Chip size="sm" tone="violet">
          {p.name}
        </Chip>
        {spec.kind === 'fused' && (
          <>
            {' '}
            <Chip size="sm" tone="bone" variant="outline">
              Fused
            </Chip>
          </>
        )}
        {spec.creature.isDemo && (
          <>
            {' '}
            {demo === 'tag' ? <DemoTag /> : <span className="font-mono text-micro font-bold uppercase tracking-label text-candy">Demo</span>}
          </>
        )}
        {slot && (
          <>
            {' '}
            <Chip size="sm" tone="violet" variant="solid">
              On slot {slot}
            </Chip>
          </>
        )}{' '}
        <StatusChip status={status} />
      </span>
    </span>
  )
}

/* ───────────── shelf ───────────── */

export interface ShelfProps {
  list: Specimen[]
  status: (productId: string) => SourceStatus | undefined
  slotOf: (creatureId: string) => SlotId | null
  busy: boolean
  onTap: (id: string) => void
  onPlace: (id: string, slot: SlotId) => void
  className?: string
  /** heading level / id for the panel */
  headingId?: string
}

/** memoised: the cinematic's beat and camera updates re-render the page, never the living shelf thumbnails */
export const SpecimenShelf = memo(function SpecimenShelf({ list, status, slotOf, busy, onTap, onPlace, className, headingId = 'stitch-shelf-h' }: ShelfProps) {
  const [filter, setFilter] = useState<SpecimenKind | 'all'>('all')
  const shown = filter === 'all' ? list : list.filter((s) => s.kind === filter)
  const counts = { all: list.length, mine: 0, demo: 0, fused: 0 }
  for (const s of list) counts[s.kind]++

  if (list.length < 2)
    return (
      <section aria-labelledby={headingId} className={className}>
        <h2 id={headingId} className="sr-only">
          Specimen shelf
        </h2>
        <EmptyState
          layout="stack"
          sigil="stitch"
          slotLabel="Shelf"
          title={COPY.shelfEmpty}
          description={COPY.shelfEmptyHint}
          actions={
            <>
              <StickerLink to="/summon" variant="secondary" size="sm" icon={<Sigil name="summon" size={18} />}>
                Summon a specimen
              </StickerLink>
              <StickerLink to="/crypt" variant="ghost" size="sm">
                Open the Crypt
              </StickerLink>
            </>
          }
        />
      </section>
    )

  return (
    <section aria-labelledby={headingId} className={cn('flex min-h-0 flex-col gap-4', className)}>
      <div className="flex items-baseline justify-between gap-3">
        <h2 id={headingId} className="font-sans text-heading font-semibold text-bone">
          Specimen shelf
        </h2>
        <span className="shrink-0 font-mono text-micro uppercase tracking-label text-dust">{list.length} souls</span>
      </div>
      {counts.demo > 0 && <DemoTag label="Demo specimens" title="Rows marked Demo come from the Demo Crypt" className="-mt-2 self-start" />}
      <div className="flex flex-wrap gap-2" role="group" aria-label="Filter the shelf">
        {(['all', 'mine', 'demo', 'fused'] as const).map((k) => (
          <Chip key={k} size="sm" pressed={filter === k} onClick={() => setFilter(k)} disabled={k !== 'all' && counts[k] === 0} className="h-8 coarse:h-11 coarse:px-3.5">
            {KIND_LABEL[k]} <span className="font-mono text-ash">{counts[k]}</span>
          </Chip>
        ))}
      </div>
      <ul className="-mx-1 flex min-h-0 flex-col gap-2 overflow-y-auto px-1 pb-2 lg:max-h-[calc(100dvh-var(--shell-inset-top)-14rem)]" aria-label="Creatures">
        {shown.map((s) => (
          <ShelfRow key={s.creature.id} spec={s} status={status(s.product.id)} slot={slotOf(s.creature.id)} busy={busy} onTap={onTap} onPlace={onPlace} />
        ))}
      </ul>
    </section>
  )
})

function ShelfRow({ spec, status, slot, busy, onTap, onPlace }: { spec: Specimen; status?: SourceStatus; slot: SlotId | null; busy: boolean; onTap: (id: string) => void; onPlace: (id: string, slot: SlotId) => void }) {
  const { creature, product } = spec
  const missing = status === 'missing'
  const blocked = busy || missing
  const why = busy ? COPY.busy : missing ? `${COPY.missingCutout}. Summon it again to stitch it.` : undefined
  // WCAG 2.5.3 Label in Name: the accessible name opens with the row's visible text, in the order Identity draws it.
  const shownText = [
    creature.name,
    spec.kind === 'fused' ? 'Stitched hybrid' : product.name,
    getPersonality(creature.personalityCardId).name,
    spec.kind === 'fused' && 'Fused',
    creature.isDemo && 'Demo',
    missing ? COPY.missingCutout : (!status || status === 'checking') && 'Checking…',
  ]
    .filter(Boolean)
    .join(', ')
  const slotBtn = (id: SlotId) => (
    <button
      type="button"
      aria-label={`Place ${creature.name} in slot ${id}`}
      aria-disabled={blocked || undefined}
      onClick={() => !blocked && onPlace(creature.id, id)}
      className={cn(
        'grid size-11 place-items-center rounded-control border font-mono text-label font-bold text-ash transition-colors',
        blocked ? 'cursor-not-allowed border-slab/60 text-dust/60' : 'border-rune hover:border-violet hover:text-bone',
        slot === id && 'border-violet bg-violet text-void hover:text-void',
      )}
    >
      {id}
    </button>
  )
  return (
    <li>
      <div
        draggable={!blocked}
        onDragStart={(e) => {
          e.dataTransfer.setData(DND, creature.id)
          e.dataTransfer.setData('text/plain', creature.name)
          e.dataTransfer.effectAllowed = 'copy'
        }}
        className={cn(
          'group flex items-center gap-2 rounded-sticker border bg-void/40 p-1.5 transition-colors',
          slot ? 'border-violet/70 bg-violet/8' : 'border-slab hover:border-rune',
          !blocked && 'cursor-grab active:cursor-grabbing',
        )}
      >
        <button
          type="button"
          onClick={() => !blocked && onTap(creature.id)}
          aria-disabled={blocked || undefined}
          aria-label={`${shownText}. ${why ?? 'Place on the next free slot.'}`}
          className={cn('flex min-h-14 min-w-0 flex-1 items-center gap-3 rounded-control text-left', blocked && 'cursor-not-allowed opacity-60')}
        >
          <span className="h-16 w-13 shrink-0" aria-hidden>
            <Thumb spec={spec} status={status} fps={12} />
          </span>
          <Identity spec={spec} status={status} demo="text" />
        </button>
        <div className="flex shrink-0 flex-col gap-1">
          {slotBtn('A')}
          {slotBtn('B')}
        </div>
      </div>
      {missing && (
        <p className="mt-1 pl-2 font-mono text-micro uppercase tracking-label text-candy">
          <StickerLinkInline to="/summon">Summon it again</StickerLinkInline>
        </p>
      )}
    </li>
  )
}

function StickerLinkInline({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link to={to} className="underline decoration-candy/60 underline-offset-4 hover:text-bone">
      {children}
    </Link>
  )
}

/* ───────────── slot well (drop target + picker opener) ───────────── */

export interface SlotWellProps {
  id: SlotId
  spec: Specimen | null
  status?: SourceStatus
  disabled: boolean
  onOpen: () => void
  onClear: () => void
  onDropId: (id: string) => void
  className?: string
}

export function SlotWell({ id, spec, status, disabled, onOpen, onClear, onDropId, className }: SlotWellProps) {
  const drop = useDrop(onDropId, !disabled)
  return (
    <div
      {...drop.props}
      data-slot-well={id}
      className={cn(
        'relative flex min-w-0 items-center rounded-sticker border-2 bg-void/80 p-1 backdrop-blur-sm transition-[border-color,box-shadow] duration-150',
        spec ? 'border-violet/80 shadow-hard-violet' : 'border-dashed border-rune',
        drop.over && 'border-solid border-ecto shadow-hard-ecto',
        className,
      )}
    >
      <button
        type="button"
        onClick={() => !disabled && onOpen()}
        aria-disabled={disabled || undefined}
        // Label in Name: the visible words (slot letter, then the creature or the prompt) come first
        aria-label={spec ? `Slot ${id}, ${spec.creature.name}. Choose a different creature.` : `Slot ${id}, ${drop.over ? 'Drop it here' : 'Choose a soul'}. Empty. Choose a creature.`}
        className={cn('flex min-h-12 min-w-0 flex-1 items-center gap-2 rounded-control px-1.5 text-left coarse:min-h-14', spec && !disabled && 'pr-8', disabled && 'cursor-not-allowed')}
      >
        <span className="hidden h-11 w-9 shrink-0 items-center justify-center overflow-hidden min-[430px]:flex" aria-hidden>
          {spec ? <Thumb spec={spec} status={status} fps={8} gaze={false} /> : <Sigil name="specimen" size={22} strokeWidth={1.5} className="text-dust" />}
        </span>
        <span className="flex min-w-0 flex-col">
          <span className="whitespace-nowrap font-mono text-micro uppercase tracking-label text-dust">Slot {id}</span>{' '}
          {/* names wrap to two lines on narrow wells instead of being cut off */}
          <span className={cn('line-clamp-3 break-words font-sans text-small font-semibold leading-tight', spec ? 'text-bone' : 'text-ash')}>{spec ? spec.creature.name : drop.over ? 'Drop it here' : 'Choose a soul'}</span>
          {status === 'missing' && <span className="font-mono text-micro uppercase tracking-label text-candy">{COPY.missingCutout}</span>}
        </span>
      </button>
      {spec && !disabled && (
        <IconButton label={`Clear slot ${id}`} size="md" variant="secondary" icon={<X strokeWidth={1.75} />} onClick={onClear} className="absolute! -right-4 -top-5 z-(--z-fx)" />
      )}
    </div>
  )
}

/* ───────────── picker sheet ───────────── */

export interface PickerProps {
  slot: SlotId | null
  side: 'right' | 'bottom'
  list: Specimen[]
  status: (productId: string) => SourceStatus | undefined
  slotOf: (creatureId: string) => SlotId | null
  onPick: (id: string, slot: SlotId) => void
  /** radix hook: lets the screen route focus after the sheet closes */
  onCloseAutoFocus?: (e: Event) => void
  onClose: () => void
}

export function SpecimenPicker({ slot, side, list, status, slotOf, onPick, onClose, onCloseAutoFocus }: PickerProps) {
  return (
    <Sheet open={slot !== null} onOpenChange={(o) => !o && onClose()}>
      <SheetContent side={side} onCloseAutoFocus={onCloseAutoFocus} className={side === 'bottom' ? 'max-h-[80dvh]' : undefined}>
        <SheetHeader>
          <SheetTitle>Choose a soul for slot {slot}</SheetTitle>
          <SheetDescription>It lands on the platform. The same creature cannot take both slots.</SheetDescription>
        </SheetHeader>
        <ul className="flex flex-col gap-2 overflow-y-auto p-4 pt-0" aria-label={`Creatures for slot ${slot}`}>
          {list.map((s) => {
            const st = status(s.product.id)
            const missing = st === 'missing'
            const on = slotOf(s.creature.id)
            return (
              <li key={s.creature.id}>
                <button
                  type="button"
                  aria-disabled={missing || undefined}
                  aria-current={on === slot ? 'true' : undefined}
                  onClick={() => slot && !missing && onPick(s.creature.id, slot)}
                  className={cn(
                    'flex w-full items-center gap-3 rounded-sticker border p-2 text-left transition-colors',
                    on === slot ? 'border-violet bg-violet/10' : 'border-slab hover:border-rune',
                    missing && 'cursor-not-allowed opacity-60',
                  )}
                >
                  <span className="h-14 w-12 shrink-0" aria-hidden>
                    <Thumb spec={s} status={st} fps={8} gaze={false} />
                  </span>
                  <Identity spec={s} status={st} slot={on} />
                </button>
              </li>
            )
          })}
        </ul>
      </SheetContent>
    </Sheet>
  )
}
