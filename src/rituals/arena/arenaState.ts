/**
 * Client-side view of one Arena room: a pure reducer over the server protocol. Used by the host screen and the phone
 * screen alike, so both fold `welcome` / `round` / `tally` / `ack` / `error` exactly the same way.
 *
 * It only ever READS server facts. Votes are counted by the room (shared/arena); nothing here adds, removes or edits a
 * count, which is also why mood changes (moodsFor) can never corrupt the tally.
 */
import { mergeTally, remainingMs, type AckMsg, type ArenaErrorCode, type RoomView, type ServerMsg, type Side } from '@shared/arena/protocol'
import type { LinkStatus } from '@/engine/arena/links'

export interface ClientState {
  view: RoomView | null
  /** server clock minus local clock (ms), refreshed by every message that carries serverNow */
  offset: number
  link: LinkStatus
  /** the side THIS phone voted for in the current round (the server is the source of truth) */
  yourSide: Side | null
  /** last answer to a vote this client sent */
  ack: AckMsg | null
  /** last protocol error from the server */
  error: { code: ArenaErrorCode; message: string } | null
  /** highest tally seq applied since the last welcome (stale / duplicate tallies are dropped) */
  lastSeq: number
}

export const initialClient: ClientState = { view: null, offset: 0, link: 'closed', yourSide: null, ack: null, error: null, lastSeq: -1 }

export type ClientEvent =
  | { type: 'status'; status: LinkStatus }
  | { type: 'msg'; msg: ServerMsg; now: number }
  | { type: 'reset' }

export function clientReducer(s: ClientState, e: ClientEvent): ClientState {
  switch (e.type) {
    case 'reset':
      return initialClient
    case 'status':
      return s.link === e.status ? s : { ...s, link: e.status }
    case 'msg': {
      const m = e.msg
      switch (m.t) {
        case 'welcome':
          return { ...s, view: m.room, offset: m.room.serverNow - e.now, yourSide: m.yourSide, error: null, lastSeq: -1 }
        case 'round':
          return {
            ...s,
            view: m.room,
            offset: m.room.serverNow - e.now,
            // a new round starts with a clean slate; an ended round keeps showing what this phone voted
            ...(m.event === 'started' && { yourSide: null, ack: null }),
          }
        case 'tally':
          if (!s.view || m.seq <= s.lastSeq) return s
          return { ...s, view: mergeTally(s.view, m), offset: m.serverNow - e.now, lastSeq: m.seq }
        case 'ack':
          // ok acks and duplicate acks both carry the side that stands; refusals without a side leave it alone
          return { ...s, ack: m, yourSide: m.side ?? s.yourSide }
        case 'error':
          return { ...s, error: { code: m.code, message: m.message } }
        case 'pong':
          return s
      }
    }
  }
}

/** Milliseconds left on the open round, on the server's clock. 0 when no round is open. */
export const remainingNow = (s: Pick<ClientState, 'view' | 'offset'>, localNow: number): number => remainingMs(s.view?.round ?? null, localNow, s.offset)

/** `1:05`, `0:09`. Rounds up so the display never shows 0:00 while the round is still open. */
export function formatClock(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000))
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

export type RoundPhase = 'waiting' | 'open' | 'counting' | 'closed'

/** `counting` = the local clock hit zero but the server has not announced the end yet. */
export function roundPhase(s: Pick<ClientState, 'view' | 'offset'>, localNow: number): RoundPhase {
  const r = s.view?.round
  if (!r) return 'waiting'
  if (r.status === 'closed') return 'closed'
  return remainingNow(s, localNow) <= 0 ? 'counting' : 'open'
}

/** Share of the vote for A as an integer percent, 50 when nobody voted (display only). */
export function percentA(round: { a: number; b: number } | null | undefined): number {
  if (!round || round.a + round.b === 0) return 50
  return Math.round((round.a / (round.a + round.b)) * 100)
}

export const VOTE_REFUSAL_COPY: Record<NonNullable<AckMsg['reason']>, string> = {
  no_open_round: 'No round is running yet.',
  round_closed: 'Too late. That round just ended.',
  unknown_contestant: 'That contestant is not in this arena.',
  invalid_device: 'This phone could not be recognised. Reload the page.',
  duplicate: 'You already voted this round. One vote per phone.',
  capacity: 'This round is full. Wait for the next one.',
}
