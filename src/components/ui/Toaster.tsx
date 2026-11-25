import type { ReactNode } from 'react'
import { Toaster as SonnerToaster, toast } from 'sonner'
import { Check, Info, Skull, TriangleAlert } from 'lucide-react'
import { RitualSpinner } from './RitualLoader'

/**
 * Toasts (sonner, re-skinned as stuck-on specimen notes). Mounted once by the AppShell.
 * Import `toast` from here, never from 'sonner' directly, so the look stays consistent.
 *
 *   toast.success('Creature saved')
 *   toast.error('Export failed.', { description: 'Your project is still available.' })
 *   toastUndo('Dramatic Diva was exorcised.', () => resurrect())   // 5 s resurrection window
 */
export function Toaster() {
  return (
    <SonnerToaster
      position="bottom-right"
      offset={{ bottom: 24, right: 24 }}
      mobileOffset={{ bottom: 'calc(var(--shell-inset-bottom) + 12px)', left: 12, right: 12 }}
      gap={12}
      visibleToasts={4}
      style={{ zIndex: 'var(--z-toast)' } as React.CSSProperties}
      icons={{
        success: <Check className="size-4" strokeWidth={2.5} />,
        error: <Skull className="size-4" strokeWidth={2} />,
        warning: <TriangleAlert className="size-4" strokeWidth={2} />,
        info: <Info className="size-4" strokeWidth={2} />,
        loading: <RitualSpinner />,
      }}
      toastOptions={{
        unstyled: true,
        classNames: {
          toast:
            'group pointer-events-auto flex w-full items-start gap-3 rounded-panel border-2 border-bone/85 bg-crypt p-4 pr-5 font-sans text-bone shadow-[5px_5px_0_0_var(--color-ink)] sm:w-[372px]',
          icon: 'mt-0.5 grid size-7 shrink-0 place-items-center rounded-sticker border-2 border-ink bg-bone text-void shadow-hard-sm',
          content: 'flex min-w-0 flex-1 flex-col gap-1',
          title: 'text-small font-semibold leading-snug text-bone',
          description: 'text-small leading-snug text-ash',
          actionButton:
            'ml-auto shrink-0 self-center rounded-sticker border-2 border-ink bg-ecto px-3 py-1.5 font-sans text-[0.75rem] font-bold uppercase tracking-[0.06em] text-void shadow-[3px_3px_0_0_var(--color-bone)] transition-transform active:translate-x-[3px] active:translate-y-[3px] active:shadow-none',
          cancelButton:
            'ml-auto shrink-0 self-center rounded-sticker border border-rune px-3 py-1.5 font-sans text-[0.75rem] font-semibold uppercase tracking-[0.06em] text-ash hover:text-bone',
          closeButton: 'text-ash hover:text-bone',
          success: '[&_[data-icon]]:bg-ecto',
          error: 'border-blood/90 [&_[data-icon]]:bg-blood',
          warning: 'border-candy/90 [&_[data-icon]]:bg-candy',
          info: '[&_[data-icon]]:bg-violet',
        },
      }}
    />
  )
}

/** A toast with an Undo action and a fixed window (default 5 s, the Exorcise resurrection window). */
export function toastUndo(message: ReactNode, onUndo: () => void, opts: { duration?: number; description?: ReactNode } = {}) {
  return toast(message, {
    duration: opts.duration ?? 5000,
    description: opts.description,
    action: { label: 'Undo', onClick: onUndo },
  })
}

export { toast }
