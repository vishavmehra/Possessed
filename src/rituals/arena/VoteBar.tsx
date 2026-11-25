import { cn } from '@/lib/utils'
import { percentA } from './arenaState'

/**
 * VoteBar: the live head-to-head tube (same lab-gauge material as the kit's Meter, but two-sided because a vote
 * is a split, not a level). A = Ghost Violet on the left, B = Candy on the right. Colour is never the only cue:
 * names sit on their own side and the counts are written out.
 * Pure display: it is handed the counts the room reported and changes nothing.
 */
export interface VoteBarProps {
  a: number
  b: number
  nameA: string
  nameB: string
  /** the round is over: no live "leading" emphasis, the winner is announced elsewhere */
  final?: boolean
  size?: 'md' | 'lg'
  className?: string
}

export function VoteBar({ a, b, nameA, nameB, final = false, size = 'lg', className }: VoteBarProps) {
  const total = a + b
  const pctA = percentA({ a, b })
  const pctB = 100 - pctA
  const leader = a === b ? null : a > b ? 'A' : 'B'
  const label =
    total === 0
      ? `No votes yet. ${nameA} against ${nameB}.`
      : `${nameA} ${a} ${a === 1 ? 'vote' : 'votes'} (${pctA} percent). ${nameB} ${b} ${b === 1 ? 'vote' : 'votes'} (${pctB} percent).`

  return (
    <figure className={cn('flex flex-col gap-2', className)} aria-label="Vote split">
      <div className="flex items-end justify-between gap-4" aria-hidden>
        <Side name={nameA} count={a} pct={pctA} align="left" tone="violet" lead={!final && leader === 'A'} />
        <Side name={nameB} count={b} pct={pctB} align="right" tone="candy" lead={!final && leader === 'B'} />
      </div>
      <div
        role="img"
        aria-label={label}
        className={cn(
          'relative flex overflow-hidden rounded-pill border-[3px] border-bone bg-void shadow-hard-sm',
          size === 'lg' ? 'h-9' : 'h-6',
        )}
      >
        {total === 0 ? (
          <span className="absolute inset-0 bg-[repeating-linear-gradient(-45deg,var(--color-slab)_0_8px,var(--color-crypt)_8px_16px)]" />
        ) : (
          <>
            <span className="h-full bg-violet transition-[width] duration-300 ease-out motion-off:transition-none" style={{ width: `${pctA}%` }} />
            <span className="h-full bg-candy transition-[width] duration-300 ease-out motion-off:transition-none" style={{ width: `${pctB}%` }} />
          </>
        )}
        {/* the 50% line: where the lead changes hands */}
        <span className="absolute inset-y-0 left-1/2 w-[3px] -translate-x-1/2 bg-ink" />
      </div>
      <p className="sr-only" aria-live="polite">
        {final ? label : ''}
      </p>
    </figure>
  )
}

function Side({ name, count, pct, align, tone, lead }: { name: string; count: number; pct: number; align: 'left' | 'right'; tone: 'violet' | 'candy'; lead: boolean }) {
  return (
    <div className={cn('flex min-w-0 flex-col gap-0.5', align === 'right' && 'items-end text-right')}>
      <span className="max-w-full truncate font-mono text-label uppercase tracking-label text-ash">
        <span className={cn('mr-1.5 inline-block size-2.5 rounded-full border border-ink align-baseline', tone === 'violet' ? 'bg-violet' : 'bg-candy')} aria-hidden />
        {name}
      </span>
      <span className={cn('font-mono text-title tabular-nums leading-none', lead ? 'text-bone' : 'text-ash')}>
        {count}
        <span className="ml-2 text-small text-dust">{pct}%</span>
      </span>
    </div>
  )
}
