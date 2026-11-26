import { useId } from 'react'
import { Ticket } from 'lucide-react'
import { StickerLink } from '@/components/ui/StickerButton'
import { isComplete, isFinished, nextHref, useJourney } from '@/state/journey'
import { cn } from '@/lib/utils'
import { COPY } from './copy'

/**
 * Opt-in start of the Judge's Path (feature-106). A real link, so it works with keyboard, middle click and no script
 * timing: the click starts a fresh run (or resumes an open one) and the link itself goes to the first rite.
 * It stays a quiet ghost sticker so "Summon your first specimen" remains the one primary action on the page.
 */
export function JudgesPathLink({ className, withHint = true, hintVisible = true }: { className?: string; withHint?: boolean; /** false keeps the hint for assistive tech (aria-describedby) but removes it from the layout */ hintVisible?: boolean }) {
  const hintId = useId()
  const status = useJourney((s) => s.status)
  const done = useJourney((s) => s.done)
  const skipped = useJourney((s) => s.skipped)
  const creatureId = useJourney((s) => s.creatureId)
  const state = { status, done, skipped, creatureId }
  const running = status === 'active' && !isFinished(state)
  // a finished or ended run starts over; an open one is resumed where it stopped
  const label = running ? `${COPY.journey.resume} (${done.length} of 5)` : isComplete(state) || (status === 'active' && isFinished(state)) ? COPY.journey.again : COPY.journey.start
  const hint = running ? COPY.journey.hintResume : status === 'active' ? COPY.journey.hintDone : COPY.journey.hint
  return (
    <div className={cn('flex flex-col items-start gap-2', className)}>
      <StickerLink
        to={running ? (nextHref(state) ?? '/summon') : '/summon'}
        variant="ghost"
        size="md"
        magnetic={false}
        icon={<Ticket aria-hidden className="size-5" strokeWidth={1.75} />}
        aria-describedby={withHint ? hintId : undefined}
        onClick={() => {
          if (!running) useJourney.getState().start()
        }}
      >
        {label}
      </StickerLink>
      {withHint && (
        <p id={hintId} className={cn('max-w-[46ch] text-small text-ash', !hintVisible && 'sr-only')}>
          {hint}
        </p>
      )}
    </div>
  )
}
