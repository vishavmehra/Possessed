/**
 * React binding for an AR session. Screens render `<div ref={containerRef} className="relative h-[..]" />`
 * and call `start({ target, cutout, ... })` from a user gesture (camera permission prompts need one on iOS).
 *
 *   const ar = useArSession()
 *   <div ref={ar.containerRef} className="relative aspect-[3/4] w-full" />
 *   <button onClick={() => ar.start({ target: product.trackingTarget, cutout: product.cutout })}>Start AR</button>
 *
 * Unmount (and StrictMode's double-invoked effects) stop the session and release the camera.
 */
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { useReducedMotion } from '@/state/session'
import { ArSessionError, createArSession, type ArSession, type ArSessionOptions } from './session'
import { hintMessage } from './tracking'
import type { ArError, ArEvent, ArHint, ArPlacement, ArSessionState } from './types'

export type StartArOptions = Omit<ArSessionOptions, 'container'> & {
  /** every session event, e.g. for a debug log */
  onEvent?: (e: ArEvent) => void
}

export interface UseArSession {
  containerRef: RefObject<HTMLDivElement | null>
  state: ArSessionState
  /** true from start() until the session is live or failed */
  starting: boolean
  hint: ArHint | null
  hintText: string | null
  error: ArError | null
  trackFps: number
  /** how many times the packaging was locked during this session */
  foundCount: number
  /** the camera preview is shown mirrored (selfie view); see ArSessionOptions.mirror */
  mirrored: boolean
  start: (opts: StartArOptions) => Promise<void>
  stop: () => void
  setPlacement: (p: Partial<ArPlacement>) => void
  /** true/false forces the preview mirroring, undefined hands it back to the camera's own answer */
  setMirror: (preference: boolean | undefined) => void
}

export function useArSession(): UseArSession {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const sessionRef = useRef<ArSession | null>(null)
  const reducedMotion = useReducedMotion()
  const [state, setState] = useState<ArSessionState>('idle')
  const [hint, setHint] = useState<ArHint | null>(null)
  const [error, setError] = useState<ArError | null>(null)
  const [trackFps, setTrackFps] = useState(0)
  const [foundCount, setFoundCount] = useState(0)
  const [starting, setStarting] = useState(false)
  const [mirrored, setMirrored] = useState(false)

  const stop = useCallback(() => {
    sessionRef.current?.stop()
    sessionRef.current = null
    setState('idle')
    setHint(null)
    setTrackFps(0)
    setMirrored(false)
    setStarting(false)
  }, [])

  const start = useCallback(
    async (opts: StartArOptions) => {
      const container = containerRef.current
      if (!container) return
      sessionRef.current?.stop()
      setError(null)
      setHint(null)
      setFoundCount(0)
      setTrackFps(0)
      setMirrored(false)
      setStarting(true)
      const { onEvent, ...sessionOpts } = opts
      const session = createArSession({ reducedMotion, ...sessionOpts, container })
      sessionRef.current = session
      session.on((e) => {
        if (sessionRef.current !== session) return
        onEvent?.(e)
        if (e.type === 'state') setState(e.state)
        else if (e.type === 'hint') setHint(e.hint)
        else if (e.type === 'error') setError(e.error)
        else if (e.type === 'stats') setTrackFps(e.trackFps)
        else if (e.type === 'found') setFoundCount((n) => n + 1)
        else if (e.type === 'mirror') setMirrored(e.mirrored)
      })
      try {
        await session.start()
      } catch (e) {
        if (!(e instanceof ArSessionError)) throw e // ArSessionError was already surfaced through `error`/`state`
      } finally {
        if (sessionRef.current === session) setStarting(false)
      }
    },
    [reducedMotion],
  )

  const setPlacement = useCallback((p: Partial<ArPlacement>) => sessionRef.current?.setPlacement(p), [])
  const setMirror = useCallback((preference: boolean | undefined) => sessionRef.current?.setMirror(preference), [])

  useEffect(
    () => () => {
      sessionRef.current?.stop()
      sessionRef.current = null
    },
    [],
  )

  return { containerRef, state, starting, hint, hintText: hintMessage(hint), error, trackFps, foundCount, mirrored, start, stop, setPlacement, setMirror }
}
