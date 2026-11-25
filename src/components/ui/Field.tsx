import { cloneElement, isValidElement, useId, type ReactElement, type ReactNode } from 'react'
import { TriangleAlert } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Label } from './input'

/**
 * Field — label above, hint below the label, error below the control (wired with aria-describedby +
 * aria-invalid). Pass exactly one control element as the child; Field injects id/aria props.
 *
 *   <Field label="Brand name" hint="Shown on reel end cards" error={errors.name} required>
 *     <Input value={name} onChange={…} />
 *   </Field>
 */
export interface FieldProps {
  label: ReactNode
  hint?: ReactNode
  error?: ReactNode
  required?: boolean
  /** extra element on the label row (e.g. a counter "42/140") */
  aside?: ReactNode
  className?: string
  children: ReactElement<Record<string, unknown>>
}

export function Field({ label, hint, error, required, aside, className, children }: FieldProps) {
  const id = useId()
  const controlId = (isValidElement(children) && (children.props.id as string | undefined)) || `${id}-control`
  const hintId = hint ? `${id}-hint` : undefined
  const errorId = error ? `${id}-error` : undefined
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined

  return (
    <div className={cn('flex flex-col gap-2', className)}>
      <div className="flex items-baseline justify-between gap-3">
        <Label htmlFor={controlId}>
          {label}
          {required && (
            <span className="font-mono text-micro uppercase text-dust" aria-hidden>
              required
            </span>
          )}
        </Label>
        {aside && <span className="font-mono text-micro text-dust tabular-nums">{aside}</span>}
      </div>
      {hint && (
        <p id={hintId} className="-mt-1 text-small text-ash">
          {hint}
        </p>
      )}
      {isValidElement(children)
        ? cloneElement(children, {
            id: controlId,
            'aria-describedby': describedBy,
            'aria-invalid': error ? true : undefined,
            'aria-required': required || undefined,
          })
        : children}
      {error && (
        <p id={errorId} className="flex items-start gap-1.5 text-small text-candy">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" strokeWidth={2} aria-hidden />
          <span>{error}</span>
        </p>
      )}
    </div>
  )
}
