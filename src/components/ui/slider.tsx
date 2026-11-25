import * as React from 'react'
import { Slider as SliderPrimitive } from 'radix-ui'
import { cn } from '@/lib/utils'

/*
 * shadcn/ui slider (radix), re-skinned: a calibrated tube with an ectoplasm fill and a bone keycap thumb.
 * Always pass an accessible name (aria-label or aria-labelledby; forwarded to the thumb, which carries role=slider)
 * and `getAriaValueText` for meaning ("Drama 80 of 100: theatrical"). `tone` recolours the fill (personality sliders).
 */
function Slider({
  className,
  defaultValue,
  value,
  min = 0,
  max = 100,
  tone = 'ecto',
  thumbLabel,
  getAriaValueText,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
  ...props
}: React.ComponentProps<typeof SliderPrimitive.Root> & {
  tone?: 'ecto' | 'violet' | 'candy' | 'blood'
  thumbLabel?: string
  /** aria-valuetext per thumb */
  getAriaValueText?: (value: number, index: number) => string
}) {
  const values = React.useMemo(() => (Array.isArray(value) ? value : Array.isArray(defaultValue) ? defaultValue : [min]), [value, defaultValue, min])
  const fill = { ecto: 'bg-ecto', violet: 'bg-violet', candy: 'bg-candy', blood: 'bg-blood' }[tone]
  return (
    <SliderPrimitive.Root
      data-slot="slider"
      defaultValue={defaultValue}
      value={value}
      min={min}
      max={max}
      className={cn(
        'relative flex w-full touch-none items-center select-none data-[disabled]:opacity-45',
        'data-[orientation=horizontal]:h-11 data-[orientation=vertical]:h-full data-[orientation=vertical]:min-h-44 data-[orientation=vertical]:w-11 data-[orientation=vertical]:flex-col',
        className,
      )}
      {...props}
    >
      <SliderPrimitive.Track
        data-slot="slider-track"
        className="relative grow overflow-hidden rounded-pill border-2 border-bone/70 bg-void shadow-[inset_0_2px_4px_rgb(0_0_0/0.6)] data-[orientation=horizontal]:h-3 data-[orientation=horizontal]:w-full data-[orientation=vertical]:h-full data-[orientation=vertical]:w-3"
      >
        <SliderPrimitive.Range data-slot="slider-range" className={cn('absolute data-[orientation=horizontal]:h-full data-[orientation=vertical]:w-full', fill)} />
      </SliderPrimitive.Track>
      {values.map((v, i) => (
        <SliderPrimitive.Thumb
          key={i}
          data-slot="slider-thumb"
          aria-label={thumbLabel ?? ariaLabel}
          aria-labelledby={thumbLabel || ariaLabel ? undefined : ariaLabelledBy}
          aria-valuetext={getAriaValueText?.(v, i)}
          className={cn(
            'block size-6 shrink-0 cursor-grab rounded-[7px] border-2 border-ink bg-bone shadow-[2px_2px_0_0_var(--color-ink)] transition-transform duration-150',
            'hover:-translate-y-px active:cursor-grabbing active:translate-y-px active:shadow-none',
            'focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-(--color-focus)',
          )}
        />
      ))}
    </SliderPrimitive.Root>
  )
}

export { Slider }
