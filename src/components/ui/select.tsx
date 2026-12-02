import * as React from 'react'
import { CheckIcon, ChevronDownIcon, ChevronUpIcon } from 'lucide-react'
import { Select as SelectPrimitive } from 'radix-ui'
import { cn } from '@/lib/utils'

/* shadcn/ui select (radix), re-skinned: recessed trigger like Input; menu = crypt slab, violet-selected rows. */
/*
 * Radix's Root renders no element, so the id and aria props that <Field> (or any wrapper) injects into its child would
 * be dropped and the trigger would have no label. Forward them to the trigger instead: the combobox is named by its
 * <label htmlFor> and carries the hint/error ids.
 */
type TriggerAria = Pick<React.ComponentProps<'button'>, 'id' | 'aria-describedby' | 'aria-invalid' | 'aria-required'>
const TriggerAriaContext = React.createContext<TriggerAria>({})

function Select({ id, 'aria-describedby': describedBy, 'aria-invalid': invalid, 'aria-required': required, ...props }: React.ComponentProps<typeof SelectPrimitive.Root> & TriggerAria) {
  const aria = React.useMemo(() => ({ id, 'aria-describedby': describedBy, 'aria-invalid': invalid, 'aria-required': required }), [id, describedBy, invalid, required])
  return (
    <TriggerAriaContext.Provider value={aria}>
      <SelectPrimitive.Root data-slot="select" {...props} />
    </TriggerAriaContext.Provider>
  )
}

function SelectGroup(props: React.ComponentProps<typeof SelectPrimitive.Group>) {
  return <SelectPrimitive.Group data-slot="select-group" {...props} />
}

function SelectValue(props: React.ComponentProps<typeof SelectPrimitive.Value>) {
  return <SelectPrimitive.Value data-slot="select-value" {...props} />
}

function SelectTrigger({ className, size = 'default', children, ...props }: React.ComponentProps<typeof SelectPrimitive.Trigger> & { size?: 'sm' | 'default' }) {
  const aria = React.useContext(TriggerAriaContext)
  return (
    <SelectPrimitive.Trigger
      {...aria}
      data-slot="select-trigger"
      data-size={size}
      className={cn(
        'flex w-full items-center justify-between gap-2 rounded-control border-2 border-rune bg-void/80 px-3.5 text-body text-bone whitespace-nowrap shadow-[inset_0_2px_6px_rgb(0_0_0/0.45)] transition-colors',
        'hover:border-bone/35 focus-visible:border-bone/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-focus)',
        'disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-candy data-[placeholder]:text-dust data-[size=default]:h-11 data-[size=sm]:h-9',
        '*:data-[slot=select-value]:line-clamp-1 *:data-[slot=select-value]:flex *:data-[slot=select-value]:items-center *:data-[slot=select-value]:gap-2 [&_svg]:shrink-0',
        className,
      )}
      {...props}
    >
      {children}
      <SelectPrimitive.Icon asChild>
        <ChevronDownIcon className="size-4 text-ash" strokeWidth={2} />
      </SelectPrimitive.Icon>
    </SelectPrimitive.Trigger>
  )
}

function SelectContent({ className, children, position = 'popper', ...props }: React.ComponentProps<typeof SelectPrimitive.Content>) {
  return (
    <SelectPrimitive.Portal>
      <SelectPrimitive.Content
        data-slot="select-content"
        position={position}
        className={cn(
          'relative z-(--z-popover) max-h-(--radix-select-content-available-height) min-w-[8rem] origin-(--radix-select-content-transform-origin) overflow-x-hidden overflow-y-auto',
          'rounded-panel border-2 border-bone/80 bg-crypt text-bone shadow-[5px_5px_0_0_var(--color-ink)]',
          position === 'popper' && 'w-full min-w-(--radix-select-trigger-width) data-[side=bottom]:translate-y-1.5 data-[side=top]:-translate-y-1.5',
          className,
        )}
        {...props}
      >
        <SelectScrollUpButton />
        <SelectPrimitive.Viewport className="p-1.5">{children}</SelectPrimitive.Viewport>
        <SelectScrollDownButton />
      </SelectPrimitive.Content>
    </SelectPrimitive.Portal>
  )
}

function SelectLabel({ className, ...props }: React.ComponentProps<typeof SelectPrimitive.Label>) {
  return <SelectPrimitive.Label data-slot="select-label" className={cn('px-2.5 py-1.5 font-mono text-micro uppercase text-dust', className)} {...props} />
}

function SelectItem({ className, children, ...props }: React.ComponentProps<typeof SelectPrimitive.Item>) {
  return (
    <SelectPrimitive.Item
      data-slot="select-item"
      className={cn(
        'relative flex min-h-10 w-full cursor-default items-center gap-2 rounded-control py-2 pr-9 pl-2.5 text-small outline-hidden select-none',
        'focus:bg-tomb data-[disabled]:pointer-events-none data-[disabled]:opacity-45 data-[state=checked]:font-semibold [&_svg]:size-4 [&_svg]:shrink-0',
        className,
      )}
      {...props}
    >
      <span className="absolute right-2.5 flex size-4 items-center justify-center">
        <SelectPrimitive.ItemIndicator>
          <CheckIcon className="text-violet" strokeWidth={2.5} />
        </SelectPrimitive.ItemIndicator>
      </span>
      <SelectPrimitive.ItemText>{children}</SelectPrimitive.ItemText>
    </SelectPrimitive.Item>
  )
}

function SelectSeparator({ className, ...props }: React.ComponentProps<typeof SelectPrimitive.Separator>) {
  return <SelectPrimitive.Separator data-slot="select-separator" className={cn('-mx-1.5 my-1.5 h-px bg-slab', className)} {...props} />
}

function SelectScrollUpButton({ className, ...props }: React.ComponentProps<typeof SelectPrimitive.ScrollUpButton>) {
  return (
    <SelectPrimitive.ScrollUpButton data-slot="select-scroll-up-button" className={cn('flex items-center justify-center py-1 text-ash', className)} {...props}>
      <ChevronUpIcon className="size-4" />
    </SelectPrimitive.ScrollUpButton>
  )
}

function SelectScrollDownButton({ className, ...props }: React.ComponentProps<typeof SelectPrimitive.ScrollDownButton>) {
  return (
    <SelectPrimitive.ScrollDownButton data-slot="select-scroll-down-button" className={cn('flex items-center justify-center py-1 text-ash', className)} {...props}>
      <ChevronDownIcon className="size-4" />
    </SelectPrimitive.ScrollDownButton>
  )
}

export { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectScrollDownButton, SelectScrollUpButton, SelectSeparator, SelectTrigger, SelectValue }
