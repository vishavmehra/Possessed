/** Shared AR types (docs/06 §8.2, docs/04 §11.5, docs/16 §7.4). DOM-free so it can be imported anywhere. */
import type { Object3D } from 'three'

/* ───────────── camera ───────────── */

export type CameraFailureKind =
  | 'insecure-context' // getUserMedia needs https (or localhost)
  | 'unsupported' // no mediaDevices.getUserMedia
  | 'denied' // user (or policy) refused
  | 'dismissed' // prompt closed without an answer
  | 'not-found' // no camera
  | 'in-use' // another app/tab holds the camera
  | 'overconstrained' // requested constraints cannot be met
  | 'aborted'
  | 'unknown'

export interface CameraFailure {
  kind: CameraFailureKind
  /** plain-language, user-facing */
  message: string
  /** the original DOMException name/message, for logs only */
  detail?: string
  /** worth showing a "try again" button */
  canRetry: boolean
}

/* ───────────── tracking ───────────── */

/** idle -> searching -> tracking -> lost (grace fade) -> searching ... */
export type TrackPhase = 'idle' | 'searching' | 'tracking' | 'lost'

export type ArHint = 'point-at-packaging' | 'not-recognised' | 'lost-reacquire'

export type ArMode = 'ar' | 'camera-overlay' | 'product-page'

/**
 * Where the creature sits relative to the tracked image. Units are TARGET WIDTHS (1 = the width of the
 * tracked photo), +x right, +y up (as seen on the image), +z out of the packaging toward the viewer.
 */
export interface ArPlacement {
  /** creature width as a fraction of the target width */
  scale: number
  offsetX: number
  offsetY: number
  /** distance off the packaging surface */
  lift: number
  /** pop-up tilt around the creature's bottom edge, degrees (0 = lies flat on the packaging) */
  tiltDeg: number
}

export const DEFAULT_PLACEMENT: ArPlacement = { scale: 0.9, offsetX: 0, offsetY: 0, lift: 0.03, tiltDeg: 0 }

/* ───────────── session ───────────── */

export type ArSessionState =
  | 'idle'
  | 'requesting-camera'
  | 'loading-engine'
  | 'warming-up'
  | 'searching' // camera live, looking for the packaging
  | 'tracking' // creature anchored to the packaging
  | 'lost' // target vanished; creature is fading, last pose held
  | 'passthrough' // camera + overlay, NOT tracking (clearly labelled by the UI)
  | 'stopped'
  | 'error'

export type ArErrorKind =
  | CameraFailureKind
  | 'camera-disconnected'
  | 'no-webgl'
  | 'engine-load-failed'
  | 'engine-init-failed'
  | 'target-invalid'

export interface ArError {
  kind: ArErrorKind
  message: string
  canRetry: boolean
  cause?: unknown
}

export type ArEvent =
  | { type: 'state'; state: ArSessionState; prev: ArSessionState }
  | { type: 'found' }
  | { type: 'lost' }
  | { type: 'hint'; hint: ArHint | null }
  | { type: 'error'; error: ArError }
  | { type: 'stats'; trackFps: number }
  /** whether the camera PREVIEW is shown mirrored (selfie view); emitted once the camera is live and on every change */
  | { type: 'mirror'; mirrored: boolean }

export interface ArFrameContext {
  tMs: number
  dtMs: number
  phase: TrackPhase | 'passthrough'
  /** 0..1 visual presence (portal emerge / lost fade). Creature nodes should multiply alpha by this. */
  presence: number
  /** width / height of the tracked image */
  targetAspect: number
  reducedMotion: boolean
}

/** Builds the creature that lives inside the anchor. Called once per session after the camera is live. */
export type ArCreatureFactory = () => Promise<ArCreatureNode> | ArCreatureNode

/**
 * Anything that can live inside the AR anchor. The default is a textured cutout plane
 * (src/engine/ar/creaturePlane.ts); the Haunt screen can wrap the CREATURE agent's CreatureView.
 * `root` is laid out in a unit box: 1 unit = creature width, origin = creature bottom-centre, +y up.
 */
export interface ArCreatureNode {
  readonly root: Object3D
  /** width / height of the creature, so placement can keep the aspect ratio */
  readonly aspect: number
  update(frame: ArFrameContext): void
  dispose(): void
}
