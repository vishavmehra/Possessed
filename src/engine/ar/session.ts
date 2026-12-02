/**
 * AR session: camera <video> + three.js canvas in one container, with the creature ANCHORED to the tracked
 * packaging (docs/06 §8.2, docs/04 §11.5).
 *
 * How the anchor works: MindAR's Controller (vendored, src/engine/ar/mindar.ts) reads the video and returns
 * the marker's pose for a 45 degree pinhole camera. Our own PerspectiveCamera reproduces that projection
 * (viewport.ts) so the anchor Group, driven by that pose, sits exactly on the printed label. The creature is a
 * child of the anchor, so it moves/rotates/scales with the packaging: it is never placed in screen space.
 * The only screen-space mode is `mode: 'passthrough'`, which is explicitly NOT tracking and reports state
 * 'passthrough' so the UI can label it.
 *
 * Lifecycle: create -> start() -> events -> stop(). stop() is idempotent, safe to call while start() is still
 * waiting on the permission prompt, and releases the camera, tracker worker, GPU resources and listeners.
 * Sessions are single-use; make a new one to retry.
 */
import {
  AdditiveBlending,
  DoubleSide,
  Group,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  RingGeometry,
  Scene,
  WebGLRenderer,
} from 'three'
import type { ImageRef } from '@shared/schemas'
import {
  CameraError,
  PREVIEW_MIRROR_TRANSFORM,
  classifyCameraError,
  classifyDevice,
  mirrorPoseElements,
  openCamera,
  projectedTargetSize,
  readDeviceEnv,
  readReportedFacing,
  resolvePreviewMirror,
  sizeVideoForTracker,
  stopStream,
} from './camera'
import { ArEngineLoadError, loadMindAr, type MindArController } from './mindar'
import { copyPose, createPose, poseFromMatrix, poseToMatrix, smoothPoseToward, DEFAULT_SMOOTHING, type SmoothOptions } from './pose'
import { computePassthroughLayout, computePlacement, fitScale, resolvePlacement, type FitOptions } from './placement'
import { TargetCompileError, loadTargetBuffer } from './target'
import {
  DEFAULT_TRACK_CONFIG,
  initialTrackState,
  presenceAlpha,
  stepTrack,
  type TrackConfig,
  type TrackState,
} from './tracking'
import {
  CONTROLLER_FOVY_DEG,
  computeArViewport,
  controllerProjectionMatrix,
  targetPostMatrixElements,
} from './viewport'
import type {
  ArCreatureFactory,
  ArCreatureNode,
  ArError,
  ArEvent,
  ArHint,
  ArPlacement,
  ArSessionState,
} from './types'
import { cutoutPlaneFactory } from './creaturePlane'

export interface ArSessionOptions {
  /** Must have a non-zero size. Its children are managed by the session; position is set to relative if static. */
  container: HTMLElement
  /** 'track' anchors to the packaging (needs `target`); 'passthrough' = camera + overlay, NOT tracking */
  mode?: 'track' | 'passthrough'
  /** compiled .mind: ImageRef (blob/url), Blob or ArrayBuffer */
  target?: ImageRef | Blob | ArrayBuffer
  /** builds the creature; defaults to a cutout plane when `cutout` is given */
  creature?: ArCreatureFactory
  cutout?: ImageRef
  placement?: Partial<ArPlacement>
  /**
   * Size the creature to fit the label instead of using placement.scale (a tall narrow bottle on a 3:4 label no
   * longer towers over it). true = defaults (width <= 0.9 target widths, height <= 1.15 label heights).
   */
  fit?: boolean | FitOptions
  facing?: 'environment' | 'user'
  /**
   * Show the camera PREVIEW mirrored (selfie view). undefined = decide from the camera (resolvePreviewMirror: a
   * desktop webcam or a user-facing camera is mirrored, a rear camera is not). Only the <video> and the creature's
   * pose are mirrored; MindAR keeps reading the raw frames, and the creature itself is never drawn mirrored.
   */
  mirror?: boolean
  /** capture size hint (default 1280x720); tracking cost grows with pixels */
  videoSize?: { width: number; height: number }
  maxPixelRatio?: number
  reducedMotion?: boolean
  trackConfig?: Partial<TrackConfig>
  smoothing?: Partial<SmoothOptions>
  /** violet ring that opens on the packaging when the creature emerges (default true) */
  portal?: boolean
  /** frames the tracker must see/miss before found/lost (library defaults 5/5) */
  warmupFrames?: number
  missFrames?: number
  /**
   * Hold It Up: how much of the frame the tracked label fills (projectedTargetSize, 0..1), at most 4 times a second
   * while tracking; null once the label is lost.
   */
  onTargetSize?: (size: number | null) => void
}

export interface ArSession {
  readonly state: ArSessionState
  readonly hint: ArHint | null
  readonly mode: 'track' | 'passthrough'
  /** resolves when the camera is live and the engine is warm; rejects with ArSessionError after emitting an error event */
  start(): Promise<void>
  /** idempotent full cleanup */
  stop(): void
  setPlacement(p: Partial<ArPlacement>): void
  /** override the preview mirroring while running (true/false), or hand it back to the camera's own answer (undefined) */
  setMirror(preference: boolean | undefined): void
  /** whether the preview is mirrored right now */
  readonly mirrored: boolean
  on(listener: (e: ArEvent) => void): () => void
  getStats(): { trackFps: number }
  /** three.js objects, for advanced integrators and debugging */
  readonly three: { scene: Scene; camera: PerspectiveCamera; anchor: Group; renderer: WebGLRenderer | null }
}

export class ArSessionError extends Error {
  readonly arError: ArError
  constructor(arError: ArError) {
    super(arError.message)
    this.name = 'ArSessionError'
    this.arError = arError
  }
}

class Aborted extends Error {}

const nowMs = () => (typeof performance !== 'undefined' ? performance.now() : Date.now())
const nextPaint = () => new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r, 0)))

function toArError(e: unknown): ArError {
  if (e instanceof ArSessionError) return e.arError
  if (e instanceof CameraError) return { kind: e.failure.kind, message: e.failure.message, canRetry: e.failure.canRetry, cause: e }
  if (e instanceof ArEngineLoadError) return { kind: 'engine-load-failed', message: e.message, canRetry: true, cause: e }
  if (e instanceof TargetCompileError) return { kind: 'target-invalid', message: e.message, canRetry: false, cause: e }
  if (e instanceof Error && e.name === 'TargetInvalid') return { kind: 'target-invalid', message: e.message, canRetry: false, cause: e }
  const name = typeof e === 'object' && e && 'name' in e ? String((e as { name: unknown }).name) : ''
  if (name.endsWith('Error') && /NotAllowed|NotFound|NotReadable|Overconstrained|Security|Abort/.test(name)) {
    const f = classifyCameraError(e)
    return { kind: f.kind, message: f.message, canRetry: f.canRetry, cause: e }
  }
  return {
    kind: 'engine-init-failed',
    message: "The tracker couldn't start on this device. You can still chat with the creature without AR.",
    canRetry: true,
    cause: e,
  }
}

function targetInvalid(message: string, cause?: unknown): Error {
  const e = new Error(message, { cause })
  e.name = 'TargetInvalid'
  return e
}

export function createArSession(options: ArSessionOptions): ArSession {
  const mode = options.mode ?? 'track'
  const { container } = options
  const reducedMotion = options.reducedMotion ?? false
  const trackCfg: TrackConfig = { ...DEFAULT_TRACK_CONFIG, ...options.trackConfig }
  const smoothing: SmoothOptions = { ...DEFAULT_SMOOTHING, ...options.smoothing }
  let placement = resolvePlacement(options.placement)

  // three scene (created up-front so `three` is stable; the renderer is created in start())
  const scene = new Scene()
  const camera = new PerspectiveCamera(CONTROLLER_FOVY_DEG, 1, 10, 100000)
  const anchor = new Group()
  anchor.matrixAutoUpdate = false
  anchor.visible = false
  scene.add(anchor)
  const holder = new Group() // placement transform lives here, inside the anchor
  anchor.add(holder)
  const three: ArSession['three'] = { scene, camera, anchor, renderer: null }

  const listeners = new Set<(e: ArEvent) => void>()
  const emit = (e: ArEvent) => {
    for (const l of [...listeners]) {
      try {
        l(e)
      } catch (err) {
        console.error('[ar] listener threw', err)
      }
    }
  }

  let state: ArSessionState = 'idle'
  const setState = (next: ArSessionState) => {
    if (next === state) return
    const prev = state
    state = next
    emit({ type: 'state', state: next, prev })
  }

  // resources (all released in teardown)
  let disposed = false
  let started = false
  let renderer: WebGLRenderer | null = null
  let stream: MediaStream | null = null
  let video: HTMLVideoElement | null = null
  let controller: MindArController | null = null
  let creature: ArCreatureNode | null = null
  let portal: { mesh: Mesh; geometry: RingGeometry; material: MeshBasicMaterial } | null = null
  let resizeObserver: ResizeObserver | null = null
  let raf = 0
  const restoreContainer: Array<() => void> = []
  const cleanups: Array<() => void> = []

  // tracking state
  let machine: TrackState = initialTrackState()
  const targetPose = createPose()
  const currentPose = createPose()
  let havePose = false
  let lastMatrixAt = 0
  let lastSizeAt = -Infinity
  let sizeKnown = false
  let targetSize = { w: 1, h: 1 }
  let projection: number[] = controllerProjectionMatrix(1280, 720)
  let frames = 0
  let statsAt = 0
  let trackFps = 0
  const tmpMatrix = new Matrix4()
  const postMatrix = new Matrix4()
  let lastFrameAt = 0
  let buffer: ArrayBuffer | null = null
  let mindModule: Awaited<ReturnType<typeof loadMindAr>> | null = null

  // Preview mirroring (selfie view). Decided once the camera is live (only the live track reports its facing) and
  // changeable at runtime. Mirrored: the <video> is flipped by CSS and the anchor pose is mirrored in frame().
  // The tracker is never told: it reads the raw frames, so the tracked pose stays a true camera-space pose.
  let mirrorPref = options.mirror
  let mirrored = false
  function applyMirror() {
    const next = resolvePreviewMirror({
      reportedFacing: readReportedFacing(stream),
      requestedFacing: options.facing ?? 'environment',
      device: classifyDevice(readDeviceEnv()),
      preference: mirrorPref,
    }).mirrored
    if (video) video.style.transform = next ? PREVIEW_MIRROR_TRANSFORM : ''
    if (next === mirrored) return
    mirrored = next
    emit({ type: 'mirror', mirrored })
  }

  const fail = (arError: ArError): never => {
    throw new ArSessionError(arError)
  }
  const guard = () => {
    if (disposed) throw new Aborted()
  }

  function dispatchTrack(input: Parameters<typeof stepTrack>[1]) {
    const before = machine
    machine = stepTrack(machine, input, trackCfg)
    if (before.phase !== machine.phase) {
      if (machine.phase === 'tracking') {
        emit({ type: 'found' })
        setState('tracking')
      } else if (machine.phase === 'lost') {
        emit({ type: 'lost' })
        setState('lost')
      } else if (machine.phase === 'searching') {
        setState('searching')
      }
    }
    if (before.hint !== machine.hint) emit({ type: 'hint', hint: machine.hint })
  }

  /* ───── layout ───── */

  function applyPlacement() {
    if (!creature) return
    if (mode === 'track') {
      const scaled = options.fit
        ? { ...placement, scale: fitScale(creature.aspect, targetSize.w / targetSize.h, typeof options.fit === 'object' ? options.fit : undefined) }
        : placement
      const t = computePlacement(scaled, creature.aspect)
      holder.position.set(...t.position)
      holder.rotation.set(t.rotationX, 0, 0)
      holder.scale.setScalar(t.scale)
    } else {
      const l = computePassthroughLayout(camera.fov, creature.aspect, camera.aspect)
      holder.position.set(...l.position)
      holder.rotation.set(0, 0, 0)
      holder.scale.setScalar(l.scale)
    }
  }

  function applyViewport() {
    if (!renderer || !video || disposed) return
    const cw = container.clientWidth
    const ch = container.clientHeight
    if (cw < 2 || ch < 2 || !video.videoWidth) return
    const v = computeArViewport({ videoWidth: video.videoWidth, videoHeight: video.videoHeight, containerWidth: cw, containerHeight: ch, projection })
    camera.fov = v.fov
    camera.near = v.near
    camera.far = v.far
    camera.aspect = v.aspect
    camera.updateProjectionMatrix()
    video.style.width = `${v.video.width}px`
    video.style.height = `${v.video.height}px`
    video.style.left = `${v.video.left}px`
    video.style.top = `${v.video.top}px`
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, options.maxPixelRatio ?? 2))
    renderer.setSize(cw, ch, false)
    applyPlacement() // passthrough layout depends on fov/aspect
  }

  /* ───── tracker ───── */

  function setupController() {
    if (!video || !buffer) return
    const mod = mindModule
    if (!mod) return
    controller?.dispose()
    controller = null
    const c = new mod.Controller({
      inputWidth: video.videoWidth,
      inputHeight: video.videoHeight,
      maxTrack: 1,
      warmupTolerance: options.warmupFrames ?? null,
      missTolerance: options.missFrames ?? null,
      onUpdate: (u) => {
        if (disposed) return
        if (u.type === 'processDone') {
          frames++
          return
        }
        if (u.worldMatrix === null) {
          if (sizeKnown) options.onTargetSize?.(null)
          sizeKnown = false
          dispatchTrack({ type: 'lost', now: nowMs() })
          return
        }
        tmpMatrix.fromArray(u.worldMatrix).multiply(postMatrix)
        poseFromMatrix(tmpMatrix, targetPose)
        lastMatrixAt = nowMs()
        if (options.onTargetSize && lastMatrixAt - lastSizeAt >= 250) {
          lastSizeAt = lastMatrixAt
          sizeKnown = true
          options.onTargetSize(projectedTargetSize(tmpMatrix.elements, projection, targetSize.w / targetSize.h))
        }
        // First lock, or re-found after the creature fully dissolved: snap, do not glide from the old spot.
        if (!havePose || machine.phase === 'searching') {
          copyPose(targetPose, currentPose)
          havePose = true
        }
        dispatchTrack({ type: 'found', now: lastMatrixAt })
      },
    })
    let dimensions: [number, number][]
    try {
      dimensions = c.addImageTargetsFromBuffer(buffer).dimensions
    } catch (cause) {
      c.dispose()
      throw targetInvalid('This tracking target is damaged. Recompile it from the product photo.', cause)
    }
    if (!dimensions.length) {
      c.dispose()
      throw targetInvalid('This tracking target is outdated. Recompile it from the product photo.')
    }
    targetSize = { w: dimensions[0][0], h: dimensions[0][1] }
    postMatrix.fromArray(targetPostMatrixElements(targetSize.w, targetSize.h))
    projection = c.getProjectionMatrix()
    controller = c
  }
  function startProcessing() {
    if (!controller || !video) return
    // a fresh controller has no memory of the target: make sure our state agrees
    if (machine.phase === 'tracking') dispatchTrack({ type: 'lost', now: nowMs() })
    controller.processVideo(video)
  }

  /* ───── render loop ───── */

  function frame(t: number) {
    raf = requestAnimationFrame(frame)
    if (disposed || !renderer) return
    const dtMs = lastFrameAt ? Math.min(100, t - lastFrameAt) : 16
    lastFrameAt = t

    let presence = 1
    let phase: 'idle' | 'searching' | 'tracking' | 'lost' | 'passthrough' = 'passthrough'
    if (mode === 'track') {
      if (machine.phase === 'tracking' && lastMatrixAt && t - lastMatrixAt > 2000) dispatchTrack({ type: 'lost', now: t }) // tracker stalled
      dispatchTrack({ type: 'tick', now: t })
      presence = machine.presence
      phase = machine.phase
      if (havePose) {
        smoothPoseToward(currentPose, targetPose, dtMs, smoothing)
        poseToMatrix(currentPose, anchor.matrix)
        if (mirrored) anchor.matrix.fromArray(mirrorPoseElements(anchor.matrix.elements))
        anchor.matrixWorldNeedsUpdate = true
      }
      anchor.visible = havePose && presence > 0.001
    } else {
      anchor.visible = true
    }

    creature?.update({ tMs: t, dtMs, phase, presence, targetAspect: targetSize.w / targetSize.h, reducedMotion })
    if (portal) {
      // emerging only: ring opens and fades while presence climbs 0 -> 1 in tracking
      const emerging = mode === 'track' && machine.phase === 'tracking' && presence < 1
      const p = Math.min(1, Math.max(0, presence))
      portal.mesh.visible = emerging
      if (emerging) {
        const s = 0.25 + 1.05 * presenceAlpha(p)
        portal.mesh.scale.set(s, s, 1)
        portal.material.opacity = Math.sin(Math.PI * p) * 0.9
      }
    }

    if (t - statsAt >= 1000) {
      trackFps = statsAt ? Math.round((frames * 1000) / (t - statsAt)) : 0
      frames = 0
      statsAt = t
      if (mode === 'track') emit({ type: 'stats', trackFps })
    }
    renderer.render(scene, camera)
  }

  /* ───── teardown ───── */

  function teardown() {
    cancelAnimationFrame(raf)
    raf = 0
    try {
      controller?.stopProcessVideo()
      controller?.dispose()
    } catch {
      /* worker already gone */
    }
    controller = null
    resizeObserver?.disconnect()
    resizeObserver = null
    for (const c of cleanups.splice(0)) c()
    stopStream(stream)
    stream = null
    if (video) {
      video.pause()
      video.srcObject = null
      video.remove()
      video = null
    }
    if (creature) {
      holder.remove(creature.root)
      creature.dispose()
      creature = null
    }
    if (portal) {
      anchor.remove(portal.mesh)
      portal.geometry.dispose()
      portal.material.dispose()
      portal = null
    }
    if (renderer) {
      const canvas = renderer.domElement
      renderer.dispose()
      renderer.forceContextLoss()
      canvas.remove()
      renderer = null
      three.renderer = null
    }
    for (const r of restoreContainer.splice(0)) r()
  }

  function onFatal(arError: ArError) {
    if (disposed || state === 'error') return
    emit({ type: 'error', error: arError })
    setState('error')
    teardown()
  }

  /* ───── public API ───── */

  async function start() {
    if (started) throw new Error('AR session already started; create a new session to retry.')
    started = true
    try {
      setState('requesting-camera')

      // 1. renderer (fails fast when WebGL is unavailable)
      try {
        renderer = new WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'high-performance' })
      } catch (cause) {
        fail({ kind: 'no-webgl', message: "This device can't draw the 3D creature (WebGL is unavailable).", canRetry: false, cause })
      }
      const r = renderer!
      three.renderer = r
      r.setClearColor(0x000000, 0)
      const canvas = r.domElement
      canvas.dataset.arLayer = 'canvas'
      Object.assign(canvas.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', display: 'block', touchAction: 'none' })
      const prevPosition = container.style.position
      const prevOverflow = container.style.overflow
      if (getComputedStyle(container).position === 'static') container.style.position = 'relative'
      container.style.overflow = 'hidden'
      restoreContainer.push(() => {
        container.style.position = prevPosition
        container.style.overflow = prevOverflow
      })
      const onContextLost = (ev: Event) => {
        ev.preventDefault()
        onFatal({ kind: 'no-webgl', message: 'The graphics context was lost. Try again.', canRetry: true })
      }
      canvas.addEventListener('webglcontextlost', onContextLost)
      cleanups.push(() => canvas.removeEventListener('webglcontextlost', onContextLost))

      // 2. camera
      const s = await openCamera({ facing: options.facing, ideal: options.videoSize })
      stream = s
      guard()
      const v = document.createElement('video')
      video = v
      v.dataset.arLayer = 'video'
      v.muted = true
      v.playsInline = true
      v.autoplay = true
      v.setAttribute('playsinline', '')
      Object.assign(v.style, { position: 'absolute', display: 'block', maxWidth: 'none', pointerEvents: 'none' })
      container.appendChild(v)
      container.appendChild(canvas) // canvas above the video
      applyMirror()
      v.srcObject = s
      await new Promise<void>((resolve, reject) => {
        if (v.readyState >= 1 && v.videoWidth) return resolve()
        v.addEventListener('loadedmetadata', () => resolve(), { once: true })
        v.addEventListener('error', () => reject(new Error('video error')), { once: true })
      })
      guard()
      await v.play().catch((cause) => fail({ kind: 'unknown', message: 'The camera video could not start. Try again.', canRetry: true, cause }))
      guard()
      if (!v.videoWidth) fail({ kind: 'unknown', message: 'The camera produced no picture.', canRetry: true })
      sizeVideoForTracker(v) // REQUIRED: without it MindAR reads blank frames and never locks (see camera.ts)

      const track = s.getVideoTracks()[0]
      const onEnded = () =>
        onFatal({ kind: 'camera-disconnected', message: 'The camera was disconnected. Reconnect it and try again.', canRetry: true })
      track?.addEventListener('ended', onEnded)
      cleanups.push(() => track?.removeEventListener('ended', onEnded))

      // 3. tracker (track mode only)
      if (mode === 'track') {
        if (!options.target) fail({ kind: 'target-invalid', message: 'No tracking target was provided.', canRetry: false })
        setState('loading-engine')
        mindModule = await loadMindAr()
        guard()
        buffer = await loadTargetBuffer(options.target!)
        guard()
        setState('warming-up')
        await nextPaint() // let the "warming up" state paint: kernel compilation blocks the main thread
        guard()
        setupController()
        try {
          controller!.dummyRun(v)
        } catch (cause) {
          fail({ kind: 'engine-init-failed', message: "This device's graphics can't run the tracker.", canRetry: false, cause })
        }
        guard()
      } else {
        projection = controllerProjectionMatrix(v.videoWidth, v.videoHeight)
      }

      // 4. creature
      const factory: ArCreatureFactory | undefined = options.creature ?? (options.cutout ? cutoutPlaneFactory(options.cutout) : undefined)
      if (!factory) fail({ kind: 'engine-init-failed', message: 'No creature to show.', canRetry: false })
      creature = await factory!()
      guard()
      holder.add(creature.root)
      if (mode === 'track' && options.portal !== false) {
        const geometry = new RingGeometry(0.4, 0.45, 64)
        const material = new MeshBasicMaterial({ color: 0x8b5cf6, transparent: true, opacity: 0, blending: AdditiveBlending, side: DoubleSide, depthWrite: false })
        const mesh = new Mesh(geometry, material)
        mesh.position.z = 0.004
        mesh.visible = false
        anchor.add(mesh)
        portal = { mesh, geometry, material }
      }

      // 5. go live
      applyViewport()
      applyPlacement()
      resizeObserver = new ResizeObserver(() => applyViewport())
      resizeObserver.observe(container)
      const onVideoResize = () => {
        if (video) sizeVideoForTracker(video)
        // orientation change: the video size changed, so the tracker (sized to the old video) must be rebuilt
        if (mode === 'track' && controller && video && (video.videoWidth !== controller.inputWidth || video.videoHeight !== controller.inputHeight)) {
          try {
            setupController()
            startProcessing()
          } catch (e) {
            onFatal(toArError(e))
            return
          }
        } else if (mode !== 'track' && video) {
          projection = controllerProjectionMatrix(video.videoWidth, video.videoHeight)
        }
        applyViewport()
      }
      v.addEventListener('resize', onVideoResize)
      cleanups.push(() => v.removeEventListener('resize', onVideoResize))
      // MindAR's loop is paced by requestAnimationFrame, so it pauses by itself in a hidden tab. Do NOT stop/restart
      // it here (a restart while the old loop is parked would run two loops). Just avoid a false "stalled" on return.
      const onVisibility = () => {
        if (!document.hidden) lastMatrixAt = nowMs()
      }
      document.addEventListener('visibilitychange', onVisibility)
      cleanups.push(() => document.removeEventListener('visibilitychange', onVisibility))

      lastFrameAt = 0
      statsAt = 0
      raf = requestAnimationFrame(frame)
      if (mode === 'track') {
        dispatchTrack({ type: 'start', now: nowMs() })
        setState('searching')
        startProcessing()
      } else {
        setState('passthrough')
      }
    } catch (e) {
      if (e instanceof Aborted || disposed) {
        teardown()
        return
      }
      const arError = toArError(e)
      if (arError.kind === 'engine-init-failed' || arError.kind === 'engine-load-failed') console.error('[ar] start failed', e)
      emit({ type: 'error', error: arError })
      setState('error')
      teardown()
      throw new ArSessionError(arError)
    }
  }

  return {
    get state() {
      return state
    },
    get hint() {
      return machine.hint
    },
    mode,
    start,
    stop() {
      if (disposed) return
      disposed = true
      dispatchTrack({ type: 'stop', now: nowMs() })
      teardown()
      scene.clear()
      const prev = state
      if (prev !== 'error') setState('stopped')
      listeners.clear()
    },
    setPlacement(p) {
      placement = resolvePlacement({ ...placement, ...p })
      applyPlacement()
    },
    setMirror(preference) {
      mirrorPref = preference
      if (video && !disposed) applyMirror()
    },
    get mirrored() {
      return mirrored
    },
    on(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    getStats: () => ({ trackFps }),
    three,
  }
}

