import type { CSSProperties, ReactNode } from 'react'
import { Link } from 'react-router'
import { AnimatePresence, motion } from 'motion/react'
import { Armchair, EllipsisVertical, Ghost, Moon, Pause, Plus, VolumeX } from 'lucide-react'
import { ArchetypeGlyph } from '@/cards/glyphs'
import { CreatureStage } from '@/components/creatures/CreatureStage'
import { IconButton } from '@/components/ui/IconButton'
import { DemoTag } from '@/components/ui/Stamp'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import type { VoiceHandle } from '@/engine/voice'
import { useReducedMotion } from '@/state/session'
import { spring } from '@/styles/motion'
import { cn } from '@/lib/utils'
import { COPY, mouthLabel, reactionText, seatAria } from './copy'
import { POP_BOTTOM, POP_INNER, SEAT_ASPECT, cardGapCqw, popSide, type SeatPlacement } from './seatLayout'
import type { SeatView } from './useSeanceTable'
import type { PopView } from './stageState'

export interface SeatHandlers {
  onCue(id: string): void
  onVoiceMute(id: string, on: boolean): void
  onHush(id: string, on: boolean): void
  onMove(id: string, dir: -1 | 1): void
  onRemove(id: string): void
}

/* ───────────────────────── the menu (keyboard path for every pointer gesture) ───────────────────────── */

export function SeatMenu({ seat, index, count, ended, handlers, children }: { seat: SeatView; index: number; count: number; ended: boolean; handlers: SeatHandlers; children: ReactNode }) {
  const { name, id } = seat
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-[15rem]">
        <DropdownMenuLabel className="px-2.5 py-1.5 font-mono text-label uppercase tracking-label text-dust">{name}</DropdownMenuLabel>
        <DropdownMenuItem inset disabled={ended || seat.hushed} onSelect={() => handlers.onCue(id)}>
          {COPY.seat.giveFloor(name)}
        </DropdownMenuItem>
        <DropdownMenuCheckboxItem checked={seat.voiceMuted} onCheckedChange={(on) => handlers.onVoiceMute(id, on === true)}>
          {seat.voiceMuted ? COPY.seat.unmuteVoice(name) : COPY.seat.muteVoice(name)}
        </DropdownMenuCheckboxItem>
        <DropdownMenuCheckboxItem checked={seat.hushed} disabled={ended} onCheckedChange={(on) => handlers.onHush(id, on === true)}>
          {seat.hushed ? COPY.seat.unhush(name) : COPY.seat.hush(name)}
        </DropdownMenuCheckboxItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem inset disabled={ended || index === 0} onSelect={() => handlers.onMove(id, -1)}>
          {COPY.seat.moveLeft(name)}
        </DropdownMenuItem>
        <DropdownMenuItem inset disabled={ended || index === count - 1} onSelect={() => handlers.onMove(id, 1)}>
          {COPY.seat.moveRight(name)}
        </DropdownMenuItem>
        <DropdownMenuItem inset asChild>
          <Link to={`/possess/${id}`}>{COPY.seat.openStudio}</Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem inset variant="destructive" disabled={ended} onSelect={() => handlers.onRemove(id)}>
          {COPY.seat.remove(name)}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/* ───────────────────────── badges (icon + text, never colour alone) ───────────────────────── */

/**
 * `paused` only changes the words of a speaking seat (the table is on hold, nobody is talking): the badge goes neutral and
 * carries a Pause icon, so "Speaking" is never claimed while the table is paused. `data-speaking` on the seat is untouched.
 */
export function StatusLine({ seat, paused = false }: { seat: SeatView; paused?: boolean }) {
  const onHold = paused && seat.state === 'speaking'
  const text = onHold ? COPY.seat.paused : COPY.seat[seat.state]
  const Icon = onHold ? Pause : seat.state === 'asleep' ? Moon : seat.state === 'hushed' ? Ghost : null
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 font-mono text-micro font-bold uppercase leading-none tracking-label',
        seat.state === 'speaking' && !onHold && 'rounded-pill border border-ink bg-ecto px-1.5 py-[3px] text-void',
        onHold && 'rounded-pill border border-ink bg-slab px-1.5 py-[3px] text-bone',
        seat.state === 'thinking' && 'rounded-pill border border-ink bg-violet px-1.5 py-[3px] text-void',
        seat.state === 'hushed' && 'rounded-pill border border-candy bg-candy/20 px-1.5 py-[3px] text-[color-mix(in_oklab,var(--color-candy)_55%,var(--color-ink))]',
        (seat.state === 'listening' || seat.state === 'asleep') && 'text-void/70',
      )}
    >
      {Icon && <Icon className="size-3" aria-hidden />}
      {text}
      {seat.state === 'thinking' && <Dots className="ml-0.5" />}
    </span>
  )
}

export function Dots({ className }: { className?: string }) {
  return (
    <span className={cn('inline-flex items-end gap-[3px]', className)} aria-hidden>
      <span className="seance-dot size-[4px] rounded-full bg-current" />
      <span className="seance-dot size-[4px] rounded-full bg-current" />
      <span className="seance-dot size-[4px] rounded-full bg-current" />
    </span>
  )
}

/**
 * A reaction sticker hangs OUTSIDE the figure: beside the head, on the shoulder side `popSide` picks, with its inner edge at
 * POP_INNER percent of the seat width and its foot at POP_BOTTOM percent of the seat height. The product label, the face
 * and the eyes sit in the middle of the box, so the sticker never covers them. (Positions only: Motion owns the transform.)
 */
function PopSticker({ pop, side }: { pop: PopView; side: 'left' | 'right' }) {
  const reduced = useReducedMotion()
  const tilt = side === 'right' ? 3 : -3
  const anchor: CSSProperties = side === 'right' ? { left: `${POP_INNER}%` } : { right: `${POP_INNER}%` }
  return (
    <motion.span
      aria-hidden
      initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.4, rotate: -tilt * 4 }}
      animate={reduced ? { opacity: 1 } : { opacity: 1, scale: 1, rotate: tilt }}
      exit={{ opacity: 0, transition: { duration: 0.14 } }}
      transition={spring.snappy}
      style={{ ...anchor, bottom: `${POP_BOTTOM}%` }}
      className="paper pointer-events-none absolute z-[35] w-max max-w-[9.5rem] rounded-sticker border-2 border-ink px-2 py-1 text-center font-mono text-micro font-bold uppercase leading-tight tracking-label text-void shadow-hard-sm"
    >
      {reactionText(pop.creatureName, pop.label)}
    </motion.span>
  )
}

/* ───────────────────────── a seated creature on the arc ───────────────────────── */

interface SeatSlotProps {
  seat: SeatView
  placement: SeatPlacement
  index: number
  count: number
  ended: boolean
  speech: VoiceHandle | null
  pops: PopView[]
  /** the table is on hold: a speaking seat says Paused */
  paused?: boolean
  handlers: SeatHandlers
}

export function SeatSlot({ seat, placement: p, index, count, ended, speech, pops, paused = false, handlers }: SeatSlotProps) {
  const reduced = useReducedMotion()
  const onHold = paused && seat.state === 'speaking'
  const mouth = seat.speaking || seat.sync ? mouthLabel(seat.sync, seat.captionsOnly) : undefined
  const style: CSSProperties = {
    left: `${p.x - p.w / 2}%`,
    bottom: `${100 - p.y}%`,
    width: `${p.w}%`,
    height: `${p.w * SEAT_ASPECT}cqw`,
  }
  return (
    <div
      role="group"
      aria-label={`${onHold ? `${seat.name}, ${seat.personalityName}, ${COPY.seat.paused}` : seatAria(seat.name, seat.personalityName, seat.state)}${seat.isDemo ? COPY.seat.demoSuffix : ''}`}
      aria-current={seat.speaking ? 'true' : undefined}
      data-seat-id={seat.id}
      data-speaking={seat.speaking}
      data-thinking={seat.thinking}
      data-sleeping={seat.sleeping}
      data-sync={seat.sync ?? ''}
      data-voice-muted={seat.voiceMuted}
      data-hushed={seat.hushed}
      className={cn('absolute', !reduced && 'transition-[left] duration-300 ease-out')}
      style={style}
    >
      {/* the creature sits BEHIND the table (z below the table art) */}
      <motion.div
        data-seat-figure
        className="absolute inset-0"
        style={{ originX: 0.5, originY: 1, zIndex: 10 + p.z }}
        animate={{ scale: p.scale, opacity: p.opacity }}
        transition={spring.snappy}
        initial={false}
      >
        {/* listeners breathe on this wrapper: Motion owns the figure's own scale */}
        <div className="seance-breathe absolute inset-0">
          <CreatureStage
            creature={seat.creature}
            product={seat.product}
            speech={seat.speaking ? speech : null}
            emotion={seat.emotion}
            sleeping={seat.sleeping}
            interactive={false}
            quality="low"
            framing={{ align: 0, padding: 0, zoom: 1.5 }}
            className="size-full"
          />
        </div>
        {seat.thinking && (
          <span className="paper absolute left-1/2 top-[4%] z-[2] -translate-x-1/2 rounded-pill border-2 border-ink px-2.5 py-1.5 text-void shadow-hard-sm" aria-hidden>
            <Dots />
          </span>
        )}
      </motion.div>

      <AnimatePresence>{pops.map((pop) => <PopSticker key={pop.id} pop={pop} side={popSide(p.align, p.x)} />)}</AnimatePresence>

      {/* the place card lies ON the table's front edge (z above the table art), below the figure, so it never covers the product label or face */}
      <div className="absolute left-1/2 z-30 w-[max(103%,6.75rem)] -translate-x-1/2" style={{ top: `calc(100% + ${cardGapCqw(p.y).toFixed(2)}cqw)`, rotate: index % 2 ? '1.2deg' : '-1.2deg' }}>
        <div
          className={cn(
            'paper relative rounded-stamp border-2 border-ink px-2 pb-1.5 pt-1.5 text-void shadow-hard-sm',
            seat.speaking && 'outline-2 outline-offset-2 outline-ecto',
            (seat.sleeping || seat.hushed) && 'opacity-90',
          )}
        >
          {seat.isDemo && <DemoTag className="pointer-events-none absolute -top-[1.2rem] right-2 z-[2]" />}
          <div className="flex items-start gap-1">
            <p className="min-w-0 flex-1 truncate font-sans text-small font-bold leading-tight @max-[640px]/seance:line-clamp-2 @max-[640px]/seance:whitespace-normal @max-[640px]/seance:break-words @max-[640px]/seance:text-[13px]">{seat.name}</p>
            <SeatMenu seat={seat} index={index} count={count} ended={ended} handlers={handlers}>
              <IconButton
                data-seat-menu={seat.id}
                label={COPY.seat.menu(seat.name)}
                icon={<EllipsisVertical />}
                size="sm"
                variant="ghost"
                tooltipSide="top"
                className="-mr-1.5 -mt-1.5 -mb-2 coarse:after:absolute coarse:after:-inset-[2px] coarse:after:content-[''] [--sb-edge:transparent] [--sb-text:var(--color-void)]"
              />
            </SeatMenu>
          </div>
          <p className="mt-0.5 flex items-center gap-1 font-mono text-micro font-bold uppercase leading-none tracking-label text-void/75">
            <ArchetypeGlyph name={seat.glyph} size={13} className="shrink-0" />
            <span className="truncate">{seat.personalityName}</span>
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1">
            <StatusLine seat={seat} paused={paused} />
            {seat.voiceMuted && (
              <span className="inline-flex items-center gap-1 font-mono text-micro font-bold uppercase leading-none tracking-label text-void/75">
                <VolumeX className="size-3" aria-hidden />
                {COPY.seat.voiceMuted}
              </span>
            )}
          </div>
          {mouth && <p className="mt-1 font-mono text-micro uppercase leading-tight tracking-label text-void/70">{mouth}</p>}
        </div>
      </div>
    </div>
  )
}

/* ───────────────────────── an empty chair ───────────────────────── */

export function EmptyChair({ x, y, w, disabled, reason, onSeat }: { x: number; y: number; w: number; disabled: boolean; reason?: string; onSeat: () => void }) {
  return (
    <button
      type="button"
      onClick={onSeat}
      aria-disabled={disabled || undefined}
      aria-label={disabled && reason ? `${COPY.seatAChair}. ${reason}` : COPY.seatAChair}
      data-empty-chair
      className="group absolute rounded-card outline-offset-4 aria-disabled:cursor-not-allowed"
      style={{ left: `${x - w / 2}%`, bottom: `${100 - y}%`, width: `${w}%`, height: `${w * SEAT_ASPECT}cqw` }}
      onClickCapture={(e) => {
        if (disabled) e.stopPropagation()
      }}
    >
      <svg viewBox="0 0 100 130" aria-hidden className="absolute inset-x-[16%] bottom-0 z-10 h-[78%] w-[68%] overflow-visible">
        <path d="M22 4h56l6 62H16Z" fill="none" style={{ stroke: 'var(--color-rune)' }} strokeWidth="3" strokeDasharray="5 6" strokeLinejoin="round" />
        <path d="M12 66h76v16H12ZM20 82v44M80 82v44" fill="none" style={{ stroke: 'var(--color-rune)' }} strokeWidth="3" strokeDasharray="5 6" strokeLinejoin="round" />
      </svg>
      <span
        className={cn(
          'absolute left-1/2 z-30 flex w-[max(100%,6.25rem)] -translate-x-1/2 items-center justify-center gap-1.5 rounded-stamp border-2 border-dashed border-rune bg-void/80 px-2 py-2 font-mono text-micro font-bold uppercase leading-tight tracking-label text-ash transition-colors',
          !disabled && 'group-hover:border-ecto group-hover:text-ecto',
        )}
        style={{ top: `calc(100% + ${cardGapCqw(y).toFixed(2)}cqw)` }}
      >
        {disabled ? <Armchair className="size-3.5 shrink-0" aria-hidden /> : <Plus className="size-3.5 shrink-0" aria-hidden />}
        {COPY.seatAChair}
      </span>
    </button>
  )
}
