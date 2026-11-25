import type { ComponentProps } from 'react'

/** Text for assistive tech only (labels for icon-only UI, status context). Becomes visible on focus if focusable. */
export function VisuallyHidden({ className, ...props }: ComponentProps<'span'>) {
  return <span className={['sr-only', className].filter(Boolean).join(' ')} {...props} />
}
