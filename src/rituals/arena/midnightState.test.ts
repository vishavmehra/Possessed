import { describe, expect, it } from 'vitest'
import { MIDNIGHT_DURATION_MS, type MidnightMsg, type RoomView, type ServerMsg } from '@shared/arena/protocol'
import { clientReducer, initialClient, type ClientState } from './arenaState'

const strike = (n: number, at = 5000): MidnightMsg => ({ t: 'midnight', n, at, durationMs: MIDNIGHT_DURATION_MS })
const msg = (s: ClientState, m: ServerMsg, now: number) => clientReducer(s, { type: 'msg', msg: m, now })

describe('client state: Midnight Strike', () => {
  it('keeps the newest strike with the time it arrived, and starts with none', () => {
    expect(initialClient.strike).toBeNull()
    const s = msg(initialClient, strike(3), 1234)
    expect(s.strike).toEqual({ msg: strike(3), receivedAt: 1234 })
  })

  it('returns the same state for a repeat or an older counter', () => {
    const s = msg(initialClient, strike(3), 1)
    expect(msg(s, strike(3), 2)).toBe(s)
    expect(msg(s, strike(2), 2)).toBe(s)
    expect(msg(s, strike(4), 2).strike?.msg.n).toBe(4)
  })

  it('a reconnect (welcome) keeps the strike counter and the clock measurement; a reset clears both', () => {
    let s = clientReducer(initialClient, { type: 'ping', now: 100 })
    s = msg(s, { t: 'pong', serverNow: 1140 }, 180)
    s = msg(s, strike(9), 200)
    const room = { code: 'ACD34', serverNow: 9999 } as unknown as RoomView
    const after = msg(s, { t: 'welcome', role: 'voter', room, yourSide: null }, 300)
    expect(after.strike?.msg.n).toBe(9)
    expect(after.sync).toEqual(s.sync)
    expect(clientReducer(after, { type: 'reset' })).toEqual(initialClient)
  })
})

describe('client state: clock sync from pong.serverNow', () => {
  it('a pong that answers our ping gives offset = serverNow - midpoint and the round trip', () => {
    const sent = clientReducer(initialClient, { type: 'ping', now: 1000 })
    expect(sent.pingAt).toBe(1000)
    const s = msg(sent, { t: 'pong', serverNow: 31_040 }, 1080)
    expect(s.sync).toEqual({ offset: 30_000, rtt: 80 })
    expect(s.pingAt).toBeNull()
  })

  it('a pong with no ping in flight changes nothing (the local link heartbeats on its own)', () => {
    expect(msg(initialClient, { t: 'pong', serverNow: 5 }, 10)).toBe(initialClient)
  })

  it('keeps the measurement with the smaller round trip', () => {
    let s = clientReducer(initialClient, { type: 'ping', now: 0 })
    s = msg(s, { t: 'pong', serverNow: 100_050 }, 100) // rtt 100, offset 100000
    s = clientReducer(s, { type: 'ping', now: 1000 })
    s = msg(s, { t: 'pong', serverNow: 101_400 }, 1400) // rtt 400: worse, ignored
    expect(s.sync).toEqual({ offset: 100_000, rtt: 100 })
    s = clientReducer(s, { type: 'ping', now: 2000 })
    s = msg(s, { t: 'pong', serverNow: 102_010 }, 2020) // rtt 20: better
    expect(s.sync).toEqual({ offset: 100_000, rtt: 20 })
  })

  it('drops an untrustworthy sample (a clock that ran backwards) but still frees the ping', () => {
    const s = msg(clientReducer(initialClient, { type: 'ping', now: 500 }), { t: 'pong', serverNow: 1 }, 400)
    expect(s.sync).toBeNull()
    expect(s.pingAt).toBeNull()
  })
})
