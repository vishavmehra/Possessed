import type { ComponentProps, ReactNode } from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { Check, X } from 'lucide-react'
import { cn } from '@/lib/utils'

/**
 * Chip / Tag — pill-shaped metadata and filters. Static by default; pass `pressed` to make it a toggle
 * (button + aria-pressed; selected = violet + check, never colour alone). `onRemove` adds a remove button.
 *
 *   <Chip tone="violet">Summoning</Chip>
 *   <Chip pressed={hook === 'shock'} onClick={() => setHook('shock')}>Shock</Chip>
 */
const chipVariants = cva(
  'inline-flex max-w-full items-center gap-1.5 rounded-pill border font-sans font-medium leading-none whitespace-nowrap transition-[background-color,color,border-color,box-shadow] duration-150 [&_svg]:size-[1.1em] [&_svg]:shrink-0',
  {
    variants: {
      tone: { neutral: '', ecto: '', violet: '', candy: '', blood: '', bone: '' },
      variant: { soft: '', solid: '', outline: 'bg-transparent' },
      size: { sm: 'h-6 px-2.5 text-[0.75rem]', md: 'h-8 px-3 text-small' },
    },
    compoundVariants: [
      { variant: 'soft', tone: 'neutral', className: 'border-slab bg-tomb text-ash' },
      { variant: 'soft', tone: 'ecto', className: 'border-ecto/30 bg-ecto/12 text-ecto' },
      { variant: 'soft', tone: 'violet', className: 'border-violet/40 bg-violet/16 text-[color-mix(in_oklab,var(--color-violet)_55%,var(--color-bone))]' },
      { variant: 'soft', tone: 'candy', className: 'border-candy/35 bg-candy/12 text-candy' },
      { variant: 'soft', tone: 'blood', className: 'border-blood/35 bg-blood/12 text-blood' },
      { variant: 'soft', tone: 'bone', className: 'border-bone/25 bg-bone/10 text-bone' },
      { variant: 'solid', tone: 'neutral', className: 'border-ink bg-ash text-void' },
      { variant: 'solid', tone: 'ecto', className: 'border-ink bg-ecto text-void' },
      { variant: 'solid', tone: 'violet', className: 'border-ink bg-violet text-void' },
      { variant: 'solid', tone: 'candy', className: 'border-ink bg-candy text-void' },
      { variant: 'solid', tone: 'blood', className: 'border-ink bg-blood text-void' },
      { variant: 'solid', tone: 'bone', className: 'paper border-ink text-void' },
      { variant: 'outline', tone: 'neutral', className: 'border-rune text-ash' },
      { variant: 'outline', tone: 'ecto', className: 'border-ecto/70 text-ecto' },
      { variant: 'outline', tone: 'violet', className: 'border-violet/80 text-[color-mix(in_oklab,var(--color-violet)_55%,var(--color-bone))]' },
      { variant: 'outline', tone: 'candy', className: 'border-candy/70 text-candy' },
      { variant: 'outline', tone: 'blood', className: 'border-blood/70 text-blood' },
      { variant: 'outline', tone: 'bone', className: 'border-bone/70 text-bone' },
    ],
    defaultVariants: { tone: 'neutral', variant: 'soft', size: 'md' },
  },
)

type ChipVariantProps = VariantProps<typeof chipVariants>

export interface ChipProps extends Omit<ComponentProps<'span'>, 'onClick'>, ChipVariantProps {
  icon?: ReactNode
  /** Makes the chip a toggle button with aria-pressed. */
  pressed?: boolean
  onClick?: () => void
  disabled?: boolean
  /** Adds a remove (×) button with an accessible label. */
  onRemove?: () => void
  removeLabel?: string
}

export function Chip({ tone, variant, size, icon, pressed, onClick, disabled, onRemove, removeLabel = 'Remove', className, children, ...rest }: ChipProps) {
  const toggle = pressed !== undefined || onClick !== undefined
  const classes = cn(
    chipVariants({ tone, variant, size }),
    toggle && 'cursor-pointer hover:border-bone/45 hover:text-bone active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50',
    pressed && 'border-violet bg-violet/22 text-bone shadow-[2px_2px_0_0_var(--color-violet)]',
    className,
  )
  const content = (
    <>
      {pressed ? <Check aria-hidden strokeWidth={2.5} /> : icon}
      <span className="truncate">{children}</span>
    </>
  )
  if (toggle) {
    return (
      <button type="button" className={classes} aria-pressed={pressed} onClick={onClick} disabled={disabled}>
        {content}
      </button>
    )
  }
  return (
    <span {...rest} className={classes}>
      {content}
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          aria-label={`${removeLabel} ${typeof children === 'string' ? children : ''}`.trim()}
          className="-mr-1 grid size-5 place-items-center rounded-full text-current/70 hover:bg-bone/15 hover:text-current"
        >
          <X className="size-3.5" strokeWidth={2.25} aria-hidden />
        </button>
      )}
    </span>
  )
}

export { chipVariants }
