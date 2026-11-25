import { useState, type CSSProperties } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Scissors } from 'lucide-react'
import { Panel } from '@/components/ui/Panel'
import type { SeanceSession } from '@/engine/seance'
import type { VoiceHandle } from '@/engine/voice'
import { useReducedMotion } from '@/state/session'
import { cn } from '@/lib/utils'
import { COPY, tableLabel } from './copy'
import { SLOT_X, SEAT_W, feetY, leanFor, seatLayout, visibleEmptySlots } from './seatLayout'
import { EmptyChair, SeatSlot, type SeatHandlers } from './Seat'
import { advanceInterrupt, initialInterruptTrack } from './stageInterrupt'
import { TableArt, type FlameState } from './TableArt'
import type { BubbleView, PopView } from './stageState'
import type { SeatView } from './useSeanceTable'

const LANG: Record<string, string> = { en: 'en', hi: 'hi', hinglish: 'hi-Latn' }

/** Room kept clear beside the bubble for the compact topic placard (12rem wide plus a gutter). */
const PLACARD_ROOM = '13.5rem'

/**
 * The live caption: ONE bubble at a time (the current line), anchored over the speaker's head, never clipped at the edges.
 * It is decorative for assistive tech (aria-hidden): the transcript and the sr-only log carry every line.
 * `reserve` names the stage corner that holds the compact topic placard: the bubble gives that corner up and the tail
 * stays inside the bubble, pointing toward the speaker.
 */
export function SpeechBubble({ bubble, name, x, reserve = null }: { bubble: BubbleView | null; name: string; x: number; reserve?: 'left' | 'right' | null }) {
  const reduced = useReducedMotion()
  const W = reserve ? `min(36rem, calc(100% - ${PLACARD_ROOM}))` : 'min(36rem, 84%)'
  const minLeft = reserve === 'left' ? PLACARD_ROOM : '0%'
  const maxLeft = reserve === 'right' ? `calc(100% - ${W} - ${PLACARD_ROOM})` : `calc(100% - ${W})`
  const vars = {
    '--bw': W,
    '--bl': `clamp(${minLeft}, calc(${x}% - ${W} / 2), ${maxLeft})`,
  } as CSSProperties
  return (
    <div aria-hidden className="pointer-events-none absolute inset-x-0 top-[2.5%] z-40" style={vars}>
      <AnimatePresence>
        {bubble && (
          <motion.div
            key={bubble.entryId}
            className="absolute inset-x-0 top-0"
            initial={reduced ? { opacity: 0 } : { opacity: 0, y: 10, scale: 0.97 }}
            animate={reduced ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
            // the previous bubble leaves in 0.12 s and the next one waits for it: two bubbles never overlap
            exit={{ opacity: 0, transition: { duration: 0.12 } }}
            transition={{ duration: reduced ? 0.12 : 0.24, delay: 0.1, ease: [0.23, 1, 0.32, 1] }}
          >
            <div
              className="seance-bubble paper rounded-panel border-2 border-ink px-4 pb-3.5 pt-2.5 text-void shadow-hard"
              style={{ width: 'var(--bw)', marginLeft: 'var(--bl)' }}
              data-cut={bubble.cut}
              data-jitter={bubble.cut && !reduced}
              data-bubble
            >
              <p className="flex items-center gap-2 font-mono text-micro font-bold uppercase tracking-label text-void/70">
                {name}
                {bubble.cut && (
                  <span className="inline-flex items-center gap-1 rounded-pill border border-ink bg-candy px-1.5 py-[3px] leading-none text-void">
                    <Scissors className="size-3" aria-hidden />
                    {COPY.seat.cutOff}
                  </span>
                )}
              </p>
              <p lang={bubble.lang ? LANG[bubble.lang] : undefined} className="mt-1 text-body leading-snug">
                {bubble.text}
              </p>
            </div>
            <svg
              width="26"
              height="14"
              viewBox="0 0 26 14"
              className="-mt-[2px] block overflow-visible"
              style={{ marginLeft: `clamp(calc(var(--bl) + 14px), calc(${x}% - 13px), calc(var(--bl) + var(--bw) - 40px))` }}
            >
              <path d="M2 0 13 12 24 0" style={{ fill: 'var(--color-bone)', stroke: 'var(--color-ink)' }} strokeWidth="2.5" strokeLinejoin="round" />
              <path d="M4 0h18" style={{ stroke: 'var(--color-bone)' }} strokeWidth="4" />
            </svg>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

/**
 * The subject of the séance. Idle: a small taped note in the upper-left corner (never the biggest thing on the stage).
 * While a bubble is showing: a COMPACT note in the stage corner away from the speaker, two lines at most. The compact
 * note is decorative (aria-hidden): the topic is in the transcript and the moderator bar.
 */
function TopicPlacard({ topic, mode, side }: { topic: string; mode: 'idle' | 'compact' | null; side: 'left' | 'right' }) {
  const reduced = useReducedMotion()
  const compact = mode === 'compact'
  return (
    <AnimatePresence>
      {mode && (
        <motion.div
          key={mode}
          aria-hidden={compact || undefined}
          className={cn(
            'pointer-events-none absolute z-30 top-[3%]',
            compact ? 'w-[min(12rem,34%)]' : 'left-[2.5%] w-[min(18rem,34%)] -rotate-1',
            compact && (side === 'right' ? 'right-[2.5%] rotate-1' : 'left-[2.5%] -rotate-1'),
          )}
          initial={{ opacity: 0, y: reduced ? 0 : -6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, transition: { duration: 0.12 } }}
          transition={{ duration: reduced ? 0.12 : 0.24 }}
          data-topic-placard={mode}
        >
          <Panel variant="specimen" padding="sm" tape="top" className="text-left">
            <p className="font-mono text-micro font-bold uppercase tracking-label text-void/70">{COPY.moderator.topic}</p>
            <p className={cn('mt-0.5 font-semibold leading-snug', compact ? 'line-clamp-2 text-small' : 'line-clamp-3 text-small')}>{topic || COPY.moderator.topicEmptyPlacard}</p>
          </Panel>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

export interface TableStageProps {
  session: SeanceSession
  seats: SeatView[]
  speakingId: string | null
  bubble: BubbleView | null
  pops: PopView[]
  speech: { id: string; handle: VoiceHandle } | null
  flame: FlameState
  canAdd: boolean
  handlers: SeatHandlers
  onSeat: () => void
  className?: string
}

/** Desktop and tablet: a semicircle of up to four seats behind a round table, the active speaker lit by the candle. */
export function TableStage({ session, seats, speakingId, bubble, pops, speech, flame, canAdd, handlers, onSeat, className }: TableStageProps) {
  const placements = seatLayout(seats.map((s) => s.id), speakingId)
  const empties = visibleEmptySlots(seats.length)
  const speaker = seats.find((s) => s.id === bubble?.speakerId)
  const speakerX = speaker ? (placements.find((p) => p.id === speaker.id)?.x ?? 50) : 50
  const ended = session.status === 'ended'
  const paused = session.status === 'paused'

  // interruptions are counted during render (set-state-during-render, no effect): each false -> true flip replays the flame gutter once
  const interrupting = seats.some((s) => s.interrupting)
  const [track, setTrack] = useState(initialInterruptTrack)
  const nextTrack = advanceInterrupt(track, interrupting)
  if (nextTrack !== track) setTrack(nextTrack)

  // the speaker light keeps its last x while it fades out, so it never slides to the middle on its way out
  const [lightX, setLightX] = useState(speakerX)
  if (speaker && lightX !== speakerX) setLightX(speakerX)

  const placardMode = ended ? null : bubble ? (session.topic ? 'compact' : null) : 'idle'
  // the compact note takes the corner away from the speaker (the bubble leans toward the speaker)
  const placardSide = speakerX < 50 ? 'right' : 'left'

  return (
    <Panel variant="inset" padding="none" className={cn('relative overflow-hidden @container', className)}>
      <div
        role="group"
        aria-label={tableLabel(seats.length)}
        data-seance-stage
        data-status={session.status}
        data-round={session.round}
        data-flame={flame}
        tabIndex={-1}
        className="seance-stage relative mx-auto outline-none"
        style={{ aspectRatio: '8 / 5', width: 'min(100%, calc(var(--stage-h, 57dvh) * 1.6))' }}
      >
        {/* the candle's warmth: glow means live energy, so it exists only while the table is running */}
        <div
          aria-hidden
          className="seance-warmth pointer-events-none absolute inset-0 z-0"
          style={{ background: 'radial-gradient(60% 55% at 50% 84%, color-mix(in oklab, var(--color-candy) 20%, transparent), transparent 70%)' }}
        />
        {/* a warm light behind the active seat (behind every figure, z 10 and up); it follows the speaker's x */}
        <div
          aria-hidden
          className="seance-speakerlight pointer-events-none absolute z-[5]"
          data-active={!!speaker}
          style={{ left: `${lightX}%`, top: '46%', width: '42%', aspectRatio: '1', transform: 'translate(-50%, -50%)' }}
        />
        {seats.map((seat, i) => (
          <SeatSlot
            key={seat.id}
            seat={seat}
            placement={placements[i]!}
            index={i}
            count={seats.length}
            ended={ended}
            speech={speech?.id === seat.id ? speech.handle : null}
            pops={pops.filter((p) => p.creatureId === seat.id)}
            paused={paused}
            handlers={handlers}
          />
        ))}
        <TableArt flame={flame} lean={leanFor(speaker ? speakerX : null)} pulse={track.count} interrupting={interrupting} className="pointer-events-none absolute inset-0 z-20 size-full" />
        {empties.map((slot) => (
          <EmptyChair key={slot} x={SLOT_X[slot]!} y={feetY(SLOT_X[slot]!)} w={SEAT_W} disabled={!canAdd} reason={ended ? COPY.moderator.ended : COPY.tableFull} onSeat={onSeat} />
        ))}
        {/* the candle is the key light: the vignette darkens the edges (above creatures and table, below the begin dim and the place cards) */}
        <div aria-hidden className="seance-vignette pointer-events-none absolute inset-0 z-[24]" />
        <div aria-hidden className="seance-dim pointer-events-none absolute inset-0 z-[19] bg-void opacity-0" />
        <TopicPlacard topic={session.topic} mode={placardMode} side={placardSide} />
        <SpeechBubble bubble={bubble} name={speaker?.name ?? ''} x={speakerX} reserve={placardMode === 'compact' ? placardSide : null} />
      </div>
      {/* Place cards hang below the seats' feet (22% of the stage height above the stage bottom) and have a fixed text
          height. On a short stage (about 1024 wide) that is not enough room, so reserve the difference under the stage
          instead of letting the panel clip the speaker's status and mouth line. */}
      <div aria-hidden data-card-reserve style={{ height: 'max(0px, calc(8.75rem - min(10cqw, var(--stage-h, 57dvh) * 0.16)))' }} />
    </Panel>
  )
}
