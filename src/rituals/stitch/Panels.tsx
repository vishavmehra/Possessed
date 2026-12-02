/**
 * The right-hand column: the case file (what is on the table), the run status (real steps only), and the result
 * specimen stamped "Fictional proposal". Facts live on paper; status and actions stay on the dark metal.
 */
import { useState, type ReactNode, type Ref } from 'react'
import { Pencil, RotateCcw } from 'lucide-react'
import { getPersonality } from '@shared/personalities'
import {
  Chip,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Field,
  Input,
  Panel,
  RitualLoader,
  Sigil,
  Stamp,
  StickerButton,
  StickerLink,
  WithTooltip,
} from '@/components/ui'
import { cn } from '@/lib/utils'
import { COPY, STEPS, type ResultView, type SlotId, type Specimen } from './model'

/* ───────────── case file (before the reveal) ───────────── */

function Entry({ id, spec }: { id: SlotId; spec: Specimen | null }) {
  if (!spec)
    return (
      <div className="flex min-h-20 items-center gap-3 border-t-2 border-dashed border-ink/30 py-3 first:border-t-0">
        <span className="font-mono text-label font-bold uppercase tracking-label text-void/60">Slot {id}</span>
        <span className="font-sans text-small text-void/60">Waiting for a soul.</span>
      </div>
    )
  const p = getPersonality(spec.creature.personalityCardId)
  return (
    <div className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 border-t-2 border-dashed border-ink/30 py-3 first:border-t-0">
      <span className="row-span-3 font-mono text-label font-bold uppercase tracking-label text-void/70">Slot {id}</span>
      <span className="flex flex-wrap items-center gap-2">
        <span className="font-sans text-heading font-semibold leading-tight text-void">{spec.creature.name}</span>
        {/* the shelf heading carries the DemoTag stamp; on the paper file the label is typed, not stamped */}
        {spec.creature.isDemo && <span className="font-mono text-micro font-bold uppercase tracking-label text-void/70">Demo specimen</span>}
      </span>
      <span className="font-mono text-micro uppercase tracking-label text-void/70">{spec.product.name}</span>
      <span className="font-sans text-small text-void/85">
        <strong className="font-semibold">{p.name}.</strong> {p.tagline}
      </span>
    </div>
  )
}

export function CaseFile({ a, b, children }: { a: Specimen | null; b: Specimen | null; children?: ReactNode }) {
  return (
    <Panel as="section" variant="specimen" annotation="Case file" padding="md" aria-label="Case file" className="pt-7">
      <Entry id="A" spec={a} />
      <Entry id="B" spec={b} />
      <p className="mt-2 border-t-2 border-ink/80 pt-3 font-sans text-small text-void/80">{COPY.blendNote}</p>
      {children}
    </Panel>
  )
}

export function EmptyCase({ onDemoPair, compact }: { onDemoPair?: () => void; compact?: boolean }) {
  return (
    <Panel padding="md">
      <EmptyState
        layout={compact ? 'row' : 'stack'}
        sigil="stitch"
        slotLabel="Table empty"
        title={COPY.empty}
        description={COPY.emptyHint}
        actions={
          onDemoPair ? (
            <StickerButton variant="secondary" size="sm" onClick={onDemoPair}>
              Use the demo pair
            </StickerButton>
          ) : undefined
        }
      />
    </Panel>
  )
}

export function RunStatus({ step, spiritLabel }: { step: number; spiritLabel?: string | null }) {
  return (
    <Panel padding="md" className="flex flex-col gap-4">
      <RitualLoader size="sm" layout="inline" steps={[...STEPS]} activeStep={step} label={step >= STEPS.length ? COPY.sealing : undefined} />
      {spiritLabel && <p className="font-mono text-micro uppercase tracking-label text-dust">Concept by the {spiritLabel.toLowerCase()}</p>}
    </Panel>
  )
}

/* ───────────── result specimen ───────────── */

export interface ResultProps {
  view: ResultView
  creatureId: string
  voiceCard: string
  headingRef: Ref<HTMLHeadingElement>
  onRename: () => void
  onAnother: () => void
  reduced: boolean
  /** the studio link (the mobile sticky bar carries it instead) */
  showPrimary?: boolean
  /** Rename + Stitch another pair (off when the page shows them under the stage) */
  showActions?: boolean
  /** the Crypt's createdCreatureCount right after this creature was saved (it is the user's Nth creation) */
  specimenNo?: number | null
}

export function ResultSpecimen({ view, creatureId, voiceCard, headingRef, onRename, onAnother, reduced, showPrimary = true, showActions = true, specimenNo }: ResultProps) {
  return (
    <article aria-labelledby="stitch-result-h" className="flex flex-col gap-5">
      <Panel variant="specimen" tape="top" padding="md" className="pt-8 md:pt-9">
        <div className="flex items-start justify-between gap-3">
          <div className="flex flex-col gap-1.5 pt-1">
            <p className="flex flex-col gap-0.5 font-mono text-micro font-bold uppercase tracking-label text-void/60">
              <span>Stitched specimen</span>
              {specimenNo ? <span className="text-void/75">Your no. {String(specimenNo).padStart(3, '0')}</span> : null}
            </p>
            {/* who wrote the concept sits in the header, above the fold, never below the facts */}
            <p className="w-fit rounded-stamp border border-ink/70 px-1.5 py-0.5 font-mono text-micro font-bold uppercase tracking-label text-void" data-stitch-spirit="">
              {view.spirit.label}
            </p>
          </div>
          <Stamp tone="violet" size="sm" rotate={-6} animate={!reduced} className="-mr-3 -mt-3 shrink-0">
            {COPY.fictional}
          </Stamp>
        </div>
        <h2 id="stitch-result-h" ref={headingRef} tabIndex={-1} className="mt-1 rounded-stamp font-display text-title leading-[1.05] text-void outline-none focus:underline focus:decoration-violet focus:decoration-4 focus:underline-offset-8">
          {view.name}
        </h2>
        <p className="mt-2 font-sans text-lead italic leading-snug text-void/85">{view.tagline}</p>
        <p className="mt-3 max-w-[62ch] font-sans text-body text-void/90">{view.pitch}</p>

        <h3 className="mt-5 font-mono text-label font-bold uppercase tracking-label text-void/70">Three features</h3>
        <ol className="mt-2 flex flex-col gap-2">
          {view.features.map((f, i) => (
            <li key={i} className="grid grid-cols-[1.75rem_1fr] items-baseline gap-2 font-sans text-small text-void">
              <span className="font-mono text-label font-bold text-void/60">0{i + 1}</span>
              <span>{f}</span>
            </li>
          ))}
        </ol>

        <dl className="mt-5 grid gap-x-4 gap-y-3 border-t-2 border-ink/80 pt-4 sm:grid-cols-2">
          <Fact term="Target buyer">{view.targetBuyer}</Fact>
          <Fact term={COPY.priceLabel}>{view.priceBand}</Fact>
          <Fact term="Why these two" wide>
            {view.collaboration}
          </Fact>
        </dl>

        <section aria-label="Blended soul" className="mt-5 border-t-2 border-dashed border-ink/40 pt-4">
          <p className="font-mono text-label font-bold uppercase tracking-label text-void/70">Blended soul</p>
          <p className="mt-1 font-sans text-heading font-semibold text-void">{view.soulName}</p>
          <p className="mt-1 font-sans text-small text-void/85">{view.soulDescription}</p>
          <p className="mt-2 font-mono text-micro uppercase tracking-label text-void/70">
            {view.lean} · Voice base: {voiceCard}
          </p>
        </section>

        <p className="mt-4 font-mono text-micro uppercase tracking-label text-void/60">
          Stitched from {view.parents[0]} and {view.parents[1]}
          {view.fromDemo && <> · {COPY.fromDemo}</>}
        </p>
        {view.spirit.note && <p className="mt-2 font-sans text-small text-void/80">{view.spirit.note}</p>}
      </Panel>

      <div className="flex flex-col gap-2">
        {view.softened && (
          <div className="flex flex-wrap items-center gap-2">
            <WithTooltip label={view.softened.join(' ') || 'Brand-safety rules rewrote part of the text.'}>
              <span tabIndex={0} className="rounded-pill outline-none">
                <Chip size="sm" tone="candy" variant="outline">
                  {COPY.softened}
                </Chip>
              </span>
            </WithTooltip>
          </div>
        )}
        {view.planNote && <p className="font-sans text-small text-candy">{view.planNote}</p>}
        <p className="font-sans text-small text-dust">{COPY.englishOnly}</p>
      </div>

      <div className="flex flex-col gap-3">
        {showPrimary && (
          <StickerLink to={`/possess/${creatureId}`} size="lg" block icon={<Sigil name="possess" size={20} />}>
            {COPY.openStudio}
          </StickerLink>
        )}
        {showActions && (
          <div className="flex flex-wrap gap-2">
            <StickerButton variant="secondary" size="md" icon={<Pencil strokeWidth={1.75} />} onClick={onRename}>
              {COPY.rename}
            </StickerButton>
            <StickerButton variant="ghost" size="md" icon={<RotateCcw strokeWidth={1.75} />} onClick={onAnother}>
              {COPY.another}
            </StickerButton>
          </div>
        )}
        <div className="flex flex-wrap gap-x-5 gap-y-2 font-sans text-small">
          <StickerLink to={`/unleash?creature=${encodeURIComponent(creatureId)}`} variant="ghost" size="md" icon={<Sigil name="unleash" size={18} />}>
            {COPY.reel}
          </StickerLink>
          <StickerLink to={`/codex?creature=${encodeURIComponent(creatureId)}`} variant="ghost" size="md" icon={<Sigil name="codex" size={18} />}>
            {COPY.codex}
          </StickerLink>
        </div>
      </div>
    </article>
  )
}

function Fact({ term, wide, children }: { term: string; wide?: boolean; children: ReactNode }) {
  return (
    <div className={cn('flex flex-col gap-1', wide && 'sm:col-span-2')}>
      <dt className="font-mono text-micro font-bold uppercase tracking-label text-void/65">{term}</dt>
      <dd className="font-sans text-small text-void">{children}</dd>
    </div>
  )
}

/* ───────────── rename ───────────── */

export function RenameDialog({ open, name, onClose, onSave }: { open: boolean; name: string; onClose: () => void; onSave: (name: string) => Promise<void> }) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>{open && <RenameForm name={name} onClose={onClose} onSave={onSave} />}</DialogContent>
    </Dialog>
  )
}

function RenameForm({ name, onClose, onSave }: { name: string; onClose: () => void; onSave: (name: string) => Promise<void> }) {
  const [value, setValue] = useState(name)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const trimmed = value.trim()
  const invalid = trimmed.length < 1 || trimmed.length > 60
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault()
        if (invalid) return
        setBusy(true)
        setError(null)
        try {
          await onSave(trimmed)
          onClose()
        } catch {
          setError('The name could not be saved.')
        } finally {
          setBusy(false)
        }
      }}
      className="flex flex-col gap-5"
    >
      <DialogHeader>
        <DialogTitle>Rename the creature</DialogTitle>
        <DialogDescription>Only the name changes. Its soul and its parents stay as they are.</DialogDescription>
      </DialogHeader>
      <Field label="Name" hint="1 to 60 characters." error={error ?? undefined}>
        <Input value={value} maxLength={60} onChange={(e) => setValue(e.target.value)} autoFocus />
      </Field>
      <DialogFooter>
        <StickerButton variant="ghost" onClick={onClose}>
          Keep the old name
        </StickerButton>
        <StickerButton type="submit" variant="secondary" loading={busy} loadingLabel="Saving…" disabled={invalid} disabledReason={invalid ? 'A name needs 1 to 60 characters.' : undefined}>
          Save the name
        </StickerButton>
      </DialogFooter>
    </form>
  )
}
