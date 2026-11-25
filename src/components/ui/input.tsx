import * as React from 'react'
import { Label as LabelPrimitive } from 'radix-ui'
import { cn } from '@/lib/utils'

/*
 * shadcn/ui input, textarea and label, re-skinned: recessed wells with a bone hairline, ecto caret and
 * focus ring; invalid = candy edge + aria-invalid (pair with Field's error text, never colour alone).
 */
const fieldBase = cn(
  'w-full min-w-0 rounded-control border-2 border-rune bg-void/80 px-3.5 text-body text-bone shadow-[inset_0_2px_6px_rgb(0_0_0/0.45)] transition-[border-color,background-color] duration-150',
  'placeholder:text-dust hover:border-bone/35 focus-visible:border-bone/70 focus-visible:bg-void focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-focus)',
  'disabled:cursor-not-allowed disabled:border-slab disabled:bg-slab/40 disabled:text-dust',
  'aria-invalid:border-candy aria-invalid:focus-visible:outline-candy',
)

function Input({ className, type = 'text', ...props }: React.ComponentProps<'input'>) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        fieldBase,
        'h-11 file:mr-3 file:h-8 file:rounded-[6px] file:border-0 file:bg-bone file:px-3 file:font-sans file:text-small file:font-semibold file:text-void',
        className,
      )}
      {...props}
    />
  )
}

function Textarea({ className, ...props }: React.ComponentProps<'textarea'>) {
  return <textarea data-slot="textarea" className={cn(fieldBase, 'field-sizing-content min-h-24 py-2.5 leading-relaxed', className)} {...props} />
}

function Label({ className, ...props }: React.ComponentProps<typeof LabelPrimitive.Root>) {
  return (
    <LabelPrimitive.Root
      data-slot="label"
      className={cn('flex items-center gap-2 font-sans text-small font-semibold text-bone select-none peer-disabled:opacity-50', className)}
      {...props}
    />
  )
}

export { Input, Textarea, Label }
