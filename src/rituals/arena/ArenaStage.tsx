import { useEffect, useRef, useState } from 'react'
import type { Creature, Emotion, Product } from '@shared/schemas'
import type { ArenaContestant, RoomView, Side } from '@shared/arena/protocol'
import { CreatureStage } from '@/components/creatures/CreatureStage'
import { Sigil } from '@/components/ui/Sigil'
import { Stamp } from '@/components/ui/Stamp'
import { cn } from '@/lib/utils'
import { reactionLine, type ArenaMoods } from '@/engine/arena/mood'
import { formatClock, remainingNow, roundPhase } from './arenaState'

/**
 * The face-off: two living creatures leaning in at each other across a lab table, a clock between them and a
 * speech bubble each. Their mood (smug, panicked, furious…) comes from the vote SHARE through moodsFor(), which only
 * reads the round; nothing on this stage can touch the count.
 * Without WebGL (or when a contestant is no longer in this Crypt) a plain nameplate stands in, so the arena still works.
 */
export interface Fighter {
  creature: Creature
  product: Product
}

export interface ArenaStageProps {
  view: RoomView
  a: Fighter | null
  b: Fighter | null
  moods: ArenaMoods
  /** server clock offset from the client reducer, for the countdown */
  offset: number
  reduced: boolean
}

export function ArenaStage({ view, a, b, moods, offset, reduced }: ArenaStageProps) {
  const round = view.round
  const closed = round?.status === 'closed'
  const winner = closed ? round.winner : null
  const dead = closed && round.winner === null

  return (
    <div className="relative isolate overflow-hidden rounded-panel border border-slab bg-void/70 shadow-[inset_0_2px_14px_rgb(0_0_0/0.55)]">
      {/* the table the two stand on */}
      <div aria-hidden className="absolute inset-x-0 bottom-0 h-[22%] bg-[linear-gradient(180deg,transparent,rgb(139_92_246/0.14))]" />
      <div aria-hidden className="absolute inset-x-6 bottom-[14%] h-px bg-rune" />

      <div className="relative grid min-h-[300px] grid-cols-2 items-end gap-0 pt-[5.5rem] sm:min-h-[380px] lg:min-h-[420px]">
        <Corner side="A" contestant={view.contestants[0]} fighter={a} emotion={moods.a} votes={round?.a ?? 0} winner={winner} dead={dead} closed={closed} reduced={reduced} />
        <Corner side="B" contestant={view.contestants[1]} fighter={b} emotion={moods.b} votes={round?.b ?? 0} winner={winner} dead={dead} closed={closed} reduced={reduced} />
      </div>

      <StageClock view={view} offset={offset} />

      <div className="pointer-events-none absolute inset-x-0 bottom-[30%] z-[3] flex justify-center">
        {dead ? (
          <Stamp tone="candy" size="lg" rotate={-5} animate={!reduced}>
            Dead heat
          </Stamp>
        ) : (
          <span className="grid size-14 place-items-center rounded-full border-[3px] border-bone bg-void font-display text-heading text-bone shadow-hard-sm" aria-hidden>
            VS
          </span>
        )}
      </div>
    </div>
  )
}

interface CornerProps {
  side: Side
  contestant: ArenaContestant
  fighter: Fighter | null
  emotion: Emotion
  votes: number
  winner: Side | null
  dead: boolean
  closed: boolean
  reduced: boolean
}

function Corner({ side, contestant, fighter, emotion, votes, winner, dead, closed, reduced }: CornerProps) {
  const won = winner === side
  const lost = closed && !dead && !won
  const line = useMoodLine(emotion, side === 'A' ? 1 : 2)
  const prev = useRef(votes)
  const [pokes, setPokes] = useState(0)
  // a vote landing on this side makes it react (count went up; a reset to 0 on a new round does not)
  useEffect(() => {
    if (votes > prev.current) setPokes((n) => n + 1)
    prev.current = votes
  }, [votes])
  const lean = side === 'A' ? 'origin-bottom-right' : 'origin-bottom-left'

  return (
    <div className={cn('relative flex h-full min-w-0 flex-col justify-end', side === 'A' ? 'pl-2 sm:pl-6' : 'pr-2 sm:pr-6')}>
      {/* speech bubble: a real caption of what the creature says about the vote */}
      <p
        aria-live="polite"
        className={cn(
          'relative z-[2] mx-1 mb-1 max-w-[15rem] rounded-card border-2 border-ink bg-bone px-3 py-2 text-small font-medium leading-snug text-void shadow-hard-sm',
          side === 'A' ? 'self-start' : 'self-end',
        )}
      >
        <span className="sr-only">{contestant.name} says: </span>
        {line}
        <span
          aria-hidden
          className={cn('absolute -bottom-[7px] size-3 rotate-45 border-b-2 border-r-2 border-ink bg-bone', side === 'A' ? 'left-8' : 'right-8')}
        />
      </p>

      <div
        className={cn(
          'relative aspect-[4/5] w-full transition-[transform,filter,opacity] duration-500 motion-off:transition-none',
          lean,
          !reduced && (side === 'A' ? 'rotate-[3deg]' : '-rotate-[3deg]'),
          won && !reduced && 'scale-[1.06]',
          lost && 'opacity-70 saturate-50',
        )}
      >
        {fighter ? (
          <div className="absolute inset-0">
            <CreatureStage
              creature={fighter.creature}
              product={fighter.product}
              emotion={emotion}
              interactive={false}
              pokeKey={pokes}
              quality="low"
              framing={{ align: 0.05, zoom: 1.2, padding: 0.03 }}
              className="size-full"
            />
          </div>
        ) : (
          <div className="absolute inset-4 grid place-items-center rounded-card border-2 border-dashed border-rune text-center">
            <div className="flex flex-col items-center gap-2 px-3">
              <Sigil name="specimen" size={40} strokeWidth={1.5} className="text-dust" />
              <p className="font-mono text-label uppercase text-ash">Not in this Crypt</p>
            </div>
          </div>
        )}
        {won && (
          <div className="absolute inset-x-0 top-[6%] z-[3] flex justify-center">
            <span
              className={cn(
                'rounded-sticker border-[3px] border-ink bg-ecto px-3 py-1.5 font-display text-heading uppercase leading-none text-void shadow-hard',
                !reduced && (side === 'A' ? '-rotate-6' : 'rotate-6'),
              )}
            >
              Winner
            </span>
          </div>
        )}
      </div>

      <div className={cn('relative z-[2] mb-3 mt-1 flex', side === 'A' ? 'justify-start' : 'justify-end')}>
        <div className="paper max-w-full rounded-stamp border-2 border-ink px-2.5 py-1.5 text-void shadow-hard-sm">
          <p className="truncate font-mono text-label font-bold uppercase tracking-label">
            {side}. {contestant.name}
          </p>
          {fighter && <p className="truncate font-mono text-micro uppercase opacity-75">{fighter.product.name}</p>}
        </div>
      </div>
    </div>
  )
}

/**
 * One line per mood CHANGE (not per vote), so the bubble does not flicker at 5 Hz.
 * The seed only moves when the emotion changes.
 */
function useMoodLine(emotion: Emotion, base: number): string {
  const [state, setState] = useState({ emotion, seed: base })
  useEffect(() => {
    setState((s) => (s.emotion === emotion ? s : { emotion, seed: s.seed + 3 }))
  }, [emotion])
  return reactionLine(state.emotion, state.seed)
}

/** The only part of the stage that ticks: a 4 Hz clock, so the creatures are not re-rendered with it. */
function StageClock({ view, offset }: { view: RoomView; offset: number }) {
  const open = view.round?.status === 'open'
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!open) return
    setNow(Date.now())
    const id = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(id)
  }, [open])

  const s = { view, offset }
  const phase = roundPhase(s, now)
  const remaining = remainingNow(s, now)
  const round = view.round
  return (
    <div className="pointer-events-none absolute inset-x-0 top-3 flex flex-col items-center gap-1.5">
      <div
        role="timer"
        aria-label={phase === 'open' ? `Time left in round: ${formatClock(remaining)}` : 'Round timer'}
        className={cn(
          'rounded-pill border-[3px] border-bone bg-void px-4 py-1 font-mono text-title font-bold tabular-nums leading-none shadow-hard-sm',
          phase === 'open' && remaining <= 10_000 ? 'text-candy' : 'text-bone',
          phase === 'waiting' && 'text-dust',
        )}
      >
        {phase === 'open' ? formatClock(remaining) : phase === 'counting' ? '0:00' : phase === 'closed' ? 'DONE' : '--:--'}
      </div>
      <p className="font-mono text-label uppercase tracking-label text-ash" aria-hidden>
        {phase === 'waiting' ? 'Waiting to begin' : phase === 'counting' ? 'Counting the votes' : phase === 'closed' ? `Round ${(round?.index ?? 0) + 1} over` : `Round ${(round?.index ?? 0) + 1} live`}
      </p>
    </div>
  )
}
