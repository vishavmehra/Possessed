import type { ComponentProps, ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { mergeRefs, useMagnetic } from './hooks'
import { WithTooltip } from './tooltip'
import type { StickerSize } from './StickerButton'

/**
 * IconButton — square sticker button with a REQUIRED accessible name (`label`), shown as a tooltip.
 * For toggles pass `pressed` (sets aria-pressed); keep `label` constant ("Mute sound") and let the icon
 * and pressed state show the current value.
 *
 *   <IconButton label="Mute sound" icon={muted ? <VolumeX /> : <Volume2 />} pressed={muted} onClick={toggle} />
 */
export interface IconButtonProps extends Omit<ComponentProps<'button'>, 'children' | 'aria-label'> {
  /** Accessible name + tooltip text. Required: an icon alone is not a label. */
  label: string
  icon: ReactNode
  variant?: 'ghost' | 'secondary' | 'primary' | 'danger'
  size?: StickerSize
  /** Toggle state → aria-pressed. */
  pressed?: boolean
  /** false hides the tooltip (the label is still announced). */
  tooltip?: boolean
  tooltipSide?: 'top' | 'right' | 'bottom' | 'left'
  magnetic?: boolean
}

export function IconButton({
  label,
  icon,
  variant = 'ghost',
  size = 'md',
  pressed,
  tooltip = true,
  tooltipSide = 'bottom',
  magnetic = false,
  className,
  type = 'button',
  ref,
  ...rest
}: IconButtonProps) {
  const mag = useMagnetic<HTMLButtonElement>(magnetic && !rest.disabled)
  return (
    <WithTooltip label={label} side={tooltipSide} disabled={!tooltip}>
      <button
        {...rest}
        {...mag.handlers}
        ref={mergeRefs(ref, mag.ref)}
        type={type}
        aria-label={label}
        aria-pressed={pressed}
        data-pressed={pressed == null ? undefined : String(pressed)}
        data-variant={variant}
        data-size={size}
        data-shape="square"
        className={cn('sb', className)}
      >
        <span className="sb__slab" aria-hidden />
        <span className="sb__face">{icon}</span>
      </button>
    </WithTooltip>
  )
}
