import * as React from 'react'
import { Tooltip as TooltipPrimitive } from 'radix-ui'
import { cn } from '@/lib/utils'

/*
 * shadcn/ui tooltip (radix), re-skinned: a bone specimen label with an ink keyline and hard shadow.
 * The AppShell mounts one <TooltipProvider>; a Tooltip rendered outside it (error screens, tests) gets
 * its own provider instead of throwing.
 */
const InProvider = React.createContext(false)

function TooltipProvider({ delayDuration = 260, skipDelayDuration = 220, ...props }: React.ComponentProps<typeof TooltipPrimitive.Provider>) {
  return (
    <InProvider.Provider value>
      <TooltipPrimitive.Provider data-slot="tooltip-provider" delayDuration={delayDuration} skipDelayDuration={skipDelayDuration} {...props} />
    </InProvider.Provider>
  )
}

function Tooltip(props: React.ComponentProps<typeof TooltipPrimitive.Root>) {
  const inProvider = React.useContext(InProvider)
  const root = <TooltipPrimitive.Root data-slot="tooltip" {...props} />
  return inProvider ? root : <TooltipProvider>{root}</TooltipProvider>
}

function TooltipTrigger(props: React.ComponentProps<typeof TooltipPrimitive.Trigger>) {
  return <TooltipPrimitive.Trigger data-slot="tooltip-trigger" {...props} />
}

function TooltipContent({ className, sideOffset = 8, children, ...props }: React.ComponentProps<typeof TooltipPrimitive.Content>) {
  return (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Content
        data-slot="tooltip-content"
        sideOffset={sideOffset}
        className={cn(
          'paper z-(--z-popover) w-fit max-w-64 origin-(--radix-tooltip-content-transform-origin) rounded-stamp border-2 border-ink px-2.5 py-1.5',
          'font-mono text-micro font-bold uppercase leading-snug tracking-label text-balance text-void shadow-hard-sm',
          className,
        )}
        {...props}
      >
        {children}
      </TooltipPrimitive.Content>
    </TooltipPrimitive.Portal>
  )
}

/** Convenience: wrap any focusable element with a label tooltip. */
function WithTooltip({
  label,
  side = 'top',
  children,
  disabled,
}: {
  label: React.ReactNode
  side?: 'top' | 'right' | 'bottom' | 'left'
  children: React.ReactElement
  disabled?: boolean
}) {
  if (disabled) return children
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side={side}>{label}</TooltipContent>
    </Tooltip>
  )
}

export { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider, WithTooltip }
