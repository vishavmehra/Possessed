import { describe, expect, it, vi } from 'vitest'
import { LocalRoomHost } from './localHost'
import { MIDNIGHT_DURATION_MS, MIDNIGHT_LEAD_MS, type CreateRoomRequest, type ServerMsg } from '@shared/arena/protocol'

describe('LocalRoomHost', () => {
  const mockStorage = () => {
    const store = new Map<string, string>()
    return {
      store,
      storage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => { store.set(key, value) },
        removeItem: (key: string) => { store.delete(key) },
      } as Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>,
    }
  }

  const createTestRoom = (now: number = 0) => {
    const { storage } = mockStorage()
    const req: CreateRoomRequest = {
      contestants: [
        { id: 'a', name: 'Zap' },
        { id: 'b', name: 'Volt' },
      ],
      roundMs: 60000,
    }
    const result = LocalRoomHost.create(req, { now: () => now, storage })
    return { host: result.host, hostToken: result.hostToken, storage }
  }

  describe('dispose', () => {
    it('clears all schedule timers and ignores late callbacks', async () => {
      // Use fake timers to control timing precisely
      vi.useFakeTimers()

      try {
        const { host } = createTestRoom(0)
        const messages: unknown[] = []

        // Connect self to receive tally broadcasts
        host.connectSelf(
          { t: 'hello.host', hostToken: 'invalid' },
          {
            onStatus: () => {},
            onMessage: (msg) => { messages.push(msg) },
          },
        )

        // Dispose immediately while any schedule timers might be pending
        host.dispose()

        // Advance time past any potential schedule timer delays
        await vi.advanceTimersByTimeAsync(1000)

        // Should not throw and no messages should arrive after dispose
        expect(messages).toHaveLength(0)

        // Verify no pending timers fire (no uncaught errors)
        await vi.advanceTimersByTimeAsync(5000)
        expect(messages).toHaveLength(0)
      } finally {
        vi.useRealTimers()
      }
    })

    it('does not throw when disposing during pending tally broadcast', async () => {
      vi.useFakeTimers()

      try {
        const { host, hostToken } = createTestRoom(0)
        const messages: unknown[] = []

        // Connect with valid hostToken
        const link = host.connectSelf(
          { t: 'hello.host', hostToken },
          {
            onStatus: () => {},
            onMessage: (msg) => { messages.push(msg) },
          },
        )

        // Process the hello
        await vi.advanceTimersByTimeAsync(10)

        // Trigger a vote which may schedule a throttled tally flush
        // (needs a voter to have voted for tally to change)
        link.send({
          t: 'round.start',
          durationMs: 60000,
        })
        await vi.advanceTimersByTimeAsync(10)

        // Dispose during pending timers
        expect(() => host.dispose()).not.toThrow()

        // Advance past when scheduled tally would have fired
        await vi.advanceTimersByTimeAsync(500)

        // No further messages, no throws
        expect(() => vi.runAllTimers()).not.toThrow()
      } finally {
        vi.useRealTimers()
      }
    })

    it('schedule callback is not called after dispose', async () => {
      vi.useFakeTimers()

      try {
        const { host, hostToken } = createTestRoom(0)
        const messages: unknown[] = []

        host.connectSelf(
          { t: 'hello.host', hostToken },
          {
            onStatus: () => {},
            onMessage: (msg) => { messages.push(msg) },
          },
        )

        // Let the hello process
        await vi.advanceTimersByTimeAsync(10)

        // Dispose before any scheduled timers fire
        host.dispose()

        // Clear any pending microtasks
        await vi.advanceTimersByTimeAsync(0)

        const messagesAfterDispose = [...messages]

        // Run all remaining timers
        await vi.runAllTimersAsync()

        // No new messages after dispose
        expect(messages).toEqual(messagesAfterDispose)
      } finally {
        vi.useRealTimers()
      }
    })
  })
})

describe('LocalRoomHost: Midnight Strike', () => {
  it('the host tab is struck too, at the room clock plus the lead, and a ping answers with the room clock', async () => {
    const store = new Map<string, string>()
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    } as Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
    const { host, hostToken } = LocalRoomHost.create({ contestants: [{ id: 'a', name: 'Zap' }, { id: 'b', name: 'Volt' }] }, { now: () => 777_000, storage })
    const got: ServerMsg[] = []
    const link = host.connectSelf({ t: 'hello.host', hostToken }, { onStatus: () => {}, onMessage: (m) => void got.push(m) })
    await Promise.resolve()
    await Promise.resolve()
    expect(link.send({ t: 'ping' })).toBe(true)
    expect(link.send({ t: 'midnight' })).toBe(true)
    await Promise.resolve()
    await Promise.resolve()
    expect(got.find((m) => m.t === 'pong')).toEqual({ t: 'pong', serverNow: 777_000 })
    expect(got.filter((m) => m.t === 'midnight')).toEqual([{ t: 'midnight', n: expect.any(Number), at: 777_000 + MIDNIGHT_LEAD_MS, durationMs: MIDNIGHT_DURATION_MS }])
    host.dispose()
  })
})