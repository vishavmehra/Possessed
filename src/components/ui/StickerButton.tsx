import { useId, type ComponentProps, type ReactNode } from 'react'
import { Link, type LinkProps } from 'react-router'
import { cn } from '@/lib/utils'
import { useSfx } from '@/engine/audio'
import { mergeRefs, useMagnetic } from './hooks'
import { RitualSpinner } from './RitualLoader'

/**
 * StickerButton — the Possessed button: a die-cut glossy sticker on its backing slab. Pressing pushes the
 * face down into the slab (squash). Magnetic pull on fine pointers. One `primary` per screen.
 *
 *   <StickerButton onClick={summon} icon={<Sigil name="summon" />}>Summon specimen</StickerButton>
 *   <StickerButton variant="secondary" loading loadingLabel="Separating…">Separate</StickerButton>
 *   <StickerButton disabled disabledReason="Choose two creatures first">Stitch them together</StickerButton>
 *   <StickerLink to="/summon" size="lg">Summon your first specimen</StickerLink>
 */
export type StickerVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'special'
export type StickerSize = 'sm' | 'md' | 'lg'

interface StickerCommon {
  /** primary = ectoplasm (one per screen) · secondary · ghost · danger = destructive · special = ritual action (violet) */
  variant?: StickerVariant
  size?: StickerSize
  /** Stretch to the container width. */
  block?: boolean
  /** Leading icon (Lucide with strokeWidth 1.75, or a <Sigil/>). */
  icon?: ReactNode
  trailingIcon?: ReactNode
  /** Decorative magnetic pull (fine pointers only, off under reduced motion). Default true. */
  magnetic?: boolean
}

export interface StickerButtonProps extends StickerCommon, Omit<ComponentProps<'button'>, 'children'> {
  children?: ReactNode
  /** Shows the inline ritual spinner, sets aria-busy and blocks clicks. Keep the label meaningful. */
  loading?: boolean
  /** Label while loading (e.g. "Separating…"). Defaults to children. */
  loadingLabel?: ReactNode
  /**
   * Why the action is unavailable. With `disabled`, the button stays focusable (aria-disabled) and this
   * reason is exposed to assistive tech — use it for CTAs that unlock later ("Choose two creatures first").
   */
  disabledReason?: string
  /** Soft `uiPress` click on activation (respects mute). Turn off when the action plays its own sound (lever, summon). Default true. */
  sound?: boolean
}

function Inner({ icon, trailingIcon, children, loading }: { icon?: ReactNode; trailingIcon?: ReactNode; children?: ReactNode; loading?: boolean }) {
  return (
    <>
      <span className="sb__slab" aria-hidden />
      <span className="sb__face">
        {loading ? <RitualSpinner /> : icon}
        {children != null && children !== false && <span className="sb__label">{children}</span>}
        {!loading && trailingIcon}
      </span>
    </>
  )
}

export function StickerButton({
  variant = 'primary',
  size = 'md',
  block,
  icon,
  trailingIcon,
  magnetic = true,
  loading = false,
  loadingLabel,
  disabled,
  disabledReason,
  sound = true,
  className,
  children,
  onClick,
  type = 'button',
  ref,
  ...rest
}: StickerButtonProps) {
  const reasonId = useId()
  const play = useSfx()
  const soft = Boolean(disabled && disabledReason)
  const blocked = Boolean(disabled) || loading
  const mag = useMagnetic<HTMLButtonElement>(magnetic && !blocked)
  const describedBy = [rest['aria-describedby'], soft ? reasonId : undefined].filter(Boolean).join(' ') || undefined

  return (
    <button
      {...rest}
      {...mag.handlers}
      ref={mergeRefs(ref, mag.ref)}
      type={type}
      className={cn('sb', className)}
      data-variant={variant}
      data-size={size}
      data-block={block ? '' : undefined}
      data-loading={loading ? '' : undefined}
      disabled={disabled && !soft ? true : undefined}
      aria-disabled={soft || undefined}
      aria-busy={loading || undefined}
      aria-describedby={describedBy}
      onClick={(e) => {
        if (blocked) {
          e.preventDefault()
          return
        }
        if (sound) play('uiPress')
        onClick?.(e)
      }}
    >
      <Inner icon={icon} trailingIcon={trailingIcon} loading={loading}>
        {loading && loadingLabel != null ? loadingLabel : children}
      </Inner>
      {soft && (
        <span id={reasonId} className="sr-only">
          {disabledReason}
        </span>
      )}
    </button>
  )
}

export interface StickerLinkProps extends StickerCommon, Omit<LinkProps, 'children'> {
  children?: ReactNode
  ref?: React.Ref<HTMLAnchorElement>
}

/** Same sticker, rendered as a react-router <Link> for navigation CTAs. */
export function StickerLink({ variant = 'primary', size = 'md', block, icon, trailingIcon, magnetic = true, className, children, ref, ...rest }: StickerLinkProps) {
  const mag = useMagnetic<HTMLAnchorElement>(magnetic)
  return (
    <Link
      {...rest}
      {...mag.handlers}
      ref={mergeRefs(ref, mag.ref)}
      className={cn('sb', className)}
      data-variant={variant}
      data-size={size}
      data-block={block ? '' : undefined}
    >
      <Inner icon={icon} trailingIcon={trailingIcon}>
        {children}
      </Inner>
    </Link>
  )
}

/** Class recipe for rare cases that need the sticker look on a foreign element (e.g. a Radix trigger asChild). */
export const stickerClass = (variant: StickerVariant = 'primary') => ({ className: 'sb', 'data-variant': variant })

export { Inner as StickerInner }
