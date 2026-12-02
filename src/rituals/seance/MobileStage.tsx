import { useState, type CSSProperties } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { EllipsisVertical, Ghost, Moon, Plus, Scissors, Volume2, VolumeX } from 'lucide-react'
import { ArchetypeGlyph } from '@/cards/glyphs'
import { CreatureStage } from '@/components/creatures/CreatureStage'
import { CreatureThumb } from '@/components/creatures/CreatureThumb'
import { IconButton } from '@/components/ui/IconButton'
import { DemoTag } from '@/components/ui/Stamp'
import type { SeanceSession } from '@/engine/seance'
import type { VoiceHandle } from '@/engine/voice'
import { useReducedMotion } from '@/state/session'
import { cn } from '@/lib/utils'
import { COPY, mouthLabel, reactionText, seatAria, tableLabel } from './copy'
import { Dots, SeatMenu, StatusLine, type SeatHandlers } from './Seat'
import { TableArt, type FlameState } from './TableArt'
import { advanceInterrupt, initialInterruptTrack } from './stageInterrupt'
import { pickSpotlight } from './spotlight'
import type { BubbleView, PopView } from './stageState'
import type { SeatView } from './useSeanceTable'

const LANG: Record<string, string> = { en: 'en', hi: 'hi', hinglish: 'hi-Latn' }

/**
 * Vertical budget on a phone, so the stage, the avatar tray and the sticky moderator bar all fit one screen.
 * BAR is the sticky bar (`data-mobile-bar`), TRAY the avatar tiles, HEAD the page title row above the stage.
 */
const BAR = '4.5rem'
const TRAY = '7.5rem'
const HEAD = '8rem'
const STAGE_H = `min(62dvh, max(38dvh, calc(100dvh - var(--shell-inset-top) - var(--shell-inset-bottom) - ${BAR} - ${TRAY} - ${HEAD})))`

export interface MobileStageProps {
  session: SeanceSession
  seats: SeatView[]
  bubble: BubbleView | null
  pops: PopView[]
  speech: { id: string; handle: VoiceHandle } | null
  flame: FlameState
  canAdd: boolean
  handlers: SeatHandlers
  onSeat: () => void
}

/**
 * Phones: ONE live creature (the speaker, else whoever spoke last, else the first seat) large under a candle-lit table
 * strip, everyone else as a tray of tappable avatar tiles. One WebGL context instead of four; every tile is a real menu
 * button. The spotlight is never blank: a creature that is only thinking does not take the light.
 */
export function MobileStage({ session, seats, bubble, pops, speech, flame, canAdd, handlers, onSeat }: MobileStageProps) {
  const reduced = useReducedMotion()

  // the last speaker, remembered during render (set-state-during-render: no effect, no flicker)
  const [lastSpokeId, setLastSpokeId] = useState<string | null>(null)
  const speakingNow = seats.find((s) => s.speaking)
  if (speakingNow && speakingNow.id !== lastSpokeId) setLastSpokeId(speakingNow.id)
  const focusId = pickSpotlight(seats, lastSpokeId)
  const focus = seats.find((s) => s.id === focusId)

  // each false -> true flip of "someone is lining up to cut in" replays the flame gutter once
  const [track, setTrack] = useState(initialInterruptTrack)
  const interrupting = seats.some((s) => s.interrupting)
  const nextTrack = advanceInterrupt(track, interrupting)
  if (nextTrack !== track) setTrack(nextTrack)

  const others = seats.filter((s) => s.id !== focus?.id)
  const ended = session.status === 'ended'
  const paused = session.status === 'paused'
  const index = focus ? seats.indexOf(focus) : 0
  const mouth = focus && (focus.speaking || focus.sync) ? mouthLabel(focus.sync, focus.captionsOnly) : undefined
  const stageStyle = { '--mstage-h': STAGE_H, height: 'var(--mstage-h)', minHeight: '20rem' } as CSSProperties

  return (
    <div className="flex flex-col gap-3" style={{ paddingBottom: BAR }}>
      <div
        role="group"
        aria-label={tableLabel(seats.length)}
        data-seance-stage
        data-status={session.status}
        data-round={session.round}
        data-flame={flame}
        className="seance-stage relative overflow-hidden rounded-panel border border-slab bg-void/70 shadow-[inset_0_2px_14px_rgb(0_0_0/0.55)]"
        style={stageStyle}
      >
        <div
          aria-hidden
          className="seance-warmth pointer-events-none absolute inset-0 z-0"
          style={{ background: 'radial-gradient(70% 45% at 50% 88%, color-mix(in oklab, var(--color-candy) 22%, transparent), transparent 70%)' }}
        />
        {/* warm light behind the spotlight creature, lit while it speaks */}
        <div
          aria-hidden
          data-active={!!focus?.speaking}
          className="seance-speakerlight pointer-events-none absolute z-[5] -translate-x-1/2"
          style={{ left: '50%', bottom: '14%', width: 'min(100%, calc(var(--mstage-h) * 0.9))', height: 'calc(var(--mstage-h) * 0.78)' }}
        />
        {focus && (
          <div
            role="group"
            aria-label={seatAria(focus.name, focus.personalityName, focus.state)}
            aria-current={focus.speaking ? 'true' : undefined}
            data-seat-id={focus.id}
            data-speaking={focus.speaking}
            data-thinking={focus.thinking}
            data-sync={focus.sync ?? ''}
            data-voice-muted={focus.voiceMuted}
            data-hushed={focus.hushed}
            className="absolute inset-x-0 bottom-[17%] z-10 mx-auto"
            style={{ width: 'min(96%, calc(var(--mstage-h) * 0.6 * 1.05))', height: 'calc(var(--mstage-h) * 0.6)' }}
          >
            <div data-seat-figure className="absolute inset-0">
              <CreatureStage
                creature={focus.creature}
                product={focus.product}
                speech={focus.speaking && speech?.id === focus.id ? speech.handle : null}
                emotion={focus.emotion}
                sleeping={focus.sleeping}
                interactive={false}
                quality="low"
                framing={{ align: 0, padding: 0, zoom: 1.2 }}
                className="size-full"
              />
              {focus.thinking && (
                <span className="paper absolute left-1/2 top-[3%] -translate-x-1/2 rounded-pill border-2 border-ink px-2.5 py-1.5 text-void shadow-hard-sm" aria-hidden>
                  <Dots />
                </span>
              )}
            </div>
          </div>
        )}
        <TableArt
          flame={flame}
          lean={0}
          pulse={track.count}
          interrupting={interrupting}
          viewBox="0 395 1000 230"
          className="pointer-events-none absolute inset-x-0 bottom-0 z-20 h-[25%] w-full"
        />
        <div aria-hidden className="seance-vignette pointer-events-none absolute inset-0 z-[24]" />
        {/* the begin ritual fades this from near black (SeanceRoom animates it) */}
        <div aria-hidden className="seance-dim pointer-events-none absolute inset-0 z-[19] bg-void opacity-0" />

        {/* name plate and its menu, top left */}
        {focus && (
          <div className="absolute left-3 top-6 z-30 max-w-[46%] -rotate-1">
            <div className="paper relative flex items-start gap-1 rounded-stamp border-2 border-ink px-2.5 pb-1.5 pt-1.5 text-void shadow-hard-sm">
              {focus.isDemo && <DemoTag className="pointer-events-none absolute -top-[1.4rem] left-2" />}
              <div className="min-w-0 flex-1">
                <p className="line-clamp-2 font-sans text-small font-bold leading-tight">{focus.name}</p>
                <p className="mt-0.5 flex items-center gap-1 font-mono text-micro font-bold uppercase leading-none tracking-label text-void/75">
                  <ArchetypeGlyph name={focus.glyph} size={13} className="shrink-0" />
                  <span className="break-words">{focus.personalityName}</span>
                </p>
                <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1">
                  <StatusLine seat={focus} paused={paused} />
                  {focus.voiceMuted && (
                    <span className="inline-flex items-center gap-1 font-mono text-micro font-bold uppercase leading-none tracking-label text-void/75">
                      <VolumeX className="size-3" aria-hidden />
                      {COPY.seat.voiceMuted}
                    </span>
                  )}
                </div>
              </div>
              <SeatMenu seat={focus} index={index} count={seats.length} ended={ended} handlers={handlers}>
                <IconButton data-seat-menu={focus.id} label={COPY.seat.menu(focus.name)} icon={<EllipsisVertical />} size="sm" variant="ghost" className="-mr-1 -mt-0.5 shrink-0 coarse:after:absolute coarse:after:-inset-1 coarse:after:content-[''] [--sb-edge:transparent] [--sb-text:var(--color-void)]" />
              </SeatMenu>
            </div>
          </div>
        )}

        {/*
          Top-right band: the live caption, beside the nameplate and above the figure's centre, so the product face, the
          candle and the table strip stay visible while a creature speaks.
        */}
        <div aria-hidden className="pointer-events-none absolute right-3 top-6 z-40 flex w-[50%] flex-col items-end gap-2">
          <AnimatePresence>
            {bubble && (
              <motion.div
                key={bubble.entryId}
                className="seance-bubble paper w-full rounded-panel border-2 border-ink px-3 pb-2.5 pt-1.5 text-void shadow-hard-sm"
                data-cut={bubble.cut}
                data-jitter={bubble.cut && !reduced}
                data-bubble
                initial={reduced ? { opacity: 0 } : { opacity: 0, y: -8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, transition: { duration: 0.12 } }}
                transition={{ duration: reduced ? 0.12 : 0.24, delay: 0.1 }}
              >
                <p className="flex items-center gap-2 font-mono text-micro font-bold uppercase tracking-label text-void/70">
                  <span className="truncate">{seats.find((s) => s.id === bubble.speakerId)?.name}</span>
                  {bubble.cut && (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-pill border border-ink bg-candy px-1.5 py-[3px] leading-none text-void">
                      <Scissors className="size-3" aria-hidden />
                      {COPY.seat.cutOff}
                    </span>
                  )}
                </p>
                <p lang={bubble.lang ? LANG[bubble.lang] : undefined} className="mt-0.5 line-clamp-3 text-small leading-snug">
                  {bubble.text}
                </p>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* the honest lip-sync readout (AC7), on the table's left rim: clear of the candle, the nameplate and the product */}
        {mouth && (
          <p data-mouth-readout className="pointer-events-none absolute bottom-2 left-2 z-40 max-w-[34%] rounded-stamp bg-void/80 px-1.5 py-1 font-mono text-micro uppercase leading-tight tracking-label text-bone">
            {mouth}
          </p>
        )}

        {/* reaction stickers: a short column on the table's right rim, clear of the candle and of the creature's face and label */}
        <div aria-hidden className="pointer-events-none absolute bottom-2 right-2 z-40 flex w-[34%] flex-col items-end justify-end gap-1.5">
          <AnimatePresence>
            {pops.map((pop) => (
              <motion.span
                key={pop.id}
                initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.5, rotate: -10 }}
                animate={reduced ? { opacity: 1 } : { opacity: 1, scale: 1, rotate: 2 }}
                exit={{ opacity: 0, transition: { duration: 0.14 } }}
                className="paper w-full rounded-sticker border-2 border-ink px-2 py-1 text-center font-mono text-micro font-bold uppercase leading-tight tracking-label text-void shadow-hard-sm"
              >
                {reactionText(pop.creatureName, pop.label)}
              </motion.span>
            ))}
          </AnimatePresence>
        </div>
      </div>

      {/* the other seats: avatar tiles, all real menu buttons (44px or more) */}
      <ul className="-mx-1 flex items-stretch gap-2.5 overflow-x-auto px-1 pb-1 pt-1.5" aria-label="Other seats">
        {others.map((seat) => {
          const i = seats.indexOf(seat)
          // Label in Name: the tile's visible words first (Demo tag, name, state), then the personality and the menu hint
          const label = `${seat.isDemo ? 'Demo, ' : ''}${seat.name}, ${COPY.seat[seat.state]}. ${seat.personalityName}. ${COPY.seat.menu(seat.name)}`
          return (
            <li key={seat.id} className="flex shrink-0" data-seat-id={seat.id} data-speaking={seat.speaking} data-thinking={seat.thinking} data-hushed={seat.hushed} data-voice-muted={seat.voiceMuted}>
              <SeatMenu seat={seat} index={i} count={seats.length} ended={ended} handlers={handlers}>
                <button
                  type="button"
                  data-seat-menu={seat.id}
                  aria-label={label}
                  className={cn(
                    'relative flex min-h-11 min-w-11 w-[5.75rem] flex-col items-center gap-1 rounded-card border-2 bg-crypt p-1.5 text-bone outline-offset-2',
                    seat.speaking ? 'border-ecto' : 'border-slab',
                    (seat.sleeping || seat.hushed) && 'opacity-80',
                  )}
                >
                  <span className="relative block h-12 w-12 shrink-0">
                    <CreatureThumb creature={seat.creature} product={seat.product} sleeping={seat.sleeping} gaze={false} />
                  </span>
                  {/* the {' '} text nodes keep the tile's words apart: axe's Label-in-Name check joins sibling text with no separator */}
                  {seat.isDemo && <DemoTag className="pointer-events-none absolute -right-1 -top-2 z-10 scale-90" />}{' '}
                  <span className="line-clamp-2 w-full text-balance break-words text-center font-sans text-micro font-semibold leading-tight">{seat.name}</span>{' '}
                  <span className="mt-auto flex flex-wrap items-center justify-center gap-x-1 gap-y-0.5 text-center font-mono text-micro uppercase leading-tight tracking-label text-ash">
                    {seat.state === 'speaking' && <Volume2 className="size-3 shrink-0 text-ecto" aria-hidden />}
                    {seat.state === 'asleep' && <Moon className="size-3 shrink-0" aria-hidden />}
                    {seat.state === 'hushed' && <Ghost className="size-3 shrink-0" aria-hidden />}
                    {seat.state === 'thinking' ? <Dots /> : null}
                    <span>{COPY.seat[seat.state]}</span>
                  </span>
                </button>
              </SeatMenu>
            </li>
          )
        })}
        {seats.length < 4 && (
          <li className="flex shrink-0">
            <button
              type="button"
              onClick={onSeat}
              aria-disabled={!canAdd || undefined}
              data-empty-chair
              className="flex min-h-[5.4rem] w-[5.75rem] flex-col items-center justify-center gap-1 rounded-card border-2 border-dashed border-rune px-1 text-center font-mono text-micro font-bold uppercase leading-tight tracking-label text-ash outline-offset-2"
            >
              <Plus className="size-4" aria-hidden />
              {COPY.seatAChair}
            </button>
          </li>
        )}
      </ul>
    </div>
  )
}
