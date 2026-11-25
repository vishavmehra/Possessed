import { useCallback, useEffect, useReducer, useRef } from 'react'
import {
  attachStream,
  cameraFailure,
  cameraReducer,
  cameraSupportFailure,
  CameraError,
  initialCameraState,
  queryCameraPermission,
  startCamera,
  type CameraState,
  type Facing,
} from './capture'

/**
 * React binding for the camera state machine. Owns the stream lifecycle: tracks are always stopped on unmount,
 * on stop(), and before switching cameras. `videoRef` must be attached to the <video> that shows the preview.
 */
export function useCamera() {
  const [state, dispatch] = useReducer(cameraReducer, initialCameraState as CameraState)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const stateRef = useRef(state)
  stateRef.current = state
  const facingRef = useRef<Facing>('environment')

  const stop = useCallback(() => {
    const s = stateRef.current
    if (s.status === 'granted') s.session.stop()
    if (videoRef.current) videoRef.current.srcObject = null
    dispatch({ type: 'stop' })
  }, [])

  const start = useCallback(async (facing?: Facing) => {
    const pre = cameraSupportFailure()
    if (pre) return dispatch({ type: 'failed', failure: pre })
    if (stateRef.current.status === 'granted') {
      stateRef.current.session.stop()
      dispatch({ type: 'stop' }) // granted -> prompt, so the following 'request' is accepted
    }
    if (facing) facingRef.current = facing
    dispatch({ type: 'request' })
    try {
      const session = await startCamera({ facing: facingRef.current })
      if (videoRef.current) await attachStream(videoRef.current, session.stream)
      session.track.addEventListener('ended', () => dispatch({ type: 'stop' }), { once: true })
      dispatch({ type: 'granted', session })
    } catch (e) {
      dispatch({ type: 'failed', failure: e instanceof CameraError ? e.failure : cameraFailure('unknown') })
    }
  }, [])

  /** Front <-> rear. Stops the current stream first (some phones cannot open two cameras). */
  const flip = useCallback(() => start(facingRef.current === 'environment' ? 'user' : 'environment'), [start])

  useEffect(() => {
    let alive = true
    queryCameraPermission().then((p) => alive && dispatch({ type: 'permission', state: p }))
    return () => {
      alive = false
      const s = stateRef.current
      if (s.status === 'granted') s.session.stop()
    }
  }, [])

  return { state, videoRef, start, stop, flip }
}
