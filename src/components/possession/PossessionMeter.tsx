import clsx from 'clsx'
import { usePossession } from '@/state/possession'
import { useReducedMotion } from '@/state/session'
import { THRESHOLDS } from '@/engine/possession/meter'

/** Compact header gauge. Mark: `data-possession-meter` is how <PossessionEffects/> finds it for the cursor pull. */
export function PossessionMeter({ className }: { className?: string }) {
  const value = usePossession((s) => s.value)
  const reduced = useReducedMotion()
  const fill = value >= 100 ? 'bg-blood' : value >= 80 ? 'bg-candy' : 'bg-ecto'

  return (
    <div
      role="meter"
      aria-label="Possession level"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={value}
      aria-valuetext={`${value} percent possessed`}
      data-possession-meter
      className={clsx(
        'inline-flex items-center gap-2 rounded-full border-[3px] border-bone bg-crypt py-1 pl-3 pr-2.5',
        'shadow-[3px_3px_0_0_var(--color-violet)]',
        className,
      )}
    >
      {/* very narrow phones: the caption steps aside so the Judge's Path tag never overlaps the gauge (aria-label still names it) */}
      <span aria-hidden className="font-mono text-[10px] uppercase leading-none tracking-[0.2em] text-bone/80 max-[389px]:hidden">
        Possessed
      </span>
      <span aria-hidden className="relative h-2.5 w-20 overflow-hidden rounded-full border-2 border-bone/70 bg-void sm:w-28">
        <span
          className={clsx('absolute inset-y-0 left-0', fill, !reduced && 'transition-[width] duration-500 ease-out')}
          style={{ width: `${value}%` }}
        />
        {THRESHOLDS.slice(0, 2).map((t) => (
          <span key={t} className="absolute inset-y-0 w-px bg-bone/60" style={{ left: `${t}%` }} />
        ))}
      </span>
      <span aria-hidden className="min-w-[2.5ch] text-right font-mono text-xs font-bold tabular-nums text-ecto">
        {value}
      </span>
    </div>
  )
}
