/**
 * /arena/:room: the PHONE page of the Haunted Arena. A bare route (no rail, no dock; the shell supplies <main> and the
 * top-right toggles, so the page clears the top 68px), deliberately light: no WebGL, no
 * creature art, no audio. Two big buttons, a clock, the live split, and an honest connection line.
 * The room decides everything: one accepted vote per phone per round, late votes refused, winner at the timer.
 */
import { useEffect, useState, type CSSProperties } from 'react'
import { Link, useParams } from 'react-router'
import { Check } from 'lucide-react'
import type { Side } from '@shared/arena/protocol'
import { Chip } from '@/components/ui/Chip'
import { ErrorState } from '@/components/ui/ErrorState'
import { RitualLoader } from '@/components/ui/RitualLoader'
import { Sigil } from '@/components/ui/Sigil'
import { Stamp } from '@/components/ui/Stamp'
import { StickerButton } from '@/components/ui/StickerButton'
import { cn } from '@/lib/utils'
import { formatClock, remainingNow, roundPhase, VOTE_REFUSAL_COPY } from './arenaState'
import { useArenaVoter, type ArenaVoter } from './useArenaVoter'
import { VoteBar } from './VoteBar'

export default function ArenaVotePage() {
  const { room } = useParams()
  const voter = useArenaVoter(room)

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-lg flex-col gap-5 px-4 pb-8 pt-[calc(4.25rem+env(safe-area-inset-top))]">
      <header className="flex items-center justify-between gap-3">
        <Link to="/" className="flex items-center gap-2 font-mono text-micro font-bold uppercase tracking-label text-ash hover:text-bone" aria-label="Possessed home">
          <Sigil name="mark" size={20} aria-hidden />
          Haunted Arena
        </Link>
        {voter.code && (
          <Chip tone="neutral" variant="outline" size="sm" className="font-mono tracking-label" aria-label={`Room ${voter.code.split('').join(' ')}`}>
            {voter.code}
          </Chip>
        )}
      </header>

      {voter.phase === 'bad-code' ? (
        <ErrorState
          title="That is not a room code."
          whatFailed={`"${(room ?? '').slice(0, 12)}" cannot be an arena. Room codes are 4 to 6 letters and digits.`}
          suggestions={['Scan the QR code on the big screen again.', 'Or type the code exactly as it is printed on the ticket.']}
          announce={false}
        />
      ) : voter.phase === 'finding' ? (
        <RitualLoader label="Finding the arena…" detail={`Room ${voter.code}`} />
      ) : voter.phase === 'not-found' ? (
        <ErrorState
          title="No arena with that code."
          whatFailed={`Room ${voter.code} does not exist, or the host closed it.`}
          suggestions={['Check the code on the big screen.', 'Ask the host to open the arena again.']}
          onRetry={voter.retry}
          retryLabel="Look again"
          announce={false}
        />
      ) : voter.phase === 'offline' ? (
        <ErrorState
          title="Cannot reach the arena."
          whatFailed="The realtime arena service did not answer, or the host's screen is not open."
          suggestions={['Check your connection.', 'Ask the host whether the arena is still open.']}
          onRetry={voter.retry}
          retryLabel="Try again"
          announce={false}
        />
      ) : (
        <Ballot voter={voter} />
      )}
    </div>
  )
}

const SIDE_STYLE: Record<Side, CSSProperties> = {
  A: {},
  B: { '--sb-face': 'var(--color-candy)', '--sb-text': 'var(--color-void)' } as CSSProperties,
}

function Ballot({ voter }: { voter: ArenaVoter }) {
  const { client, pending } = voter
  const view = client.view!
  const round = view.round
  const [now, setNow] = useState(() => Date.now())
  const open = round?.status === 'open'
  useEffect(() => {
    if (!open) return
    setNow(Date.now())
    const id = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(id)
  }, [open])

  const phase = roundPhase(client, now)
  const remaining = remainingNow(client, now)
  const connected = client.link === 'open'
  const voted = client.yourSide
  const canVote = phase === 'open' && connected && voted === null && !pending
  const names = [view.contestants[0].name, view.contestants[1].name] as const
  const refusal = client.ack && !client.ack.ok && client.ack.reason && client.ack.reason !== 'duplicate' ? VOTE_REFUSAL_COPY[client.ack.reason] : null

  // a small buzz when the room accepts the vote
  const accepted = client.ack?.ok === true
  useEffect(() => {
    if (accepted) navigator.vibrate?.(35)
  }, [accepted, client.ack])

  const status =
    phase === 'waiting'
      ? 'Waiting for the host to start the round.'
      : phase === 'open'
        ? voted
          ? 'Vote locked. Watch the screen.'
          : 'Tap a side. One vote per phone.'
        : phase === 'counting'
          ? 'Counting the votes…'
          : resultLine(view, voted)

  const disabledReason = !connected ? 'Reconnecting to the arena' : phase === 'waiting' ? 'The round has not started' : phase !== 'open' ? 'Voting is closed' : 'You already voted this round'

  return (
    <>
      <div className="flex flex-col gap-2">
        <h1 className="font-display text-title text-bone">{round && round.status === 'closed' ? 'Round over' : 'Pick your champion'}</h1>
        <p className="text-lead text-ash" role="status" aria-live="polite">
          {status}
        </p>
        {phase === 'open' && (
          <p role="timer" aria-label={`Time left: ${formatClock(remaining)}`} className={cn('font-mono text-display font-bold tabular-nums leading-none', remaining <= 10_000 ? 'text-candy' : 'text-bone')}>
            {formatClock(remaining)}
          </p>
        )}
      </div>

      <div className="flex flex-1 flex-col gap-4">
        {(['A', 'B'] as const).map((side, i) => {
          const mine = voted === side
          const name = names[i]
          return (
            <StickerButton
              key={side}
              variant={side === 'A' ? 'special' : 'primary'}
              size="lg"
              block
              magnetic={false}
              aria-pressed={mine}
              disabled={!canVote && !mine}
              disabledReason={disabledReason}
              onClick={() => canVote && voter.vote(side)}
              // candy face only while the button is live: an inline colour would override the greyed disabled look
              style={{ '--sb-h': 'clamp(112px, 22dvh, 200px)', ...(canVote || mine ? SIDE_STYLE[side] : {}) } as CSSProperties}
              className="[&_.sb__face]:whitespace-normal [&_.sb__face]:tracking-normal"
            >
              <span className="flex flex-col items-center gap-1.5 text-center normal-case">
                <span className="font-mono text-label font-bold uppercase tracking-label">
                  {mine ? <Check className="mr-1 inline size-4 align-text-bottom" aria-hidden /> : null}
                  {side}
                  {mine ? ' · your vote' : ''}
                </span>
                <span className="font-display text-title leading-tight text-balance">{name}</span>
              </span>
            </StickerButton>
          )
        })}
        {voted && phase !== 'closed' && (
          <div className="flex justify-center">
            <Stamp tone="ecto" size="md" rotate={-3} animate>
              Locked in
            </Stamp>
          </div>
        )}
        {refusal && (
          <p className="text-small text-candy" role="alert">
            {refusal}
          </p>
        )}
      </div>

      {round && <VoteBar a={round.a} b={round.b} nameA={names[0]} nameB={names[1]} size="md" final={round.status === 'closed'} />}

      <footer className="flex flex-wrap items-center justify-between gap-2 font-mono text-label uppercase tracking-label text-ash">
        {connected ? (
          <Chip tone={voter.mode === 'local' ? 'candy' : 'ecto'} variant="outline" size="sm">
            {voter.mode === 'local' ? 'Local mode' : 'Live'}
          </Chip>
        ) : (
          <Chip tone="candy" variant="solid" size="sm" role="status">
            Reconnecting…
          </Chip>
        )}
        <span>{view.audience} {view.audience === 1 ? 'phone' : 'phones'} here</span>
      </footer>
    </>
  )
}

function resultLine(view: NonNullable<ArenaVoter['client']['view']>, voted: Side | null): string {
  const r = view.round
  if (!r) return ''
  const [na, nb] = [view.contestants[0].name, view.contestants[1].name]
  const base = r.total === 0 ? 'Nobody voted.' : r.winner ? `${r.winner === 'A' ? na : nb} won, ${Math.max(r.a, r.b)} to ${Math.min(r.a, r.b)}.` : `Dead heat, ${r.a} all.`
  const mine = voted ? ` You voted for ${voted === 'A' ? na : nb}.` : ' You did not vote.'
  return `${base}${mine} Wait for the next round.`
}
