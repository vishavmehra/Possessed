import * as React from 'react'
import { XIcon } from 'lucide-react'
import { Dialog as SheetPrimitive } from 'radix-ui'
import { cn } from '@/lib/utils'

/*
 * shadcn/ui sheet (radix dialog), re-skinned: a crypt slab with a bone lip and a grab handle on
 * bottom sheets. Motion comes from components.css ([data-slot=sheet-content][data-side]).
 */
function Sheet(props: React.ComponentProps<typeof SheetPrimitive.Root>) {
  return <SheetPrimitive.Root data-slot="sheet" {...props} />
}

function SheetTrigger(props: React.ComponentProps<typeof SheetPrimitive.Trigger>) {
  return <SheetPrimitive.Trigger data-slot="sheet-trigger" {...props} />
}

function SheetClose(props: React.ComponentProps<typeof SheetPrimitive.Close>) {
  return <SheetPrimitive.Close data-slot="sheet-close" {...props} />
}

function SheetPortal(props: React.ComponentProps<typeof SheetPrimitive.Portal>) {
  return <SheetPrimitive.Portal data-slot="sheet-portal" {...props} />
}

function SheetOverlay({ className, ...props }: React.ComponentProps<typeof SheetPrimitive.Overlay>) {
  return <SheetPrimitive.Overlay data-slot="sheet-overlay" className={cn('fixed inset-0 z-(--z-modal) bg-void/72', className)} {...props} />
}

type Side = 'top' | 'right' | 'bottom' | 'left'

function SheetContent({
  className,
  children,
  side = 'right',
  showCloseButton = true,
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Content> & { side?: Side; showCloseButton?: boolean }) {
  return (
    <SheetPortal>
      <SheetOverlay />
      <SheetPrimitive.Content
        data-slot="sheet-content"
        data-side={side}
        className={cn(
          'fixed z-(--z-modal) flex flex-col gap-4 bg-crypt text-bone outline-none',
          side === 'right' && 'inset-y-0 right-0 h-full w-[min(88vw,420px)] border-l-[3px] border-bone shadow-[-6px_0_0_0_var(--color-ink)]',
          side === 'left' && 'inset-y-0 left-0 h-full w-[min(88vw,420px)] border-r-[3px] border-bone shadow-[6px_0_0_0_var(--color-ink)]',
          side === 'top' && 'inset-x-0 top-0 max-h-[85dvh] rounded-b-dialog border-b-[3px] border-bone',
          side === 'bottom' &&
            'inset-x-0 bottom-0 max-h-[88dvh] rounded-t-dialog border-t-[3px] border-bone pb-[env(safe-area-inset-bottom)] shadow-[0_-6px_0_0_var(--color-ink)]',
          className,
        )}
        {...props}
      >
        {side === 'bottom' && <span aria-hidden className="mx-auto mt-2.5 h-1.5 w-12 shrink-0 rounded-pill bg-rune" />}
        {children}
        {showCloseButton && (
          <SheetPrimitive.Close className="absolute top-3.5 right-3.5 grid size-10 place-items-center rounded-control border border-rune text-ash transition-colors hover:border-bone/50 hover:text-bone">
            <XIcon className="size-4" strokeWidth={2} />
            <span className="sr-only">Close</span>
          </SheetPrimitive.Close>
        )}
      </SheetPrimitive.Content>
    </SheetPortal>
  )
}

function SheetHeader({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="sheet-header" className={cn('flex flex-col gap-1 px-5 pt-4 pr-16', className)} {...props} />
}

function SheetFooter({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="sheet-footer" className={cn('mt-auto flex flex-col gap-2 p-5', className)} {...props} />
}

function SheetTitle({ className, ...props }: React.ComponentProps<typeof SheetPrimitive.Title>) {
  return <SheetPrimitive.Title data-slot="sheet-title" className={cn('font-display text-title text-bone', className)} {...props} />
}

function SheetDescription({ className, ...props }: React.ComponentProps<typeof SheetPrimitive.Description>) {
  return <SheetPrimitive.Description data-slot="sheet-description" className={cn('text-small text-ash', className)} {...props} />
}

export { Sheet, SheetTrigger, SheetClose, SheetContent, SheetHeader, SheetFooter, SheetTitle, SheetDescription }
