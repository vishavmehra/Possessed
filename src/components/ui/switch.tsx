import * as React from 'react'
import { Switch as SwitchPrimitive } from 'radix-ui'
import { cn } from '@/lib/utils'

/* shadcn/ui switch (radix), re-skinned: a lab toggle — bone keycap in a tube that fills with ectoplasm. */
function Switch({ className, size = 'default', ...props }: React.ComponentProps<typeof SwitchPrimitive.Root> & { size?: 'sm' | 'default' }) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      data-size={size}
      className={cn(
        'peer group/switch relative inline-flex shrink-0 cursor-pointer items-center rounded-pill border-2 transition-[background-color,border-color] duration-150 outline-none',
        'focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-(--color-focus)',
        'data-[state=unchecked]:border-rune data-[state=unchecked]:bg-void data-[state=checked]:border-ink data-[state=checked]:bg-ecto',
        'disabled:cursor-not-allowed disabled:opacity-45',
        'data-[size=default]:h-7 data-[size=default]:w-12 data-[size=sm]:h-5 data-[size=sm]:w-9',
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className={cn(
          'pointer-events-none block rounded-full border-2 border-ink bg-bone shadow-[1px_2px_0_0_var(--color-ink)] transition-transform duration-200 ease-out',
          'group-data-[size=default]/switch:size-5 group-data-[size=sm]/switch:size-3.5',
          'data-[state=unchecked]:translate-x-0.5 group-data-[size=default]/switch:data-[state=checked]:translate-x-[22px] group-data-[size=sm]/switch:data-[state=checked]:translate-x-[16px]',
        )}
      />
    </SwitchPrimitive.Root>
  )
}

export { Switch }
