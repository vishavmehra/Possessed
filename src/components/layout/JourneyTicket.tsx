import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { ArrowRight, Check, Ticket } from 'lucide-react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Sigil } from '@/components/ui/Sigil'
import { Stamp } from '@/components/ui/Stamp'
import { StickerLink } from '@/components/ui/StickerButton'
import { toast } from '@/components/ui/Toaster'
import { WithTooltip } from '@/components/ui/tooltip'
import { useCrypt } from '@/state/crypt'
import { cn } from '@/lib/utils'
import { isComplete, isFinished, nextHref, useJourney, type JourneyState } from '@/state/journey'
import './journey.css'
import { JOURNEY_COPY, carryLine, newlyDone, nextLabel, progressText, riteLabel, ticketHeadline, ticketRows, type TicketRow } from './ticketModel'

/** The journey store's plain state (actions excluded), read with one selector per field so renders stay cheap. */
function useJourneyState(): JourneyState {
  const status = useJourney((s) => s.status)
  const done = useJourney((s) => s.done)
  const skipped = useJourney((s) => s.skipped)
  const creatureId = useJourney((s) => s.creatureId)
  return { status, done, skipped, creatureId }
}

/**
 * The Judge's Path ticket (feature-106). A paper tag in the HUD, left of the rooms, that opens into a stamped
 * ticket listing the five rites. It renders nothing until the user opts in on the Entrance. Ticks come only from
 * real possession events through `@/state/journey`; this component never marks anything done itself.
 * Sits in the shell's free left HUD space, so it cannot cover a page's controls or the rooms/meter cluster.
 */
export function JourneyTicket() {
  const state = useJourneyState()
  const navigate = useNavigate()
  const end = useJourney((s) => s.end)
  const skip = useJourney((s) => s.skip)
  const [open, setOpen] = useState(false)
  const seenDone = useRef(state.done)
  const nextRef = useRef<HTMLAnchorElement>(null)
  const [pulse, setPulse] = useState(0)
  const active = state.status === 'active'
  const carried = useCrypt((s) => (state.creatureId ? s.creatures.find((c) => c.id === state.creatureId) : undefined))

  // A tick is announced by one toast (sonner is a polite live region) and a one-shot pulse on the tag.
  useEffect(() => {
    const fresh = newlyDone(seenDone.current, state.done)
    seenDone.current = state.done
    if (!active || fresh.length === 0) return
    setPulse((n) => n + 1)
    const href = nextHref(state)
    const next = nextLabel(state)
    const names = fresh.map(riteLabel).join(' and ')
    if (isComplete(state)) {
      // a new id (not a merge into the last tick toast) so the finished toast carries no stale Next rite action
      toast.dismiss('journey-tick')
      toast.success('Possessed. All five rites are done.', { id: 'journey-done', description: 'Every tick came from a real ritual.' })
    } else {
      toast.success(`${names} is done.`, {
        id: 'journey-tick',
        description: next ? `Next rite: ${next}.` : 'The path is finished.',
        // read the path at click time: the rite's creature can land after this toast was raised
        action: href
          ? {
              label: 'Next rite',
              onClick: () => {
                const h = nextHref(useJourney.getState())
                if (h) void navigate(h)
              },
            }
          : undefined,
      })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.done])

  if (!active) return null

  const complete = isComplete(state)
  const finished = isFinished(state)
  const href = nextHref(state)
  const next = nextLabel(state)
  const rows = ticketRows(state)
  const headline = ticketHeadline(state)
  const count = progressText(state)

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <WithTooltip label={`${JOURNEY_COPY.pill}: ${state.done.length} of 5 done`} side="bottom">
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={`${JOURNEY_COPY.pill}: ${state.done.length} of 5 rites done. Open the ticket`}
          className={cn(
            // phones: icon over count in a 44px square (the HUD has about 50px free beside the meter); sm and up: icon and count in a row
            'journey-tag group paper relative inline-flex h-11 w-11 shrink-0 rotate-1 flex-col items-center justify-center gap-0 rounded-[6px] border-2 border-ink text-void shadow-hard-sm sm:w-auto sm:flex-row sm:gap-1.5 sm:px-2',
            'transition-transform duration-150 hover:-translate-y-px hover:rotate-0 aria-expanded:rotate-0',
          )}
        >
          {pulse > 0 && <span key={pulse} aria-hidden className="journey-pulse" />}
          <Ticket aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />
          <span className="font-mono text-label font-bold tracking-label">{count}</span>
        </button>
      </PopoverTrigger>
      </WithTooltip>
      <PopoverContent
        align="start"
        sideOffset={10}
        collisionPadding={12}
        // keyboard users land on the one obvious next action (or the ticket itself when nothing is left)
        onOpenAutoFocus={(e) => {
          if (nextRef.current) {
            e.preventDefault()
            nextRef.current.focus()
          }
        }}
        aria-label={JOURNEY_COPY.title}
        className="paper w-[min(22rem,calc(100vw-1.5rem))] -rotate-[0.6deg] bg-bone p-0 text-void"
      >
        <div className="relative px-5 pt-4 pb-3">
          <h2 className="pr-24 font-sans text-heading leading-tight font-bold">{JOURNEY_COPY.title}</h2>
          <p className="mt-1 text-small text-void/80">{headline}</p>
          {complete && (
            <Stamp tone="violet" size="md" rotate={-7} animate className="absolute top-3 right-3" style={{ ['--stamp-color' as string]: 'var(--color-violet)' }}>
              Possessed
            </Stamp>
          )}
        </div>

        <ol aria-live="polite" aria-label="The five rites" className="px-5">
          {rows.map((row) => (
            <RiteRow key={row.id} row={row} />
          ))}
        </ol>

        {/* the ticket's tear line: two notches punched out of the edges */}
        <div aria-hidden className="relative mt-3 border-t-2 border-dashed border-void/35">
          <span className="absolute -top-[9px] -left-[11px] size-4 rounded-full border-2 border-bone/80 bg-void" />
          <span className="absolute -top-[9px] -right-[11px] size-4 rounded-full border-2 border-bone/80 bg-void" />
        </div>

        <div className="flex flex-col gap-3 px-5 pt-3 pb-4">
          {href && next && (
            <StickerLink
              ref={nextRef}
              to={href}
              variant="special"
              size="md"
              block
              magnetic={false}
              trailingIcon={<ArrowRight aria-hidden className="size-4.5" strokeWidth={1.75} />}
              onClick={() => setOpen(false)}
            >
              {JOURNEY_COPY.next}: {next}
            </StickerLink>
          )}
          <p className="text-small text-void/80">{carryLine(state.creatureId, carried?.name ?? null)} {JOURNEY_COPY.honest}</p>
          <div className="flex flex-wrap items-center gap-x-5">
            {!finished && (
              <TextAction
                onClick={() => {
                  skip()
                }}
              >
                {JOURNEY_COPY.skip}
              </TextAction>
            )}
            <TextAction
              onClick={() => {
                setOpen(false)
                end()
              }}
            >
              {JOURNEY_COPY.end}
            </TextAction>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  )
}

function RiteRow({ row }: { row: TicketRow }) {
  const isNext = row.state === 'next'
  return (
    <li
      aria-current={isNext ? 'step' : undefined}
      className={cn('flex min-h-11 items-center gap-3 border-b border-dashed border-void/25 py-1.5 last:border-b-0', isNext && 'font-bold')}
    >
      <span aria-hidden className="w-5 shrink-0 font-mono text-micro text-void/70">
        {row.numeral}
      </span>
      <Sigil name={row.sigil} size={18} className="shrink-0" />
      <span className="min-w-0 flex-1 text-body font-semibold">{row.label}</span>
      <StateMark state={row.state} label={row.stateLabel} />
    </li>
  )
}

function StateMark({ state, label }: { state: TicketRow['state']; label: string }) {
  return (
    <span
      data-state={state}
      className={cn(
        'journey-state inline-flex h-6 shrink-0 items-center gap-1 rounded-stamp px-2 font-mono text-micro font-bold uppercase tracking-label',
        state === 'done' && 'bg-ecto text-void',
        state === 'next' && 'bg-void text-bone',
        state === 'skipped' && 'border border-dashed border-void/60 text-void/80',
        state === 'later' && 'text-void/70',
      )}
    >
      {state === 'done' && <Check aria-hidden className="size-3" strokeWidth={3} />}
      {label}
    </span>
  )
}

function TextAction({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex min-h-11 items-center font-mono text-label font-bold uppercase tracking-label text-void underline decoration-2 underline-offset-4 hover:decoration-violet"
    >
      {children}
    </button>
  )
}
