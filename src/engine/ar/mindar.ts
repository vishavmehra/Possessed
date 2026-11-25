/**
 * Lazy loader + minimal typings for the vendored MindAR image-tracking runtime (public/mindar/v1.2.5/).
 *
 * We use ONLY MindAR's `Compiler` (image -> .mind data) and `Controller` (video -> marker pose).
 * Rendering is our own three.js scene (src/engine/ar/session.ts). The runtime bundles TensorFlow.js
 * (~2 MB) so it is imported on demand, never from the main bundle. See public/mindar/v1.2.5/PROVENANCE.txt.
 */

export const MINDAR_VERSION = '1.2.5'
export const MINDAR_ENTRY_PATH = `mindar/v${MINDAR_VERSION}/mindar-image.prod.js`

/** Anything MindAR can read pixels from: it uses `.width`, `.height` and 2D `drawImage`. */
export type MindArImageInput = HTMLImageElement | HTMLCanvasElement

/** 3x4 (rows) model-view transform in marker pixel space. */
export type MindArTransform = number[][]

export type MindArUpdate =
  | { type: 'updateMatrix'; targetIndex: number; worldMatrix: number[] | null }
  | { type: 'processDone' }

export interface MindArControllerOptions {
  inputWidth: number
  inputHeight: number
  onUpdate?: (u: MindArUpdate) => void
  debugMode?: boolean
  maxTrack?: number
  /** frames of consecutive tracking before the target is reported as found (library default 5) */
  warmupTolerance?: number | null
  /** frames of consecutive misses before the target is reported as lost (library default 5) */
  missTolerance?: number | null
  filterMinCF?: number | null
  filterBeta?: number | null
}

export interface MindArController {
  readonly inputWidth: number
  readonly inputHeight: number
  /** column-major OpenGL projection (16 numbers) for the camera that produced the input video */
  getProjectionMatrix(): number[]
  addImageTargetsFromBuffer(buffer: ArrayBuffer): { dimensions: [number, number][] }
  /** warms up GPU kernels (slow, synchronous) */
  dummyRun(input: HTMLVideoElement): void
  processVideo(input: HTMLVideoElement): void
  stopProcessVideo(): void
  dispose(): void
}

export interface MindArKeyframe {
  maximaPoints: unknown[]
  minimaPoints: unknown[]
  width: number
  height: number
  scale: number
}

export interface MindArCompiledEntry {
  targetImage: { width: number; height: number }
  matchingData: MindArKeyframe[]
}

export interface MindArCompiler {
  compileImageTargets(images: MindArImageInput[], progress: (percent: number) => void): Promise<MindArCompiledEntry[]>
  /** msgpack bytes of the .mind file. May be a view into a larger buffer: always copy via Blob. */
  exportData(): Uint8Array
}

export interface MindArModule {
  Compiler: new () => MindArCompiler
  Controller: new (options: MindArControllerOptions) => MindArController
}

export class ArEngineLoadError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options)
    this.name = 'ArEngineLoadError'
  }
}

let cached: Promise<MindArModule> | null = null

function entryUrl(): string {
  const base = typeof import.meta !== 'undefined' ? (import.meta.env?.BASE_URL ?? '/') : '/'
  const path = `${base}${MINDAR_ENTRY_PATH}`
  const origin = typeof location !== 'undefined' ? location.href : 'http://localhost/'
  return new URL(path, origin).href
}

/** Loads the vendored runtime once. Rejects with ArEngineLoadError (and allows a retry) on failure. */
export function loadMindAr(): Promise<MindArModule> {
  if (cached) return cached
  const p = import(/* @vite-ignore */ entryUrl()).then(
    (m: Partial<MindArModule>) => {
      if (typeof m.Compiler !== 'function' || typeof m.Controller !== 'function') {
        throw new ArEngineLoadError('MindAR runtime loaded but Compiler/Controller exports are missing')
      }
      return m as MindArModule
    },
    (cause: unknown) => {
      throw new ArEngineLoadError('Could not load the AR tracking engine (network or unsupported browser).', { cause })
    },
  )
  cached = p
  // allow a retry after a failure (e.g. flaky mobile network)
  p.catch(() => {
    if (cached === p) cached = null
  })
  return p
}
