/**
 * Camera access for AR with every permission state docs/16 §7.4 asks for.
 * Frames never leave the device: the stream only feeds a <video> that tracking reads locally.
 */
import type { CameraFailure } from './types'

export class CameraError extends Error {
  readonly failure: CameraFailure
  constructor(failure: CameraFailure) {
    super(failure.message)
    this.name = 'CameraError'
    this.failure = failure
  }
}

const F = {
  insecure: (detail?: string): CameraFailure => ({
    kind: 'insecure-context',
    message: 'The camera only works on secure (https) pages. Open the https link instead.',
    detail,
    canRetry: false,
  }),
  unsupported: (detail?: string): CameraFailure => ({
    kind: 'unsupported',
    message: 'This browser cannot open the camera. Try Chrome or Safari, or use the product page instead.',
    detail,
    canRetry: false,
  }),
  denied: (detail?: string): CameraFailure => ({
    kind: 'denied',
    message: 'Camera access is blocked. Allow the camera for this site in your browser settings, then try again.',
    detail,
    canRetry: true,
  }),
  dismissed: (detail?: string): CameraFailure => ({
    kind: 'dismissed',
    message: 'The camera prompt was closed. Tap "Allow" when asked so the creature can find the packaging.',
    detail,
    canRetry: true,
  }),
  notFound: (detail?: string): CameraFailure => ({
    kind: 'not-found',
    message: 'No camera was found on this device.',
    detail,
    canRetry: false,
  }),
  inUse: (detail?: string): CameraFailure => ({
    kind: 'in-use',
    message: 'The camera is busy in another app or tab. Close it and try again.',
    detail,
    canRetry: true,
  }),
  overconstrained: (detail?: string): CameraFailure => ({
    kind: 'overconstrained',
    message: 'This camera cannot provide the requested video mode.',
    detail,
    canRetry: true,
  }),
  aborted: (detail?: string): CameraFailure => ({
    kind: 'aborted',
    message: 'Starting the camera was interrupted. Try again.',
    detail,
    canRetry: true,
  }),
  unknown: (detail?: string): CameraFailure => ({
    kind: 'unknown',
    message: 'The camera could not be started.',
    detail,
    canRetry: true,
  }),
}

/** Maps a getUserMedia rejection (DOMException-like) to a user-facing CameraFailure. Pure. */
export function classifyCameraError(err: unknown): CameraFailure {
  if (err instanceof CameraError) return err.failure
  const name = typeof err === 'object' && err && 'name' in err ? String((err as { name: unknown }).name) : ''
  const msg = typeof err === 'object' && err && 'message' in err ? String((err as { message: unknown }).message) : String(err ?? '')
  const detail = [name, msg].filter(Boolean).join(': ').slice(0, 200) || undefined
  switch (name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
      return /dismiss/i.test(msg) ? F.dismissed(detail) : F.denied(detail)
    case 'SecurityError':
      return F.insecure(detail)
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return F.notFound(detail)
    case 'NotReadableError':
    case 'TrackStartError':
      return F.inUse(detail)
    case 'OverconstrainedError':
    case 'ConstraintNotSatisfiedError':
      return F.overconstrained(detail)
    case 'AbortError':
      return F.aborted(detail)
    case 'TypeError':
      return F.unsupported(detail)
    default:
      return F.unknown(detail)
  }
}

export interface CameraEnv {
  isSecureContext: boolean
  hasGetUserMedia: boolean
}

/** Null when a camera request can be attempted. Pure given `env`. */
export function cameraSupportProblem(env: CameraEnv): CameraFailure | null {
  if (!env.hasGetUserMedia) return env.isSecureContext ? F.unsupported() : F.insecure()
  if (!env.isSecureContext) return F.insecure()
  return null
}

export function readCameraEnv(): CameraEnv {
  return {
    isSecureContext: typeof window !== 'undefined' ? window.isSecureContext !== false : true,
    hasGetUserMedia: typeof navigator !== 'undefined' && typeof navigator.mediaDevices?.getUserMedia === 'function',
  }
}

export type CameraPermission = 'granted' | 'prompt' | 'denied' | 'unknown'

/** Best-effort: Permissions API camera support is patchy (older Safari/Firefox). 'unknown' is a normal answer. */
export async function queryCameraPermission(): Promise<CameraPermission> {
  try {
    if (typeof navigator === 'undefined' || !navigator.permissions?.query) return 'unknown'
    const status = await navigator.permissions.query({ name: 'camera' as PermissionName })
    return status.state === 'granted' || status.state === 'denied' || status.state === 'prompt' ? status.state : 'unknown'
  } catch {
    return 'unknown'
  }
}

export interface OpenCameraOptions {
  facing?: 'environment' | 'user'
  /** ideal capture size; tracking cost grows with pixels, 1280x720 is a good phone default */
  ideal?: { width: number; height: number }
}

/** Opens the camera, rejecting with CameraError(failure). Audio is never requested. */
export async function openCamera(opts: OpenCameraOptions = {}): Promise<MediaStream> {
  const problem = cameraSupportProblem(readCameraEnv())
  if (problem) throw new CameraError(problem)
  const ideal = opts.ideal ?? { width: 1280, height: 720 }
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: opts.facing ?? 'environment' }, width: { ideal: ideal.width }, height: { ideal: ideal.height } },
    })
  } catch (err) {
    throw new CameraError(classifyCameraError(err))
  }
}

export function stopStream(stream: MediaStream | null | undefined): void {
  stream?.getTracks().forEach((t) => {
    try {
      t.stop()
    } catch {
      /* already stopped */
    }
  })
}

/**
 * MindAR's InputLoader draws the camera with `drawImage(video, 0, 0, video.width, video.height)`. For a
 * <video>, `.width/.height` are the HTML ATTRIBUTES (0 when unset), not videoWidth/videoHeight, so without
 * this the tracker is fed blank frames: it runs at full speed, finds 0 feature points and never locks.
 * (MindAR's own three.js wrapper does exactly this on loadedmetadata.) Call after metadata and on every resize.
 */
export function sizeVideoForTracker(v: Pick<HTMLVideoElement, 'videoWidth' | 'videoHeight' | 'setAttribute'>): void {
  v.setAttribute('width', String(v.videoWidth))
  v.setAttribute('height', String(v.videoHeight))
}
