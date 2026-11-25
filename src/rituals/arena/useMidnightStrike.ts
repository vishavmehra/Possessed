/**
 * Midnight Strike on a screen (host or phone). Three small hooks over the client state in arenaState.ts:
 *
 *   useClockSync(send, connected, dispatch)   pings the room so the pong's serverNow gives this screen's clock offset
 *   useMidnightStrike(client)                 the strike that is showing right now (null otherwise); buzzes as it starts
 *   useStrikeCooldown(client)                 ms the host button must still wait (the room refuses a second strike sooner)
 *
 * The room stamps a strike with a SERVER time; `useMidnightStrike` schedules it on this screen's clock through the measured
 * offset, so every phone turns Cursed together instead of whenever its packet landed. Before the first pong it falls back
 * to the offset the tally clock gives (one network hop off, still within a fraction of a second).
 */
import { useEffect, useMemo, useRef, useState, type Dispatch } from 'react'
import { MIDNIGHT_COOLDOWN_MS, MIDNIGHT_LEAD_MS, type ClientMsg, type MidnightMsg } from '@shared/arena/protocol'
import { strikeCooldownLeftMs } from '@shared/arena/midnight'
import { createStrikeScheduler, realTimers } from '@/engine/arena/strikeScheduler'
import { haptics } from '@/engine/audio/haptics'
import type { ClientEvent, ClientState } from './arenaState'

/** pings sent right after the link opens (ms after open); the lowest round trip wins, so a few quick ones beat one */
const SYNC_BURST_MS = [0, 250, 600, 1200] as const
/** then one now and then, which also keeps an idle socket warm */
const SYNC_REFRESH_MS = 20_000

/** The best estimate of (server clock - local clock) this screen has. */
export const clockOffsetOf = (c: Pick<ClientState, 'sync' | 'offset'>): number => c.sync?.offset ?? c.offset

export function useClockSync(send: (msg: ClientMsg) => boolean, connected: boolean, dispatch: Dispatch<ClientEvent>): void {
  const sendRef = useRef(send)
  sendRef.current = send
  useEffect(() => {
    if (!connected) return
    const ping = () => {
      // note the send time first: the pong can only arrive after this, and events reach the reducer in order
      dispatch({ type: 'ping', now: Date.now() })
      sendRef.current({ t: 'ping' })
    }
    const burst = SYNC_BURST_MS.map((ms) => setTimeout(ping, ms))
    const refresh = setInterval(ping, SYNC_REFRESH_MS)
    return () => {
      burst.forEach(clearTimeout)
      clearInterval(refresh)
    }
  }, [connected, dispatch])
}

/** The strike showing on this screen right now. The haptic buzz fires in the same tick the state flips. */
export function useMidnightStrike(client: Pick<ClientState, 'strike' | 'sync' | 'offset'>): MidnightMsg | null {
  const [active, setActive] = useState<MidnightMsg | null>(null)
  const scheduler = useMemo(
    () =>
      createStrikeScheduler(realTimers, {
        onStart: (msg) => {
          setActive(msg)
          haptics.buzz('strike') // muted, reduced motion and no Vibration API are all handled inside; the colour flip is the cue then
        },
        onEnd: () => setActive(null),
      }),
    [],
  )
  const offsetRef = useRef(0)
  offsetRef.current = clockOffsetOf(client)

  const strike = client.strike
  useEffect(() => {
    if (strike) scheduler.receive(strike.msg, offsetRef.current)
  }, [strike, scheduler])
  useEffect(() => () => scheduler.cancel(), [scheduler])
  return active
}

/** Milliseconds until the host may strike again (0 = ready). Ticks at 4 Hz only while it is counting down. */
export function useStrikeCooldown(client: Pick<ClientState, 'strike' | 'sync' | 'offset'>): number {
  const at = client.strike?.msg.at ?? null
  const offset = clockOffsetOf(client)
  const compute = () => strikeCooldownLeftMs(at, Date.now() + offset, MIDNIGHT_COOLDOWN_MS, MIDNIGHT_LEAD_MS)
  const [left, setLeft] = useState(compute)
  const computeRef = useRef(compute)
  computeRef.current = compute
  useEffect(() => {
    setLeft(computeRef.current())
    if (at === null) return
    const id = setInterval(() => {
      const next = computeRef.current()
      setLeft(next)
      if (next <= 0) clearInterval(id)
    }, 250)
    return () => clearInterval(id)
  }, [at])
  return left
}
