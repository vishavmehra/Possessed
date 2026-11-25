/**
 * Pure Arena room logic: state + events -> next state + facts about what happened. No sockets, no timers, no clock
 * (`now` is always injected). The Durable Object and the in-browser local host both drive this through RoomEngine
 * (engine.ts), so cloud and local mode behave identically. Vote accounting itself is shared/arena/tally.ts.
 */
import { z } from 'zod'
import {
  castVote,
  closeRound,
  createArena,
  currentRound,
  hashDevice,
  matchResult,
  openRound,
  roundResult,
  type ArenaRound,
  type ArenaTally,
} from './tally'
import {
  ARENA_DEFAULT_ROUND_MS,
  ARENA_MAX_ROUNDS,
  ARENA_MAX_VOTES_PER_ROUND,
  ARENA_MAX_VOTES_PER_SOURCE,
  ARENA_ROOM_TTL_MS,
  ArenaContestant,
  RoomCode,
  statusFromRound,
  type AckMsg,
  type ArenaErrorCode,
  type MatchView,
  type RoomStatus,
  type RoomView,
  type RoundView,
  type Side,
  type TallyMsg,
} from './protocol'
import { constantTimeEqual, sha256HexSync } from './sha256'

/* ───────────────────────── state ───────────────────────── */

export interface RoomState {
  readonly v: 1
  readonly code: string
  readonly createdAt: number
  readonly lastActivityAt: number
  readonly roundMs: number
  readonly contestants: readonly [ArenaContestant, ArenaContestant]
  /** salted hash of the host token; the raw token is never stored */
  readonly hostKey: string
  readonly tally: ArenaTally
  /**
   * accepted votes per hashed network source in round `round` (cloud mode only; finding 3 of SECURITY-REVIEW).
   * Persisted so the cap survives a Durable Object wake-up. Absent in rooms created before it existed.
   */
  readonly sourceVotes?: { readonly round: number; readonly counts: Readonly<Record<string, number>> }
}

const RoundSchema = z.object({
  index: z.number().int().min(0),
  status: z.enum(['open', 'closed']),
  openedAt: z.number(),
  endsAt: z.number().optional(),
  closedAt: z.number().optional(),
  votes: z.record(z.string(), z.string()),
})

/** Used to load persisted state (Durable Object storage / localStorage) defensively. */
export const RoomStateSchema = z.object({
  v: z.literal(1),
  code: RoomCode,
  createdAt: z.number(),
  lastActivityAt: z.number(),
  roundMs: z.number().int().positive(),
  contestants: z.tuple([ArenaContestant, ArenaContestant]),
  hostKey: z.string().min(1),
  tally: z.object({
    roomId: z.string(),
    contestants: z.tuple([z.string(), z.string()]),
    rounds: z.array(RoundSchema),
  }),
  sourceVotes: z.object({ round: z.number().int().min(0), counts: z.record(z.string(), z.number().int().min(0)) }).optional(),
})

export function parseRoomState(raw: unknown): RoomState | null {
  const r = RoomStateSchema.safeParse(raw)
  if (!r.success) return null
  const s = r.data
  // The tally must be about the same two contestants as the room (guards against hand-edited storage).
  if (s.tally.contestants[0] !== s.contestants[0].id || s.tally.contestants[1] !== s.contestants[1].id) return null
  return s as RoomState
}

const HOST_KEY_PREFIX = 'sha256:'

/** SHA-256 of the host token, domain-separated by the room code (SECURITY-REVIEW finding 12). */
export const hostKeyFor = (hostToken: string, code: string): string => `${HOST_KEY_PREFIX}${sha256HexSync(`host:${code}\u0000${hostToken}`)}`

/** the pre-SHA-256 key format (cyrb53); only read, so rooms persisted before the switch keep their host */
const legacyHostKeyFor = (hostToken: string, code: string): string => hashDevice(hostToken, `host:${code}`)

export function createRoom(input: { code: string; contestants: readonly [ArenaContestant, ArenaContestant]; roundMs?: number; hostToken: string }, now: number): RoomState {
  return {
    v: 1,
    code: input.code,
    createdAt: now,
    lastActivityAt: now,
    roundMs: input.roundMs ?? ARENA_DEFAULT_ROUND_MS,
    contestants: [input.contestants[0], input.contestants[1]],
    hostKey: hostKeyFor(input.hostToken, input.code),
    tally: createArena(input.code, [input.contestants[0].id, input.contestants[1].id]),
  }
}

export function verifyHost(s: RoomState, hostToken: unknown): boolean {
  if (typeof hostToken !== 'string') return false
  const expected = s.hostKey.startsWith(HOST_KEY_PREFIX) ? hostKeyFor(hostToken, s.code) : legacyHostKeyFor(hostToken, s.code)
  return constantTimeEqual(expected, s.hostKey)
}

/* ───────────────────────── views ───────────────────────── */

/** unknown sides map to '' so castVote rejects them as unknown_contestant instead of silently picking B */
const sideToId = (s: RoomState, side: Side): string => (side === 'A' ? s.contestants[0].id : side === 'B' ? s.contestants[1].id : '')

export function roundViewOf(s: RoomState, r: ArenaRound): RoundView {
  const res = roundResult(s.tally, r)
  const a = res.counts[s.contestants[0].id] ?? 0
  const b = res.counts[s.contestants[1].id] ?? 0
  const winner: Side | null = res.winner === null ? null : res.winner === s.contestants[0].id ? 'A' : 'B'
  return {
    index: r.index,
    status: r.status,
    openedAt: r.openedAt,
    ...(r.endsAt !== undefined && { endsAt: r.endsAt }),
    a,
    b,
    total: a + b,
    winner,
    tie: res.tie,
  }
}

export function matchViewOf(s: RoomState): MatchView {
  const m = matchResult(s.tally)
  const [ia, ib] = [s.contestants[0].id, s.contestants[1].id]
  return {
    rounds: s.tally.rounds.filter((r) => r.status === 'closed').length,
    winsA: m.roundsWon[ia] ?? 0,
    winsB: m.roundsWon[ib] ?? 0,
    votesA: m.votes[ia] ?? 0,
    votesB: m.votes[ib] ?? 0,
    winner: m.winner === null ? null : m.winner === ia ? 'A' : 'B',
    tie: m.tie,
  }
}

export function currentRoundView(s: RoomState): RoundView | null {
  const r = currentRound(s.tally)
  return r ? roundViewOf(s, r) : null
}

export const statusOf = (s: RoomState): RoomStatus => statusFromRound(currentRoundView(s))

export function viewOf(s: RoomState, audience: number, now: number): RoomView {
  return {
    code: s.code,
    status: statusOf(s),
    contestants: [s.contestants[0], s.contestants[1]],
    roundMs: s.roundMs,
    maxRounds: ARENA_MAX_ROUNDS,
    round: currentRoundView(s),
    match: matchViewOf(s),
    audience,
    serverNow: now,
  }
}

export function tallyMsgOf(s: RoomState, audience: number, seq: number, now: number): TallyMsg {
  const round = currentRoundView(s)
  return { t: 'tally', seq, serverNow: now, audience, status: statusFromRound(round), round }
}

/** Which side this device voted for in the CURRENT round (open or just closed); null if it did not vote / no round. */
export function sideOf(s: RoomState, deviceId: unknown): Side | null {
  const r = currentRound(s.tally)
  if (!r || typeof deviceId !== 'string' || deviceId.length === 0 || deviceId.length > 128) return null
  const key = hashDevice(deviceId, s.tally.roomId)
  if (!Object.hasOwn(r.votes, key)) return null
  const c = r.votes[key]
  return c === s.contestants[0].id ? 'A' : c === s.contestants[1].id ? 'B' : null
}

/* ───────────────────────── events ───────────────────────── */

export type RoomEvent =
  | { readonly type: 'host.start'; readonly durationMs?: number }
  | { readonly type: 'host.end' }
  | { readonly type: 'vote'; readonly deviceId: string; readonly side: Side; readonly source?: string }
  /** alarm / housekeeping: closes an overdue round, flags an idle room as expired */
  | { readonly type: 'settle' }

export interface RoomStep {
  readonly state: RoomState
  /** the state changed and must be written to storage */
  readonly persist: boolean
  /** a round started / ended in this step (broadcast a `round` message + an unthrottled tally) */
  readonly announce: 'started' | 'ended' | null
  /** the live tally changed (broadcast through the 5 Hz throttle) */
  readonly dirty: boolean
  readonly ack?: AckMsg
  readonly error?: { readonly code: ArenaErrorCode; readonly message: string }
  /** idle past the TTL with no open round: delete the room */
  readonly expired: boolean
}

function settle(s: RoomState, now: number): { state: RoomState; ended: boolean } {
  const r = currentRound(s.tally)
  if (r && r.status === 'open' && r.endsAt !== undefined && now >= r.endsAt) {
    // closedAt = endsAt so results do not depend on how late the alarm fired
    return { state: { ...s, tally: closeRound(s.tally, r.endsAt) }, ended: true }
  }
  return { state: s, ended: false }
}

export function applyEvent(prev: RoomState, event: RoomEvent, now: number): RoomStep {
  const settled = settle(prev, now)
  let state = settled.state
  const base = { persist: settled.ended, announce: (settled.ended ? 'ended' : null) as RoomStep['announce'], dirty: settled.ended, expired: false }
  const open = currentRound(state.tally)?.status === 'open'

  switch (event.type) {
    case 'settle': {
      const expired = !open && now - state.lastActivityAt >= ARENA_ROOM_TTL_MS
      return { ...base, state, expired }
    }

    case 'host.start': {
      if (open) return { ...base, state, error: { code: 'bad_state', message: 'A round is already running.' } }
      if (state.tally.rounds.length >= ARENA_MAX_ROUNDS) return { ...base, state, error: { code: 'too_many_rounds', message: `This room is limited to ${ARENA_MAX_ROUNDS} rounds.` } }
      state = { ...state, lastActivityAt: now, tally: openRound(state.tally, now, event.durationMs ?? state.roundMs) }
      return { ...base, state, persist: true, announce: 'started', dirty: true }
    }

    case 'host.end': {
      if (!open) return { ...base, state, error: { code: 'bad_state', message: 'No round is running.' } }
      state = { ...state, lastActivityAt: now, tally: closeRound(state.tally, now) }
      return { ...base, state, persist: true, announce: 'ended', dirty: true }
    }

    case 'vote': {
      const round = currentRound(state.tally)
      if (round && round.status === 'open' && Object.keys(round.votes).length >= ARENA_MAX_VOTES_PER_ROUND) {
        return { ...base, state, ack: { t: 'ack', ok: false, reason: 'capacity', side: sideOf(state, event.deviceId) } }
      }
      const res = castVote(state.tally, event.deviceId, sideToId(state, event.side), now)
      if (!res.ok) return { ...base, state, ack: { t: 'ack', ok: false, reason: res.reason, side: sideOf(state, event.deviceId) } }
      let sourceVotes = state.sourceVotes
      if (event.source !== undefined && round) {
        // checked after castVote, so a duplicate or a closed round still reports its own reason and costs no quota
        const key = hashDevice(event.source, `src:${state.code}`)
        const counts = sourceVotes?.round === round.index ? sourceVotes.counts : {}
        const used = Object.hasOwn(counts, key) ? (counts[key] ?? 0) : 0
        if (used >= ARENA_MAX_VOTES_PER_SOURCE) return { ...base, state, ack: { t: 'ack', ok: false, reason: 'capacity', side: sideOf(state, event.deviceId) } }
        sourceVotes = { round: round.index, counts: { ...counts, [key]: used + 1 } }
      }
      state = { ...state, lastActivityAt: now, tally: res.state, ...(sourceVotes !== undefined && { sourceVotes }) }
      return { ...base, state, persist: true, dirty: true, ack: { t: 'ack', ok: true, side: event.side } }
    }
  }
}

/** The single timestamp the host environment must wake us at (round end, else idle expiry). */
export function nextAlarm(s: RoomState): number {
  const r = currentRound(s.tally)
  if (r && r.status === 'open' && r.endsAt !== undefined) return r.endsAt
  return s.lastActivityAt + ARENA_ROOM_TTL_MS
}
