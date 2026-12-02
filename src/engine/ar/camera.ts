/**
 * Camera access for AR with every permission state docs/16 §7.4 asks for.
 * Frames never leave the device: the stream only feeds a <video> that tracking reads locally.
 */
import { downsampleGray, rgbaToGray, type RgbaImage } from './quality'
import type { CameraFailure, TrackPhase } from './types'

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

/* ───────────── Hold It Up: desktop webcams (docs/_handoff/FEATURE-PROPOSALS.md N6) ───────────── */

/** 'handheld' = phone/tablet (rear camera, unmirrored); 'desktop' = laptop/desktop webcam (user-facing). */
export type DeviceClass = 'handheld' | 'desktop'

export interface DeviceEnv {
  /** `(pointer: coarse)` matches the PRIMARY pointer */
  coarsePointer: boolean
  maxTouchPoints: number
  /** navigator.userAgentData.mobile where the browser exposes it (Chromium); undefined elsewhere */
  uaMobile?: boolean
}

/**
 * Pure. A touch laptop keeps a fine primary pointer, so it stays 'desktop'; an iPad reports a desktop UA but a
 * coarse primary pointer with touch points, so it is 'handheld'.
 */
export function classifyDevice(env: DeviceEnv): DeviceClass {
  if (env.uaMobile === true) return 'handheld'
  if (env.coarsePointer && env.maxTouchPoints > 0) return 'handheld'
  return 'desktop'
}

export function readDeviceEnv(): DeviceEnv {
  if (typeof navigator === 'undefined') return { coarsePointer: false, maxTouchPoints: 0 }
  const uaData = (navigator as Navigator & { userAgentData?: { mobile?: unknown } }).userAgentData
  let coarsePointer = false
  try {
    coarsePointer = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches
  } catch {
    coarsePointer = false
  }
  return {
    coarsePointer,
    maxTouchPoints: typeof navigator.maxTouchPoints === 'number' ? navigator.maxTouchPoints : 0,
    uaMobile: typeof uaData?.mobile === 'boolean' ? uaData.mobile : undefined,
  }
}

/** Which camera to ask for. `facingMode` is sent as `ideal`, so a desktop with one webcam never fails on it. */
export const preferredFacing = (device: DeviceClass): 'environment' | 'user' => (device === 'desktop' ? 'user' : 'environment')

export interface MirrorInput {
  /** MediaTrackSettings.facingMode of the live track (desktop webcams usually report nothing) */
  reportedFacing?: string
  requestedFacing: 'environment' | 'user'
  device: DeviceClass
  /** explicit user toggle; wins over everything */
  preference?: boolean
}

export type MirrorReason = 'user-preference' | 'reported-user' | 'reported-environment' | 'desktop-webcam' | 'requested-facing'

/**
 * Should the PREVIEW be mirrored (selfie view)? Only the picture shown to the user is mirrored. MindAR always reads
 * the raw, unmirrored frames, so the tracked pose stays a true camera-space pose; mirrorPoseElements() then moves
 * the creature to where the label appears in the mirrored picture.
 */
export function resolvePreviewMirror(i: MirrorInput): { mirrored: boolean; reason: MirrorReason } {
  if (typeof i.preference === 'boolean') return { mirrored: i.preference, reason: 'user-preference' }
  if (i.reportedFacing === 'user') return { mirrored: true, reason: 'reported-user' }
  if (i.reportedFacing === 'environment' || i.reportedFacing === 'left' || i.reportedFacing === 'right') {
    return { mirrored: false, reason: 'reported-environment' }
  }
  if (i.device === 'desktop') return { mirrored: true, reason: 'desktop-webcam' }
  return { mirrored: i.requestedFacing === 'user', reason: 'requested-facing' }
}

/** facingMode of the stream's first video track, if the browser reports one. */
export function readReportedFacing(stream: Pick<MediaStream, 'getVideoTracks'> | null | undefined): string | undefined {
  try {
    const f = stream?.getVideoTracks()[0]?.getSettings?.().facingMode
    return typeof f === 'string' && f ? f : undefined
  } catch {
    return undefined
  }
}

/** CSS transform for the mirrored <video>. Its cover-fit box is centred, so this mirrors about the container centre. */
export const PREVIEW_MIRROR_TRANSFORM = 'scaleX(-1)'

/** A container-space x (px) in the mirrored preview, e.g. to place a 2D guide over something seen in the raw frame. */
export const mirrorClientX = (x: number, containerWidth: number): number => containerWidth - x

/**
 * Mirrors a column-major 4x4 camera-space pose for a mirrored preview: M' = S·M·S with S = diag(-1, 1, 1, 1).
 * - Projected through a centred-principal-point projection (MindAR's Controller, computeArViewport), the local point
 *   S·p lands at the mirror image (NDC x negated) of where the raw pose put p, so the unit square still covers the
 *   label exactly as it appears on screen.
 * - det(M') = det(M): the creature is NOT drawn mirrored (its text and face read the right way, triangle winding is
 *   unchanged), and placement offsets keep meaning "right as the user sees it".
 * Involution: mirroring twice returns the input. Pure; returns a new array.
 */
export function mirrorPoseElements(e: ArrayLike<number>): number[] {
  const out = new Array<number>(16)
  for (let col = 0; col < 4; col++) {
    for (let row = 0; row < 4; row++) {
      const v = e[col * 4 + row]
      out[col * 4 + row] = (row === 0) !== (col === 0) ? -v : v
    }
  }
  return out
}

/**
 * How big the tracked label is in the camera frame: the larger of its projected width and height as a fraction of
 * the frame (0..1+, 1 = fills the frame). `pose` is the column-major world·post matrix (unit square = target width,
 * centred); `projection` is the Controller projection. Null when any corner is behind the camera or not finite.
 * The value is the same for a mirrored pose (mirroring is symmetric), so either can be passed.
 */
export function projectedTargetSize(pose: ArrayLike<number>, projection: ArrayLike<number>, targetAspect: number): number | null {
  if (!(targetAspect > 0) || !Number.isFinite(targetAspect)) return null
  const hy = 0.5 / targetAspect
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  for (const [lx, ly] of [[-0.5, -hy], [0.5, -hy], [0.5, hy], [-0.5, hy]]) {
    // camera-space point = pose · (lx, ly, 0, 1)
    const cx = pose[0] * lx + pose[4] * ly + pose[12]
    const cy = pose[1] * lx + pose[5] * ly + pose[13]
    const cz = pose[2] * lx + pose[6] * ly + pose[14]
    const cw = pose[3] * lx + pose[7] * ly + pose[15]
    const clipX = projection[0] * cx + projection[4] * cy + projection[8] * cz + projection[12] * cw
    const clipY = projection[1] * cx + projection[5] * cy + projection[9] * cz + projection[13] * cw
    const clipW = projection[3] * cx + projection[7] * cy + projection[11] * cz + projection[15] * cw
    if (!(clipW > 1e-9)) return null
    const nx = clipX / clipW
    const ny = clipY / clipW
    if (!Number.isFinite(nx) || !Number.isFinite(ny)) return null
    minX = Math.min(minX, nx)
    maxX = Math.max(maxX, nx)
    minY = Math.min(minY, ny)
    maxY = Math.max(maxY, ny)
  }
  return Math.max((maxX - minX) / 2, (maxY - minY) / 2)
}

/** luma at/above which a pixel counts as a specular highlight (screen glare, glossy pack) */
export const GLARE_LUMA = 245
/** analysis size for measureGlare; small on purpose, it runs a few times a second */
export const GLARE_LONG_EDGE = 96

/**
 * Fraction (0..1) of near-white pixels in the central 60% x 60% of a camera frame, where a held-up label (or phone
 * screen) sits. A measured value, not a guess: the caller samples a real frame (e.g. a small canvas drawImage).
 */
export function measureGlare(img: RgbaImage): number {
  if (img.width < 1 || img.height < 1 || img.data.length < img.width * img.height * 4) return 0
  const { data: g, width: w, height: h } = downsampleGray(rgbaToGray(img), img.width, img.height, GLARE_LONG_EDGE)
  const x0 = Math.floor(w * 0.2)
  const x1 = Math.max(x0 + 1, Math.ceil(w * 0.8))
  const y0 = Math.floor(h * 0.2)
  const y1 = Math.max(y0 + 1, Math.ceil(h * 0.8))
  let bright = 0
  let n = 0
  for (let y = y0; y < Math.min(y1, h); y++) {
    for (let x = x0; x < Math.min(x1, w); x++) {
      n++
      if (g[y * w + x] >= GLARE_LUMA) bright++
    }
  }
  return n ? bright / n : 0
}

/** What the on-screen "hold it up" guide should say. */
export type HoldUpGuide = 'show-label' | 'too-far' | 'glare' | 'locked'

export interface HoldUpGuideConfig {
  /** label smaller than this fraction of the frame -> 'too-far' ... */
  tooFarEnter: number
  /** ... and it must grow past this to count as close enough again (hysteresis) */
  tooFarExit: number
  /** central highlight fraction that triggers 'glare' while searching ... */
  glareEnter: number
  /** ... and that it must drop below to clear it */
  glareExit: number
  /** a change (other than to 'locked', or from searching to a tracking guide) must hold this long */
  dwellMs: number
  /**
   * A label lost within this long of a reading under the too-far threshold keeps saying 'too-far': it most likely
   * slipped out of tracking because it was too small, not because it left the picture.
   */
  lostHoldMs: number
}

/**
 * Tuned tunables. tooFar* come from a measurement: with the shipped label kit the tracker cannot lock below about
 * 0.23 of the frame, so the old 0.22/0.28 band almost never fired. 0.30/0.36 says 'bring it closer' while the label
 * is still locked but small (0.23 to 0.30), with a 0.06 hysteresis band. The rest is engineering judgement, NOT yet
 * calibrated on a real webcam with a phone label (verify on device).
 */
export const HOLD_UP_GUIDE_CONFIG: HoldUpGuideConfig = { tooFarEnter: 0.3, tooFarExit: 0.36, glareEnter: 0.06, glareExit: 0.03, dwellMs: 450, lostHoldMs: 1500 }

/** Default copy (UI may override). No em dashes. */
export const HOLD_UP_GUIDE_MESSAGES: Record<HoldUpGuide, string> = {
  'show-label': 'Hold the product label up to the camera. A label on your phone screen works too.',
  'too-far': 'Bring the label closer so it fills more of the picture.',
  glare: 'Too much glare. Tilt the label a little, or turn your phone screen brightness down.',
  locked: 'Got it. Keep the label steady.',
}

export interface HoldUpGuideState {
  guide: HoldUpGuide
  /** a different guide waiting out the dwell */
  pending: HoldUpGuide | null
  pendingSince: number
  /** the last finite size seen while tracking, and when (the guide's only memory of a label that has since been lost) */
  lastSize: number | null
  lastSizeAt: number
}

export interface HoldUpGuideInput {
  now: number
  phase: TrackPhase
  /** projectedTargetSize() while tracking; null when unknown */
  targetSize: number | null
  /** measureGlare() of a recent frame; null when not sampled */
  glare: number | null
}

export const initialHoldUpGuide = (): HoldUpGuideState => ({ guide: 'show-label', pending: null, pendingSince: 0, lastSize: null, lastSizeAt: 0 })

const finiteOrNull = (v: number | null): number | null => (v !== null && Number.isFinite(v) ? v : null)
const isTrackingGuide = (g: HoldUpGuide) => g === 'locked' || g === 'too-far'

function rawGuide(s: HoldUpGuideState, i: HoldUpGuideInput, cfg: HoldUpGuideConfig): HoldUpGuide {
  const current = s.guide
  if (i.phase === 'tracking') {
    const size = finiteOrNull(i.targetSize)
    // no reading: no evidence, so an established tracking guide stays. (The session reports "size lost" a frame before
    // the phase flips to 'lost'; reading that as 'locked' put "Got it" on screen for a label that had just slipped away.)
    if (size === null) return isTrackingGuide(current) ? current : 'locked'
    const tooFar = current === 'too-far' ? size < cfg.tooFarExit : size < cfg.tooFarEnter
    return tooFar ? 'too-far' : 'locked'
  }
  // lost right after a small reading: the tracker gave up on a label that was too small, so keep asking for it closer
  const limit = current === 'too-far' ? cfg.tooFarExit : cfg.tooFarEnter
  if (s.lastSize !== null && s.lastSize < limit && i.now - s.lastSizeAt <= cfg.lostHoldMs) return 'too-far'
  const glare = finiteOrNull(i.glare)
  if (glare === null) return 'show-label'
  const inGlare = current === 'glare' ? glare >= cfg.glareExit : glare >= cfg.glareEnter
  return inGlare ? 'glare' : 'show-label'
}

/**
 * Pure step of the guide state machine. Rules:
 * - 'locked' and 'too-far' come from the tracker actually tracking (a too-far label that is then lost keeps
 *   'too-far' for `lostHoldMs`); 'glare' only while not tracking.
 * - Switching to 'locked', or from a searching guide to a tracking guide, is immediate (real evidence).
 * - Every other change must persist `dwellMs` (no flicker; the tracker's own lost grace keeps 'locked' briefly).
 * Time is injected (`now`), so it is deterministic.
 */
export function stepHoldUpGuide(prev: HoldUpGuideState, i: HoldUpGuideInput, cfg: HoldUpGuideConfig = HOLD_UP_GUIDE_CONFIG): HoldUpGuideState {
  const size = i.phase === 'tracking' ? finiteOrNull(i.targetSize) : null
  const s = size === null ? prev : { ...prev, lastSize: size, lastSizeAt: i.now }
  const next = rawGuide(s, i, cfg)
  if (next === s.guide) return s.pending === null ? s : { ...s, pending: null, pendingSince: 0 }
  if (next === 'locked' || (isTrackingGuide(next) && !isTrackingGuide(s.guide))) return { ...s, guide: next, pending: null, pendingSince: 0 }
  // Leaving tracking: the dwell counts from the first non-tracking frame even if the searching guide flips between
  // 'show-label' and 'glare' meanwhile, so a lost label can never hold 'locked' on screen for longer than the dwell.
  const leavingTracking = s.pending !== null && isTrackingGuide(s.guide) && !isTrackingGuide(s.pending) && !isTrackingGuide(next)
  const since = s.pending === next || leavingTracking ? s.pendingSince : i.now
  if (i.now - since >= cfg.dwellMs) return { ...s, guide: next, pending: null, pendingSince: 0 }
  return { ...s, pending: next, pendingSince: since }
}
