/**
 * useArenaHost: everything the host screen (/arena) needs to run a room.
 *
 *   const arena = useArenaHost()
 *   await arena.open({ contestants: [{ id, name }, { id, name }], roundMs: 60_000 })   // cloud first, local mode otherwise
 *   arena.client.view      -> RoomView (live: round counts, winner, audience, match standing)
 *   arena.startRound() / arena.endRound() / arena.closeArena()
 *
 * Cloud mode  = WebSocket to the Durable Object through the Spirit Router (phones anywhere can vote).
 * Local mode  = the same RoomEngine running in this tab, reachable from other tabs of THIS browser only. It is used when
 *               the cloud arena is unreachable, and `localReason` says why so the UI can be honest about it.
 * A page reload resumes the room (session saved in localStorage, see arenaApi.ts).
 */
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import type { CreateRoomRequest } from '@shared/arena/protocol'
import { LocalRoomHost } from '@/engine/arena/localHost'
import { createWsLink, hasBroadcastChannel, type ArenaLink, type LinkHandlers } from '@/engine/arena/links'
import { announceRoomClosed, clearHostSession, createCloudRoom, loadHostSession, probeCloudRoom, saveHostSession, wsUrl } from './arenaApi'
import { clientReducer, initialClient, type ClientState } from './arenaState'
import { useClockSync } from './useMidnightStrike'

export type ArenaMode = 'cloud' | 'local'
export type HostPhase = 'restoring' | 'idle' | 'opening' | 'live' | 'failed'

export interface ArenaHost {
  phase: HostPhase
  mode: ArenaMode | null
  /** why the room is local-only (the cloud refused or did not answer); null in cloud mode */
  localReason: string | null
  /** set when `open` could not make any room at all */
  failure: string | null
  code: string | null
  client: ClientState
  open(req: CreateRoomRequest): Promise<void>
  startRound(durationMs?: number): boolean
  endRound(): boolean
  /** Midnight Strike: ask the room to turn every connected screen Cursed together. false when not connected. */
  strikeMidnight(): boolean
  /** forget this room (local rooms are deleted, cloud rooms simply expire) and return to setup */
  closeArena(): void
  /** reconnect a dropped cloud link */
  retryLink(): void
  /** the cloud room cannot be reached: re-open the same match as a local-mode room (new code). false if that is impossible. */
  switchToLocal(): boolean
}

const LOCAL_COPY = 'The realtime arena service is offline. This arena runs in this browser only.'

export function useArenaHost(): ArenaHost {
  const [client, dispatch] = useReducer(clientReducer, initialClient)
  const [phase, setPhase] = useState<HostPhase>('restoring')
  const [mode, setMode] = useState<ArenaMode | null>(null)
  const [code, setCode] = useState<string | null>(null)
  const [localReason, setLocalReason] = useState<string | null>(null)
  const [failure, setFailure] = useState<string | null>(null)

  const link = useRef<ArenaLink | null>(null)
  const local = useRef<LocalRoomHost | null>(null)
  const session = useRef<{ code: string; hostToken: string } | null>(null)
  const lastReq = useRef<CreateRoomRequest | null>(null)
  const alive = useRef(true)

  const handlers = useMemo<LinkHandlers>(
    () => ({
      onMessage: (msg) => dispatch({ type: 'msg', msg, now: Date.now() }),
      onStatus: (status) => dispatch({ type: 'status', status }),
    }),
    [],
  )

  const teardown = useCallback((destroyLocal: boolean) => {
    link.current?.close()
    link.current = null
    if (destroyLocal) local.current?.destroy()
    else local.current?.dispose()
    local.current = null
  }, [])

  const attachCloud = useCallback(
    (roomCode: string, hostToken: string) => {
      session.current = { code: roomCode, hostToken }
      link.current = createWsLink({ url: wsUrl(roomCode), hello: { t: 'hello.host', hostToken } }, handlers)
    },
    [handlers],
  )

  const attachLocal = useCallback(
    (host: LocalRoomHost, hostToken: string) => {
      session.current = { code: host.code, hostToken }
      local.current = host
      link.current = host.connectSelf({ t: 'hello.host', hostToken }, handlers)
    },
    [handlers],
  )

  /* resume a saved room after a reload / navigation */
  useEffect(() => {
    alive.current = true
    let cancelled = false
    const saved = loadHostSession()
    if (!saved) {
      setPhase('idle')
    } else if (saved.mode === 'local') {
      lastReq.current = saved.req ?? null
      const host = hasBroadcastChannel() ? LocalRoomHost.resume(saved.code, saved.hostToken) : null
      if (host) {
        attachLocal(host, saved.hostToken)
        setMode('local')
        setCode(saved.code)
        setLocalReason(LOCAL_COPY)
        setPhase('live')
      } else {
        clearHostSession()
        setPhase('idle')
      }
    } else {
      lastReq.current = saved.req ?? null
      void probeCloudRoom(saved.code).then((probe) => {
        if (cancelled) return
        if (probe.state === 'missing') {
          clearHostSession()
          setPhase('idle')
          return
        }
        // 'unreachable' keeps the room: the link reconnects with backoff and the screen shows the offline state meanwhile
        attachCloud(saved.code, saved.hostToken)
        setMode('cloud')
        setCode(saved.code)
        setPhase('live')
      })
    }
    return () => {
      cancelled = true
      alive.current = false
      teardown(false)
    }
  }, [attachCloud, attachLocal, teardown])

  const open = useCallback(
    async (req: CreateRoomRequest) => {
      setPhase('opening')
      setFailure(null)
      dispatch({ type: 'reset' })
      lastReq.current = req
      const cloud = await createCloudRoom(req)
      if (!alive.current) return
      if (cloud.ok) {
        attachCloud(cloud.code, cloud.hostToken)
        saveHostSession({ mode: 'cloud', code: cloud.code, hostToken: cloud.hostToken, req })
        setMode('cloud')
        setCode(cloud.code)
        setLocalReason(null)
        setPhase('live')
        return
      }
      if (!hasBroadcastChannel()) {
        setFailure('This browser cannot run an arena without the realtime service. Try again when it is back.')
        setPhase('failed')
        return
      }
      const { host, hostToken } = LocalRoomHost.create(req)
      attachLocal(host, hostToken)
      saveHostSession({ mode: 'local', code: host.code, hostToken, req })
      setMode('local')
      setCode(host.code)
      setLocalReason(cloud.reason === 'rate_limited' ? cloud.message : LOCAL_COPY)
      setPhase('live')
    },
    [attachCloud, attachLocal],
  )

  const startRound = useCallback((durationMs?: number) => link.current?.send({ t: 'round.start', ...(durationMs !== undefined && { durationMs }) }) ?? false, [])
  const endRound = useCallback(() => link.current?.send({ t: 'round.end' }) ?? false, [])
  const strikeMidnight = useCallback(() => link.current?.send({ t: 'midnight' }) ?? false, [])

  // measure this screen's clock against the room's (pong.serverNow) so the host flips with the phones
  const sendOnLink = useCallback((msg: Parameters<ArenaLink['send']>[0]) => link.current?.send(msg) ?? false, [])
  useClockSync(sendOnLink, client.link === 'open', dispatch)

  const closeArena = useCallback(() => {
    // local rooms: tell the phones first, so they say "closed" instead of waiting for a host that is gone
    if (local.current && session.current) announceRoomClosed(session.current.code)
    teardown(true)
    clearHostSession()
    session.current = null
    dispatch({ type: 'reset' })
    setMode(null)
    setCode(null)
    setLocalReason(null)
    setFailure(null)
    setPhase('idle')
  }, [teardown])

  const retryLink = useCallback(() => {
    const s = session.current
    if (!s || mode !== 'cloud') return
    link.current?.close()
    attachCloud(s.code, s.hostToken)
  }, [attachCloud, mode])

  const view = client.view
  const switchToLocal = useCallback((): boolean => {
    const req: CreateRoomRequest | null = lastReq.current ?? (view ? { contestants: [view.contestants[0], view.contestants[1]], roundMs: view.roundMs } : null)
    if (!req || !hasBroadcastChannel()) return false
    teardown(true)
    dispatch({ type: 'reset' })
    const { host, hostToken } = LocalRoomHost.create(req)
    attachLocal(host, hostToken)
    saveHostSession({ mode: 'local', code: host.code, hostToken, req })
    setMode('local')
    setCode(host.code)
    setLocalReason(LOCAL_COPY)
    setPhase('live')
    return true
  }, [attachLocal, teardown, view])

  return { phase, mode, localReason, failure, code, client, open, startRound, endRound, strikeMidnight, closeArena, retryLink, switchToLocal }
}
