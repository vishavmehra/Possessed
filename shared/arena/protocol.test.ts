import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import {
  ARENA_MAX_CLIENT_MSG_CHARS,
  ARENA_TALLY_INTERVAL_MS,
  ClientMsg,
  CreateRoomRequest,
  type RoomView,
  ROOM_CODE_ALPHABET,
  ServerMsg,
  encodeMsg,
  generateRoomCode,
  mergeTally,
  normalizeRoomCode,
  parseClientMsg,
  parseServerMsg,
  remainingMs,
  shareA,
  statusFromRound,
  type RoundView,
  type TallyMsg,
} from './protocol'

const A = { id: 'creature-a', name: 'Ketch-Up' }
const B = { id: 'creature-b', name: 'Grandpa Mug', accent: '#B6FF3B' }

const round = (over: Partial<RoundView> = {}): RoundView => ({
  index: 0,
  status: 'open',
  openedAt: 1000,
  endsAt: 61_000,
  a: 3,
  b: 1,
  total: 4,
  winner: 'A',
  tie: false,
  ...over,
})
const view = (over: Partial<RoomView> = {}): RoomView => ({
  code: 'ACD34',
  status: 'active',
  contestants: [A, B],
  roundMs: 60_000,
  maxRounds: 8,
  round: round(),
  match: { rounds: 0, winsA: 0, winsB: 0, votesA: 0, votesB: 0, winner: null, tie: true },
  audience: 3,
  serverNow: 5000,
  ...over,
})

describe('arena protocol: constants', () => {
  it('tally broadcast is 5 Hz', () => {
    expect(ARENA_TALLY_INTERVAL_MS).toBe(200)
  })
})

describe('arena protocol: room codes', () => {
  it('alphabet has no ambiguous glyphs and is unique', () => {
    expect(new Set(ROOM_CODE_ALPHABET).size).toBe(ROOM_CODE_ALPHABET.length)
    for (const bad of '0O1IL2Z5S8BU') expect(ROOM_CODE_ALPHABET).not.toContain(bad)
  })

  it('generates 4-6 char codes from the alphabet, for any random source', () => {
    fc.assert(
      fc.property(fc.array(fc.double({ min: 0, max: 1, noNaN: true }), { minLength: 1, maxLength: 12 }), fc.integer({ min: -3, max: 12 }), (rs, len) => {
        let i = 0
        const code = generateRoomCode(() => rs[i++ % rs.length], len)
        expect(code.length).toBeGreaterThanOrEqual(4)
        expect(code.length).toBeLessThanOrEqual(6)
        for (const ch of code) expect(ROOM_CODE_ALPHABET).toContain(ch)
        expect(normalizeRoomCode(code)).toBe(code)
      }),
    )
  })

  it('a rand() of exactly 1 (out of contract) still yields a valid symbol', () => {
    expect(normalizeRoomCode(generateRoomCode(() => 1))).not.toBeNull()
  })

  it('normalises what humans type and rejects everything else', () => {
    expect(normalizeRoomCode(' ac-d34 ')).toBe('ACD34')
    expect(normalizeRoomCode('abc')).toBeNull() // too short
    expect(normalizeRoomCode('ABCDEFG')).toBeNull() // too long
    expect(normalizeRoomCode('ACDO1')).toBeNull() // ambiguous glyphs
    expect(normalizeRoomCode(42)).toBeNull()
    expect(normalizeRoomCode(undefined)).toBeNull()
  })
})

describe('arena protocol: client messages', () => {
  const ok = (m: unknown) => parseClientMsg(JSON.stringify(m))

  it('accepts each message type', () => {
    expect(ok({ t: 'hello.host', hostToken: 'x'.repeat(24) }).ok).toBe(true)
    expect(ok({ t: 'hello.voter', deviceId: 'phone-1' }).ok).toBe(true)
    expect(ok({ t: 'vote', deviceId: 'phone-1', side: 'A' }).ok).toBe(true)
    expect(ok({ t: 'round.start' }).ok).toBe(true)
    expect(ok({ t: 'round.start', durationMs: 30_000 }).ok).toBe(true)
    expect(ok({ t: 'round.end' }).ok).toBe(true)
    expect(ok({ t: 'ping' }).ok).toBe(true)
  })

  it('rejects malformed, hostile and out-of-range input', () => {
    expect(ok({ t: 'vote', deviceId: 'p', side: 'C' }).ok).toBe(false)
    expect(ok({ t: 'vote', deviceId: '', side: 'A' }).ok).toBe(false)
    expect(ok({ t: 'vote', deviceId: 'x'.repeat(129), side: 'A' }).ok).toBe(false)
    expect(ok({ t: 'vote', side: 'A' }).ok).toBe(false)
    expect(ok({ t: 'round.start', durationMs: 5 }).ok).toBe(false)
    expect(ok({ t: 'round.start', durationMs: 301_000 }).ok).toBe(false)
    expect(ok({ t: 'round.start', durationMs: 'soon' }).ok).toBe(false)
    expect(ok({ t: 'hello.host', hostToken: 'short' }).ok).toBe(false)
    expect(ok({ t: 'nope' }).ok).toBe(false)
    expect(ok(null).ok).toBe(false)
    expect(ok([]).ok).toBe(false)
    expect(parseClientMsg('{not json')).toEqual({ ok: false, error: 'bad_json' })
    expect(parseClientMsg(42)).toEqual({ ok: false, error: 'bad_json' })
    expect(parseClientMsg(new ArrayBuffer(4))).toEqual({ ok: false, error: 'bad_json' })
    expect(parseClientMsg('x'.repeat(ARENA_MAX_CLIENT_MSG_CHARS + 1))).toEqual({ ok: false, error: 'too_large' })
  })

  it('parse never throws on arbitrary strings, and anything it accepts round-trips through the schema', () => {
    fc.assert(
      fc.property(fc.string(), (s) => {
        const r = parseClientMsg(s)
        if (r.ok) expect(ClientMsg.safeParse(JSON.parse(s)).success).toBe(true)
      }),
      { numRuns: 300 },
    )
    fc.assert(
      fc.property(fc.jsonValue(), (v) => {
        const r = parseClientMsg(JSON.stringify(v))
        expect(typeof r.ok).toBe('boolean')
      }),
      { numRuns: 300 },
    )
  })

  it('a vote cannot smuggle extra fields into the parsed message identity (strips unknown keys)', () => {
    const r = parseClientMsg(JSON.stringify({ t: 'vote', deviceId: 'p', side: 'B', weight: 1000 }))
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.msg).toEqual({ t: 'vote', deviceId: 'p', side: 'B' })
  })
})

describe('arena protocol: server messages + views', () => {
  it('parses every server message the engine can emit', () => {
    const msgs = [
      { t: 'welcome', role: 'voter', room: view(), yourSide: null },
      { t: 'tally', seq: 1, serverNow: 5, audience: 2, status: 'active', round: round() },
      { t: 'tally', seq: 2, serverNow: 6, audience: 0, status: 'waiting', round: null },
      { t: 'round', event: 'started', room: view() },
      { t: 'ack', ok: true, side: 'A' },
      { t: 'ack', ok: false, reason: 'duplicate', side: 'B' },
      { t: 'error', code: 'rate_limited', message: 'Slow down.' },
      { t: 'pong', serverNow: 1 },
    ]
    for (const m of msgs) {
      const r = parseServerMsg(encodeMsg(m as ServerMsg))
      expect(r.ok, JSON.stringify(m)).toBe(true)
    }
  })

  it('rejects a view that leaks a device hash field shape (extra keys are stripped, not forwarded)', () => {
    const r = ServerMsg.safeParse({ t: 'tally', seq: 1, serverNow: 1, audience: 1, status: 'active', round: { ...round(), votes: { dabc: 'creature-a' } } })
    expect(r.success).toBe(true)
    if (r.success && r.data.t === 'tally') expect(r.data.round).not.toHaveProperty('votes')
  })

  it('CreateRoomRequest needs two DISTINCT contestants and a sane round length', () => {
    expect(CreateRoomRequest.safeParse({ contestants: [A, B] }).success).toBe(true)
    expect(CreateRoomRequest.safeParse({ contestants: [A, A] }).success).toBe(false)
    expect(CreateRoomRequest.safeParse({ contestants: [A] }).success).toBe(false)
    expect(CreateRoomRequest.safeParse({ contestants: [A, B], roundMs: 60_000 }).success).toBe(true)
    expect(CreateRoomRequest.safeParse({ contestants: [A, B], roundMs: 1 }).success).toBe(false)
    expect(CreateRoomRequest.safeParse({ contestants: [A, { id: 'b', name: '   ' }] }).success).toBe(false)
    expect(CreateRoomRequest.safeParse({ contestants: [A, { id: 'b', name: 'x', accent: 'red' }] }).success).toBe(false)
  })

  it('mergeTally replaces the live fields and keeps the match', () => {
    const base = view({ match: { rounds: 2, winsA: 1, winsB: 1, votesA: 9, votesB: 9, winner: null, tie: true } })
    const t: TallyMsg = { t: 'tally', seq: 9, serverNow: 9000, audience: 7, status: 'finished', round: round({ status: 'closed', a: 5, b: 2, total: 7 }) }
    const next = mergeTally(base, t)
    expect(next.status).toBe('finished')
    expect(next.round?.a).toBe(5)
    expect(next.audience).toBe(7)
    expect(next.serverNow).toBe(9000)
    expect(next.match).toEqual(base.match)
    expect(next.contestants).toBe(base.contestants)
  })

  it('statusFromRound / remainingMs / shareA', () => {
    expect(statusFromRound(null)).toBe('waiting')
    expect(statusFromRound(round())).toBe('active')
    expect(statusFromRound(round({ status: 'closed' }))).toBe('finished')
    expect(remainingMs(round({ endsAt: 61_000 }), 40_000, 10_000)).toBe(11_000) // server clock = local + 10 s
    expect(remainingMs(round({ endsAt: 61_000 }), 90_000, 0)).toBe(0)
    expect(remainingMs(round({ status: 'closed' }), 0, 0)).toBe(0)
    expect(remainingMs(null, 0, 0)).toBe(0)
    expect(shareA(null)).toBe(0.5)
    expect(shareA({ a: 0, b: 0 })).toBe(0.5)
    expect(shareA({ a: 3, b: 1 })).toBe(0.75)
  })
})
