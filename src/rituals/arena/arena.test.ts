import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { ARENA_ROOM_TTL_MS, encodeMsg, type RoomView, type ServerMsg } from '@shared/arena/protocol'
import { RoomEngine, type EngineTransport, type PeerRole } from '@shared/arena/engine'
import { createRoom } from '@shared/arena/room'
import { LocalRoomHost } from '@/engine/arena/localHost'
import { createLocalVoterLink, type ArenaLink } from '@/engine/arena/links'
import { createCloudRoom, loadHostSession, probeCloudRoom, saveHostSession, voteUrl, wsUrl } from './arenaApi'
import { clientReducer, formatClock, initialClient, percentA, remainingNow, roundPhase, type ClientEvent, type ClientState } from './arenaState'

/* ───────────────────────── fixtures ───────────────────────── */

const A = { id: 'creature-a', name: 'Madame Squeez' }
const B = { id: 'creature-b', name: 'Zapzilla' }
const TOKEN = 'host-token-0123456789abcdef'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const fetchOf = (fn: (url: string, init?: RequestInit) => Response | Promise<Response>) => (async (i: RequestInfo | URL, init?: RequestInit) => fn(String(i), init)) as typeof fetch

function view(over: Partial<RoomView> = {}): RoomView {
  return {
    code: 'ACD34',
    status: 'waiting',
    contestants: [A, B],
    roundMs: 60_000,
    maxRounds: 8,
    round: null,
    match: { rounds: 0, winsA: 0, winsB: 0, votesA: 0, votesB: 0, winner: null, tie: false },
    audience: 0,
    serverNow: 1_000_000,
    ...over,
  }
}
const openRound = (a = 0, b = 0, endsAt = 1_060_000) => ({ index: 0, status: 'open' as const, openedAt: 1_000_000, endsAt, a, b, total: a + b, winner: a === b ? null : a > b ? ('A' as const) : ('B' as const), tie: a === b })

/* ───────────────────────── cloud api ───────────────────────── */

describe('arena api: createCloudRoom', () => {
  const req = { contestants: [A, B] as [typeof A, typeof B], roundMs: 30_000 }

  it('accepts a well-formed 201 and sends the contestants as JSON', async () => {
    let seen: { url: string; body: unknown } | null = null
    const f = fetchOf((url, init) => {
      seen = { url, body: JSON.parse(String(init?.body)) }
      return json({ code: 'ACD34', hostToken: TOKEN }, 201)
    })
    const r = await createCloudRoom(req, { fetchImpl: f })
    expect(r).toEqual({ ok: true, code: 'ACD34', hostToken: TOKEN })
    expect(seen).toEqual({ url: '/api/arena/new', body: req })
  })

  it('every kind of trouble becomes a labelled refusal, never a throw', async () => {
    const cases: Array<[() => Response | Promise<Response>, string]> = [
      [() => json({ error: { code: 'PROVIDER_UNAVAILABLE' } }, 503), 'unavailable'],
      [() => json({ code: 'bad', hostToken: 'x' }, 201), 'unavailable'], // 201 with a body we cannot read
      [() => new Response('<html>proxy error</html>', { status: 500 }), 'unavailable'],
      [() => json({}, 429), 'rate_limited'],
      [() => json({}, 400), 'invalid'],
      [() => Promise.reject(new TypeError('Failed to fetch')), 'unavailable'],
    ]
    for (const [mk, reason] of cases) expect(await createCloudRoom(req, { fetchImpl: fetchOf(mk) })).toMatchObject({ ok: false, reason })
  })

  it('gives up on a service that never answers', async () => {
    const hang = ((_: RequestInfo | URL, init?: RequestInit) => new Promise((_res, rej) => init?.signal?.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError'))))) as typeof fetch
    expect(await createCloudRoom(req, { fetchImpl: hang, timeoutMs: 20 })).toMatchObject({ ok: false, reason: 'unavailable' })
  })
})

describe('arena api: probeCloudRoom', () => {
  it('live / missing / unreachable are told apart; only our own NOT_FOUND envelope counts as missing', async () => {
    expect(await probeCloudRoom('ACD34', { fetchImpl: fetchOf(() => json({ room: view() })) })).toMatchObject({ state: 'live' })
    expect(await probeCloudRoom('ACD34', { fetchImpl: fetchOf(() => json({ error: { code: 'NOT_FOUND', message: 'No such arena.' } }, 404)) })).toEqual({ state: 'missing' })
    // a dev server answering 404 with HTML (no Worker behind the proxy) is NOT proof the room does not exist
    expect(await probeCloudRoom('ACD34', { fetchImpl: fetchOf(() => new Response('<html>', { status: 404 })) })).toEqual({ state: 'unreachable' })
    expect(await probeCloudRoom('ACD34', { fetchImpl: fetchOf(() => json({}, 503)) })).toEqual({ state: 'unreachable' })
    expect(await probeCloudRoom('ACD34', { fetchImpl: fetchOf(() => json({ room: { nonsense: true } })) })).toEqual({ state: 'unreachable' })
    expect(await probeCloudRoom('ACD34', { fetchImpl: () => Promise.reject(new Error('down')) })).toEqual({ state: 'unreachable' })
  })

  it('a malformed code never reaches the network', async () => {
    let calls = 0
    const f = fetchOf(() => (calls++, json({})))
    expect(await probeCloudRoom('nope!', { fetchImpl: f })).toEqual({ state: 'missing' })
    expect(calls).toBe(0)
  })
})

describe('arena api: urls and the saved host session', () => {
  it('builds ws(s) and vote urls', () => {
    expect(wsUrl('ACD34', { protocol: 'http:', host: 'localhost:5173' })).toBe('ws://localhost:5173/api/arena/ACD34/ws')
    expect(wsUrl('ACD34', { protocol: 'https:', host: 'possessed.example' })).toBe('wss://possessed.example/api/arena/ACD34/ws')
    expect(voteUrl('ACD34', 'https://possessed.example/')).toBe('https://possessed.example/arena/ACD34')
  })

  const memory = () => {
    const m = new Map<string, string>()
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), raw: m }
  }

  it('round trips, expires with the room, and survives corrupt or missing storage', () => {
    const s = memory()
    saveHostSession({ mode: 'cloud', code: 'ACD34', hostToken: TOKEN }, 1000, s)
    expect(loadHostSession(2000, s)).toMatchObject({ mode: 'cloud', code: 'ACD34', hostToken: TOKEN, savedAt: 1000 })
    expect(loadHostSession(1000 + ARENA_ROOM_TTL_MS + 1, s)).toBeNull()
    expect(s.raw.size).toBe(0) // expired sessions are removed, not kept around
    s.setItem('possessed.arena.host.v1', '{not json')
    expect(loadHostSession(0, s)).toBeNull()
    s.setItem('possessed.arena.host.v1', JSON.stringify({ v: 1, mode: 'cloud', code: 'bad code', hostToken: TOKEN, savedAt: 0 }))
    expect(loadHostSession(0, s)).toBeNull()
    expect(loadHostSession(0, null)).toBeNull()
    expect(() => saveHostSession({ mode: 'local', code: 'ACD34', hostToken: TOKEN }, 0, null)).not.toThrow()
  })
})

/* ───────────────────────── client reducer ───────────────────────── */

const msg = (m: ServerMsg, now = 1_000_050): ClientEvent => ({ type: 'msg', msg: m, now })
const fold = (events: ClientEvent[], from: ClientState = initialClient) => events.reduce(clientReducer, from)

describe('arena client reducer', () => {
  it('welcome loads the room, the clock offset and what this phone already voted', () => {
    const s = fold([msg({ t: 'welcome', role: 'voter', room: view({ round: openRound(1, 0) }), yourSide: 'B' })])
    expect(s.view?.round?.a).toBe(1)
    expect(s.yourSide).toBe('B')
    expect(s.offset).toBe(1_000_000 - 1_000_050)
  })

  it('tallies merge into the view, keep the match standing, and stale or early ones are dropped', () => {
    const welcome = msg({ t: 'welcome', role: 'host', room: view({ match: { rounds: 2, winsA: 1, winsB: 1, votesA: 9, votesB: 9, winner: null, tie: true } }), yourSide: null })
    const tally = (seq: number, a: number, b: number): ClientEvent => msg({ t: 'tally', seq, serverNow: 1_000_100, audience: 3, status: 'active', round: openRound(a, b) })
    expect(fold([tally(1, 5, 5)]).view).toBeNull() // before welcome: nothing to merge into
    const s = fold([welcome, tally(5, 2, 1), tally(4, 9, 9), tally(5, 8, 8), tally(6, 3, 1)])
    expect(s.view?.round).toMatchObject({ a: 3, b: 1 })
    expect(s.view?.audience).toBe(3)
    expect(s.view?.match.rounds).toBe(2) // match only changes on round events
    expect(s.lastSeq).toBe(6)
  })

  it('a started round wipes this phone\'s vote, an ended one keeps showing it', () => {
    let s = fold([msg({ t: 'welcome', role: 'voter', room: view(), yourSide: null }), msg({ t: 'ack', ok: true, side: 'A' })])
    expect(s.yourSide).toBe('A')
    s = fold([msg({ t: 'round', event: 'ended', room: view({ round: { ...openRound(1, 0), status: 'closed' } }) })], s)
    expect(s.yourSide).toBe('A')
    s = fold([msg({ t: 'round', event: 'started', room: view({ round: { ...openRound(), index: 1 } }) })], s)
    expect(s.yourSide).toBeNull()
    expect(s.ack).toBeNull()
  })

  it('acks: the side that STANDS wins (a duplicate reports the original), a refusal without a side changes nothing', () => {
    let s = fold([msg({ t: 'ack', ok: true, side: 'A' })])
    s = fold([msg({ t: 'ack', ok: false, reason: 'duplicate', side: 'A' })], s)
    expect(s.yourSide).toBe('A')
    s = fold([msg({ t: 'ack', ok: false, reason: 'round_closed', side: null })], s)
    expect(s.yourSide).toBe('A')
    expect(s.ack).toMatchObject({ reason: 'round_closed' })
  })

  it('records protocol errors and link status; reset forgets everything', () => {
    let s = fold([msg({ t: 'error', code: 'rate_limited', message: 'Slow down.' }), { type: 'status', status: 'reconnecting' }])
    expect(s.error).toEqual({ code: 'rate_limited', message: 'Slow down.' })
    expect(s.link).toBe('reconnecting')
    s = fold([{ type: 'reset' }], s)
    expect(s).toEqual(initialClient)
  })

  it('PROPERTY: against the real room engine, host and phone views converge on the room truth', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.oneof(
            fc.record({ k: fc.constant('vote' as const), p: fc.integer({ min: 0, max: 3 }), side: fc.constantFrom<'A' | 'B'>('A', 'B') }),
            fc.record({ k: fc.constant('start' as const) }),
            fc.record({ k: fc.constant('end' as const) }),
            fc.record({ k: fc.constant('wait' as const), ms: fc.integer({ min: 0, max: 30_000 }) }),
          ),
          { maxLength: 50 },
        ),
        (ops) => {
          let now = 1_000_000
          const timers: Array<{ at: number; fn: () => void }> = []
          let alarmAt: number | null = null
          const roles = new Map<string, PeerRole>()
          const clients = new Map<string, ClientState>()
          const feed = (id: string, m: ServerMsg) => clients.set(id, clientReducer(clients.get(id)!, { type: 'msg', msg: m, now }))
          const tr: EngineTransport = {
            send: (id, m) => feed(id, m),
            broadcast: (m) => roles.forEach((r, id) => r && feed(id, m)),
            setRole: (id, r) => void roles.set(id, r),
            audience: () => [...roles.values()].filter((r) => r === 'voter').length,
            persist: () => {},
            setAlarm: (at) => void (alarmAt = at),
            schedule: (ms, fn) => void timers.push({ at: now + ms, fn }),
            closePeer: () => {},
            expire: () => {},
          }
          const engine = new RoomEngine(createRoom({ code: 'ACD34', contestants: [A, B], roundMs: 10_000, hostToken: TOKEN }, now), tr, () => now)
          const say = (id: string, m: unknown) => engine.receive(id, roles.get(id) ?? null, encodeMsg(m as never))
          const advance = (ms: number) => {
            const target = now + ms
            for (;;) {
              const t = timers.filter((x) => x.at <= target).sort((x, y) => x.at - y.at)[0]
              const alarm = alarmAt !== null && alarmAt <= target ? alarmAt : null
              if (!t && alarm === null) break
              if (t && (alarm === null || t.at <= alarm)) {
                timers.splice(timers.indexOf(t), 1)
                now = Math.max(now, t.at)
                t.fn()
              } else {
                now = Math.max(now, alarm!)
                alarmAt = null
                engine.alarm()
              }
            }
            now = target
          }
          for (const id of ['host', 'p0', 'p1', 'p2', 'p3']) {
            clients.set(id, initialClient)
            roles.set(id, null)
          }
          say('host', { t: 'hello.host', hostToken: TOKEN })
          for (let p = 0; p < 4; p++) say(`p${p}`, { t: 'hello.voter', deviceId: `dev-${p}` })
          for (const op of ops) {
            if (op.k === 'vote') say(`p${op.p}`, { t: 'vote', deviceId: `dev-${op.p}`, side: op.side })
            else if (op.k === 'start') say('host', { t: 'round.start' })
            else if (op.k === 'end') say('host', { t: 'round.end' })
            else advance(op.ms)
          }
          advance(1000) // let the last throttled tally flush
          const truth = engine.view()
          for (const id of ['host', 'p0', 'p1', 'p2', 'p3']) {
            const c = clients.get(id)!
            expect(c.view?.round).toEqual(truth.round)
            expect(c.view?.match).toEqual(truth.match)
            expect(c.view?.audience).toBe(4)
          }
          // a phone's remembered side is the room's record of that phone, or nothing
          const round = engine.state.tally.rounds.at(-1)
          for (let p = 0; p < 4; p++) {
            const side = clients.get(`p${p}`)!.yourSide
            if (round && round.status === 'open') expect(side === null || ['A', 'B'].includes(side)).toBe(true)
          }
        },
      ),
      { numRuns: 80 },
    )
  })
})

describe('arena display helpers', () => {
  it('formatClock rounds UP so the clock never reads 0:00 while the round is open', () => {
    expect(formatClock(60_000)).toBe('1:00')
    expect(formatClock(59_001)).toBe('1:00')
    expect(formatClock(9_000)).toBe('0:09')
    expect(formatClock(1)).toBe('0:01')
    expect(formatClock(0)).toBe('0:00')
    expect(formatClock(-5)).toBe('0:00')
  })

  it('roundPhase and remainingNow follow the SERVER clock through the offset', () => {
    const s: ClientState = { ...initialClient, view: view({ status: 'active', round: openRound(0, 0, 1_060_000) }), offset: 500 }
    // local 999_600 + offset 500 = server 1_000_100 -> 59.9 s left
    expect(remainingNow(s, 999_600)).toBe(59_900)
    expect(roundPhase(s, 999_600)).toBe('open')
    expect(roundPhase(s, 1_059_500)).toBe('counting') // local time is up, the room has not announced the end yet
    expect(roundPhase({ ...s, view: view({ round: { ...openRound(2, 1), status: 'closed' } }) }, 5)).toBe('closed')
    expect(roundPhase({ ...initialClient, view: view() }, 5)).toBe('waiting')
    expect(roundPhase(initialClient, 5)).toBe('waiting')
  })

  it('percentA is null with no votes (there is no share to show) and rounds sensibly', () => {
    expect(percentA(null)).toBeNull()
    expect(percentA({ a: 0, b: 0 })).toBeNull()
    expect(percentA({ a: 1, b: 2 })).toBe(33)
    expect(percentA({ a: 3, b: 0 })).toBe(100)
  })
})

/* ───────────────────────── local mode, end to end over a real BroadcastChannel ───────────────────────── */

const until = async (cond: () => boolean, label: string | (() => string), ms = 3000) => {
  const t0 = Date.now()
  while (!cond()) {
    if (Date.now() - t0 > ms) throw new Error(`timed out waiting for: ${typeof label === 'string' ? label : label()}`)
    await new Promise((r) => setTimeout(r, 10))
  }
}

describe('local mode: host tab + voter tabs over BroadcastChannel (no Worker needed)', () => {
  it('one vote per tab per round, tally == accepted votes, the winner is right when the round ends, disconnect adds nothing', async () => {
    // a real clock (the throttle needs time to pass) that the test can fast-forward
    let skew = 0
    const clock = () => Date.now() + skew
    const memory = new Map<string, string>()
    const storage = { getItem: (k: string) => memory.get(k) ?? null, setItem: (k: string, v: string) => void memory.set(k, v), removeItem: (k: string) => void memory.delete(k) }
    const { host, hostToken } = LocalRoomHost.create({ contestants: [A, B], roundMs: 10_000 }, { now: clock, storage })
    const links: ArenaLink[] = []
    try {
      // host tab, in-process
      let hostState = initialClient
      const hostLink = host.connectSelf({ t: 'hello.host', hostToken }, {
        onMessage: (m) => void (hostState = clientReducer(hostState, { type: 'msg', msg: m, now: clock() })),
        onStatus: (status) => void (hostState = clientReducer(hostState, { type: 'status', status })),
      })
      links.push(hostLink)

      // two voter tabs
      const voters = ['one', 'two'].map((name) => {
        let st = initialClient
        const link = createLocalVoterLink(host.code, { t: 'hello.voter', deviceId: `device-${name}` }, {
          onMessage: (m) => void (st = clientReducer(st, { type: 'msg', msg: m, now: clock() })),
          onStatus: (status) => void (st = clientReducer(st, { type: 'status', status })),
        }, { now: clock })
        links.push(link)
        return { name, link, get st() { return st } }
      })
      await until(() => voters.every((v) => v.st.view !== null) && hostState.view?.audience === 2, () => `both tabs welcomed and counted ${JSON.stringify({ host: hostState.view?.audience, hostLink: hostState.link, voters: voters.map((v) => [v.st.link, v.st.view !== null]) })}`)

      expect(hostLink.send({ t: 'round.start', durationMs: 10_000 })).toBe(true)
      await until(() => voters.every((v) => v.st.view?.round?.status === 'open'), 'round open on both phones')

      voters[0]!.link.send({ t: 'vote', deviceId: 'device-one', side: 'A' })
      voters[1]!.link.send({ t: 'vote', deviceId: 'device-two', side: 'A' })
      voters[1]!.link.send({ t: 'vote', deviceId: 'device-two', side: 'B' }) // changed mind: refused
      voters[1]!.link.send({ t: 'vote', deviceId: 'forged-device', side: 'B' }) // somebody else's identity: refused
      await until(() => voters[1]!.st.ack?.reason === 'invalid_device', 'refusals delivered')
      await until(() => hostState.view?.round?.total === 2, 'host sees two accepted votes')
      expect(hostState.view?.round).toMatchObject({ a: 2, b: 0, total: 2 })
      expect(voters[1]!.st.yourSide).toBe('A')

      // a phone drops: the audience falls, the vote it cast stays counted
      voters[0]!.link.close()
      await until(() => hostState.view?.audience === 1, 'audience drops after a tab closes')
      expect(hostState.view?.round).toMatchObject({ a: 2, total: 2 })

      // time passes; a late tab saying hello makes the room settle the overdue round and announce the winner
      skew += 10_001
      const late = (() => {
        let st = initialClient
        const link = createLocalVoterLink(host.code, { t: 'hello.voter', deviceId: 'device-late' }, {
          onMessage: (m) => void (st = clientReducer(st, { type: 'msg', msg: m, now: clock() })),
          onStatus: () => {},
        }, { now: clock })
        links.push(link)
        return { link, get st() { return st } }
      })()
      await until(() => hostState.view?.round?.status === 'closed', 'host told the round ended')
      expect(hostState.view).toMatchObject({ status: 'finished', round: { status: 'closed', a: 2, b: 0, winner: 'A' }, match: { winner: 'A', rounds: 1 } })
      await until(() => late.st.view !== null, 'late tab welcomed')
      late.link.send({ t: 'vote', deviceId: 'device-late', side: 'B' })
      await until(() => late.st.ack !== null, 'late vote answered')
      expect(late.st.ack).toMatchObject({ ok: false, reason: 'round_closed' })
      expect(hostState.view?.round).toMatchObject({ a: 2, b: 0, total: 2 }) // nothing moved
    } finally {
      for (const l of links) l.close()
      host.destroy()
    }
    expect(memory.size).toBe(0) // destroy() forgets the saved room
  })
})
