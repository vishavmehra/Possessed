/**
 * Which Haunt experience can this device/session actually run, and why (docs/06 §8.2 Fallback, CLAUDE.md §13.3:
 * "Do not make an unsupported hardware feature a requirement for the entire application").
 *
 *   ar              camera + WebGL + a compiled tracking target: creature anchored to the packaging.
 *   camera-overlay  camera passthrough with the creature overlaid, NOT tracking. The UI must label it so.
 *   product-page    no camera (or no way to draw): talking-product page, Q&A and QR journey preserved.
 *
 * Hold It Up: on a 'desktop' device the same 'ar' mode runs on the user-facing webcam (reason 'desktop-webcam'); the
 * decision's camera field says which camera to open. The preview mirror is resolved once the stream is live
 * (resolvePreviewMirror in camera.ts) because only the live track reports its facing.
 *
 * decideArMode() is a pure decision table; detectCapabilities() is the only DOM-touching part.
 */
import { classifyDevice, preferredFacing, queryCameraPermission, readCameraEnv, readDeviceEnv, type CameraPermission, type DeviceClass } from './camera'
import type { ArMode, CameraFailureKind } from './types'

export interface ArCapabilities {
  secureContext: boolean
  hasCameraApi: boolean
  hasWebGL: boolean
  hasWorkers: boolean
  cameraPermission: CameraPermission
  /** product has a compiled .mind target */
  hasTrackingTarget: boolean
  /** a previous attempt failed with this camera error */
  cameraFailure?: CameraFailureKind
  /** the tracking engine failed to load/start earlier this session */
  engineFailed?: boolean
  /** the user explicitly chose a mode (e.g. "skip AR") */
  userChoice?: ArMode
  /** classifyDevice(); undefined = treat as handheld (the original phone-first behaviour) */
  device?: DeviceClass
}

export type ModeReason =
  | 'ok'
  | 'user-choice'
  | 'insecure-context'
  | 'no-camera-api'
  | 'no-camera-device'
  | 'camera-in-use'
  | 'permission-denied'
  | 'permission-dismissed'
  | 'no-webgl'
  | 'engine-failed'
  | 'no-workers'
  | 'no-tracking-target'
  | 'desktop-webcam'

export interface ArModeDecision {
  mode: ArMode
  reason: ModeReason
  /** plain-language, safe to show to a shopper */
  message: string
  /** retrying (after the user fixes something) could improve the outcome */
  canRetry: boolean
  /** other modes that are feasible right now, best first */
  alternatives: ArMode[]
  /** which camera to request, and whether this is the desktop-webcam (Hold It Up) flavour */
  camera: { facing: 'environment' | 'user'; desktopWebcam: boolean }
}

const REASON_MESSAGES: Record<ModeReason, string> = {
  ok: 'Camera ready. Point it at the product label and the creature will appear on it.',
  'user-choice': 'Showing the mode you picked.',
  'insecure-context': 'The camera needs a secure (https) page, so this is the talking-product page instead.',
  'no-camera-api': "This browser can't open the camera, so this is the talking-product page instead.",
  'no-camera-device': 'No camera was found on this device, so this is the talking-product page instead.',
  'camera-in-use': 'The camera is busy in another app or tab. Close it and retry, or keep chatting here.',
  'permission-denied': 'Camera access is blocked. Allow it in your browser settings to see the creature on the packaging, or keep chatting here.',
  'permission-dismissed': 'The camera prompt was closed. Retry and tap "Allow", or keep chatting here.',
  'no-webgl': "This device can't draw the 3D creature, so this is the talking-product page instead.",
  'engine-failed': "The tracking engine couldn't start. The creature is shown over the camera, but it is NOT tracking the packaging.",
  'no-workers': 'This browser lacks background workers, so tracking is off. The creature is shown over the camera, NOT tracking the packaging.',
  'no-tracking-target': 'No tracking target has been prepared for this product yet. The creature is shown over the camera, NOT tracking the packaging.',
  'desktop-webcam': 'Webcam ready. Hold the product label up to the camera (a label on your phone screen works too) and the creature will appear on it.',
}

const feasibleModes = (c: ArCapabilities): ArMode[] => {
  const cameraOk = c.secureContext && c.hasCameraApi && c.cameraPermission !== 'denied' && c.cameraFailure === undefined
  const out: ArMode[] = []
  if (cameraOk && c.hasWebGL && c.hasWorkers && c.hasTrackingTarget && !c.engineFailed) out.push('ar')
  if (cameraOk && c.hasWebGL) out.push('camera-overlay')
  out.push('product-page')
  return out
}

function decision(c: ArCapabilities, mode: ArMode, reason: ModeReason, canRetry: boolean): ArModeDecision {
  return {
    mode,
    reason,
    message: REASON_MESSAGES[reason],
    canRetry,
    alternatives: feasibleModes(c).filter((m) => m !== mode),
    camera: { facing: preferredFacing(c.device ?? 'handheld'), desktopWebcam: c.device === 'desktop' && mode !== 'product-page' },
  }
}

/**
 * Decision table (first matching row wins):
 *   1 userChoice feasible                              -> that mode ('user-choice')
 *   2 not a secure context                             -> product-page ('insecure-context')
 *   3 no getUserMedia                                  -> product-page ('no-camera-api')
 *   4 permission denied / earlier denied               -> product-page ('permission-denied', retry)
 *   5 earlier prompt dismissed                         -> product-page ('permission-dismissed', retry)
 *   6 earlier not-found / unsupported                  -> product-page ('no-camera-device')
 *   7 earlier in-use / aborted / overconstrained       -> product-page ('camera-in-use', retry)
 *   8 no WebGL                                         -> product-page ('no-webgl')
 *   9 tracking engine failed earlier                   -> camera-overlay ('engine-failed')
 *  10 no web workers                                   -> camera-overlay ('no-workers')
 *  11 no compiled tracking target                      -> camera-overlay ('no-tracking-target')
 *  12 otherwise, desktop device                       -> ar ('desktop-webcam')
 *  13 otherwise                                        -> ar ('ok')
 * Permission 'prompt'/'unknown' is fine: the browser asks when AR starts.
 */
export function decideArMode(c: ArCapabilities): ArModeDecision {
  if (c.userChoice && feasibleModes(c).includes(c.userChoice)) return decision(c, c.userChoice, 'user-choice', false)

  if (!c.secureContext) return decision(c, 'product-page', 'insecure-context', false)
  if (!c.hasCameraApi) return decision(c, 'product-page', 'no-camera-api', false)
  if (c.cameraPermission === 'denied' || c.cameraFailure === 'denied') return decision(c, 'product-page', 'permission-denied', true)
  if (c.cameraFailure === 'dismissed') return decision(c, 'product-page', 'permission-dismissed', true)
  if (c.cameraFailure === 'not-found' || c.cameraFailure === 'unsupported' || c.cameraFailure === 'insecure-context') {
    return decision(c, 'product-page', 'no-camera-device', false)
  }
  if (c.cameraFailure === 'in-use' || c.cameraFailure === 'aborted' || c.cameraFailure === 'overconstrained' || c.cameraFailure === 'unknown') {
    return decision(c, 'product-page', 'camera-in-use', true)
  }
  if (!c.hasWebGL) return decision(c, 'product-page', 'no-webgl', false)
  if (c.engineFailed) return decision(c, 'camera-overlay', 'engine-failed', true)
  if (!c.hasWorkers) return decision(c, 'camera-overlay', 'no-workers', false)
  if (!c.hasTrackingTarget) return decision(c, 'camera-overlay', 'no-tracking-target', false)
  if (c.device === 'desktop') return decision(c, 'ar', 'desktop-webcam', false)
  return decision(c, 'ar', 'ok', false)
}

/** True when a WebGL context can be created. Uses a throwaway canvas; never throws. */
export function detectWebGL(): boolean {
  try {
    if (typeof document === 'undefined') return false
    const canvas = document.createElement('canvas')
    const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl')
    const ok = !!gl
    ;(gl as WebGLRenderingContext | null)?.getExtension('WEBGL_lose_context')?.loseContext()
    return ok
  } catch {
    return false
  }
}

export interface DetectOptions {
  hasTrackingTarget: boolean
  cameraFailure?: CameraFailureKind
  engineFailed?: boolean
  userChoice?: ArMode
  /** override the probed device class (tests, a "use my webcam" toggle) */
  device?: DeviceClass
}

/** Probes the current browser. Does NOT open the camera (no prompt is triggered). */
export async function detectCapabilities(opts: DetectOptions): Promise<ArCapabilities> {
  const env = readCameraEnv()
  return {
    secureContext: env.isSecureContext,
    hasCameraApi: env.hasGetUserMedia,
    hasWebGL: detectWebGL(),
    hasWorkers: typeof Worker !== 'undefined',
    cameraPermission: await queryCameraPermission(),
    hasTrackingTarget: opts.hasTrackingTarget,
    cameraFailure: opts.cameraFailure,
    engineFailed: opts.engineFailed,
    userChoice: opts.userChoice,
    device: opts.device ?? classifyDevice(readDeviceEnv()),
  }
}
