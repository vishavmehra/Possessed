/**
 * Durable Object + router tests with a hand-written fake of the Workers runtime (fake storage, fake hibernatable
 * sockets, the real RoomEngine inside). The room RULES are tested in shared/arena; this file proves the wiring around
 * them: init/view/ws routes, hibernation recovery, alarm, disconnect, expiry and the create-room router.
 * NOT covered here (needs workerd / `wrangler dev`): the real WebSocketPair upgrade handshake.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ARENA_ROOM_TTL_MS, MIDNIGHT_COOLDOWN_MS, MIDNIGHT_DURATION_MS, MIDNIGHT_LEAD_MS, encodeMsg, parseServerMsg, type ClientMsg, type ServerMsg } from '../../../shared/arena/protocol'
import { ArenaRoom, MAX_SOCKETS_PER_ROOM } from './ArenaRoom'
import type { DurableObjectNamespaceLike, DurableObjectStateLike, DurableObjectStorageLike, HibernatableWebSocket } from './cf'
import { allowCreate, handleArena } from './router'
import { SpiritError } from '../errors'

const A = { id: 'creature-a', name: 'Madame Squeez' }
const B = { id: 'creature-b', name: 'Zapzilla' }
const TOKEN = 'host-token-0123456789abcdef'
const T0 = Date.UTC(2026, 10, 25, 12, 0, 0)

class FakeStorage implements DurableObjectStorageLike {
  data = new Map<string, unknown>()
  alarmAt: number | null = null
  async get<T>(key: string) {
    return this.data.get(key) as T | undefined
  }
  async put(key: string, value: unknown) {
    this.data.set(key, structuredClone(value))
  }
  async deleteAll() {
    this.data.clear()
    this.alarmAt = null
  }
  async setAlarm(at: number) {
    this.alarmAt = at
  }
  async deleteAlarm() {
    this.alarmAt = null
  }
}

class FakeSocket implements HibernatableWebSocket {
  readyState = 1
  sent: string[] = []
  closedWith: { code?: number; reason?: string } | null = null
  private attachment: unknown = null
  send(m: string) {
    this.sent.push(m)
  }
  close(code?: number, reason?: string) {
    this.readyState = 3
    this.closedWith = { code, reason }
  }
  serializeAttachment(v: unknown) {
    this.attachment = structuredClone(v)
  }
  deserializeAttachment() {
    return this.attachment
  }
  /** every server message this socket received, parsed with the real client parser */
  get msgs(): ServerMsg[] {
    return this.sent.map((s) => {
      const p = parseServerMsg(s)
      if (!p.ok) throw new Error('server sent an invalid frame: ' + s)
      return p.msg
    })
  }
  of<T extends ServerMsg['t']>(t: T) {
    return this.msgs.filter((m): m is Extract<ServerMsg, { t: T }> => m.t === t)
  }
}

class FakeCtx implements DurableObjectStateLike {
  storage: FakeStorage
  sockets: FakeSocket[]
  ready: Promise<unknown> = Promise.resolve()
  constructor(storage = new FakeStorage(), sockets: FakeSocket[] = []) {
    this.storage = storage
    this.sockets = sockets
  }
  blockConcurrencyWhile<T>(fn: () => Promise<T>) {
    this.ready = fn()
    return this.ready as Promise<T>
  }
  acceptWebSocket(ws: HibernatableWebSocket) {
    this.sockets.push(ws as FakeSocket)
  }
  getWebSockets() {
    return this.sockets.filter((s) => s.readyState === 1)
  }
}

let seq = 0
async function newRoom(opts: { roundMs?: number; ctx?: FakeCtx } = {}) {
  const ctx = opts.ctx ?? new FakeCtx()
  const room = new ArenaRoom(ctx)
  await ctx.ready
  return { ctx, room }
}
const init = (room: ArenaRoom, extra: Record<string, unknown> = {}) =>
  room.fetch(new Request('https://arena.internal/init', { method: 'POST', body: JSON.stringify({ code: 'ACD34', hostToken: TOKEN, contestants: [A, B], ...extra }) }))

/** what the runtime does for `/ws`: accept the server half and tag it with a fresh attachment */
function connect(ctx: FakeCtx): FakeSocket {
  const ws = new FakeSocket()
  ctx.acceptWebSocket(ws)
  ws.serializeAttachment({ id: `sock-${++seq}`, role: null })
  return ws
}
const say = (room: ArenaRoom, ws: FakeSocket, msg: ClientMsg | string) => room.webSocketMessage(ws, typeof msg === 'string' ? msg : encodeMsg(msg))
const hostJoins = (room: ArenaRoom, ctx: FakeCtx) => {
  const ws = connect(ctx)
  say(room, ws, { t: 'hello.host', hostToken: TOKEN })
  return ws
}
const voterJoins = (room: ArenaRoom, ctx: FakeCtx, deviceId: string) => {
  const ws = connect(ctx)
  say(room, ws, { t: 'hello.voter', deviceId })
  return ws
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  vi.setSystemTime(T0)
})
afterEach(() => {
  vi.useRealTimers()
})

describe('ArenaRoom: HTTP routes', () => {
  it('init creates the room once, refuses a duplicate code and bad bodies', async () => {
    const { room, ctx } = await newRoom()
    expect((await room.fetch(new Request('https://arena.internal/view'))).status).toBe(404)
    expect((await init(room)).status).toBe(201)
    expect((await init(room)).status).toBe(409)
    expect(ctx.storage.alarmAt).toBe(T0 + ARENA_ROOM_TTL_MS) // idle expiry armed

    const other = await newRoom()
    expect((await init(other.room, { contestants: [A, A] })).status).toBe(400)
    expect((await init(other.room, { code: 'no' })).status).toBe(400)
    expect((await other.room.fetch(new Request('https://arena.internal/init', { method: 'POST', body: 'not json' }))).status).toBe(400)
  })

  it('/view exposes the public room only: no host token, no hash, no device ids', async () => {
    const { room, ctx } = await newRoom()
    await init(room)
    hostJoins(room, ctx)
    const v = voterJoins(room, ctx, 'phone-secret-device-id')
    say(room, hostJoins(room, ctx), { t: 'round.start' })
    say(room, v, { t: 'vote', deviceId: 'phone-secret-device-id', side: 'A' })
    const res = await room.fetch(new Request('https://arena.internal/view'))
    const text = await res.text()
    expect(res.status).toBe(200)
    expect(JSON.parse(text).room).toMatchObject({ code: 'ACD34', status: 'active', audience: 1, round: { a: 1, b: 0, total: 1 } })
    expect(text).not.toContain(TOKEN)
    expect(text).not.toContain('phone-secret-device-id')
    expect(text).not.toContain('hostKey')
    expect(res.headers.get('cache-control')).toBe('no-store')
  })

  it('/ws needs an upgrade header and an existing room; unknown paths 404', async () => {
    const { room } = await newRoom()
    const noUpgrade = await room.fetch(new Request('https://arena.internal/ws'))
    expect(noUpgrade.status).toBe(426)
    const missing = await room.fetch(new Request('https://arena.internal/ws', { headers: { upgrade: 'websocket' } }))
    expect(missing.status).toBe(404)
    expect((await room.fetch(new Request('https://arena.internal/nope'))).status).toBe(404)
  })

  it('refuses a socket past the per-room cap', async () => {
    const { room, ctx } = await newRoom()
    await init(room)
    for (let i = 0; i < MAX_SOCKETS_PER_ROOM; i++) connect(ctx)
    const res = await room.fetch(new Request('https://arena.internal/ws', { headers: { upgrade: 'websocket' } }))
    expect(res.status).toBe(503)
  })
})

describe('ArenaRoom: a full round over (fake) sockets', () => {
  it('host + phones: one vote per phone, tally == accepted votes, the alarm closes the round and announces the right winner', async () => {
    const { room, ctx } = await newRoom()
    await init(room)
    const host = hostJoins(room, ctx)
    expect(host.of('welcome')[0]).toMatchObject({ role: 'host', room: { status: 'waiting', code: 'ACD34' } })
    const p1 = voterJoins(room, ctx, 'dev-1')
    const p2 = voterJoins(room, ctx, 'dev-2')
    const p3 = voterJoins(room, ctx, 'dev-3')
    expect(p1.of('welcome')[0]).toMatchObject({ role: 'voter', yourSide: null })

    say(room, host, { t: 'round.start', durationMs: 10_000 })
    const endsAt = T0 + 10_000
    expect(ctx.storage.alarmAt).toBe(endsAt)
    expect(p1.of('round').at(-1)).toMatchObject({ event: 'started' })

    say(room, p1, { t: 'vote', deviceId: 'dev-1', side: 'A' })
    say(room, p2, { t: 'vote', deviceId: 'dev-2', side: 'A' })
    say(room, p3, { t: 'vote', deviceId: 'dev-3', side: 'B' })
    say(room, p3, { t: 'vote', deviceId: 'dev-3', side: 'A' }) // a changed mind
    say(room, p2, { t: 'vote', deviceId: 'dev-forged', side: 'B' }) // someone else's identity
    expect(p1.of('ack')[0]).toMatchObject({ ok: true, side: 'A' })
    expect(p3.of('ack').map((a) => [a.ok, a.reason, a.side])).toEqual([
      [true, undefined, 'B'],
      [false, 'duplicate', 'B'],
    ])
    expect(p2.of('ack').at(-1)).toMatchObject({ ok: false, reason: 'invalid_device' })
    expect((await room.fetch(new Request('https://arena.internal/view')).then((r) => r.json())).room.round).toMatchObject({ a: 2, b: 1, total: 3 })

    // the timer fires (real DO: the runtime calls alarm() at endsAt)
    vi.setSystemTime(endsAt)
    room.alarm()
    const ended = host.of('round').at(-1)!
    expect(ended.event).toBe('ended')
    expect(ended.room).toMatchObject({ status: 'finished', round: { status: 'closed', a: 2, b: 1, winner: 'A', tie: false }, match: { winner: 'A', rounds: 1 } })
    expect(p3.of('round').at(-1)?.room.round?.winner).toBe('A')

    // late vote from a new phone is refused and the persisted tally is unchanged
    const late = voterJoins(room, ctx, 'dev-late')
    say(room, late, { t: 'vote', deviceId: 'dev-late', side: 'B' })
    expect(late.of('ack')[0]).toMatchObject({ ok: false, reason: 'round_closed' })
    const stored = ctx.storage.data.get('room') as { tally: { rounds: Array<{ status: string; votes: Record<string, string> }> } }
    expect(stored.tally.rounds[0].status).toBe('closed')
    expect(Object.keys(stored.tally.rounds[0].votes)).toHaveLength(3)
    expect(JSON.stringify(stored)).not.toContain('dev-1')
    expect(JSON.stringify(stored)).not.toContain(TOKEN)
  })

  it('a phone that disconnects adds no vote and removes none; the audience count drops', async () => {
    const { room, ctx } = await newRoom()
    await init(room)
    const host = hostJoins(room, ctx)
    const p1 = voterJoins(room, ctx, 'dev-1')
    const p2 = voterJoins(room, ctx, 'dev-2')
    say(room, host, { t: 'round.start', durationMs: 30_000 })
    say(room, p1, { t: 'vote', deviceId: 'dev-1', side: 'B' })
    const total = () => room.fetch(new Request('https://arena.internal/view')).then((r) => r.json())

    room.webSocketClose(p1, 1006, '') // voted, then lost signal
    room.webSocketError(p2) // never voted
    vi.advanceTimersByTime(500) // flush the throttled tally
    const v = (await total()).room
    expect(v.round).toMatchObject({ a: 0, b: 1, total: 1 })
    expect(v.audience).toBe(0)
    expect(host.of('tally').at(-1)).toMatchObject({ audience: 0, round: { b: 1, total: 1 } })

    // the same phone coming back is told what it already voted and cannot vote twice
    const back = voterJoins(room, ctx, 'dev-1')
    expect(back.of('welcome')[0].yourSide).toBe('B')
    say(room, back, { t: 'vote', deviceId: 'dev-1', side: 'A' })
    expect(back.of('ack')[0]).toMatchObject({ ok: false, reason: 'duplicate', side: 'B' })
  })

  it('only the real host token can drive rounds; a wrong token is refused and the socket closed', async () => {
    const { room, ctx } = await newRoom()
    await init(room)
    const imposter = connect(ctx)
    say(room, imposter, { t: 'hello.host', hostToken: 'x'.repeat(24) })
    expect(imposter.of('error')[0]).toMatchObject({ code: 'unauthorized' })
    expect(imposter.closedWith?.code).toBe(1008)
    const p = voterJoins(room, ctx, 'dev-1')
    say(room, p, { t: 'round.start' })
    expect(p.of('error').at(-1)).toMatchObject({ code: 'not_host' })
  })

  it('junk, oversize and binary frames never crash the room or move the tally', async () => {
    const { room, ctx } = await newRoom()
    await init(room)
    const host = hostJoins(room, ctx)
    say(room, host, { t: 'round.start' })
    const p = voterJoins(room, ctx, 'dev-1')
    say(room, p, 'not json')
    say(room, p, '{"t":"vote","deviceId":"dev-1","side":"C"}')
    say(room, p, 'x'.repeat(5000))
    room.webSocketMessage(p, new ArrayBuffer(8))
    expect(p.of('error').map((e) => e.code)).toEqual(['bad_message', 'bad_message', 'too_large', 'bad_message'])
    expect((await room.fetch(new Request('https://arena.internal/view')).then((r) => r.json())).room.round.total).toBe(0)
  })
})

describe('ArenaRoom: Midnight Strike over (fake) sockets', () => {
  it('the host strike reaches the host and every phone as one frame stamped at the same server time, and moves no vote', async () => {
    const { room, ctx } = await newRoom()
    await init(room)
    const host = hostJoins(room, ctx)
    const p1 = voterJoins(room, ctx, 'dev-1')
    const p2 = voterJoins(room, ctx, 'dev-2')
    say(room, host, { t: 'round.start', durationMs: 30_000 })
    say(room, p1, { t: 'vote', deviceId: 'dev-1', side: 'A' })

    say(room, host, { t: 'midnight' })
    const frames = [host, p1, p2].map((ws) => ws.of('midnight'))
    for (const f of frames) expect(f).toHaveLength(1)
    expect(frames[1]![0]).toEqual(frames[0]![0])
    expect(frames[2]![0]).toEqual(frames[0]![0])
    expect(frames[0]![0]).toMatchObject({ t: 'midnight', at: T0 + MIDNIGHT_LEAD_MS, durationMs: MIDNIGHT_DURATION_MS })
    expect((await room.fetch(new Request('https://arena.internal/view')).then((r) => r.json())).room.round).toMatchObject({ a: 1, total: 1 })
  })

  it('a phone cannot strike, and the host cannot strike twice inside the cooldown', async () => {
    const { room, ctx } = await newRoom()
    await init(room)
    const host = hostJoins(room, ctx)
    const p1 = voterJoins(room, ctx, 'dev-1')
    say(room, p1, { t: 'midnight' })
    expect(p1.of('error').at(-1)).toMatchObject({ code: 'not_host' })
    expect(host.of('midnight')).toHaveLength(0)

    say(room, host, { t: 'midnight' })
    vi.advanceTimersByTime(MIDNIGHT_COOLDOWN_MS - 1)
    say(room, host, { t: 'midnight' })
    expect(host.of('error').at(-1)).toMatchObject({ code: 'rate_limited' })
    expect(p1.of('midnight')).toHaveLength(1)
    vi.advanceTimersByTime(1)
    say(room, host, { t: 'midnight' })
    expect(p1.of('midnight')).toHaveLength(2)
  })

  it('a socket that has not said hello is not sent a strike', async () => {
    const { room, ctx } = await newRoom()
    await init(room)
    const host = hostJoins(room, ctx)
    const lurker = connect(ctx)
    say(room, host, { t: 'midnight' })
    expect(lurker.of('midnight')).toHaveLength(0)
  })
})

describe('ArenaRoom: hibernation, alarms and expiry', () => {
  it('after the object is evicted and rebuilt from storage the round, the votes and the alarm survive', async () => {
    const first = await newRoom()
    await init(first.room)
    const host = hostJoins(first.room, first.ctx)
    const p1 = voterJoins(first.room, first.ctx, 'dev-1')
    say(first.room, host, { t: 'round.start', durationMs: 20_000 })
    say(first.room, p1, { t: 'vote', deviceId: 'dev-1', side: 'A' })

    // hibernate: same storage and same sockets (the runtime keeps them), new JS object
    first.ctx.storage.alarmAt = null
    const woken = await newRoom({ ctx: new FakeCtx(first.ctx.storage, first.ctx.sockets) })
    expect(woken.ctx.storage.alarmAt).toBe(T0 + 20_000) // re-armed from the restored state
    const view = (await woken.room.fetch(new Request('https://arena.internal/view')).then((r) => r.json())).room
    expect(view).toMatchObject({ status: 'active', round: { a: 1, total: 1 } })

    // sockets kept their roles through the attachment: p1 can still not vote twice, a new phone can vote
    say(woken.room, p1, { t: 'vote', deviceId: 'dev-1', side: 'B' })
    expect(p1.of('ack').at(-1)).toMatchObject({ ok: false, reason: 'duplicate', side: 'A' })
    const p2 = voterJoins(woken.room, woken.ctx, 'dev-2')
    say(woken.room, p2, { t: 'vote', deviceId: 'dev-2', side: 'B' })
    expect(p2.of('ack')[0]).toMatchObject({ ok: true })

    vi.setSystemTime(T0 + 20_000)
    woken.room.alarm()
    expect(host.of('round').at(-1)).toMatchObject({ event: 'ended', room: { round: { a: 1, b: 1, winner: null, tie: true } } })
  })

  it('a room that nobody touches for the TTL is deleted and its sockets closed; an open round is never expired', async () => {
    const { room, ctx } = await newRoom()
    await init(room)
    const p = voterJoins(room, ctx, 'dev-1')
    vi.setSystemTime(T0 + ARENA_ROOM_TTL_MS + 1)
    room.alarm()
    expect(ctx.storage.data.size).toBe(0)
    expect(p.closedWith?.code).toBe(1001)
    expect((await room.fetch(new Request('https://arena.internal/view'))).status).toBe(404)

    const live = await newRoom()
    await init(live.room)
    const host = hostJoins(live.room, live.ctx)
    say(live.room, host, { t: 'round.start', durationMs: 300_000 })
    vi.setSystemTime(T0 + 200_000)
    live.room.alarm()
    expect(live.ctx.storage.data.size).toBe(1)
  })

  it('ignores a socket message for a room that no longer exists', async () => {
    const { room, ctx } = await newRoom()
    const ws = connect(ctx)
    say(room, ws, { t: 'ping' })
    expect(ws.closedWith?.code).toBe(1011)
  })
})

describe('router: /arena/new, /arena/:code, /arena/:code/ws', () => {
  /** a namespace of real ArenaRoom objects, one per name, like the runtime */
  function namespace(): DurableObjectNamespaceLike & { rooms: Map<string, Promise<ArenaRoom>> } {
    const rooms = new Map<string, Promise<ArenaRoom>>()
    return {
      rooms,
      idFromName: (n) => n,
      get: (id) => ({
        fetch: async (input, init) => {
          const key = String(id)
          if (!rooms.has(key)) rooms.set(key, newRoom().then((r) => r.room))
          const room = await rooms.get(key)!
          return room.fetch(typeof input === 'string' ? new Request(input, init) : input)
        },
      }),
    }
  }
  const body = { contestants: [A, B], roundMs: 30_000 }
  const post = (b: unknown, ip = '203.0.113.7') => new Request('https://w.example/arena/new', { method: 'POST', body: JSON.stringify(b), headers: { 'cf-connecting-ip': ip, 'content-type': 'application/json' } })

  it('creates a room, hands back the host token once, and the view never contains it', async () => {
    const ns = namespace()
    const res = await handleArena(post(body), { ARENA_ROOM: ns }, '/arena/new')
    expect(res.status).toBe(201)
    const { code, hostToken } = (await res.json()) as { code: string; hostToken: string }
    expect(code).toMatch(/^[ACDEFGHJKMNPQRTVWXY34679]{5}$/)
    expect(hostToken).toMatch(/^[A-Za-z0-9_-]{32}$/)
    const view = await handleArena(new Request(`https://w.example/arena/${code.toLowerCase()}`), { ARENA_ROOM: ns }, `/arena/${code.toLowerCase()}`)
    const text = await view.text()
    expect(JSON.parse(text).room).toMatchObject({ code, status: 'waiting', roundMs: 30_000 })
    expect(text).not.toContain(hostToken)
  })

  it('retries a code collision and gives up politely when the space is full', async () => {
    const calls: string[] = []
    const taken: DurableObjectNamespaceLike = { idFromName: (n) => n, get: (id) => ({ fetch: async () => (calls.push(String(id)), new Response('{}', { status: 409 })) }) }
    await expect(handleArena(post(body, '198.51.100.1'), { ARENA_ROOM: taken }, '/arena/new')).rejects.toMatchObject({ code: 'INTERNAL_ERROR' })
    expect(calls).toHaveLength(6)
    const flaky: DurableObjectNamespaceLike = { idFromName: (n) => n, get: () => ({ fetch: async () => new Response('boom', { status: 500 }) }) }
    await expect(handleArena(post(body, '198.51.100.2'), { ARENA_ROOM: flaky }, '/arena/new')).rejects.toMatchObject({ code: 'INTERNAL_ERROR' })
  })

  it('rejects: no binding, wrong method, bad schema, same creature twice, bad code, unknown route, non-upgrade ws', async () => {
    const ns = namespace()
    await expect(handleArena(post(body), {}, '/arena/new')).rejects.toMatchObject({ code: 'PROVIDER_UNAVAILABLE' })
    await expect(handleArena(new Request('https://w.example/arena/new'), { ARENA_ROOM: ns }, '/arena/new')).rejects.toMatchObject({ code: 'METHOD_NOT_ALLOWED' })
    await expect(handleArena(post({ contestants: [A] }, '198.51.100.3'), { ARENA_ROOM: ns }, '/arena/new')).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    await expect(handleArena(post({ contestants: [A, { ...A, name: 'Twin' }] }, '198.51.100.4'), { ARENA_ROOM: ns }, '/arena/new')).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    await expect(handleArena(post({ contestants: [A, B], roundMs: 5 }, '198.51.100.5'), { ARENA_ROOM: ns }, '/arena/new')).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    await expect(handleArena(new Request('https://w.example/arena/OOOOO'), { ARENA_ROOM: ns }, '/arena/OOOOO')).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(handleArena(new Request('https://w.example/arena/ACD34'), { ARENA_ROOM: ns }, '/arena/ACD34')).rejects.toMatchObject({ code: 'NOT_FOUND' }) // valid code, no such room
    await expect(handleArena(new Request('https://w.example/arena/ACD34/ws'), { ARENA_ROOM: ns }, '/arena/ACD34/ws')).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    await expect(handleArena(new Request('https://w.example/arena/ACD34/zzz'), { ARENA_ROOM: ns }, '/arena/ACD34/zzz')).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(handleArena(new Request('https://w.example/arena/ACD34', { method: 'POST' }), { ARENA_ROOM: ns }, '/arena/ACD34')).rejects.toBeInstanceOf(SpiritError)
  })

  it('rate-limits room creation per address (10 per 10 minutes) and recovers when the window passes', () => {
    const log = new Map<string, number[]>()
    const t = 1_000_000
    for (let i = 0; i < 10; i++) expect(allowCreate('1.1.1.1', t + i, log)).toBe(true)
    expect(allowCreate('1.1.1.1', t + 11, log)).toBe(false)
    expect(allowCreate('2.2.2.2', t + 11, log)).toBe(true) // another address is unaffected
    expect(allowCreate('1.1.1.1', t + 10 * 60_000 + 100, log)).toBe(true)
  })

  it('answers 429 RATE_LIMITED through the router once an address has opened too many arenas', async () => {
    const ns = namespace()
    let last: unknown
    for (let i = 0; i < 12; i++) last = await handleArena(post(body, '192.0.2.99'), { ARENA_ROOM: ns }, '/arena/new').catch((e) => e)
    expect(last).toMatchObject({ code: 'RATE_LIMITED' })
  })
})


/* ───────────── security regressions (docs/_handoff/SECURITY-REVIEW.md findings 3, 8, 9, 10) ───────────── */

describe('security: Durable Object side', () => {
  /** a socket accepted for a request that came from network source `source` (what /ws stores in the attachment) */
  function connectFrom(ctx: FakeCtx, source: string): FakeSocket {
    const ws = new FakeSocket()
    ctx.acceptWebSocket(ws)
    ws.serializeAttachment({ id: `sock-${++seq}`, role: null, source })
    return ws
  }

  it('finding 8: a socket keeps its device claim across hibernation and cannot vote as a fresh phone', async () => {
    const first = await newRoom()
    await init(first.room)
    const host = hostJoins(first.room, first.ctx)
    say(first.room, host, { t: 'round.start', durationMs: 60_000 })
    const p = voterJoins(first.room, first.ctx, 'dev-1')
    say(first.room, p, { t: 'vote', deviceId: 'dev-1', side: 'A' })

    const woken = await newRoom({ ctx: new FakeCtx(first.ctx.storage, first.ctx.sockets) })
    say(woken.room, p, { t: 'vote', deviceId: 'dev-2', side: 'A' })
    expect(p.of('ack').at(-1)).toMatchObject({ ok: false, reason: 'invalid_device' })
    say(woken.room, p, { t: 'hello.voter', deviceId: 'dev-3' })
    expect(p.of('error').at(-1)).toMatchObject({ code: 'bad_state' })
    const view = (await woken.room.fetch(new Request('https://arena.internal/view')).then((r) => r.json())).room
    expect(view.round).toMatchObject({ a: 1, b: 0, total: 1 })
  })

  it('finding 9: the closed-socket set stays bounded across a connect-and-close loop', async () => {
    const { room, ctx } = await newRoom()
    await init(room)
    for (let i = 0; i < 200; i++) {
      const ws = voterJoins(room, ctx, `loop-${i}`)
      room.webSocketClose(ws, 1000, '')
    }
    const gone = (room as unknown as { gone: Set<string> }).gone
    expect(gone.size).toBeLessThanOrEqual(1)
    // the audience and the remaining sockets are still right
    const keep = voterJoins(room, ctx, 'stay')
    expect(keep.of('welcome')[0]?.room.audience).toBe(1)
  })

  it('finding 3: one network source cannot hold more than its share of the room sockets', async () => {
    const { room, ctx } = await newRoom()
    await init(room)
    const { ARENA_MAX_SOCKETS_PER_SOURCE } = await import('./ArenaRoom')
    expect(ARENA_MAX_SOCKETS_PER_SOURCE).toBeGreaterThan(0)
    expect(ARENA_MAX_SOCKETS_PER_SOURCE).toBeLessThan(MAX_SOCKETS_PER_ROOM)
    for (let i = 0; i < ARENA_MAX_SOCKETS_PER_SOURCE; i++) connectFrom(ctx, 'src-flood')
    const res = await room.fetch(new Request('https://arena.internal/ws', { headers: { upgrade: 'websocket', 'x-arena-source': 'src-flood' } }))
    expect(res.status).toBe(503)
    expect(await res.json()).toEqual({ error: 'too_many_connections' })
  })

  it('finding 3: /ws stores the network source in the socket attachment', async () => {
    const { room, ctx } = await newRoom()
    await init(room)
    class Pair {
      0 = new FakeSocket()
      1 = new FakeSocket()
    }
    vi.stubGlobal('WebSocketPair', Pair)
    try {
      // Node's Response refuses status 101 (only workerd allows it); the accept already happened by then.
      await room.fetch(new Request('https://arena.internal/ws', { headers: { upgrade: 'websocket', 'x-arena-source': 'src-home' } })).catch(() => null)
    } finally {
      vi.unstubAllGlobals()
    }
    expect(ctx.sockets).toHaveLength(1)
    expect(ctx.sockets[0]!.deserializeAttachment()).toMatchObject({ role: null, source: 'src-home' })
  })

  it('finding 3: phones behind one address get a bounded number of accepted votes per round', async () => {
    const { ARENA_MAX_VOTES_PER_SOURCE } = await import('../../../shared/arena/protocol')
    const { room, ctx } = await newRoom()
    await init(room)
    const host = hostJoins(room, ctx)
    say(room, host, { t: 'round.start', durationMs: 60_000 })
    const acks: Array<{ ok: boolean; reason?: string }> = []
    for (let i = 0; i < ARENA_MAX_VOTES_PER_SOURCE + 3; i++) {
      const ws = connectFrom(ctx, 'src-script')
      say(room, ws, { t: 'hello.voter', deviceId: `bot-${i}` })
      say(room, ws, { t: 'vote', deviceId: `bot-${i}`, side: 'A' })
      acks.push(ws.of('ack')[0]!)
      room.webSocketClose(ws, 1000, '') // open, vote, close: the loop from the review
    }
    expect(acks.filter((a) => a.ok)).toHaveLength(ARENA_MAX_VOTES_PER_SOURCE)
    expect(acks.slice(ARENA_MAX_VOTES_PER_SOURCE).every((a) => a.reason === 'capacity')).toBe(true)
    const honest = connectFrom(ctx, 'src-other')
    say(room, honest, { t: 'hello.voter', deviceId: 'real-phone' })
    say(room, honest, { t: 'vote', deviceId: 'real-phone', side: 'B' })
    expect(honest.of('ack')[0]).toMatchObject({ ok: true, side: 'B' })
  })
})

describe('security: router side', () => {
  const missingRooms: DurableObjectNamespaceLike = { idFromName: (n) => n, get: () => ({ fetch: async () => new Response('{"error":"not_found"}', { status: 404 }) }) }
  const view = (code: string, ip: string, ns = missingRooms) =>
    handleArena(new Request(`https://w.example/arena/${code}`, { headers: { 'cf-connecting-ip': ip } }), { ARENA_ROOM: ns }, `/arena/${code}`).catch((e: unknown) => e)

  it('finding 10: GET /arena/:code is rate-limited per address (room-code scanning)', async () => {
    const codes: unknown[] = []
    for (let i = 0; i < 200; i++) codes.push(await view('ACD34', '203.0.113.50'))
    expect(codes[0]).toMatchObject({ code: 'NOT_FOUND' })
    expect(codes.at(-1)).toMatchObject({ code: 'RATE_LIMITED' })
    expect(await view('ACD34', '203.0.113.51')).toMatchObject({ code: 'NOT_FOUND' }) // another address is unaffected
  })

  it('finding 10: the WebSocket upgrade is rate-limited per address', async () => {
    const ok: DurableObjectNamespaceLike = { idFromName: (n) => n, get: () => ({ fetch: async () => new Response(null, { status: 200 }) }) }
    const up = () =>
      handleArena(new Request('https://w.example/arena/ACD34/ws', { headers: { upgrade: 'websocket', 'cf-connecting-ip': '203.0.113.60' } }), { ARENA_ROOM: ok }, '/arena/ACD34/ws').catch((e: unknown) => e)
    const results: unknown[] = []
    for (let i = 0; i < 200; i++) results.push(await up())
    expect(results[0]).toBeInstanceOf(Response)
    expect(results.at(-1)).toMatchObject({ code: 'RATE_LIMITED' })
  })

  it('finding 10: an injected shared limiter is consulted for every arena route class', async () => {
    const seen: string[] = []
    const rateLimit = async (klass: string) => (seen.push(klass), { allowed: false, state: { tokens: 0, ts: 0 }, retryAfterSec: 7 })
    const env = { ARENA_ROOM: missingRooms }
    const post = new Request('https://w.example/arena/new', { method: 'POST', body: '{}', headers: { 'cf-connecting-ip': '203.0.113.70' } })
    await expect(handleArena(post, env, '/arena/new', {}, { rateLimit })).rejects.toMatchObject({ code: 'RATE_LIMITED' })
    await expect(handleArena(new Request('https://w.example/arena/ACD34'), env, '/arena/ACD34', {}, { rateLimit })).rejects.toMatchObject({ code: 'RATE_LIMITED' })
    const ws = new Request('https://w.example/arena/ACD34/ws', { headers: { upgrade: 'websocket' } })
    await expect(handleArena(ws, env, '/arena/ACD34/ws', {}, { rateLimit })).rejects.toMatchObject({ code: 'RATE_LIMITED', headers: { 'retry-after': '7' } })
    expect(seen).toEqual(['arena_new', 'arena_view', 'arena_ws'])
  })

  it('finding 3: the upgrade carries a salted hash of the caller address and overwrites a forged one', async () => {
    const { hashIp } = await import('../ratelimit')
    let forwarded: Request | null = null
    const ns: DurableObjectNamespaceLike = { idFromName: (n) => n, get: () => ({ fetch: async (input) => ((forwarded = input as Request), new Response(null, { status: 200 })) }) }
    const req = new Request('https://w.example/arena/ACD34/ws', { headers: { upgrade: 'websocket', 'cf-connecting-ip': '198.51.100.80', 'x-arena-source': 'forged' } })
    await handleArena(req, { ARENA_ROOM: ns, RATE_LIMIT_SALT: 'pepper' }, '/arena/ACD34/ws')
    const src = (forwarded as Request | null)?.headers.get('x-arena-source')
    expect(src).toBe(await hashIp('198.51.100.80', 'arena|pepper'))
    expect(src).not.toContain('198.51.100.80')
  })
})
