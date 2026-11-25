import * as React from 'react'
import { RadioGroup as RadioGroupPrimitive } from 'radix-ui'
import { cn } from '@/lib/utils'

/* shadcn/ui radio-group (radix), re-skinned: bone rings; the chosen one holds a violet core (selection = violet). */
function RadioGroup({ className, ...props }: React.ComponentProps<typeof RadioGroupPrimitive.Root>) {
  return <RadioGroupPrimitive.Root data-slot="radio-group" className={cn('grid gap-3', className)} {...props} />
}

function RadioGroupItem({ className, ...props }: React.ComponentProps<typeof RadioGroupPrimitive.Item>) {
  return (
    <RadioGroupPrimitive.Item
      data-slot="radio-group-item"
      className={cn(
        'grid aspect-square size-5 shrink-0 place-items-center rounded-full border-2 border-bone/70 bg-void transition-colors',
        'hover:border-bone data-[state=checked]:border-violet focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-(--color-focus)',
        'disabled:cursor-not-allowed disabled:opacity-45 aria-invalid:border-candy',
        className,
      )}
      {...props}
    >
      <RadioGroupPrimitive.Indicator data-slot="radio-group-indicator" className="size-2.5 rounded-full bg-violet" />
    </RadioGroupPrimitive.Item>
  )
}

export { RadioGroup, RadioGroupItem }
