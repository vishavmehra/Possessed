import * as React from 'react'
import { Tabs as TabsPrimitive } from 'radix-ui'
import { cn } from '@/lib/utils'

/*
 * shadcn/ui tabs (radix), re-skinned. variant="tray" (default): a metal tray where the active tab is a bone
 * label stuck on it. variant="line": quiet underline tabs for filters (ecto bar, never colour alone: weight too).
 */
function Tabs({ className, orientation = 'horizontal', ...props }: React.ComponentProps<typeof TabsPrimitive.Root>) {
  return (
    <TabsPrimitive.Root
      data-slot="tabs"
      data-orientation={orientation}
      orientation={orientation}
      className={cn('group/tabs flex gap-4 data-[orientation=horizontal]:flex-col', className)}
      {...props}
    />
  )
}

function TabsList({ className, variant = 'tray', ...props }: React.ComponentProps<typeof TabsPrimitive.List> & { variant?: 'tray' | 'line' }) {
  return (
    <TabsPrimitive.List
      data-slot="tabs-list"
      data-variant={variant}
      className={cn(
        'group/tabs-list inline-flex w-fit max-w-full items-center overflow-x-auto',
        variant === 'tray' && 'gap-1 rounded-pill border border-slab bg-crypt p-1',
        variant === 'line' && 'gap-5 border-b border-slab',
        'group-data-[orientation=vertical]/tabs:flex-col group-data-[orientation=vertical]/tabs:items-stretch',
        className,
      )}
      {...props}
    />
  )
}

function TabsTrigger({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      data-slot="tabs-trigger"
      className={cn(
        'relative inline-flex shrink-0 items-center justify-center gap-2 font-sans text-small font-medium whitespace-nowrap transition-colors duration-150 disabled:pointer-events-none disabled:opacity-45 [&_svg]:size-4 [&_svg]:shrink-0',
        // tray
        'group-data-[variant=tray]/tabs-list:h-9 group-data-[variant=tray]/tabs-list:rounded-pill group-data-[variant=tray]/tabs-list:px-4',
        'group-data-[variant=tray]/tabs-list:text-ash group-data-[variant=tray]/tabs-list:hover:text-bone',
        'group-data-[variant=tray]/tabs-list:data-[state=active]:bg-bone group-data-[variant=tray]/tabs-list:data-[state=active]:font-semibold group-data-[variant=tray]/tabs-list:data-[state=active]:text-void',
        // line
        'group-data-[variant=line]/tabs-list:h-10 group-data-[variant=line]/tabs-list:px-0.5 group-data-[variant=line]/tabs-list:text-ash group-data-[variant=line]/tabs-list:hover:text-bone',
        'group-data-[variant=line]/tabs-list:data-[state=active]:font-semibold group-data-[variant=line]/tabs-list:data-[state=active]:text-bone',
        'after:absolute after:inset-x-0 after:-bottom-px after:h-[3px] after:rounded-pill after:bg-ecto after:opacity-0 after:transition-opacity group-data-[variant=line]/tabs-list:data-[state=active]:after:opacity-100',
        className,
      )}
      {...props}
    />
  )
}

function TabsContent({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Content>) {
  return <TabsPrimitive.Content data-slot="tabs-content" className={cn('flex-1 outline-none', className)} {...props} />
}

export { Tabs, TabsList, TabsTrigger, TabsContent }
