/**
 * /arena: the HOST screen of the Haunted Arena (CLAUDE.md §4.5, docs/06 §10.1).
 * Choose two creatures, open a room, show the ticket, run rounds. Phones vote at /arena/:room (ArenaVotePage).
 * The room (shared/arena) is the only thing that counts votes; this screen only displays what it reports.
 */
import { memo, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { Link } from 'react-router'
import { ArrowLeftRight, DoorOpen, MoonStar, Play, Square } from 'lucide-react'
import { ARENA_DEFAULT_ROUND_MS, MIDNIGHT_DURATION_MS, type CreateRoomRequest } from '@shared/arena/protocol'
import { getPersonality } from '@shared/personalities'
import { CreatureThumb } from '@/components/creatures/CreatureThumb'
import { Chip } from '@/components/ui/Chip'
import { EmptyState } from '@/components/ui/EmptyState'
import { ErrorState } from '@/components/ui/ErrorState'
import { Panel } from '@/components/ui/Panel'
import { RitualLoader } from '@/components/ui/RitualLoader'
import { SectionHeading } from '@/components/ui/SectionHeading'
import { Sigil } from '@/components/ui/Sigil'
import { DemoTag } from '@/components/ui/Stamp'
import { StickerButton, StickerLink } from '@/components/ui/StickerButton'
import { toast } from '@/components/ui/Toaster'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useSfx } from '@/engine/audio'
import { useCrypt } from '@/state/crypt'
import { useReducedMotion } from '@/state/session'
import { cn } from '@/lib/utils'
import { voteUrl } from './arenaApi'
import { arenaMoods, isDeadHeat, isSilent } from './arenaMoods'
import { matchOverLine, standingLine } from './arenaState'
import { ArenaStage } from './ArenaStage'
import { ArenaTicket } from './ArenaTicket'
import { ContestantPicker, type PickerEntry } from './ContestantPicker'
import { MidnightVeil } from './MidnightVeil'
import { useArenaHost, type ArenaHost } from './useArenaHost'
import { useMidnightStrike, useStrikeCooldown } from './useMidnightStrike'
import { VoteBar } from './VoteBar'

const ROUND_CHOICES = [30_000, 60_000, 90_000] as const
/** a tap target that reaches 44 px on every screen */
const TAP_44 = { '--sb-h': '44px' } as CSSProperties

/** the last pair the host chose (or is playing), kept across Setup <-> Live so closing an arena returns to the same match */
interface Pair {
  ids: readonly [string | null, string | null]
  roundMs: number
}

export default function ArenaPage() {
  const arena = useArenaHost()
  const load = useCrypt((s) => s.load)
  const [pair, setPair] = useState<Pair | null>(null)
  useEffect(() => {
    void load()
  }, [load])

  // remember the match that is being played, so "Close arena" lands back on the same two corners
  const view = arena.client.view
  const a = view?.contestants[0].id
  const b = view?.contestants[1].id
  const roundMs = view?.roundMs
  useEffect(() => {
    if (a && b && roundMs) setPair({ ids: [a, b], roundMs })
  }, [a, b, roundMs])

  return (
    <div className="mx-auto flex w-full max-w-[1500px] flex-col gap-6 px-(--gutter) pb-28 pt-4 lg:pb-12">
      {arena.phase === 'restoring' ? (
        <RitualLoader fullscreen label="Looking for your arena…" />
      ) : arena.phase === 'live' ? (
        <LiveArena arena={arena} />
      ) : (
        <Setup arena={arena} initial={pair} onPair={setPair} />
      )}
    </div>
  )
}

/* ───────────────────────── setup ───────────────────────── */

function Setup({ arena, initial, onPair }: { arena: ArenaHost; initial: Pair | null; onPair: (p: Pair) => void }) {
  const { ready, creatures, products } = useCrypt()
  const entries = useMemo<PickerEntry[]>(
    () => creatures.flatMap((creature) => (products[creature.productId] ? [{ creature, product: products[creature.productId]! }] : [])),
    [creatures, products],
  )
  const [chosen, setChosen] = useState<readonly [string | null, string | null]>(initial?.ids ?? [null, null])
  const [roundMs, setRoundMs] = useState<number>(initial?.roundMs ?? ARENA_DEFAULT_ROUND_MS)
  const opening = arena.phase === 'opening'

  // one-click start: the first two creatures are already in the corners (the user can change them).
  // A remembered pair whose creatures have left the Crypt is dropped corner by corner.
  useEffect(() => {
    if (entries.length < 2) return
    const has = (id: string | null) => (id !== null && entries.some((e) => e.creature.id === id) ? id : null)
    setChosen((c) => {
      const next: readonly [string | null, string | null] = [has(c[0]), has(c[1])]
      if (next[0] === null && next[1] === null) return [entries[0]!.creature.id, entries[1]!.creature.id]
      return next[0] === c[0] && next[1] === c[1] ? c : next
    })
  }, [entries])

  // free corner first (A, then B); with both corners taken a new pick replaces B; a chosen creature taps back out
  const toggle = (id: string) =>
    setChosen(([a, b]) => (a === id ? [null, b] : b === id ? [a, null] : a === null ? [id, b] : b === null ? [a, id] : [a, id]))
  const byId = (id: string | null) => entries.find((e) => e.creature.id === id) ?? null
  const [A, B] = [byId(chosen[0]), byId(chosen[1])]
  const anyDemo = entries.some((e) => e.creature.isDemo)

  const open = () => {
    if (!A || !B) return
    const req: CreateRoomRequest = {
      contestants: [
        { id: A.creature.id, name: A.creature.name },
        { id: B.creature.id, name: B.creature.name },
      ],
      roundMs,
    }
    onPair({ ids: [A.creature.id, B.creature.id], roundMs })
    void arena.open(req)
  }

  return (
    <>
      <SectionHeading
        level={1}
        title="Haunted Arena"
        description="Two creatures roast each other. The room scans a code, picks a side on their phone, and the creatures react to every vote."
      />

      {arena.failure && (
        <ErrorState
          title="The arena would not open."
          whatFailed={arena.failure}
          dataSafe
          suggestions={['Check your connection and try again.']}
          onRetry={open}
          announce
        />
      )}

      {!ready ? (
        <RitualLoader label="Opening the Crypt…" />
      ) : entries.length < 2 ? (
        <EmptyState
          sigil="specimen"
          title="Two objects. One crowd. No creatures yet."
          description="The Arena needs two possessed creatures. Summon a product or open the Demo Crypt."
          actions={
            <>
              <StickerLink to="/crypt" variant="primary">
                Open the Crypt
              </StickerLink>
              <StickerLink to="/summon" variant="secondary">
                Summon a product
              </StickerLink>
            </>
          }
        />
      ) : (
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(300px,400px)] lg:items-start">
          <section aria-labelledby="pick-h" className="order-2 flex flex-col gap-4 lg:order-1">
            <SectionHeading
              id="pick-h"
              level={2}
              size="heading"
              title="Choose the contestants"
              description="The first two are already in the corners. Tap another creature to replace B, or tap a chosen one to free its corner."
              actions={anyDemo ? <DemoTag label="Demo creatures" title="These creatures come from the Demo Crypt: illustrative, not from real users" /> : undefined}
            />
            <ContestantPicker entries={entries} chosen={chosen} onToggle={toggle} disabled={opening} />
          </section>

          <Panel variant="sticker" accent="violet" padding="lg" annotation="The match" className="order-1 flex flex-col gap-6 lg:order-2 lg:sticky lg:top-[calc(var(--shell-inset-top)+16px)]">
            <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
              <Slot corner="A" entry={A} />
              <span className="font-display text-heading text-bone" aria-hidden>
                VS
              </span>
              <Slot corner="B" entry={B} />
            </div>
            <div className="flex justify-center">
              <StickerButton
                variant="ghost"
                size="sm"
                icon={<ArrowLeftRight />}
                disabled={!A || !B || opening}
                onClick={() => setChosen(([a, b]) => [b, a])}
                style={TAP_44}
              >
                Swap corners
              </StickerButton>
            </div>

            <fieldset className="flex flex-col gap-2" disabled={opening}>
              <legend className="font-mono text-label uppercase tracking-label text-ash">Round length</legend>
              <div className="flex flex-wrap gap-2">
                {ROUND_CHOICES.map((ms) => (
                  <Chip key={ms} pressed={roundMs === ms} onClick={() => setRoundMs(ms)} className="coarse:min-h-11">
                    {ms / 1000} s
                  </Chip>
                ))}
              </div>
            </fieldset>

            <div className="flex flex-col gap-2">
              <StickerButton
                size="lg"
                block
                icon={<DoorOpen />}
                loading={opening}
                loadingLabel="Opening the arena…"
                disabled={!A || !B}
                disabledReason="Choose two creatures first"
                onClick={open}
              >
                Open the arena
              </StickerButton>
              {(!A || !B) && (
                <p className="text-small text-candy" aria-hidden>
                  Choose two creatures first.
                </p>
              )}
            </div>
            <p className="text-small text-ash">
              Phones join with a QR code. If the realtime arena service is offline, the arena runs in this browser only and says so on the ticket.
            </p>
          </Panel>
        </div>
      )}
    </>
  )
}

function Slot({ corner, entry }: { corner: 'A' | 'B'; entry: PickerEntry | null }) {
  return (
    <div className="flex min-w-0 flex-col items-center gap-2">
      <div
        className={cn(
          'relative aspect-square w-full max-w-36 overflow-hidden rounded-card border-2',
          entry ? (corner === 'A' ? 'border-violet' : 'border-candy') : 'border-dashed border-rune',
          'bg-void/60',
        )}
      >
        {entry ? (
          <CreatureThumb creature={entry.creature} product={entry.product} gaze={false} className="absolute inset-0 size-full" />
        ) : (
          <span className="absolute inset-0 grid place-items-center text-dust">
            <Sigil name="specimen" size={32} strokeWidth={1.5} />
          </span>
        )}
      </div>
      <p className="max-w-full text-balance break-words text-center font-mono text-label uppercase tracking-label text-bone">
        {corner}. {entry ? entry.creature.name : 'Empty corner'}
      </p>
      {entry && <p className="max-w-full truncate font-mono text-micro uppercase text-ash">{getPersonality(entry.creature.personalityCardId).name}</p>}
      {entry?.creature.isDemo && <DemoTag />}
    </div>
  )
}

/* ───────────────────────── live ───────────────────────── */

function LiveArena({ arena }: { arena: ArenaHost }) {
  const { client, mode, code, localReason } = arena
  const view = client.view
  const getCreature = useCrypt((s) => s.getCreature)
  const cryptReady = useCrypt((s) => s.ready)
  const reduced = useReducedMotion()
  const play = useSfx()
  // Midnight Strike: the room stamps a server time, this screen flips with every phone (see useMidnightStrike)
  const strike = useMidnightStrike(client)
  const [roundMs, setRoundMs] = useState<number>(view?.roundMs ?? ARENA_DEFAULT_ROUND_MS)
  const [confirmClose, setConfirmClose] = useState(false)
  const statusRef = useRef<HTMLParagraphElement>(null)
  // the room's own default (chosen at setup) wins the first time its view arrives
  const viewCode = view?.code
  const roomRoundMs = view?.roundMs
  useEffect(() => {
    if (roomRoundMs !== undefined) setRoundMs(roomRoundMs)
  }, [viewCode, roomRoundMs])

  // Setup unmounted under the focus: land on the live status line instead of <body>
  useEffect(() => {
    if (viewCode) statusRef.current?.focus({ preventScroll: true })
  }, [viewCode])

  const fighters = useMemo(() => {
    void cryptReady // re-run once the Crypt has loaded
    if (!view) return [null, null] as const
    return [getCreature(view.contestants[0].id), getCreature(view.contestants[1].id)] as const
  }, [view?.contestants[0].id, view?.contestants[1].id, getCreature, cryptReady]) // eslint-disable-line react-hooks/exhaustive-deps

  const round = view?.round ?? null
  const roundKey = round ? `${round.index}:${round.status}` : 'none'
  const moods = useMemo(() => arenaMoods(view), [view?.round?.status, view?.round?.a, view?.round?.b, view?.round?.winner, view?.round?.tie, view?.round?.total]) // eslint-disable-line react-hooks/exhaustive-deps

  // a short sound when the round turns over (respects the global mute; no-op until the user has interacted)
  useEffect(() => {
    if (!round) return
    if (round.status === 'closed') play(round.winner ? 'successChime' : 'possessionGlitch')
  }, [roundKey]) // eslint-disable-line react-hooks/exhaustive-deps

  // the room refused our host token (another session owns it): there is nothing to resume
  useEffect(() => {
    if (client.error?.code === 'unauthorized') {
      toast.error('This arena belongs to another host session.')
      arena.closeArena()
    }
  }, [client.error?.code]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!code) return null
  const url = voteUrl(code)
  const loopback = /^(localhost|127\.|\[::1\]|::1)/.test(location.hostname)
  const linkLost = client.link === 'closed' && mode === 'cloud'
  const reconnecting = view !== null && (client.link === 'reconnecting' || client.link === 'connecting')
  // a match in progress is worth a confirmation; an arena nobody has played in is not
  const inProgress = !!view && (view.match.rounds > 0 || view.round?.status === 'open')

  const heading = (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <SectionHeading level={1} size="title" title="Haunted Arena" />
      <div className="flex flex-wrap items-center gap-3">
        {/* on a wide screen the ticket already says it */}
        <Chip tone={mode === 'cloud' ? 'ecto' : 'candy'} variant="outline" className="lg:hidden">
          {mode === 'cloud' ? 'Realtime' : 'Local mode'}
        </Chip>
        <StickerButton variant="ghost" size="sm" style={TAP_44} onClick={() => (inProgress ? setConfirmClose(true) : arena.closeArena())}>
          Close arena
        </StickerButton>
      </div>
    </div>
  )
  const closeDialog = (
    <Dialog open={confirmClose} onOpenChange={setConfirmClose}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Close this arena?</DialogTitle>
          <DialogDescription>
            {view ? `${view.match.rounds} ${view.match.rounds === 1 ? 'round has' : 'rounds have'} been played.` : ''} Phones are told the arena is over and the standing is lost. You can open a new arena with the same two creatures.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <StickerButton variant="secondary" onClick={() => setConfirmClose(false)}>
            Keep playing
          </StickerButton>
          <StickerButton
            variant="danger"
            onClick={() => {
              setConfirmClose(false)
              arena.closeArena()
            }}
          >
            Close arena
          </StickerButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )

  if (linkLost) {
    return (
      <>
        {heading}
        {closeDialog}
        <ErrorState
          title="The arena went quiet."
          whatFailed="The connection to the realtime arena service dropped and did not come back."
          dataSafe="Votes already counted are kept by the room, which keeps running for a while."
          suggestions={['Check your connection, then try again.', 'Or close this arena and open a new one.']}
          onRetry={arena.retryLink}
          secondaryAction={
            <StickerButton
              variant="secondary"
              onClick={() => {
                if (!arena.switchToLocal()) toast.error('This browser cannot run a local arena. Close this one and try again later.')
              }}
            >
              Continue in local mode
            </StickerButton>
          }
        />
      </>
    )
  }

  if (!view) {
    return (
      <>
        {heading}
        {closeDialog}
        <RitualLoader label={mode === 'cloud' ? 'Waking the arena…' : 'Opening the arena…'} detail={`Room ${code}`} />
      </>
    )
  }

  const open = round?.status === 'open'
  const roundsUsed = round ? round.index + (open ? 0 : 1) : 0
  const roundsLeft = view.maxRounds - roundsUsed
  const startDisabled = !open && roundsLeft <= 0
  const matchOver = round?.status === 'closed' && roundsLeft <= 0
  const connected = client.link === 'open'

  const startRound = () => {
    if (arena.startRound(roundMs)) play('leverClunk')
    else toast.error('Not connected to the arena. Try again in a moment.')
  }
  const mainAction = open ? (
    <StickerButton variant="secondary" block icon={<Square />} disabled={!connected} disabledReason="Not connected to the arena" onClick={() => arena.endRound()}>
      End round now
    </StickerButton>
  ) : (
    <StickerButton
      block
      size="lg"
      icon={<Play />}
      disabled={!connected || startDisabled}
      disabledReason={!connected ? 'Not connected to the arena' : 'The match is over. Close this arena and open a new one for a rematch.'}
      onClick={startRound}
    >
      {round ? 'Next round' : 'Start round'}
    </StickerButton>
  )

  const na = view.contestants[0].name
  const nb = view.contestants[1].name
  const standing = standingLine(view.match, na, nb)

  return (
    <>
      {heading}
      {closeDialog}
      <MidnightVeil strike={strike} />

      {reconnecting && (
        <Panel variant="plain" accent="candy" padding="sm" role="status" className="border-candy/50">
          <p className="text-small text-bone">Connection lost. Reconnecting… Votes already counted are safe on the server.</p>
        </Panel>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(220px,260px)_minmax(0,1.6fr)_minmax(260px,300px)] lg:items-start">
        <section aria-label="Round controls" className="order-2 flex flex-col gap-5 lg:order-1">
          <Result view={view} matchOver={matchOver} />
          <Panel variant="plain" padding="md" className="flex flex-col gap-5">
            <div>
              <p className="font-mono text-label uppercase tracking-label text-ash">Status</p>
              <p ref={statusRef} tabIndex={-1} className="mt-1 font-sans text-heading text-bone outline-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-(--color-focus)">
                {!round ? 'Waiting for round one' : open ? `Round ${round.index + 1} is live` : matchOver ? 'The match is over' : `Round ${round.index + 1} is over`}
              </p>
              <p className="mt-1 font-mono text-label text-ash">
                {roundsUsed} of {view.maxRounds} rounds used
              </p>
            </div>

            {!open && !matchOver && (
              <fieldset className="flex flex-col gap-2">
                <legend className="font-mono text-label uppercase tracking-label text-ash">Next round length</legend>
                <div className="flex flex-wrap gap-2">
                  {ROUND_CHOICES.map((ms) => (
                    <Chip key={ms} pressed={roundMs === ms} onClick={() => setRoundMs(ms)} className="coarse:min-h-11">
                      {ms / 1000} s
                    </Chip>
                  ))}
                </div>
              </fieldset>
            )}

            <div className="hidden lg:block">{mainAction}</div>
            <StrikeControl arena={arena} connected={connected} audience={view.audience} />
            {open && <p className="text-small text-ash">The round closes by itself at 0:00. The room, not this screen, decides the winner.</p>}
          </Panel>

          {view.match.rounds > 0 && (
            <Panel variant="plain" padding="md" aria-label="Standing">
              <p className="font-mono text-label uppercase tracking-label text-ash">Standing after {view.match.rounds} {view.match.rounds === 1 ? 'round' : 'rounds'}</p>
              <ul className="mt-3 flex flex-col gap-3">
                <Standing name={`A. ${na}`} wins={view.match.winsA} votes={view.match.votesA} />
                <Standing name={`B. ${nb}`} wins={view.match.winsB} votes={view.match.votesB} />
              </ul>
              {standing && <p className="mt-3 text-small text-ash">{standing}</p>}
            </Panel>
          )}
        </section>

        <section aria-label="The face-off" className="order-1 flex min-w-0 flex-col gap-5 lg:order-2">
          <MemoStage view={view} a={fighters[0]} b={fighters[1]} moods={moods} offset={client.offset} reduced={reduced} matchOver={matchOver} struck={strike !== null} />
          <VoteBar a={round?.a ?? 0} b={round?.b ?? 0} nameA={na} nameB={nb} final={round?.status === 'closed'} />
        </section>

        {/* before round one the room code is the first thing a phone needs, so on a small screen the ticket leads */}
        <aside aria-label="Room ticket" className={cn('flex flex-col gap-3 lg:order-3', round ? 'order-3' : 'order-0')}>
          <ArenaTicket
            compact
            className={cn('transition-[filter] duration-500 motion-off:transition-none', open && 'lg:brightness-[.82]')}
            code={code}
            url={url}
            mode={mode ?? 'local'}
            audience={view.audience}
            connected={connected}
            reason={localReason}
            onOpenVoterTab={() => window.open(url, '_blank', 'noopener')}
          />
          {loopback && mode === 'cloud' && (
            <p className="text-small text-candy">This link says localhost, so phones can only reach it from this computer. Open the app from its public address to host for other phones.</p>
          )}
          <Link to="/crypt" className="inline-flex min-h-11 items-center self-start text-small text-ash underline-offset-4 hover:text-bone hover:underline">
            Back to the Crypt
          </Link>
        </aside>
      </div>

      <div className="fixed inset-x-0 bottom-(--shell-inset-bottom) z-(--z-hud) border-t border-slab bg-void/92 p-3 backdrop-blur-sm lg:hidden">{mainAction}</div>
    </>
  )
}

const MemoStage = memo(ArenaStage)

/**
 * Midnight Strike, host side: one button that turns every connected screen Cursed together. The room (not this button)
 * enforces the wait between strikes; the countdown here only mirrors it. Nothing about votes or rounds changes.
 */
function StrikeControl({ arena, connected, audience }: { arena: ArenaHost; connected: boolean; audience: number }) {
  const cooldownLeft = useStrikeCooldown(arena.client)
  const [sentTo, setSentTo] = useState<number | null>(null)
  const waiting = cooldownLeft > 0
  const strike = () => {
    if (arena.strikeMidnight()) setSentTo(audience)
    else toast.error('Not connected to the arena. Try again in a moment.')
  }
  const seconds = Math.ceil(cooldownLeft / 1000)
  return (
    <div className="flex flex-col gap-2 border-t border-slab pt-4">
      <StickerButton
        variant="special"
        block
        icon={<MoonStar />}
        disabled={!connected || waiting}
        disabledReason={!connected ? 'Not connected to the arena' : `Midnight is gathering. Ready in ${seconds} seconds`}
        onClick={strike}
      >
        Strike midnight
      </StickerButton>
      <p className="text-small text-ash">
        {waiting && sentTo !== null
          ? sentTo === 0
            ? `Struck. No phones are connected, so only this screen turned. Ready again in ${seconds} s.`
            : `Struck. Sent to ${sentTo} ${sentTo === 1 ? 'phone' : 'phones'}. Ready again in ${seconds} s.`
          : `Turns this screen and every phone in the room Cursed for ${MIDNIGHT_DURATION_MS / 1000} second.`}
      </p>
    </div>
  )
}

function Standing({ name, wins, votes }: { name: string; wins: number; votes: number }) {
  return (
    <li className="flex flex-col gap-0.5">
      <span className="font-sans text-small font-semibold text-bone">{name}</span>
      <span className="font-mono text-label tabular-nums text-ash">
        {wins} {wins === 1 ? 'round' : 'rounds'} won · {votes} {votes === 1 ? 'vote' : 'votes'}
      </span>
    </li>
  )
}

/**
 * The announcement beside the stage: who won the round that just ended, in words (the creatures only gloat).
 * This panel is the ONE live region at round end; the stage verdict, the bubbles and the vote bar are silent.
 */
function Result({ view, matchOver }: { view: NonNullable<ArenaHost['client']['view']>; matchOver: boolean }) {
  const r = view.round
  if (!r || r.status !== 'closed') return null
  const [na, nb] = [view.contestants[0].name, view.contestants[1].name]
  const winner = r.winner === 'A' ? na : r.winner === 'B' ? nb : null
  return (
    <Panel variant="specimen" padding="md" annotation={`Round ${r.index + 1} result`} role="status" aria-live="polite" className="mt-3">
      {isSilent(r) ? (
        <p className="font-sans text-heading text-void">Nobody voted. Two creatures stare at each other in silence.</p>
      ) : winner ? (
        <p className="font-sans text-heading text-void">
          {winner} wins round {r.index + 1}, {Math.max(r.a, r.b)} to {Math.min(r.a, r.b)}.
        </p>
      ) : isDeadHeat(r) ? (
        <p className="font-sans text-heading text-void">Dead heat, {r.a} all. Start another round to settle it.</p>
      ) : null}
      {matchOver && <p className="mt-2 text-small font-semibold text-void">Match over. {matchOverLine(view.match, na, nb)}</p>}
    </Panel>
  )
}
