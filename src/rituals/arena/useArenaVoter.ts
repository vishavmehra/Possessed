/**
 * useArenaVoter: the phone side of the Haunted Arena (`/arena/:room`).
 *
 *   const v = useArenaVoter(params.room)
 *   v.phase           'bad-code' | 'finding' | 'live' | 'not-found' | 'offline' | 'closed' (the host closed the arena: room_gone)
 *   v.client.view     live RoomView; v.client.yourSide = what THIS phone voted in the current round
 *   v.vote('A')       sends the vote; the ROOM decides (one accepted vote per phone per round). `pending` is true until it answers.
 *
 * Finding the arena: ask the cloud first (GET /api/arena/:code). If the cloud has it, open a WebSocket. If the cloud
 * does not know the room or cannot be reached, try a LOCAL arena (BroadcastChannel; same browser as the host tab).
 * A phone on another device can only ever join a cloud arena.
 */
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { normalizeRoomCode, type Side } from '@shared/arena/protocol'
import { getDeviceId } from '@/engine/arena/deviceId'
import { createLocalVoterLink, createWsLink, hasBroadcastChannel, type ArenaLink, type LinkHandlers } from '@/engine/arena/links'
import { probeCloudRoom, wsUrl } from './arenaApi'
import { clientReducer, initialClient, type ClientState } from './arenaState'
import type { ArenaMode } from './useArenaHost'
import { useClockSync } from './useMidnightStrike'

export type VoterPhase = 'bad-code' | 'finding' | 'live' | 'not-found' | 'offline' | 'closed'

export interface ArenaVoter {
  code: string | null
  phase: VoterPhase
  mode: ArenaMode | null
  client: ClientState
  /** a vote was sent and the room has not answered yet */
  pending: boolean
  /** false when the vote could not even be sent (not connected) */
  vote(side: Side): boolean
  /** look for the arena again */
  retry(): void
}

/** how long a connection may take to be welcomed before the screen says it cannot reach the arena */
const CLOUD_PATIENCE_MS = 9000
const LOCAL_PATIENCE_MS = 4500
/** how often a connected phone re-introduces itself while the room reports an empty audience */
const REHELLO_MS = 3000

export function useArenaVoter(rawCode: string | undefined): ArenaVoter {
  const code = useMemo(() => normalizeRoomCode(rawCode), [rawCode])
  const [client, dispatch] = useReducer(clientReducer, initialClient)
  const [mode, setMode] = useState<ArenaMode | null>(null)
  const [verdict, setVerdict] = useState<'none' | 'not-found' | 'offline'>('none')
  const [attempt, setAttempt] = useState(0)
  const [pending, setPending] = useState(false)
  const link = useRef<ArenaLink | null>(null)
  const device = useRef('')

  const handlers = useMemo<LinkHandlers>(
    () => ({
      onMessage: (msg) => dispatch({ type: 'msg', msg, now: Date.now() }),
      onStatus: (status) => dispatch({ type: 'status', status }),
    }),
    [],
  )

  useEffect(() => {
    if (!code) return
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    dispatch({ type: 'reset' })
    setVerdict('none')
    setMode(null)
    setPending(false)

    const waitForWelcome = (ms: number, verdictIfNot: 'not-found' | 'offline') => {
      timer = setTimeout(() => {
        if (!cancelled) setVerdict((v) => (v === 'none' ? verdictIfNot : v))
      }, ms)
    }

    void (async () => {
      const probe = await probeCloudRoom(code)
      if (cancelled) return
      if (probe.state === 'live') {
        setMode('cloud')
        device.current = getDeviceId()
        link.current = createWsLink({ url: wsUrl(code), hello: { t: 'hello.voter', deviceId: device.current } }, handlers)
        waitForWelcome(CLOUD_PATIENCE_MS, 'offline')
        return
      }
      if (hasBroadcastChannel()) {
        setMode('local')
        device.current = getDeviceId({ perTab: true }) // one browser, several demo tabs: each tab is its own "phone"
        link.current = createLocalVoterLink(code, { t: 'hello.voter', deviceId: device.current }, handlers)
        waitForWelcome(LOCAL_PATIENCE_MS, probe.state === 'missing' ? 'not-found' : 'offline')
        return
      }
      setVerdict(probe.state === 'missing' ? 'not-found' : 'offline')
    })()

    return () => {
      cancelled = true
      clearTimeout(timer)
      link.current?.close()
      link.current = null
    }
  }, [code, attempt, handlers])

  // the room answered the vote (any ack) -> stop waiting
  const lastAck = client.ack
  useEffect(() => {
    if (lastAck) setPending(false)
  }, [lastAck])

  const vote = useCallback((side: Side) => {
    const sent = link.current?.send({ t: 'vote', deviceId: device.current, side }) ?? false
    if (sent) setPending(true)
    return sent
  }, [])

  const retry = useCallback(() => setAttempt((n) => n + 1), [])

  // measure this phone's clock against the room's (pong.serverNow) so a Midnight Strike lands together on every phone
  const sendOnLink = useCallback((msg: Parameters<ArenaLink['send']>[0]) => link.current?.send(msg) ?? false, [])
  useClockSync(sendOnLink, client.link === 'open', dispatch)

  // the link gave up (WebSocket reconnect budget spent) before the room ever welcomed us
  useEffect(() => {
    if (mode && !client.view && client.link === 'closed') setVerdict((v) => (v === 'none' ? 'offline' : v))
  }, [mode, client.view, client.link])

  const closed = client.error?.code === 'room_gone'
  const phase: VoterPhase = !code ? 'bad-code' : closed ? 'closed' : client.view ? 'live' : verdict !== 'none' ? verdict : 'finding'

  // the host said the arena is closed: stop talking to it
  useEffect(() => {
    if (closed) link.current?.close()
  }, [closed])

  // a restored host (reload) starts with an empty audience: say hello again so this phone is counted. Only while the room says nobody is here.
  const connected = client.link === 'open'
  const audience = client.view?.audience
  useEffect(() => {
    if (!connected || audience !== 0 || closed) return
    const hello = () => link.current?.send({ t: 'hello.voter', deviceId: device.current })
    hello()
    const id = setInterval(hello, REHELLO_MS)
    return () => clearInterval(id)
  }, [connected, audience, closed])

  return { code, phase, mode, client, pending, vote, retry }
}
