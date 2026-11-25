import * as React from 'react'
import { ToggleGroup as ToggleGroupPrimitive, Toggle as TogglePrimitive } from 'radix-ui'
import { cn } from '@/lib/utils'

/*
 * shadcn/ui toggle + toggle-group (radix), re-skinned as a segmented lab switch: segments in a tray, the
 * active one is a violet-selected plate (selection = violet + weight, never colour alone).
 * Use for small discrete choices: language EN / HI / Hinglish, hook Question / Shock / Joke.
 */
const itemClass = cn(
  'inline-flex h-9 min-w-9 shrink-0 items-center justify-center gap-1.5 rounded-pill px-3.5 font-sans text-small font-medium text-ash transition-colors duration-150',
  'hover:text-bone disabled:pointer-events-none disabled:opacity-45 [&_svg]:size-4 [&_svg]:shrink-0',
  'data-[state=on]:bg-violet data-[state=on]:font-semibold data-[state=on]:text-void',
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-focus)',
)

function Toggle({ className, ...props }: React.ComponentProps<typeof TogglePrimitive.Root>) {
  return <TogglePrimitive.Root data-slot="toggle" className={cn(itemClass, 'border border-slab bg-crypt', className)} {...props} />
}

function ToggleGroup({ className, ...props }: React.ComponentProps<typeof ToggleGroupPrimitive.Root>) {
  return (
    <ToggleGroupPrimitive.Root
      data-slot="toggle-group"
      className={cn('inline-flex w-fit max-w-full items-center gap-1 overflow-x-auto rounded-pill border border-slab bg-crypt p-1', className)}
      {...props}
    />
  )
}

function ToggleGroupItem({ className, ...props }: React.ComponentProps<typeof ToggleGroupPrimitive.Item>) {
  return <ToggleGroupPrimitive.Item data-slot="toggle-group-item" className={cn(itemClass, className)} {...props} />
}

export { Toggle, ToggleGroup, ToggleGroupItem }
