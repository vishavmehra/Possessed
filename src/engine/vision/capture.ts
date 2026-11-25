/**
 * Summon capture (docs/06 §4.2, §4.3): camera permission state machine + stream lifecycle, and the upload path
 * (validation by magic bytes, EXIF-correct decode, downscale to a working size).
 *
 * Privacy (docs/16 §7): frames never leave this module except as in-memory pixels; nothing is uploaded here.
 */
import type { PixelImage } from './types'
import { VisionError } from './types'
import { HEADER_BYTES, orientedSize, readImageMeta, sniffImageMime, type ImageMeta } from './imageMeta'
import { readPixels } from './browser'

/* ───────────────────────── Limits ───────────────────────── */

export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024
export const MAX_WORKING_PX = 1536
/** Refuse to decode anything larger than this many source pixels (memory guard; ~320 MB of RGBA). */
export const MAX_SOURCE_PIXELS = 80_000_000

/** Longest-side fit. Never upscales. */
export function fitWithin(width: number, height: number, maxPx: number): { width: number; height: number; scale: number } {
  const longest = Math.max(width, height)
  if (longest <= maxPx) return { width, height, scale: 1 }
  const scale = maxPx / longest
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)), scale }
}

/* ───────────────────────── Camera: failures + state machine ───────────────────────── */

export type CameraStatus = 'prompt' | 'requesting' | 'granted' | 'denied' | 'unavailable' | 'insecure-context'

export type CameraFailureCode =
  | 'permission-denied'
  | 'insecure-context'
  | 'no-api'
  | 'no-device'
  | 'in-use'
  | 'overconstrained'
  | 'aborted'
  | 'unknown'

export interface CameraFailure {
  status: 'denied' | 'unavailable' | 'insecure-context'
  code: CameraFailureCode
  /** one short sentence for a toast / status line */
  message: string
  /** human-readable recovery guidance; always names a next action (docs/06 §4.2) */
  hint: string
  /** worth offering a "Try again" button */
  canRetry: boolean
}

const FAILURES: Record<CameraFailureCode, Omit<CameraFailure, 'code'>> = {
  'permission-denied': {
    status: 'denied',
    message: 'Camera access was blocked.',
    hint: 'Click the camera icon in the address bar, allow access, then try again. Or upload a photo or open the Demo Crypt instead.',
    canRetry: true,
  },
  'insecure-context': {
    status: 'insecure-context',
    message: 'The camera needs a secure page.',
    hint: 'Browsers only allow the camera on https:// or localhost. Open Possessed over https, or upload a photo instead.',
    canRetry: false,
  },
  'no-api': {
    status: 'unavailable',
    message: 'This browser cannot open a camera.',
    hint: 'Try a current Chrome, Edge, Safari or Firefox, or upload a photo instead.',
    canRetry: false,
  },
  'no-device': {
    status: 'unavailable',
    message: 'No camera was found.',
    hint: 'Plug in or enable a camera and retry, or upload a photo instead.',
    canRetry: true,
  },
  'in-use': {
    status: 'unavailable',
    message: 'The camera is busy.',
    hint: 'Another app or browser tab is using the camera. Close it and retry, or upload a photo instead.',
    canRetry: true,
  },
  overconstrained: {
    status: 'unavailable',
    message: 'That camera is not available.',
    hint: 'Switch to another camera or upload a photo instead.',
    canRetry: true,
  },
  aborted: {
    status: 'unavailable',
    message: 'The camera request was interrupted.',
    hint: 'Retry, or upload a photo instead.',
    canRetry: true,
  },
  unknown: {
    status: 'unavailable',
    message: 'The camera failed to start.',
    hint: 'Retry, or upload a photo instead.',
    canRetry: true,
  },
}

export const cameraFailure = (code: CameraFailureCode): CameraFailure => ({ code, ...FAILURES[code] })

export class CameraError extends VisionError {
  readonly failure: CameraFailure
  constructor(failure: CameraFailure) {
    super(failure.code, failure.message)
    this.name = 'CameraError'
    this.failure = failure
  }
}

/** Maps a getUserMedia rejection onto our failure taxonomy. Pure. */
export function classifyCameraError(err: unknown, opts: { secureContext?: boolean } = {}): CameraFailure {
  const name = typeof err === 'object' && err !== null && 'name' in err ? String((err as { name: unknown }).name) : ''
  switch (name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
      return cameraFailure('permission-denied')
    case 'SecurityError':
      return cameraFailure(opts.secureContext === false ? 'insecure-context' : 'permission-denied')
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return cameraFailure('no-device')
    case 'NotReadableError':
    case 'TrackStartError':
      return cameraFailure('in-use')
    case 'OverconstrainedError':
    case 'ConstraintNotSatisfiedError':
      return cameraFailure('overconstrained')
    case 'AbortError':
      return cameraFailure('aborted')
    case 'TypeError':
      return cameraFailure(opts.secureContext === false ? 'insecure-context' : 'no-api')
    default:
      return cameraFailure('unknown')
  }
}

/** Pre-flight: can this page even ask for a camera? Returns null when it can. */
export function cameraSupportFailure(
  env: { isSecureContext?: boolean; hasGetUserMedia?: boolean } = {
    isSecureContext: typeof isSecureContext !== 'undefined' ? isSecureContext : true,
    hasGetUserMedia: typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia,
  },
): CameraFailure | null {
  if (env.isSecureContext === false) return cameraFailure('insecure-context')
  if (!env.hasGetUserMedia) return cameraFailure('no-api')
  return null
}

export type CameraState =
  | { status: 'prompt' }
  | { status: 'requesting' }
  | { status: 'granted'; session: CameraSession }
  | { status: 'denied'; failure: CameraFailure }
  | { status: 'unavailable'; failure: CameraFailure }
  | { status: 'insecure-context'; failure: CameraFailure }

export type CameraEvent =
  | { type: 'request' }
  | { type: 'granted'; session: CameraSession }
  | { type: 'failed'; failure: CameraFailure }
  | { type: 'stop' }
  | { type: 'permission'; state: 'prompt' | 'granted' | 'denied' }

export const initialCameraState: CameraState = { status: 'prompt' }

/** Pure reducer. insecure-context is terminal (retrying cannot help); everything else may retry. */
export function cameraReducer(state: CameraState, event: CameraEvent): CameraState {
  switch (event.type) {
    case 'request':
      if (state.status === 'granted' || state.status === 'requesting' || state.status === 'insecure-context') return state
      return { status: 'requesting' }
    case 'granted':
      return state.status === 'requesting' ? { status: 'granted', session: event.session } : state
    case 'failed':
      return { status: event.failure.status, failure: event.failure } as CameraState
    case 'stop':
      return state.status === 'granted' ? { status: 'prompt' } : state
    case 'permission':
      if (state.status === 'prompt' && event.state === 'denied') return { status: 'denied', failure: cameraFailure('permission-denied') }
      return state
  }
}

export async function queryCameraPermission(): Promise<'prompt' | 'granted' | 'denied'> {
  try {
    const status = await navigator.permissions.query({ name: 'camera' as PermissionName })
    return status.state === 'granted' ? 'granted' : status.state === 'denied' ? 'denied' : 'prompt'
  } catch {
    return 'prompt' // Safari / older Firefox do not expose the camera permission
  }
}

/* ───────────────────────── Camera: stream lifecycle ───────────────────────── */

export type Facing = 'environment' | 'user'

export interface CameraSession {
  stream: MediaStream
  track: MediaStreamTrack
  facing: Facing | 'unknown'
  deviceId?: string
  width: number
  height: number
  /** Stops every track. Safe to call repeatedly. */
  stop(): void
}

export interface StartCameraOptions {
  facing?: Facing
  deviceId?: string
  idealWidth?: number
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

function buildSession(stream: MediaStream): CameraSession {
  const track = stream.getVideoTracks()[0]
  const s = track.getSettings()
  const facing = s.facingMode === 'environment' || s.facingMode === 'user' ? s.facingMode : 'unknown'
  return {
    stream,
    track,
    facing,
    deviceId: s.deviceId,
    width: s.width ?? 0,
    height: s.height ?? 0,
    stop: () => stopStream(stream),
  }
}

/**
 * Opens a camera, preferring the rear ("environment") camera. Falls back to any camera when the preferred
 * constraints are unsatisfiable. Throws CameraError with a human-readable recovery hint.
 */
export async function startCamera(opts: StartCameraOptions = {}): Promise<CameraSession> {
  const pre = cameraSupportFailure()
  if (pre) throw new CameraError(pre)
  const secure = typeof isSecureContext !== 'undefined' ? isSecureContext : true
  const width = { ideal: opts.idealWidth ?? 1920 }
  const preferred: MediaTrackConstraints = opts.deviceId
    ? { deviceId: { exact: opts.deviceId }, width }
    : { facingMode: { ideal: opts.facing ?? 'environment' }, width }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: preferred, audio: false })
    return buildSession(stream)
  } catch (err) {
    const failure = classifyCameraError(err, { secureContext: secure })
    if (failure.code !== 'overconstrained') throw new CameraError(failure)
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false })
      return buildSession(stream)
    } catch (err2) {
      throw new CameraError(classifyCameraError(err2, { secureContext: secure }))
    }
  }
}

export interface CameraDevice {
  deviceId: string
  label: string
}

/** Labels are only populated after permission has been granted. */
export async function listCameras(): Promise<CameraDevice[]> {
  try {
    const all = await navigator.mediaDevices.enumerateDevices()
    return all
      .filter((d) => d.kind === 'videoinput')
      .map((d, i) => ({ deviceId: d.deviceId, label: d.label || `Camera ${i + 1}` }))
  } catch {
    return []
  }
}

/** Binds a stream to a <video> and resolves once frames are flowing. */
export async function attachStream(video: HTMLVideoElement, stream: MediaStream): Promise<void> {
  video.muted = true
  video.playsInline = true
  video.srcObject = stream
  if (video.readyState < 1) {
    await new Promise<void>((resolve, reject) => {
      const ok = () => {
        video.removeEventListener('error', bad)
        resolve()
      }
      const bad = () => {
        video.removeEventListener('loadedmetadata', ok)
        reject(new CameraError(cameraFailure('unknown')))
      }
      video.addEventListener('loadedmetadata', ok, { once: true })
      video.addEventListener('error', bad, { once: true })
    })
  }
  await video.play()
}

/* ───────────────────────── Upload / decode ───────────────────────── */

export type UploadRejectionCode = 'empty' | 'too-large' | 'not-an-image' | 'unsupported-type' | 'corrupt' | 'too-many-pixels'

export interface UploadRejection {
  ok: false
  code: UploadRejectionCode
  message: string
}
export interface UploadAccepted {
  ok: true
  meta: ImageMeta
}

const REJECT_COPY: Record<UploadRejectionCode, string> = {
  empty: 'That file is empty.',
  'too-large': `That file is larger than ${MAX_UPLOAD_BYTES / 1048576} MB. Try a smaller photo.`,
  'not-an-image': 'That does not look like an image. Use a JPEG, PNG or WebP photo.',
  'unsupported-type': 'That image format is not supported. Use a JPEG, PNG or WebP photo.',
  corrupt: 'That image looks damaged and could not be read. Try another photo.',
  'too-many-pixels': 'That photo is extremely high resolution. Export a smaller version and try again.',
}

const reject = (code: UploadRejectionCode): UploadRejection => ({ ok: false, code, message: REJECT_COPY[code] })

/** Validates an in-memory header sample + declared size. Pure, so it is unit-testable without a File. */
export function validateImageHeader(header: Uint8Array, sizeBytes: number): UploadAccepted | UploadRejection {
  if (sizeBytes <= 0) return reject('empty')
  if (sizeBytes > MAX_UPLOAD_BYTES) return reject('too-large')
  const mime = sniffImageMime(header)
  if (!mime) {
    // Known-but-undecodable families get a clearer message than "not an image".
    const head = String.fromCharCode(...header.slice(4, 12))
    if (/ftyp(heic|heif|mif1|avif)/.test(head) || /^GIF8/.test(String.fromCharCode(...header.slice(0, 4)))) {
      return reject('unsupported-type')
    }
    return reject('not-an-image')
  }
  const meta = readImageMeta(header)
  if (!meta) return reject('corrupt')
  if (meta.width * meta.height > MAX_SOURCE_PIXELS) return reject('too-many-pixels')
  return { ok: true, meta }
}

export async function validateImageFile(file: Blob): Promise<UploadAccepted | UploadRejection> {
  const header = new Uint8Array(await file.slice(0, HEADER_BYTES).arrayBuffer())
  return validateImageHeader(header, file.size)
}

export interface LoadedImage {
  /** working-size bitmap (<= maxPx on the long side); caller owns .close() */
  bitmap: ImageBitmap
  /** the same pixels as RGBA, for the pure pipeline */
  pixels: PixelImage
  width: number
  height: number
  /** size of the source after EXIF orientation, before downscaling */
  originalWidth: number
  originalHeight: number
  source: 'upload' | 'camera'
}

async function finishLoad(src: ImageBitmap, source: LoadedImage['source'], maxPx: number): Promise<LoadedImage> {
  const fit = fitWithin(src.width, src.height, maxPx)
  const pixels = readPixels(src, fit.width, fit.height)
  const originalWidth = src.width
  const originalHeight = src.height
  src.close()
  const bitmap = await createImageBitmap(new ImageData(new Uint8ClampedArray(pixels.data), fit.width, fit.height))
  return { bitmap, pixels, width: fit.width, height: fit.height, originalWidth, originalHeight, source }
}

/**
 * Decodes an uploaded file: validate -> decode with EXIF orientation applied -> downscale to <= maxPx.
 * Throws VisionError(code) with a human-readable message on any rejection.
 */
export async function loadImageFile(file: File | Blob, maxPx = MAX_WORKING_PX): Promise<LoadedImage> {
  const v = await validateImageFile(file)
  if (!v.ok) throw new VisionError(v.code, v.message)
  const expected = orientedSize(v.meta)
  let bmp: ImageBitmap
  try {
    bmp = await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    // Safari < 15: no options support. <img> decoding honours EXIF in every current browser.
    bmp = await decodeViaImageElement(file)
  }
  if (bmp.width * bmp.height > MAX_SOURCE_PIXELS) {
    bmp.close()
    throw new VisionError('too-many-pixels', REJECT_COPY['too-many-pixels'])
  }
  // Some engines ignore imageOrientation silently; the header tells us what size we should have got.
  if (bmp.width !== expected.width && bmp.width === expected.height && bmp.height === expected.width) {
    const fixed = await decodeViaImageElement(file)
    bmp.close()
    bmp = fixed
  }
  return finishLoad(bmp, 'upload', maxPx)
}

async function decodeViaImageElement(file: Blob): Promise<ImageBitmap> {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.decoding = 'async'
    img.src = url
    await img.decode()
    return await createImageBitmap(img)
  } catch {
    throw new VisionError('corrupt', REJECT_COPY.corrupt)
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** Adopts a camera frame (e.g. the burst winner) into the same working-size representation. Closes `bitmap`. */
export const loadCameraFrame = (bitmap: ImageBitmap, maxPx = MAX_WORKING_PX): Promise<LoadedImage> =>
  finishLoad(bitmap, 'camera', maxPx)
