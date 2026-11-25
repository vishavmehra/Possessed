import { forwardRef, type ReactNode } from 'react'
import { Plus, RotateCcw, Trash2, TriangleAlert } from 'lucide-react'
import {
  Chip,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  IconButton,
  Select,
  Sigil,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Stamp,
  StickerButton,
  Switch,
} from '@/components/ui'
import { cn } from '@/lib/utils'
import { SECTION_TITLES } from './copy'
import type { Problem } from './brandDraft'

/* ───────────────────────── switcher ───────────────────────── */

interface SwitcherProps {
  options: Array<{ id: string; name: string }>
  currentId: string
  isNew: boolean
  active: boolean
  onSelect: (id: string) => void
  onNew: () => void
  onToggleActive: (on: boolean) => void
  onDelete: () => void
}

export function BrandSwitcher({ options, currentId, isNew, active, onSelect, onNew, onToggleActive, onDelete }: SwitcherProps) {
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <div className="flex w-full items-center gap-3 sm:w-auto">
          <span id="brand-switcher-label" className="sr-only">
            Brand being edited
          </span>
          <Select value={currentId} onValueChange={onSelect}>
            <SelectTrigger id="brand-switcher" aria-labelledby="brand-switcher-label" className="w-56 max-w-full min-w-0 flex-1 sm:flex-none">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {options.map((o) => (
                <SelectItem key={o.id} value={o.id}>
                  {o.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <StickerButton variant="secondary" size="sm" icon={<Plus strokeWidth={2} />} onClick={onNew} className="coarse:min-h-11">
            <span className="sr-only sm:not-sr-only">New brand</span>
          </StickerButton>
          {!isNew && <IconButton label="Remove this brand" variant="ghost" icon={<Trash2 strokeWidth={2} />} onClick={onDelete} />}
        </div>
        <div className="flex items-center gap-3">
          <Switch id="brand-active" checked={active} disabled={isNew} onCheckedChange={onToggleActive} aria-describedby="brand-active-note" className="focus-visible:outline-solid" />
          <label htmlFor="brand-active" className="text-small font-semibold text-bone coarse:flex coarse:min-h-11 coarse:items-center">
            Rules every creature
          </label>
        </div>
      </div>
      <p id="brand-active-note" className={cn('max-w-[62ch] text-small text-dust', !isNew && 'hidden sm:block')}>
        {isNew ? 'Save the brand first, then switch this on.' : active ? 'Screens that read the active brand apply it.' : 'Off: no creature follows this brand yet.'}
      </p>
    </div>
  )
}

/* ───────────────────────── error summary ───────────────────────── */

export const ErrorSummary = forwardRef<HTMLDivElement, { problems: Problem[]; onPick: (p: Problem) => void }>(function ErrorSummary({ problems, onPick }, ref) {
  return (
    <div ref={ref} role="alert" tabIndex={-1} className="flex flex-col gap-3 rounded-panel border-2 border-candy bg-crypt p-5 outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-focus)">
      <p className="flex items-center gap-2 font-sans text-heading text-bone">
        <TriangleAlert className="size-5 shrink-0 text-candy" strokeWidth={2} aria-hidden />
        Fix {problems.length} {problems.length === 1 ? 'thing' : 'things'} before saving.
      </p>
      <ul className="flex list-none flex-col gap-1.5">
        {problems.map((p, i) => (
          <li key={`${p.fieldId}-${i}`}>
            <button type="button" onClick={() => onPick(p)} className="rounded-control text-left text-small text-bone underline decoration-candy decoration-2 underline-offset-4 hover:text-candy focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-focus)">
              <span className="font-mono text-micro uppercase tracking-label text-dust">{SECTION_TITLES[p.section]} </span>
              {p.message}
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
})

/* ───────────────────────── dialogs ───────────────────────── */

export function LeaveDialog({ open, name, onKeep, onLeave, onCloseAutoFocus }: { open: boolean; name: string; onKeep: () => void; onLeave: () => void; onCloseAutoFocus?: (e: Event) => void }) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onKeep()}>
      <DialogContent onCloseAutoFocus={onCloseAutoFocus}>
        <DialogHeader>
          <DialogTitle>Leave without saving?</DialogTitle>
          <DialogDescription className="text-body text-ash">{name ? `Your edits to ${name} are not saved yet.` : 'Your edits are not saved yet.'} If you leave, they are gone.</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <StickerButton variant="ghost" onClick={onLeave}>
            Leave
          </StickerButton>
          <StickerButton variant="secondary" onClick={onKeep} autoFocus>
            Keep editing
          </StickerButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function DeleteBrandDialog({ open, name, onCancel, onConfirm, onCloseAutoFocus }: { open: boolean; name: string; onCancel: () => void; onConfirm: () => void; onCloseAutoFocus?: (e: Event) => void }) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onCancel()}>
      <DialogContent onCloseAutoFocus={onCloseAutoFocus}>
        <DialogHeader>
          <DialogTitle>Remove this brand?</DialogTitle>
          <DialogDescription className="text-body text-ash">{name} stops guiding reels and the Ask test. You get five seconds to undo it.</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <StickerButton variant="ghost" onClick={onCancel} autoFocus>
            Cancel
          </StickerButton>
          <StickerButton variant="danger" icon={<Trash2 strokeWidth={2} />} onClick={onConfirm}>
            Remove
          </StickerButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/* ───────────────────────── action bar ───────────────────────── */

interface ActionBarProps {
  dirty: boolean
  saving: boolean
  example: boolean
  bound: boolean
  saved: boolean
  onSave: () => void
  onRevert: () => void
  /** mobile: the "Preview" opener with the live flag count */
  extra?: ReactNode
  /** one tight row above the dock: Save grows, Revert becomes an icon, status sits on its own thin line */
  compact?: boolean
  /** desktop only: the brand name written on the contract's signature line above Save */
  signer?: string
  className?: string
}

export function ActionBar({ dirty, saving, example, bound, saved, onSave, onRevert, extra, compact, signer, className }: ActionBarProps) {
  const status = (
    <div role="status" aria-live="polite" className={cn('flex items-center gap-2', compact ? 'min-h-6' : 'min-h-8')}>
      {example ? (
        <Chip size="sm" tone="violet">
          Example values. Nothing is saved yet.
        </Chip>
      ) : dirty ? (
        <Chip size="sm" tone="candy" variant="outline">
          Unsaved changes
        </Chip>
      ) : saved ? (
        <Chip size="sm" tone="ecto">
          Saved
        </Chip>
      ) : null}
      {bound && (
        <Stamp tone="ecto" animate rotate={-6}>
          Bound
        </Stamp>
      )}
      {!dirty && !example && <span className="font-mono text-micro uppercase tracking-label text-dust">No changes to save</span>}
    </div>
  )
  const save = (
    <StickerButton variant="primary" onClick={onSave} loading={saving} loadingLabel="Binding the rules…" disabled={!dirty} disabledReason="No changes to save" className={compact ? 'flex-1' : undefined}>
      Save brand
    </StickerButton>
  )
  if (compact) {
    return (
      <div className={cn('flex flex-col gap-2', className)}>
        {status}
        <div className="flex items-center gap-2.5">
          {save}
          {extra}
          <IconButton label="Revert changes" variant="secondary" icon={<RotateCcw strokeWidth={2} />} onClick={onRevert} disabled={!dirty} />
        </div>
      </div>
    )
  }
  return (
    <div className={cn('flex flex-col gap-3', className)}>
      {signer !== undefined && (
        <p className="flex min-w-0 items-end gap-3 border-b-2 border-dashed border-rune pb-1.5">
          <span className="shrink-0 font-mono text-label uppercase tracking-label text-dust">Binding for</span>
          <span className="min-w-0 flex-1 truncate font-sans text-heading font-semibold text-bone">{signer.trim() || 'An unnamed brand'}</span>
          <Sigil name="brand" size={22} aria-hidden className={cn('mb-0.5', dirty ? 'text-dust' : 'text-violet')} />
        </p>
      )}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {save}
        <StickerButton variant="ghost" onClick={onRevert} disabled={!dirty} disabledReason="Nothing to revert">
          Revert
        </StickerButton>
        {extra}
        {status}
      </div>
    </div>
  )
}
