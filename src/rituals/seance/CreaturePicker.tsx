import { getPersonality } from '@shared/personalities'
import { CreatureThumb } from '@/components/creatures/CreatureThumb'
import { DemoTag } from '@/components/ui/Stamp'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useCrypt } from '@/state/crypt'
import { cn } from '@/lib/utils'
import { COPY, cryptRowAria } from './copy'

export interface CreaturePickerProps {
  open: boolean
  onOpenChange(open: boolean): void
  seatedIds: ReadonlySet<string>
  /** false at four seats (or after the séance ended): every row is disabled with the reason */
  canAdd: boolean
  reason?: string
  onPick(creatureId: string): void
  /** Radix returns focus to a trigger; this dialog has none (it is opened from several places), so the owner puts it back. */
  onCloseAutoFocus?(event: Event): void
}

/** Every Crypt creature as a row. Seated ones say so; at four seats nothing can be added and the reason is stated, not implied. */
export function CreaturePicker({ open, onOpenChange, seatedIds, canAdd, reason, onPick, onCloseAutoFocus }: CreaturePickerProps) {
  const creatures = useCrypt((s) => s.creatures)
  const products = useCrypt((s) => s.products)
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[88dvh] overflow-hidden sm:max-w-xl" {...(onCloseAutoFocus ? { onCloseAutoFocus } : {})}>
        <DialogHeader>
          <DialogTitle>{COPY.pickerTitle}</DialogTitle>
          <DialogDescription>{COPY.pickerDescription}</DialogDescription>
        </DialogHeader>
        {!canAdd && reason && (
          <p role="status" className="rounded-control border border-candy/50 px-3 py-2 text-small text-candy">
            {reason}
          </p>
        )}
        {creatures.length === 0 ? (
          <p className="text-body text-ash">{COPY.pickerEmpty}</p>
        ) : (
          <ul className="-mr-2 grid max-h-[56dvh] grid-cols-[minmax(0,1fr)] gap-2 overflow-y-auto pr-2" aria-label={COPY.pickerTitle}>
            {creatures.map((c) => {
              const product = products[c.productId]
              if (!product) return null
              const seated = seatedIds.has(c.id)
              const blocked = seated || !canAdd
              const personality = getPersonality(c.personalityCardId)
              return (
                <li key={c.id}>
                  <button
                    type="button"
                    data-pick={c.id}
                    aria-disabled={blocked || undefined}
                    aria-label={cryptRowAria(c.name, personality.name, seated)}
                    onClick={() => {
                      if (blocked) return
                      onPick(c.id)
                    }}
                    className={cn(
                      'flex min-h-16 w-full items-center gap-3 rounded-panel border-2 bg-tomb/40 p-2.5 text-left outline-offset-2 transition-colors',
                      blocked ? 'cursor-not-allowed border-slab opacity-60' : 'border-rune hover:border-bone/60 hover:bg-tomb',
                    )}
                  >
                    <span className="block h-14 w-12 shrink-0">
                      <CreatureThumb creature={c} product={product} sleeping gaze={false} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="font-sans text-body font-semibold text-bone">{c.name}</span>
                        {c.isDemo && <DemoTag />}
                      </span>
                      <span className="block truncate font-mono text-label uppercase tracking-label text-ash">
                        {personality.name} · {product.name}
                      </span>
                    </span>
                    {seated && <span className="shrink-0 font-mono text-label font-bold uppercase tracking-label text-ecto">{COPY.atTheTable}</span>}
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  )
}
