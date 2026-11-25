import { useEffect, useRef, useState } from 'react'
import { motion } from 'motion/react'
import { cn } from '@/lib/utils'
import { duration } from '@/styles/motion'
import { useReducedMotion } from '@/state/session'
import { percentA } from './arenaState'

/**
 * VoteBar: the live head-to-head tube (same lab-gauge material as the kit's Meter, but two-sided because a vote
 * is a split, not a level). A = Ghost Violet on the left, B = Candy on the right. Colour is never the only cue:
 * names sit on their own side and the counts are written out.
 * It is a `role="meter"` (A's votes out of all votes) with a spoken summary as its value text.
 * Each vote lights the seam for an instant; a change of lead is written out for a moment. Both are real events
 * read from the counts the room reported. Under reduced motion the seam flash is an opacity change and the written
 * cue stays. Pure display: it is handed the counts and changes nothing.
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
  const reduced = useReducedMotion()
  const total = a + b
  const pctA = percentA({ a, b })
  const pctB = pctA === null ? null : 100 - pctA
  const leader = a === b ? null : a > b ? 'A' : 'B'
  const label =
    total === 0
      ? `No votes yet. ${nameA} against ${nameB}.`
      : `${nameA} ${a} ${a === 1 ? 'vote' : 'votes'} (${pctA} percent). ${nameB} ${b} ${b === 1 ? 'vote' : 'votes'} (${pctB} percent).`

  // a vote landed (total went up; a reset to 0 for a new round does not count)
  const prevTotal = useRef(total)
  const [ping, setPing] = useState(0)
  // the lead changed hands (from one side to the other, not from level)
  const prevLeader = useRef(leader)
  const [flip, setFlip] = useState<string | null>(null)
  useEffect(() => {
    if (total > prevTotal.current) setPing((n) => n + 1)
    prevTotal.current = total
  }, [total])
  useEffect(() => {
    const was = prevLeader.current
    prevLeader.current = leader
    if (final || !was || !leader || was === leader) return
    setFlip(`${leader === 'A' ? nameA : nameB} takes the lead`)
    const t = setTimeout(() => setFlip(null), 2200)
    return () => clearTimeout(t)
  }, [leader, final, nameA, nameB])

  return (
    <figure className={cn('flex flex-col gap-2', className)} aria-label="Vote split">
      <div className="flex items-end justify-between gap-4" aria-hidden>
        <Side name={nameA} count={a} pct={pctA} align="left" tone="violet" lead={!final && leader === 'A'} />
        <Side name={nameB} count={b} pct={pctB} align="right" tone="candy" lead={!final && leader === 'B'} />
      </div>
      <div
        role="meter"
        aria-label="Votes for the first creature"
        aria-valuemin={0}
        aria-valuemax={Math.max(total, 1)}
        aria-valuenow={a}
        aria-valuetext={label}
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
        {/* the seam: where the two sides meet. It lights up for an instant on every vote. */}
        <span
          aria-hidden
          className="absolute inset-y-0 w-[3px] -translate-x-1/2 bg-ink transition-[left] duration-300 ease-out motion-off:transition-none"
          style={{ left: `${pctA ?? 50}%` }}
        />
        {ping > 0 && (
          <motion.span
            key={ping}
            aria-hidden
            className="absolute inset-y-0 w-3 -translate-x-1/2 bg-ecto"
            style={{ left: `${pctA ?? 50}%` }}
            initial={{ opacity: 0.95, scaleX: reduced ? 1 : 2.2 }}
            animate={{ opacity: 0, scaleX: 1 }}
            transition={{ duration: reduced ? duration.card : duration.panel, ease: 'easeOut' }}
          />
        )}
      </div>
      <p className="min-h-5 font-mono text-label uppercase tracking-label text-ecto" aria-hidden>
        {flip ?? ''}
      </p>
    </figure>
  )
}

function Side({ name, count, pct, align, tone, lead }: { name: string; count: number; pct: number | null; align: 'left' | 'right'; tone: 'violet' | 'candy'; lead: boolean }) {
  return (
    <div className={cn('flex min-w-0 flex-col gap-0.5', align === 'right' && 'items-end text-right')}>
      <span className="max-w-full truncate font-mono text-label uppercase tracking-label text-ash">
        <span className={cn('mr-1.5 inline-block size-2.5 rounded-full border border-ink align-baseline', tone === 'violet' ? 'bg-violet' : 'bg-candy')} aria-hidden />
        {name}
      </span>
      <span className={cn('font-mono text-title tabular-nums leading-none', lead ? 'text-bone' : 'text-ash')}>
        {count}
        {pct !== null && <span className="ml-2 text-small text-dust">{pct}%</span>}
      </span>
    </div>
  )
}
