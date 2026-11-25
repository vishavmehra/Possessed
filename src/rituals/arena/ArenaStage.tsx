import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { motion } from 'motion/react'
import gsap from 'gsap'
import { useGSAP } from '@gsap/react'
import type { Creature, Emotion, Product } from '@shared/schemas'
import type { ArenaContestant, RoomView, Side } from '@shared/arena/protocol'
import { CreatureStage } from '@/components/creatures/CreatureStage'
import { GlitchText } from '@/components/ui/GlitchText'
import { Sigil } from '@/components/ui/Sigil'
import { DemoTag } from '@/components/ui/Stamp'
import { cn } from '@/lib/utils'
import { type ArenaMoods } from '@/engine/arena/mood'
import { gsapEase } from '@/styles/motion'
import { isDeadHeat, isSilent, leaderOf } from './arenaMoods'
import { formatClock, matchOverLine, remainingNow, roundPhase } from './arenaState'
import { roundEpoch, useMoodLine } from './useMoodLine'

/**
 * The face-off: two living creatures leaning in at each other across a lab table, lit by a candle each, a clock above
 * them and a speech bubble each. Their mood (smug, panicked, furious…) comes from the vote SHARE through arenaMoods(),
 * which only reads the round; nothing on this stage can touch the count. When a round closes the stage itself says who
 * won (a short burst; an opacity change under reduced motion), and when the last round closes it says who won the match.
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
  /** every round of the match has been played */
  matchOver?: boolean
  /** Midnight Strike is showing: both creatures turn Cursed (their face and body shaders) for the length of it */
  struck?: boolean
}

/** true under the sm breakpoint (640px): the stage frames the creatures lower there so the bubbles do not sit on the products */
function useNarrow(): boolean {
  const [narrow, setNarrow] = useState(() => typeof window !== 'undefined' && window.matchMedia('(max-width: 639px)').matches)
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 639px)')
    const on = () => setNarrow(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return narrow
}

/** sharper canvases on dense screens (phones), cheaper ones elsewhere */
const stageQuality = (): 'high' | 'low' => (typeof window !== 'undefined' && window.devicePixelRatio >= 2 ? 'high' : 'low')

export function ArenaStage({ view, a, b, moods, offset, reduced, matchOver = false, struck = false }: ArenaStageProps) {
  const round = view.round
  const closed = round?.status === 'closed'
  const winner = closed ? round.winner : null
  const silent = isSilent(round)
  const dead = isDeadHeat(round)
  const lead = closed ? winner : leaderOf(round)
  const epoch = roundEpoch(round)
  const names = [view.contestants[0].name, view.contestants[1].name] as const

  return (
    <div className="relative isolate overflow-hidden rounded-panel border-2 border-slab bg-void shadow-[inset_0_2px_18px_var(--color-ink)]">
      {/* light: a candle key on each corner (brighter for whoever is ahead), a cold rim from above, ectoplasm haze on the table line */}
      <div
        aria-hidden
        className={cn('absolute inset-0 transition-opacity duration-500 motion-off:transition-none', lead === 'A' ? 'opacity-100' : 'opacity-65')}
        style={{ background: 'radial-gradient(60% 75% at 14% 46%, color-mix(in oklab, var(--color-candy) 34%, transparent), transparent 74%)' }}
      />
      <div
        aria-hidden
        className={cn('absolute inset-0 transition-opacity duration-500 motion-off:transition-none', lead === 'B' ? 'opacity-100' : 'opacity-65')}
        style={{ background: 'radial-gradient(60% 75% at 86% 46%, color-mix(in oklab, var(--color-candy) 34%, transparent), transparent 74%)' }}
      />
      <div aria-hidden className="absolute inset-0" style={{ background: 'radial-gradient(46% 42% at 50% 0%, color-mix(in oklab, var(--color-violet) 30%, transparent), transparent 82%)' }} />
      {/* the table the two stand on */}
      <div aria-hidden className="absolute inset-x-0 bottom-0 h-[22%] border-t-2 border-rune bg-[linear-gradient(180deg,var(--color-crypt),var(--color-void))]" />
      <motion.div
        aria-hidden
        className="absolute -inset-x-[15%] bottom-[16%] h-[20%]"
        style={{ background: 'radial-gradient(50% 100% at 50% 100%, color-mix(in oklab, var(--color-ecto) 20%, transparent), transparent 80%)' }}
        animate={reduced ? undefined : { x: ['-4%', '4%'] }}
        transition={reduced ? undefined : { duration: 9, ease: 'easeInOut', repeat: Infinity, repeatType: 'reverse' }}
      />

      <div className={cn('relative grid min-h-[320px] grid-cols-2 items-end gap-0 pt-[6.5rem] sm:min-h-[420px] sm:pt-[7.5rem] lg:min-h-[max(480px,calc(100dvh-var(--shell-inset-top)-330px))] lg:pt-[8rem]', matchOver && 'pt-[10rem] sm:pt-[10rem] lg:pt-[10rem]')}>
        <Corner side="A" contestant={view.contestants[0]} opponent={names[1]} fighter={a} emotion={moods.a} votes={round?.a ?? 0} winner={winner} dead={dead} closed={closed} silent={silent} epoch={epoch} reduced={reduced} struck={struck} />
        <Corner side="B" contestant={view.contestants[1]} opponent={names[0]} fighter={b} emotion={moods.b} votes={round?.b ?? 0} winner={winner} dead={dead} closed={closed} silent={silent} epoch={epoch} reduced={reduced} struck={struck} />
      </div>

      {(a?.creature.isDemo || b?.creature.isDemo) && <DemoTag label="Demo creatures" className="absolute bottom-1 left-1/2 z-[3] -translate-x-1/2" />}

      <StageClock view={view} offset={offset}>
        {closed && round && <Verdict view={view} reduced={reduced} matchOver={matchOver} />}
      </StageClock>

      {!closed && (
        <div className="pointer-events-none absolute inset-x-0 bottom-[27%] z-[3] flex justify-center">
          <span className="grid size-12 place-items-center rounded-full border-[3px] border-bone bg-void font-display text-small text-bone shadow-hard-sm" aria-hidden>
            VS
          </span>
        </div>
      )}
    </div>
  )
}

interface CornerProps {
  side: Side
  contestant: ArenaContestant
  opponent: string
  fighter: Fighter | null
  emotion: Emotion
  votes: number
  winner: Side | null
  dead: boolean
  closed: boolean
  silent: boolean
  epoch: string
  reduced: boolean
  struck: boolean
}

function Corner({ side, contestant, opponent, fighter, emotion, votes, winner, dead, closed, silent, epoch, reduced, struck }: CornerProps) {
  const won = winner === side
  const lost = closed && !dead && !silent && !won
  const line = useMoodLine(emotion, side === 'A' ? 1 : 2, epoch, { opponent, silent, personality: fighter?.creature.personalityCardId })
  const prev = useRef(votes)
  const [pokes, setPokes] = useState(0)
  const [quality] = useState(stageQuality)
  const narrow = useNarrow()
  // a vote landing on this side makes it react (count went up; a reset to 0 on a new round does not)
  useEffect(() => {
    if (votes > prev.current) setPokes((n) => n + 1)
    prev.current = votes
  }, [votes])
  const lean = side === 'A' ? 'origin-bottom-right' : 'origin-bottom-left'
  // the stage reads cursedVariant every frame, so flipping it curses the live creature without rebuilding it
  const shownCreature = useMemo(() => (fighter && struck ? { ...fighter.creature, cursedVariant: true } : fighter?.creature), [fighter, struck])

  return (
    <div className={cn('relative flex h-full min-w-0 flex-col justify-end', side === 'A' ? 'pl-1 sm:pl-4' : 'pr-1 sm:pr-4')}>
      {/* speech bubble: a real caption of what the creature says, perched on the outer top corner of its art so it never covers the product */}
      <p
        className={cn(
          'absolute top-1 z-[4] w-max max-w-[10.5rem] sm:w-auto sm:max-w-[min(15rem,62%)] rounded-card border-2 border-ink bg-bone px-2.5 py-1.5 text-[0.8125rem] font-medium leading-snug text-void shadow-hard-sm sm:px-3 sm:py-2 sm:text-small',
          side === 'A' ? 'left-1 sm:left-3' : 'right-1 sm:right-3',
        )}
      >
        <span className="sr-only">{contestant.name} says: </span>
        {narrow ? <span className="line-clamp-3 block">{line}</span> : <GlitchText text={line} />}
        <span
          aria-hidden
          className={cn('absolute -bottom-[7px] size-3 rotate-45 border-b-2 border-r-2 border-ink bg-bone', side === 'A' ? 'left-8' : 'right-8')}
        />
      </p>

      <div
        className={cn(
          'relative aspect-[4/5] w-full lg:aspect-square transition-[transform,filter,opacity] duration-500 motion-off:transition-none',
          lean,
          !reduced && (side === 'A' ? 'rotate-[3deg]' : '-rotate-[3deg]'),
          won && !reduced && 'scale-[1.06]',
          lost && 'opacity-70 saturate-50',
        )}
      >
        {/* contact shadow on the table */}
        <div aria-hidden className="absolute inset-x-[10%] bottom-[2%] h-[7%] rounded-full bg-ink/85 blur-md" />
        {fighter ? (
          <div className="absolute inset-0">
            <CreatureStage
              creature={shownCreature ?? fighter.creature}
              product={fighter.product}
              emotion={emotion}
              interactive={false}
              pokeKey={pokes}
              quality={quality}
              framing={{ align: 0.05, zoom: narrow ? 0.88 : 1.3, padding: 0.02 }}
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
      </div>

      <div className={cn('relative z-[2] mb-9 mt-1 flex sm:mb-7', side === 'A' ? 'justify-start' : 'justify-end')}>
        <div className="paper relative min-w-0 max-w-full rounded-stamp border-2 border-ink px-2.5 py-1.5 text-void shadow-hard-sm">
          <p className="break-words font-mono text-label font-bold uppercase leading-tight tracking-label">
            {side}. {contestant.name}
          </p>
          {fighter && <p className="truncate font-mono text-micro uppercase leading-tight opacity-75 sm:whitespace-normal sm:break-words">{fighter.product.name}</p>}
          {won && (
            <span
              className={cn(
                side === 'A' ? 'left-1 sm:left-full sm:ml-3' : 'right-1 sm:right-full sm:mr-3',
                'absolute top-full mt-0.5 rounded-sticker border-[3px] border-ink bg-ecto px-2.5 py-1 font-display text-small uppercase leading-none text-void shadow-hard sm:bottom-0 sm:top-auto sm:mt-0',
                !reduced && (side === 'A' ? '-rotate-3' : 'rotate-3'),
              )}
            >
              Winner
            </span>
          )}
        </div>
      </div>
    </div>
  )
}

/** The announcement on the stage: a burst when the round closes. The Result panel beside the stage is the spoken version. */
function Verdict({ view, reduced, matchOver }: { view: RoomView; reduced: boolean; matchOver: boolean }) {
  const r = view.round!
  const root = useRef<HTMLDivElement>(null)
  const [na, nb] = [view.contestants[0].name, view.contestants[1].name]
  const winner = r.winner === 'A' ? na : r.winner === 'B' ? nb : null
  const silent = isSilent(r)
  const key = `${r.index}:${r.status}`

  useGSAP(
    () => {
      const plate = root.current?.querySelector('[data-plate]')
      const ring = root.current?.querySelector('[data-ring]')
      if (!plate) return
      if (reduced) {
        gsap.fromTo(plate, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.25, ease: gsapEase.linear })
        return
      }
      const tl = gsap.timeline()
      tl.fromTo(plate, { autoAlpha: 0, scale: 1.7, rotate: -7 }, { autoAlpha: 1, scale: 1, rotate: -2, duration: 0.45, ease: gsapEase.overshoot })
      if (ring && winner) tl.fromTo(ring, { autoAlpha: 0.8, scale: 0.4 }, { autoAlpha: 0, scale: 2.4, duration: 0.7, ease: gsapEase.out }, 0.05)
    },
    { scope: root, dependencies: [key, reduced] },
  )

  const heading = silent ? 'Nobody voted' : winner ? `${winner} takes round ${r.index + 1}` : 'Dead heat'
  const score = silent ? null : winner ? `${Math.max(r.a, r.b)} to ${Math.min(r.a, r.b)}` : `${r.a} all`

  return (
    <div ref={root} aria-hidden className="relative flex max-w-full flex-col items-center gap-1.5">
      <span data-ring className="pointer-events-none absolute left-1/2 top-1/2 size-24 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-ecto opacity-0" />
      <div
        data-plate
        className={cn(
          'relative flex max-w-[92%] items-baseline justify-center gap-x-3 gap-y-0 rounded-sticker border-[3px] border-ink px-4 py-1.5 text-center shadow-hard',
          winner ? 'bg-ecto text-void' : 'bg-bone text-void',
        )}
      >
        <span className="text-balance font-display text-small uppercase leading-tight">{heading}</span>
        {score && <span className="whitespace-nowrap font-mono text-label font-bold uppercase tracking-label">{score}</span>}
      </div>
      {matchOver && (
        <p className="max-w-[92%] text-balance rounded-stamp bg-void/80 px-3 py-1 font-mono text-label font-bold uppercase tracking-label text-bone">
          Match over. {matchOverLine(view.match, na, nb)}
        </p>
      )}
    </div>
  )
}

/** The only part of the stage that ticks: a 4 Hz clock, so the creatures are not re-rendered with it. */
function StageClock({ view, offset, children }: { view: RoomView; offset: number; children?: ReactNode }) {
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
  const urgent = phase === 'open' && remaining <= 10_000
  return (
    <div className="pointer-events-none absolute inset-x-0 top-3 z-[5] flex flex-col items-center gap-1.5 px-2">
      <div
        role="timer"
        aria-label={phase === 'open' ? `Time left in round: ${formatClock(remaining)}` : 'Round timer'}
        className={cn(
          'rounded-pill border-[3px] border-bone bg-void px-4 py-1 font-mono text-title font-bold tabular-nums leading-none shadow-hard-sm',
          phase === 'waiting' ? 'text-dust' : 'text-bone',
          // the last ten seconds: underlined (and blinking where motion is on); the underline is the cue under reduced motion
          urgent && 'underline decoration-4 underline-offset-[6px] animate-blink-led',
        )}
      >
        {phase === 'open' ? formatClock(remaining) : phase === 'counting' ? '0:00' : phase === 'closed' ? 'DONE' : '--:--'}
      </div>
      {children ?? (
        <p className="font-mono text-label uppercase tracking-label text-ash" aria-hidden>
          {phase === 'waiting' ? 'Waiting to begin' : phase === 'counting' ? 'Counting the votes' : `Round ${(round?.index ?? 0) + 1} live`}
        </p>
      )}
    </div>
  )
}
