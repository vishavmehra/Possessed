/**
 * /arena/:room: the PHONE page of the Haunted Arena. A bare route (no rail, no dock; the shell supplies <main> and the
 * top-right toggles, so the page clears the top 68px), deliberately light: no audio, no WebGL context of its own.
 * Two big buttons (each shows its creature when this device's Crypt has it, always its name), a clock, the creatures'
 * current lines, the live split, and an honest connection line.
 * The room decides everything: one accepted vote per phone per round, late votes refused, winner at the timer.
 */
import { useEffect, useMemo, useState, type CSSProperties, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { Check } from 'lucide-react'
import { normalizeRoomCode, type Side } from '@shared/arena/protocol'
import { getPersonality } from '@shared/personalities'
import { CreatureThumb } from '@/components/creatures/CreatureThumb'
import { Chip } from '@/components/ui/Chip'
import { EmptyState } from '@/components/ui/EmptyState'
import { ErrorState } from '@/components/ui/ErrorState'
import { Field } from '@/components/ui/Field'
import { Input } from '@/components/ui/input'
import { RitualLoader } from '@/components/ui/RitualLoader'
import { Sigil } from '@/components/ui/Sigil'
import { Stamp } from '@/components/ui/Stamp'
import { StickerButton, StickerLink } from '@/components/ui/StickerButton'
import { haptics } from '@/engine/audio/haptics'
import { cn } from '@/lib/utils'
import { useCrypt } from '@/state/crypt'
import { ROOM_CLOSED_MESSAGE } from './arenaApi'
import { arenaMoods, isSilent } from './arenaMoods'
import { formatClock, remainingNow, roundPhase, VOTE_REFUSAL_COPY } from './arenaState'
import { MidnightVeil } from './MidnightVeil'
import { useArenaVoter, type ArenaVoter } from './useArenaVoter'
import { useMidnightStrike } from './useMidnightStrike'
import { roundEpoch, useMoodLine } from './useMoodLine'
import { VoteBar } from './VoteBar'

/** how long a phone may sit "reconnecting" before it says the host may have left */
const STALE_LINK_MS = 20_000

export default function ArenaVotePage() {
  const { room } = useParams()
  const voter = useArenaVoter(room)
  // Midnight Strike: the host's strike turns this phone Cursed at the same server time as every other phone
  const strike = useMidnightStrike(voter.client)
  const load = useCrypt((s) => s.load)
  useEffect(() => {
    void load()
  }, [load])

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-lg flex-col gap-5 px-4 pb-8 pt-[calc(4.25rem+env(safe-area-inset-top))]">
      <MidnightVeil strike={strike} />
      <header className="flex items-center justify-between gap-3">
        <Link to="/" className="flex min-h-11 items-center gap-2 font-mono text-micro font-bold uppercase tracking-label text-ash hover:text-bone" aria-label="Possessed home">
          <Sigil name="mark" size={20} aria-hidden />
          <h1 className="font-mono text-micro font-bold uppercase tracking-label">Haunted Arena</h1>
        </Link>
        {voter.code && (
          <Chip tone="neutral" variant="outline" size="sm" className="font-mono tracking-label" aria-label={`Room ${voter.code.split('').join(' ')}`}>
            {voter.code}
          </Chip>
        )}
      </header>

      {voter.phase === 'bad-code' ? (
        <>
          <ErrorState
            title="That is not a room code."
            whatFailed={`"${(room ?? '').slice(0, 12)}" cannot be an arena. Room codes use 4 to 6 characters from the ticket.`}
            suggestions={['Scan the QR code on the big screen again.', 'Or type the code exactly as it is printed on the ticket.']}
            announce={false}
          />
          <JoinByCode />
        </>
      ) : voter.phase === 'finding' ? (
        <RitualLoader label="Finding the arena…" detail={`Room ${voter.code}`} />
      ) : voter.phase === 'not-found' ? (
        <>
          <ErrorState
            title="No arena with that code."
            whatFailed={`Room ${voter.code} does not exist, or the host closed it.`}
            suggestions={['Check the code on the big screen.', 'Ask the host to open the arena again.']}
            onRetry={voter.retry}
            retryLabel="Look again"
            secondaryAction={<HomeLink />}
            announce={false}
          />
          <JoinByCode />
        </>
      ) : voter.phase === 'offline' ? (
        <ErrorState
          title="Cannot reach the arena."
          whatFailed="The realtime arena service did not answer, or the host's screen is not open."
          suggestions={['Check your connection.', 'Ask the host whether the arena is still open.']}
          onRetry={voter.retry}
          retryLabel="Try again"
          secondaryAction={<HomeLink />}
          announce={false}
        />
      ) : voter.phase === 'closed' ? (
        <EmptyState
          sigil="crypt"
          slotLabel="Arena closed"
          title={ROOM_CLOSED_MESSAGE}
          description="The match is over and the room is gone. Thank you for voting. Ask the host to open a new arena to play again."
          actions={<HomeLink primary />}
        />
      ) : (
        <Ballot voter={voter} />
      )}
    </div>
  )
}

function HomeLink({ primary = false }: { primary?: boolean }) {
  return (
    <StickerLink to="/" variant={primary ? 'primary' : 'secondary'}>
      Back to Possessed
    </StickerLink>
  )
}

/** Join an arena by typing the code printed on the ticket (for phones that could not scan the QR). */
function JoinByCode() {
  const navigate = useNavigate()
  const [raw, setRaw] = useState('')
  const [error, setError] = useState<string | null>(null)
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const code = normalizeRoomCode(raw)
    if (!code) {
      setError('That is not a room code. Copy the 4 to 6 characters from the ticket.')
      return
    }
    setError(null)
    void navigate(`/arena/${code}`)
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-3" noValidate>
      <Field label="Room code" hint="Printed under the QR code on the big screen." error={error}>
        <Input
          value={raw}
          onChange={(e) => setRaw(e.target.value)}
          inputMode="text"
          autoCapitalize="characters"
          autoComplete="off"
          spellCheck={false}
          maxLength={12}
          className="font-mono uppercase tracking-label"
          aria-invalid={error ? true : undefined}
        />
      </Field>
      <StickerButton type="submit" variant="primary" block>
        Join the arena
      </StickerButton>
    </form>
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
  const getCreature = useCrypt((s) => s.getCreature)
  const cryptReady = useCrypt((s) => s.ready)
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

  // the creatures, when this device's Crypt knows them (the Demo Crypt is on every device); otherwise the names stand alone
  const c0 = view.contestants[0].id
  const c1 = view.contestants[1].id
  const fighters = useMemo(() => {
    void cryptReady // re-run once the Crypt has loaded
    return [getCreature(c0), getCreature(c1)] as const
  }, [getCreature, cryptReady, c0, c1])

  // the creatures' current lines, the same ones the big screen shows
  const moods = arenaMoods(view)
  const epoch = roundEpoch(round)
  const silent = isSilent(round)
  const lines = [
    useMoodLine(moods.a, 1, epoch, { opponent: names[1], silent, personality: fighters[0]?.creature.personalityCardId }),
    useMoodLine(moods.b, 2, epoch, { opponent: names[0], silent, personality: fighters[1]?.creature.personalityCardId }),
  ] as const

  // a small buzz when the room accepts the vote
  const accepted = client.ack?.ok === true
  useEffect(() => {
    if (accepted) haptics.buzz('vote') // honours mute and reduced motion; a no-op where the device has no Vibration API
  }, [accepted, client.ack])

  // reconnecting for a long time usually means the host left: say so, and offer another look
  const [stale, setStale] = useState(false)
  useEffect(() => {
    if (connected) {
      setStale(false)
      return
    }
    const t = setTimeout(() => setStale(true), STALE_LINK_MS)
    return () => clearTimeout(t)
  }, [connected])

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
        <h2 className="font-display text-title text-bone">{round && round.status === 'closed' ? 'Round over' : 'Pick your champion'}</h2>
        <p className="text-lead text-ash" role="status" aria-live="polite">
          {status}
        </p>
        {phase === 'open' && (
          <p
            role="timer"
            aria-label={`Time left: ${formatClock(remaining)}`}
            className={cn(
              'font-mono text-display font-bold tabular-nums leading-none text-bone',
              // the last ten seconds: underlined (and blinking where motion is on). Not candy: candy is team B's colour.
              remaining <= 10_000 && 'underline decoration-4 underline-offset-8 animate-blink-led',
            )}
          >
            {formatClock(remaining)}
          </p>
        )}
      </div>

      <div className="flex flex-1 flex-col gap-4">
        {(['A', 'B'] as const).map((side, i) => {
          const mine = voted === side
          const name = names[i]!
          const found = fighters[i]
          return (
            <StickerButton
              key={side}
              variant={side === 'A' ? 'special' : 'primary'}
              size="lg"
              block
              magnetic={false}
              aria-pressed={mine}
              // the taunt is a description, not part of the name: it often names the rival ("Do step aside, Zapzilla"),
              // which made "vote for B" announce (and match) A's name
              aria-describedby={`arena-line-${side}`}
              disabled={!canVote && !mine}
              disabledReason={disabledReason}
              onClick={() => canVote && voter.vote(side)}
              // candy face only while the button is live: an inline colour would override the greyed disabled look
              style={{ '--sb-h': 'clamp(112px, 22dvh, 200px)', ...(canVote || mine ? SIDE_STYLE[side] : {}) } as CSSProperties}
              className="[&_.sb__face]:whitespace-normal [&_.sb__face]:tracking-normal [&_.sb__label]:min-w-0 [&_.sb__label]:flex-1 [&_.sb__label]:whitespace-normal"
            >
              <span className={cn('flex w-full min-w-0 items-center gap-3 text-left normal-case', !(canVote || mine) && 'text-bone')} style={{ whiteSpace: 'normal' }}>
                <span aria-hidden className="relative grid size-20 shrink-0 place-items-center overflow-hidden rounded-card border-2 border-ink bg-void/70 sm:size-24">
                  {found ? (
                    <CreatureThumb creature={found.creature} product={found.product} gaze={false} fps={12} className="absolute inset-0 size-full" />
                  ) : (
                    <span className="font-display text-title text-bone">{name.trim().slice(0, 1).toUpperCase() || side}</span>
                  )}
                </span>
                <span className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="font-mono text-label font-bold uppercase tracking-label">
                    {mine ? <Check className="mr-1 inline size-4 align-text-bottom" aria-hidden /> : null}
                    {side}
                    {mine ? ' · your vote' : ''}
                  </span>
                  {found && <span className="break-words font-mono text-micro uppercase opacity-75">{getPersonality(found.creature.personalityCardId).name}</span>}
                  <span className="break-words font-display text-heading leading-tight text-balance">{name}</span>
                  <span id={`arena-line-${side}`} aria-hidden className="line-clamp-2 block text-small font-medium leading-snug">
                    <span className="sr-only">{name} says: </span>“{lines[i]}”
                  </span>
                </span>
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

      {stale && !connected && (
        <div className="flex flex-col gap-2 rounded-card border-2 border-candy/60 p-3" role="status">
          <p className="text-small text-bone">Still cannot reach the host. The arena may be closed.</p>
          <StickerButton variant="secondary" size="md" onClick={voter.retry}>
            Look again
          </StickerButton>
        </div>
      )}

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
