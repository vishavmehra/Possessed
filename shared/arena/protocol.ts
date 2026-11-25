/**
 * Haunted Arena wire protocol (CLAUDE.md §4.5, docs/06 §10.1). Shared by the browser client, the
 * local (BroadcastChannel) host and the Durable Object. Relative imports only, no DOM, no clock.
 *
 * Shape of a session
 *   host  --POST /arena/new-->  { code, hostToken }
 *   host  --WS hello.host----->  welcome            (then: round.start / round.end, tally broadcasts)
 *   phone --WS hello.voter---->  welcome (+ yourSide if it already voted this round)
 *   phone --WS vote----------->  ack                (one accepted vote per device per round)
 *   all   <-- tally @ <= 5 Hz, round {started|ended}
 *
 * Sides: contestant[0] is "A", contestant[1] is "B". Device ids are raw on the wire (TLS) and only ever
 * stored salted+hashed (shared/arena/tally.ts). Nothing in a ServerMsg exposes a device id or hash.
 */
import { z } from 'zod'

/* ───────────────────────── constants ───────────────────────── */

export const ARENA_DEFAULT_ROUND_MS = 60_000 // docs digest: 60 s round
export const ARENA_MIN_ROUND_MS = 10_000
export const ARENA_MAX_ROUND_MS = 300_000
export const ARENA_TALLY_HZ = 5 // docs digest: host tally 5x / second
export const ARENA_TALLY_INTERVAL_MS = Math.round(1000 / ARENA_TALLY_HZ)
export const ARENA_MAX_ROUNDS = 8
export const ARENA_MAX_VOTES_PER_ROUND = 500
/**
 * Accepted votes per network source (salted hash of the caller's IP, set by the Worker) per round. Device ids are
 * client-made, so without this one script could open, vote and close until the round is full. Set high enough
 * that a family or a small group on shared Wi-Fi is not refused; a large venue behind one NAT will hit it.
 * Local mode has no source and is never capped.
 */
export const ARENA_MAX_VOTES_PER_SOURCE = 32
/** An idle room (no round open, no activity) is garbage-collected after this long. */
export const ARENA_ROOM_TTL_MS = 6 * 60 * 60 * 1000
export const ARENA_MAX_CLIENT_MSG_CHARS = 1024
export const ARENA_MAX_SERVER_MSG_CHARS = 4096

/**
 * Midnight Strike (FEATURE-PROPOSALS N5): the host turns every connected screen Cursed at the same SERVER time.
 * The room stamps `at` this far ahead of its own clock, so a phone that receives the message a little late still
 * flips together with the rest (it schedules the flip with its measured clock offset, see shared/arena/midnight.ts).
 */
export const MIDNIGHT_LEAD_MS = 700
/** how long a screen stays Cursed */
export const MIDNIGHT_DURATION_MS = 1000
/** the room refuses a second strike inside this window (the host button shows the same wait) */
export const MIDNIGHT_COOLDOWN_MS = 5000
/** a phone ignores a strike whose flip is further away than this on its own estimate of the server clock */
export const MIDNIGHT_MAX_AHEAD_MS = 5000

/* ───────────────────────── room codes ───────────────────────── */

/**
 * 24 symbols chosen to survive being read aloud and typed on a phone: no 0/O, 1/I/L, 2/Z, 5/S, 8/B, U/V clash
 * (V is kept, U dropped). Upper-case only; input is normalised.
 */
export const ROOM_CODE_ALPHABET = 'ACDEFGHJKMNPQRTVWXY34679'
export const ROOM_CODE_MIN = 4
export const ROOM_CODE_MAX = 6
export const ROOM_CODE_DEFAULT_LEN = 5

export const RoomCode = z.string().regex(new RegExp(`^[${ROOM_CODE_ALPHABET}]{${ROOM_CODE_MIN},${ROOM_CODE_MAX}}$`))

/** Upper-cases and strips spaces / dashes / punctuation a human might type ("ab-c12" -> "ABC12"). null if not a valid code. */
export function normalizeRoomCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const cleaned = raw.toUpperCase().replace(/[^A-Z0-9]/g, '')
  return RoomCode.safeParse(cleaned).success ? cleaned : null
}

/** `rand` returns [0,1). The worker passes a crypto-backed one; tests pass a seeded one. */
export function generateRoomCode(rand: () => number, length = ROOM_CODE_DEFAULT_LEN): string {
  const len = Math.min(ROOM_CODE_MAX, Math.max(ROOM_CODE_MIN, Math.trunc(length)))
  let out = ''
  for (let i = 0; i < len; i++) {
    const idx = Math.min(ROOM_CODE_ALPHABET.length - 1, Math.floor(rand() * ROOM_CODE_ALPHABET.length))
    out += ROOM_CODE_ALPHABET[idx]
  }
  return out
}

/* ───────────────────────── primitives ───────────────────────── */

export const Side = z.enum(['A', 'B'])
export type Side = z.infer<typeof Side>
export const otherSide = (s: Side): Side => (s === 'A' ? 'B' : 'A')

export const ArenaContestant = z.object({
  /** creature id on the host's device (opaque to everyone else) */
  id: z.string().min(1).max(64),
  name: z.string().trim().min(1).max(40),
  /** hex accent so the phone can tint its button; the phone never receives the creature image */
  accent: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .optional(),
})
export type ArenaContestant = z.infer<typeof ArenaContestant>

const RoundMs = z.number().int().min(ARENA_MIN_ROUND_MS).max(ARENA_MAX_ROUND_MS)

export const CreateRoomRequest = z
  .object({
    contestants: z.tuple([ArenaContestant, ArenaContestant]),
    roundMs: RoundMs.optional(),
  })
  .refine((v) => v.contestants[0].id !== v.contestants[1].id, { message: 'contestants must be two distinct creatures', path: ['contestants'] })
export type CreateRoomRequest = z.infer<typeof CreateRoomRequest>

export const HostToken = z.string().min(16).max(64)
export const CreateRoomResponse = z.object({ code: RoomCode, hostToken: HostToken })
export type CreateRoomResponse = z.infer<typeof CreateRoomResponse>

/* ───────────────────────── public views (never contain device ids) ───────────────────────── */

export const RoundView = z.object({
  index: z.number().int().min(0),
  status: z.enum(['open', 'closed']),
  openedAt: z.number(),
  endsAt: z.number().optional(),
  a: z.number().int().min(0),
  b: z.number().int().min(0),
  total: z.number().int().min(0),
  /** live leader while open, final winner once closed; null on a tie / no votes */
  winner: Side.nullable(),
  tie: z.boolean(),
})
export type RoundView = z.infer<typeof RoundView>

export const MatchView = z.object({
  /** closed rounds so far */
  rounds: z.number().int().min(0),
  winsA: z.number().int().min(0),
  winsB: z.number().int().min(0),
  votesA: z.number().int().min(0),
  votesB: z.number().int().min(0),
  winner: Side.nullable(),
  tie: z.boolean(),
})
export type MatchView = z.infer<typeof MatchView>

export const RoomStatus = z.enum(['waiting', 'active', 'finished'])
export type RoomStatus = z.infer<typeof RoomStatus>

export const RoomView = z.object({
  code: RoomCode,
  status: RoomStatus,
  contestants: z.tuple([ArenaContestant, ArenaContestant]),
  roundMs: RoundMs,
  maxRounds: z.number().int().positive(),
  round: RoundView.nullable(),
  match: MatchView,
  /** connected phones that said hello as voters */
  audience: z.number().int().min(0),
  /** server clock at the time the view was built; clients derive an offset from it */
  serverNow: z.number(),
})
export type RoomView = z.infer<typeof RoomView>

/* ───────────────────────── client -> server ───────────────────────── */

export const VOTE_REASONS = ['no_open_round', 'round_closed', 'unknown_contestant', 'invalid_device', 'duplicate', 'capacity'] as const
export const VoteReason = z.enum(VOTE_REASONS)
export type VoteReason = z.infer<typeof VoteReason>

const DeviceId = z.string().min(1).max(128)

export const ClientMsg = z.discriminatedUnion('t', [
  z.object({ t: z.literal('hello.host'), hostToken: HostToken }),
  z.object({ t: z.literal('hello.voter'), deviceId: DeviceId }),
  z.object({ t: z.literal('vote'), deviceId: DeviceId, side: Side }),
  z.object({ t: z.literal('round.start'), durationMs: RoundMs.optional() }),
  z.object({ t: z.literal('round.end') }),
  /** host only: strike Midnight across the room (rate limited by the room) */
  z.object({ t: z.literal('midnight') }),
  z.object({ t: z.literal('ping') }),
])
export type ClientMsg = z.infer<typeof ClientMsg>

/* ───────────────────────── server -> client ───────────────────────── */

export const ARENA_ERROR_CODES = ['bad_message', 'too_large', 'unauthorized', 'not_host', 'bad_state', 'too_many_rounds', 'rate_limited', 'room_gone'] as const
export const ArenaErrorCode = z.enum(ARENA_ERROR_CODES)
export type ArenaErrorCode = z.infer<typeof ArenaErrorCode>

export const ServerMsg = z.discriminatedUnion('t', [
  z.object({ t: z.literal('welcome'), role: z.enum(['host', 'voter']), room: RoomView, yourSide: Side.nullable() }),
  /** throttled to ARENA_TALLY_HZ; `seq` is strictly increasing per room instance */
  z.object({
    t: z.literal('tally'),
    seq: z.number(),
    serverNow: z.number(),
    audience: z.number().int().min(0),
    status: RoomStatus,
    round: RoundView.nullable(),
  }),
  z.object({ t: z.literal('round'), event: z.enum(['started', 'ended']), room: RoomView }),
  z.object({ t: z.literal('ack'), ok: z.boolean(), reason: VoteReason.optional(), side: Side.nullable() }),
  z.object({ t: z.literal('error'), code: ArenaErrorCode, message: z.string().max(200) }),
  z.object({ t: z.literal('pong'), serverNow: z.number() }),
  /**
   * Midnight Strike. `at` is the SERVER epoch-ms at which every screen turns Cursed, `durationMs` how long it stays so.
   * `n` is strictly increasing per room (seeded from the clock, like tally `seq`), so a phone drops a repeat.
   * Carries no device id and nothing about who is connected.
   */
  z.object({
    t: z.literal('midnight'),
    n: z.number().int().min(0),
    at: z.number(),
    durationMs: z.number().int().min(100).max(5000),
  }),
])
export type ServerMsg = z.infer<typeof ServerMsg>
export type TallyMsg = Extract<ServerMsg, { t: 'tally' }>
export type AckMsg = Extract<ServerMsg, { t: 'ack' }>
export type MidnightMsg = Extract<ServerMsg, { t: 'midnight' }>

/* ───────────────────────── (de)serialisation ───────────────────────── */

export type ParseFailure = 'too_large' | 'bad_json' | 'bad_message'
export type Parsed<T> = { readonly ok: true; readonly msg: T } | { readonly ok: false; readonly error: ParseFailure }

function parseWith<T>(schema: z.ZodType<T>, raw: unknown, maxChars: number): Parsed<T> {
  if (typeof raw !== 'string') return { ok: false, error: 'bad_json' }
  if (raw.length > maxChars) return { ok: false, error: 'too_large' }
  let json: unknown
  try {
    json = JSON.parse(raw)
  } catch {
    return { ok: false, error: 'bad_json' }
  }
  const r = schema.safeParse(json)
  return r.success ? { ok: true, msg: r.data } : { ok: false, error: 'bad_message' }
}

export const parseClientMsg = (raw: unknown): Parsed<ClientMsg> => parseWith<ClientMsg>(ClientMsg, raw, ARENA_MAX_CLIENT_MSG_CHARS)
export const parseServerMsg = (raw: unknown): Parsed<ServerMsg> => parseWith<ServerMsg>(ServerMsg, raw, ARENA_MAX_SERVER_MSG_CHARS)
export const encodeMsg = (m: ClientMsg | ServerMsg): string => JSON.stringify(m)

/* ───────────────────────── view helpers (pure) ───────────────────────── */

export const statusFromRound = (round: RoundView | null): RoomStatus => (round === null ? 'waiting' : round.status === 'open' ? 'active' : 'finished')

/** Folds a throttled tally into the last full view. `match` only changes on round events, which carry a whole view. */
export function mergeTally(view: RoomView, t: TallyMsg): RoomView {
  return { ...view, status: t.status, round: t.round, audience: t.audience, serverNow: t.serverNow }
}

/** Milliseconds left in an open round, on the SERVER clock translated by `offset` (= serverNow - localNow). */
export function remainingMs(round: RoundView | null, localNow: number, offset: number): number {
  if (!round || round.status !== 'open' || round.endsAt === undefined) return 0
  return Math.max(0, round.endsAt - (localNow + offset))
}

/** 0..1 share of the vote for side A (0.5 when nobody voted). */
export function shareA(round: Pick<RoundView, 'a' | 'b'> | null): number {
  if (!round) return 0.5
  const total = round.a + round.b
  return total === 0 ? 0.5 : round.a / total
}
