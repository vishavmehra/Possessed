import type { ReactNode } from 'react'
import { RotateCcw, ShieldCheck, ShieldAlert, TriangleAlert, Skull } from 'lucide-react'
import { cn } from '@/lib/utils'
import { StickerButton } from './StickerButton'

/**
 * ErrorState — the four answers every failure owes the user (docs/03 §15.6):
 * what failed · is my data safe · what can I try · can I retry.
 * severity: recoverable → candy (most errors), fatal → blood (data loss / cannot continue). Never Blood Pop
 * for ordinary hiccups. Atmospheric copy is welcome in the title; the rest stays literal.
 *
 *   <ErrorState title="Export failed." whatFailed="The encoder stopped at frame 212."
 *     dataSafe="Your project is still available." suggestions={['Try a shorter reel']} onRetry={retry} />
 */
export interface ErrorStateProps {
  title: ReactNode
  whatFailed?: ReactNode
  /** true → "Your work is safe on this device." ; false → states nothing was saved ; node → custom copy */
  dataSafe?: boolean | ReactNode
  suggestions?: ReactNode[]
  onRetry?: () => void
  retryLabel?: string
  retrying?: boolean
  secondaryAction?: ReactNode
  severity?: 'recoverable' | 'fatal'
  /** technical code/detail, shown small in mono */
  code?: string
  /** announce assertively (role=alert). Default true; use false for errors present on first render. */
  announce?: boolean
  className?: string
}

export function ErrorState({
  title,
  whatFailed,
  dataSafe,
  suggestions,
  onRetry,
  retryLabel = 'Try again',
  retrying,
  secondaryAction,
  severity = 'recoverable',
  code,
  announce = true,
  className,
}: ErrorStateProps) {
  const fatal = severity === 'fatal'
  const safeCopy = dataSafe === true ? 'Your work is safe on this device.' : dataSafe === false ? 'Nothing from this attempt was saved.' : dataSafe

  return (
    <section
      role={announce ? 'alert' : undefined}
      className={cn('relative flex flex-col gap-4 rounded-panel border border-slab bg-crypt p-5 md:p-6', className)}
    >
      <div className="flex items-start gap-4">
        <span
          aria-hidden
          className={cn(
            'grid size-11 shrink-0 rotate-[-6deg] place-items-center rounded-sticker border-2 border-ink shadow-hard-sm',
            fatal ? 'bg-blood text-void' : 'bg-candy text-void',
          )}
        >
          {fatal ? <Skull className="size-5" strokeWidth={2} /> : <TriangleAlert className="size-5" strokeWidth={2} />}
        </span>
        <div className="flex min-w-0 flex-col gap-1">
          <p className={cn('font-mono text-label uppercase', fatal ? 'text-blood' : 'text-candy')}>{fatal ? 'Ritual failed' : 'Ritual interrupted'}</p>
          <h3 className="font-sans text-heading text-bone">{title}</h3>
          {whatFailed && <p className="text-body text-ash">{whatFailed}</p>}
        </div>
      </div>

      {(safeCopy || (suggestions && suggestions.length > 0)) && (
        <dl className="grid gap-3 border-t border-slab pt-4 sm:grid-cols-[auto_1fr] sm:gap-x-6">
          {safeCopy && (
            <>
              <dt className="flex items-center gap-2 font-mono text-label uppercase text-dust">
                {dataSafe === false ? <ShieldAlert className="size-4" strokeWidth={1.75} aria-hidden /> : <ShieldCheck className="size-4 text-ecto" strokeWidth={1.75} aria-hidden />}
                Your data
              </dt>
              <dd className="text-small text-bone">{safeCopy}</dd>
            </>
          )}
          {suggestions && suggestions.length > 0 && (
            <>
              <dt className="font-mono text-label uppercase text-dust">You can try</dt>
              <dd>
                <ul className="flex list-none flex-col gap-1.5 text-small text-bone">
                  {suggestions.map((s, i) => (
                    <li key={i} className="flex gap-2">
                      <span aria-hidden className="mt-[0.55em] size-1.5 shrink-0 rotate-45 bg-candy" />
                      <span>{s}</span>
                    </li>
                  ))}
                </ul>
              </dd>
            </>
          )}
        </dl>
      )}

      {(onRetry || secondaryAction) && (
        <div className="flex flex-wrap items-center gap-3 pt-1">
          {onRetry && (
            <StickerButton variant="secondary" icon={<RotateCcw strokeWidth={2} />} onClick={onRetry} loading={retrying} loadingLabel="Retrying…">
              {retryLabel}
            </StickerButton>
          )}
          {secondaryAction}
        </div>
      )}

      {code && <p className="font-mono text-micro uppercase text-dust">Code: {code}</p>}
    </section>
  )
}
