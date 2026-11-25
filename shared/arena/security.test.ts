/**
 * Regression tests for the Arena findings of docs/_handoff/SECURITY-REVIEW.md that live in shared/arena:
 *   #3  vote integrity rests on client-generated device ids (cap accepted votes per network source per round)
 *   #8  device binding lost on Durable Object wake-up (the transport hands the stored claim back to the engine)
 *   #12 host key uses a non-cryptographic hash and a non-constant-time compare
 * The Durable Object / router halves of #3, #8, #9 and #10 are in worker/src/arena/arena.test.ts.
 */
import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { ARENA_MAX_VOTES_PER_SOURCE, encodeMsg, type ClientMsg, type ServerMsg } from './protocol'
import { RoomEngine, type EngineTransport, type PeerRole } from './engine'
import { createRoom, hostKeyFor, parseRoomState, verifyHost, type RoomState } from './room'
import { hashDevice } from './tally'

const A = { id: 'creature-a', name: 'Ketch-Up' }
const B = { id: 'creature-b', name: 'Grandpa Mug' }
const TOKEN = 'host-token-0123456789abcdef'

interface Peer {
  role: PeerRole
  device?: string
  source?: string
}

/** Minimal transport that, like the Durable Object, keeps role + device + source per peer OUTSIDE the engine. */
class Shell implements EngineTransport {
  now = 50_000
  engine: RoomEngine
  peers = new Map<string, Peer>()
  inbox = new Map<string, ServerMsg[]>()
  last: RoomState
  constructor(state?: RoomState) {
    this.last = state ?? createRoom({ code: 'ACD34', contestants: [A, B], roundMs: 60_000, hostToken: TOKEN }, this.now)
    this.engine = new RoomEngine(this.last, this, () => this.now)
  }
  send(id: string, m: ServerMsg) {
    this.inbox.get(id)?.push(m)
  }
  broadcast(m: ServerMsg) {
    for (const [id, p] of this.peers) if (p.role) this.inbox.get(id)?.push(m)
  }
  setRole(id: string, role: 'host' | 'voter') {
    const p = this.peers.get(id)
    if (p) p.role = role
  }
  setDevice(id: string, device: string) {
    const p = this.peers.get(id)
    if (p) p.device = device
  }
  audience() {
    return [...this.peers.values()].filter((p) => p.role === 'voter').length
  }
  persist(s: RoomState) {
    this.last = s
  }
  setAlarm() {}
  schedule() {}
  closePeer() {}
  expire() {}

  connect(id: string, source?: string) {
    this.peers.set(id, { role: null, ...(source !== undefined && { source }) })
    this.inbox.set(id, [])
  }
  say(id: string, msg: ClientMsg) {
    const p = this.peers.get(id)!
    this.engine.receive(id, p.role, encodeMsg(msg), { device: p.device, source: p.source })
  }
  acks(id: string) {
    return (this.inbox.get(id) ?? []).filter((m): m is Extract<ServerMsg, { t: 'ack' }> => m.t === 'ack')
  }
  /** simulate hibernation: a new engine over the persisted state, the SAME peers (their stored attachments) */
  wake(): Shell {
    const next = new Shell(parseRoomState(JSON.parse(JSON.stringify(this.last))) ?? undefined)
    next.peers = this.peers
    next.inbox = this.inbox
    next.now = this.now
    return next
  }
}

const hostStarts = (s: Shell) => {
  s.connect('host')
  s.say('host', { t: 'hello.host', hostToken: TOKEN })
  s.say('host', { t: 'round.start', durationMs: 60_000 })
}

describe('finding 8: the device claim survives a Durable Object wake-up', () => {
  it('a socket that said hello as dev-1 cannot vote as dev-2 after the engine is rebuilt', () => {
    const first = new Shell()
    hostStarts(first)
    first.connect('p')
    first.say('p', { t: 'hello.voter', deviceId: 'dev-1' })
    expect(first.peers.get('p')?.device).toBe('dev-1') // the engine told the transport to store the claim

    const woken = first.wake()
    woken.say('p', { t: 'vote', deviceId: 'dev-2', side: 'A' })
    expect(woken.acks('p').at(-1)).toMatchObject({ ok: false, reason: 'invalid_device' })
    woken.say('p', { t: 'hello.voter', deviceId: 'dev-2' })
    expect(woken.inbox.get('p')!.filter((m) => m.t === 'error').at(-1)).toMatchObject({ code: 'bad_state' })
    woken.say('p', { t: 'vote', deviceId: 'dev-1', side: 'A' })
    expect(woken.acks('p').at(-1)).toMatchObject({ ok: true, side: 'A' })
    const votes = woken.last.tally.rounds[0]!.votes
    expect(Object.keys(votes)).toEqual([hashDevice('dev-1', 'ACD34')])
  })
})

describe('finding 3: accepted votes per network source per round are capped', () => {
  it('property: peers sharing one source get at most ARENA_MAX_VOTES_PER_SOURCE accepted votes per round; other sources and local peers are unaffected', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: ARENA_MAX_VOTES_PER_SOURCE + 20 }), // phones behind the attacker's address
        fc.integer({ min: 0, max: 10 }), // honest phones on other addresses
        fc.integer({ min: 0, max: 5 }), // local-mode peers (no source at all)
        fc.boolean(), // hibernate in the middle of the round
        (bad, honest, local, hibernate) => {
          let s = new Shell()
          hostStarts(s)
          let accepted = 0
          for (let i = 0; i < bad; i++) {
            if (hibernate && i === Math.floor(bad / 2)) s = s.wake()
            const id = `bad-${i}`
            s.connect(id, 'src-attacker')
            s.say(id, { t: 'hello.voter', deviceId: `fake-${i}` })
            s.say(id, { t: 'vote', deviceId: `fake-${i}`, side: 'A' })
            const ack = s.acks(id).at(-1)!
            if (ack.ok) accepted++
            else expect(ack.reason).toBe('capacity')
          }
          expect(accepted).toBe(Math.min(bad, ARENA_MAX_VOTES_PER_SOURCE))
          for (let i = 0; i < honest; i++) {
            s.connect(`h-${i}`, `src-home-${i}`)
            s.say(`h-${i}`, { t: 'hello.voter', deviceId: `phone-${i}` })
            s.say(`h-${i}`, { t: 'vote', deviceId: `phone-${i}`, side: 'B' })
            expect(s.acks(`h-${i}`).at(-1)).toMatchObject({ ok: true })
          }
          for (let i = 0; i < local; i++) {
            s.connect(`l-${i}`)
            s.say(`l-${i}`, { t: 'hello.voter', deviceId: `tab-${i}` })
            s.say(`l-${i}`, { t: 'vote', deviceId: `tab-${i}`, side: 'B' })
            expect(s.acks(`l-${i}`).at(-1)).toMatchObject({ ok: true })
          }
          const round = s.last.tally.rounds[0]!
          expect(Object.keys(round.votes)).toHaveLength(accepted + honest + local)
        },
      ),
      { numRuns: 60 },
    )
  })

  it('the cap is per round: the same address can vote again in the next round', () => {
    const s = new Shell()
    hostStarts(s)
    for (let i = 0; i < ARENA_MAX_VOTES_PER_SOURCE + 1; i++) {
      s.connect(`v-${i}`, 'src-venue')
      s.say(`v-${i}`, { t: 'hello.voter', deviceId: `d-${i}` })
      s.say(`v-${i}`, { t: 'vote', deviceId: `d-${i}`, side: 'A' })
    }
    expect(s.acks(`v-${ARENA_MAX_VOTES_PER_SOURCE}`).at(-1)).toMatchObject({ ok: false, reason: 'capacity' })
    s.say('host', { t: 'round.end' })
    s.say('host', { t: 'round.start', durationMs: 60_000 })
    s.say(`v-${ARENA_MAX_VOTES_PER_SOURCE}`, { t: 'vote', deviceId: `d-${ARENA_MAX_VOTES_PER_SOURCE}`, side: 'B' })
    expect(s.acks(`v-${ARENA_MAX_VOTES_PER_SOURCE}`).at(-1)).toMatchObject({ ok: true, side: 'B' })
  })

  it('a refused duplicate does not use up the address quota', () => {
    const s = new Shell()
    hostStarts(s)
    s.connect('p', 'src-x')
    s.say('p', { t: 'hello.voter', deviceId: 'd-p' })
    for (let i = 0; i < ARENA_MAX_VOTES_PER_SOURCE + 5; i++) s.say('p', { t: 'vote', deviceId: 'd-p', side: 'A' })
    s.connect('q', 'src-x')
    s.say('q', { t: 'hello.voter', deviceId: 'd-q' })
    s.say('q', { t: 'vote', deviceId: 'd-q', side: 'B' })
    expect(s.acks('q').at(-1)).toMatchObject({ ok: true })
  })

  it('the stored state never holds the raw source id', () => {
    const s = new Shell()
    hostStarts(s)
    s.connect('p', 'src-raw-ip-hash-0123')
    s.say('p', { t: 'hello.voter', deviceId: 'd-p' })
    s.say('p', { t: 'vote', deviceId: 'd-p', side: 'A' })
    expect(JSON.stringify(s.last)).not.toContain('src-raw-ip-hash-0123')
  })
})

async function subtleHex(text: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))
  return [...d].map((b) => b.toString(16).padStart(2, '0')).join('')
}

describe('finding 12: the host key is a SHA-256 digest compared in constant time', () => {
  it('createRoom stores a sha256 host key equal to WebCrypto over the documented input', async () => {
    const st = createRoom({ code: 'ACD34', contestants: [A, B], hostToken: TOKEN }, 0)
    expect(st.hostKey).toMatch(/^sha256:[0-9a-f]{64}$/)
    expect(st.hostKey).toBe(`sha256:${await subtleHex(`host:ACD34\u0000${TOKEN}`)}`)
    expect(hostKeyFor(TOKEN, 'ACD34')).toBe(st.hostKey)
  })

  it('property: hostKeyFor matches WebCrypto SHA-256 for arbitrary unicode tokens and codes', async () => {
    await fc.assert(
      fc.asyncProperty(fc.string({ unit: 'binary', maxLength: 200 }), fc.string({ maxLength: 8 }), async (token, code) => {
        expect(hostKeyFor(token, code)).toBe(`sha256:${await subtleHex(`host:${code}\u0000${token}`)}`)
      }),
      { numRuns: 200 },
    )
  })

  it('verifyHost accepts the right token, refuses wrong ones and non-strings', () => {
    const st = createRoom({ code: 'ACD34', contestants: [A, B], hostToken: TOKEN }, 0)
    expect(verifyHost(st, TOKEN)).toBe(true)
    expect(verifyHost(st, TOKEN.slice(0, -1) + 'g')).toBe(false)
    expect(verifyHost(st, '')).toBe(false)
    expect(verifyHost(st, 42)).toBe(false)
    expect(verifyHost({ ...st, hostKey: st.hostKey.slice(0, -2) }, TOKEN)).toBe(false) // length mismatch
  })

  it('a room persisted with the old cyrb53 key (before this fix) still accepts its host', () => {
    const st = createRoom({ code: 'ACD34', contestants: [A, B], hostToken: TOKEN }, 0)
    const legacy = { ...st, hostKey: hashDevice(TOKEN, 'host:ACD34') }
    expect(verifyHost(legacy, TOKEN)).toBe(true)
    expect(verifyHost(legacy, 'host-token-0123456789abcdeX')).toBe(false)
  })
})
