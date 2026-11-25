/**
 * Haunted Arena vote accounting. CLAUDE.md §4.5, docs/06 §10.1, docs/18 §11.2.
 * Pure + serialisable (JSON-safe, fits Durable Object storage). Shared by app and worker:
 * relative imports only, no DOM, no clock — `now` is always passed in.
 *
 * Policy (the "configured voting policy" of docs/18):
 *  - one accepted vote per device per round; the FIRST vote stands, later attempts (including a
 *    changed mind) are rejected as `duplicate`. The same device may vote again in the next round.
 *  - votes for a closed round (explicitly closed, or past `endsAt`), for an unknown contestant,
 *    or with an unusable device id are rejected and never touch the state.
 *  - the tally is DERIVED from the per-device vote map, so tally == accepted votes by construction.
 *  - raw device ids are never stored: only a salted hash (`hashDevice`).
 *
 * Honest limit: a device id is a client-generated token, so one person with several devices (or one
 * who clears storage) can vote more than once. That is "one vote per phone", not per human.
 */

export interface ArenaRound {
  readonly index: number
  readonly status: 'open' | 'closed'
  readonly openedAt: number
  readonly endsAt?: number
  readonly closedAt?: number
  /** hashed device id -> contestant id */
  readonly votes: Readonly<Record<string, string>>
}

export interface ArenaTally {
  /** Room code; also the hash salt so ids do not correlate across rooms. */
  readonly roomId: string
  readonly contestants: readonly [string, string]
  readonly rounds: readonly ArenaRound[]
}

export type VoteRejection = 'no_open_round' | 'round_closed' | 'unknown_contestant' | 'invalid_device' | 'duplicate'
export type VoteResult =
  | { readonly ok: true; readonly state: ArenaTally }
  | { readonly ok: false; readonly reason: VoteRejection; readonly state: ArenaTally }

export interface RoundResult {
  readonly counts: Readonly<Record<string, number>>
  readonly total: number
  /** Contestant id with strictly more votes, or null on a tie / no votes. */
  readonly winner: string | null
  readonly tie: boolean
}

export interface MatchResult {
  readonly roundsWon: Readonly<Record<string, number>>
  readonly votes: Readonly<Record<string, number>>
  /** Most rounds won, then most total votes; null when still level. */
  readonly winner: string | null
  readonly tie: boolean
}

const MAX_DEVICE_ID_LEN = 128

// cyrb53 — small non-cryptographic 53-bit hash. ponytail: not collision-hard against an attacker who
// can choose ids; swap for SHA-256 inside the Durable Object if device-id forging ever matters.
function cyrb53(str: string, seed: number): number {
  let h1 = 0xdeadbeef ^ seed
  let h2 = 0x41c6ce57 ^ seed
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 2654435761)
    h2 = Math.imul(h2 ^ ch, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return 4294967296 * (2097151 & h2) + (h1 >>> 0)
}

/** Salted, one-way-ish device key. Two 53-bit passes (~106 bits) keep accidental collisions negligible. */
export function hashDevice(deviceId: string, salt: string): string {
  const input = `${salt}\u0000${deviceId}`
  return `d${cyrb53(input, 0).toString(36)}${cyrb53(input, 1).toString(36)}`
}

export function createArena(roomId: string, contestants: readonly [string, string]): ArenaTally {
  if (contestants[0] === contestants[1]) throw new Error('Arena needs two distinct contestants')
  return { roomId, contestants: [contestants[0], contestants[1]], rounds: [] }
}

export const currentRound = (s: ArenaTally): ArenaRound | undefined => s.rounds[s.rounds.length - 1]

/** Starts a new round. An open previous round is closed first, so at most one round is ever open. */
export function openRound(s: ArenaTally, now: number, durationMs?: number): ArenaTally {
  const prev = currentRound(s)
  const rounds = prev?.status === 'open' ? [...s.rounds.slice(0, -1), { ...prev, status: 'closed' as const, closedAt: now }] : [...s.rounds]
  const endsAt = durationMs !== undefined && Number.isFinite(durationMs) && durationMs > 0 ? now + durationMs : undefined
  rounds.push({ index: s.rounds.length, status: 'open', openedAt: now, ...(endsAt !== undefined && { endsAt }), votes: {} })
  return { ...s, rounds }
}

export function closeRound(s: ArenaTally, now: number): ArenaTally {
  const r = currentRound(s)
  if (!r || r.status === 'closed') return s
  return { ...s, rounds: [...s.rounds.slice(0, -1), { ...r, status: 'closed', closedAt: now }] }
}

export function castVote(s: ArenaTally, deviceId: unknown, contestant: unknown, now: number): VoteResult {
  const reject = (reason: VoteRejection): VoteResult => ({ ok: false, reason, state: s })
  const r = currentRound(s)
  if (!r) return reject('no_open_round')
  if (r.status === 'closed' || (r.endsAt !== undefined && now >= r.endsAt)) return reject('round_closed')
  if (typeof contestant !== 'string' || !s.contestants.includes(contestant)) return reject('unknown_contestant')
  if (typeof deviceId !== 'string' || deviceId.length === 0 || deviceId.length > MAX_DEVICE_ID_LEN) return reject('invalid_device')
  const key = hashDevice(deviceId, s.roomId)
  if (Object.hasOwn(r.votes, key)) return reject('duplicate')
  const round: ArenaRound = { ...r, votes: { ...r.votes, [key]: contestant } }
  return { ok: true, state: { ...s, rounds: [...s.rounds.slice(0, -1), round] } }
}

export function roundResult(s: ArenaTally, round: ArenaRound): RoundResult {
  const counts: Record<string, number> = { [s.contestants[0]]: 0, [s.contestants[1]]: 0 }
  for (const c of Object.values(round.votes)) counts[c] = (counts[c] ?? 0) + 1
  const [a, b] = [counts[s.contestants[0]], counts[s.contestants[1]]]
  const tie = a === b
  const winner = tie ? null : a > b ? s.contestants[0] : s.contestants[1]
  return { counts, total: a + b, winner, tie }
}

/** Live tally of the current round (what the host screen shows). Zeroes before any round exists. */
export function currentTally(s: ArenaTally): RoundResult & { readonly roundIndex: number; readonly status: 'waiting' | 'open' | 'closed' } {
  const r = currentRound(s)
  if (!r) {
    const counts = { [s.contestants[0]]: 0, [s.contestants[1]]: 0 }
    return { counts, total: 0, winner: null, tie: true, roundIndex: -1, status: 'waiting' }
  }
  return { ...roundResult(s, r), roundIndex: r.index, status: r.status }
}

/** Standing across CLOSED rounds: rounds won, tie-broken by total votes, else a tie. */
export function matchResult(s: ArenaTally): MatchResult {
  const [a, b] = s.contestants
  const roundsWon: Record<string, number> = { [a]: 0, [b]: 0 }
  const votes: Record<string, number> = { [a]: 0, [b]: 0 }
  for (const r of s.rounds) {
    if (r.status !== 'closed') continue
    const res = roundResult(s, r)
    votes[a] += res.counts[a]
    votes[b] += res.counts[b]
    if (res.winner) roundsWon[res.winner] += 1
  }
  const pick = (x: number, y: number) => (x === y ? null : x > y ? a : b)
  const winner = pick(roundsWon[a], roundsWon[b]) ?? pick(votes[a], votes[b])
  return { roundsWon, votes, winner, tie: winner === null }
}
