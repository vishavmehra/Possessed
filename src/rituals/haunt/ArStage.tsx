/**
 * The camera + tracker + anchored creature (lazy chunk: the AR session, MindAR glue and the creature node load only
 * after "Show me on the package"). The creature is the engine's `livingCreatureFactory` (the same CreatureView + rig
 * animator as Possess: blink, breathing, gaze, lip-sync from the playing SpeechHandle), a child of the anchor: it
 * moves with the packaging and is never placed in screen space while tracking.
 * `mode="passthrough"` is the untracked camera overlay; the session reports state 'passthrough' and the UI labels it
 * NOT tracking. Status flows up through `onStatus`; the copy lives in ShopperExperience.
 */
import { useEffect, useRef, useState } from 'react'
import { FlipHorizontal2 } from 'lucide-react'
import { GLARE_LONG_EDGE, classifyDevice, measureGlare, readDeviceEnv } from '@/engine/ar/camera'
import { publishPreviewMirrored } from '@/engine/ar/previewMirror'
import { StickerButton } from '@/components/ui/StickerButton'
import { Group } from 'three'
import type { Creature, Emotion, ImageRef, Product } from '@shared/schemas'
import { useArSession } from '@/engine/ar/useArSession'
import { livingCreatureFactory } from '@/engine/ar/creatureNode'
import { cutoutPlaneFactory } from '@/engine/ar/creaturePlane'
import type { FitOptions } from '@/engine/ar/placement'
import type { ArCreatureFactory, ArCreatureNode, ArError, ArEvent, ArHint, ArPlacement, ArSessionState } from '@/engine/ar/types'
import type { VoiceHandle } from '@/engine/voice'
import { currentPalette } from '@/styles/tokens'
import { createSampleFeed, lendStreamToNextCameraRequest, sampleFeedSize, type SampleFeed } from './sampleFeed'

export interface ArStatus {
  state: ArSessionState
  hint: ArHint | null
  error: ArError | null
  foundCount: number
  starting: boolean
}

interface Live {
  getSpeech: () => VoiceHandle | null
  emotion?: Emotion
  /** cursed look (Midnight Mode or a cursed creature), read when the session starts */
  cursed: boolean
  /** holds the sample feed still */
  reducedMotion: boolean
}

/**
 * WORKAROUND (request to the AR owner): passthrough places the creature 2 units in front of the camera
 * (computePassthroughLayout distance 2), but the session camera keeps MindAR's near plane of 10 (viewport.ts
 * CONTROLLER_NEAR), so the overlay creature is clipped and invisible. Scaling the creature AND its offset about the
 * camera origin by K keeps the exact same picture at distance 2K, inside the frustum. The holder (root.parent) carries
 * the layout, so this follows resizes. Remove once computePassthroughLayout uses a distance beyond the near plane.
 */
const PASSTHROUGH_PUSH = 100
function pushPastNearPlane(node: ArCreatureNode): ArCreatureNode {
  const root = new Group()
  root.name = 'haunt-overlay-creature'
  const inner = new Group()
  inner.add(node.root)
  inner.scale.setScalar(PASSTHROUGH_PUSH)
  root.add(inner)
  return {
    root,
    aspect: node.aspect,
    update(f) {
      const h = root.parent
      if (h && h.scale.x > 0) inner.position.copy(h.position).multiplyScalar((PASSTHROUGH_PUSH - 1) / h.scale.x)
      node.update(f)
    },
    dispose: () => node.dispose(),
  }
}

/** The living creature; if the rig cannot be built (no face texture), the real cutout, honestly static. */
function creatureFactory(creature: Creature, product: Product, live: { current: Live }, mode: 'track' | 'passthrough'): ArCreatureFactory {
  const living = livingCreatureFactory({
    product,
    creature: { ...creature, cursedVariant: live.current.cursed },
    getSpeech: () => live.current.getSpeech(),
    getEmotion: () => live.current.emotion,
    quality: 'low',
  })
  return async () => {
    let node: ArCreatureNode
    try {
      node = await living()
    } catch {
      node = await cutoutPlaneFactory(product.cutout)()
    }
    return mode === 'passthrough' ? pushPastNearPlane(node) : node
  }
}

export interface ArStageProps extends Live {
  creature: Creature
  product: Product
  /** 'track' needs `target`; 'passthrough' = camera overlay, NOT tracking */
  mode: 'track' | 'passthrough'
  target?: ImageRef
  placement: ArPlacement
  /** size the creature to the tracked label (default placement only; an owner-tuned scale is used as is) */
  fit?: FitOptions
  /** bump to retry with a fresh session (sessions are single-use) */
  attempt: number
  /** which camera to ask for (decideArMode: 'user' on a desktop webcam, 'environment' on a phone) */
  facing?: 'environment' | 'user'
  /** Hold It Up: measured glare of the raw video (0..1), sampled about 4 times a second while set */
  onGlare?: (glare: number) => void
  /** Hold It Up: fraction of the frame the tracked label fills (null when lost), about 4 times a second */
  onTargetSize?: (size: number | null) => void
  onStatus: (s: ArStatus) => void
  onEvent?: (e: ArEvent) => void
  /** Sample feed: track this rendered label picture instead of opening the camera (sampleFeed.ts). Needs mode 'track'. */
  sample?: ImageRef
  /** the sample feed could not be rendered here (no captureStream, image failed) */
  onSampleError?: (message: string) => void
  className?: string
}

export default function ArStage({ creature, product, mode, target, placement, fit, attempt, facing = 'environment', onGlare, onTargetSize, onStatus, onEvent, sample, onSampleError, className, ...live }: ArStageProps) {
  const ar = useArSession()
  const liveRef = useRef<Live>(live)
  liveRef.current = live
  // Selfie view: the camera decides (a laptop webcam is mirrored, a phone's rear camera is not) until the shopper
  // flips it. The sample feed is a drawn label with printed text, not a camera: it is never mirrored.
  const [mirrorPref, setMirrorPref] = useState<boolean | undefined>(undefined)
  const [desktop] = useState(() => classifyDevice(readDeviceEnv()) === 'desktop')
  const wantMirror = sample ? false : mirrorPref
  const latest = useRef({ placement, onEvent, fit, onSampleError, onTargetSize, wantMirror })
  latest.current = { placement, onEvent, fit, onSampleError, onTargetSize, wantMirror }

  useEffect(() => {
    let cancelled = false
    let feed: SampleFeed | null = null
    let restore = () => {}
    const start = () =>
      ar.start({
        mode,
        ...(mode === 'track' && target ? { target } : {}),
        placement: latest.current.placement,
        ...(latest.current.fit ? { fit: latest.current.fit } : {}),
        facing,
        mirror: latest.current.wantMirror,
        creature: creatureFactory(creature, product, liveRef, mode),
        onEvent: (e) => latest.current.onEvent?.(e),
        onTargetSize: (s) => latest.current.onTargetSize?.(s),
      })
    if (sample) {
      // the rendered label replaces the camera for this one session; the tracker, target and anchor stay real
      const box = ar.containerRef.current
      createSampleFeed(sample, {
        reducedMotion: liveRef.current.reducedMotion,
        backdrop: currentPalette().tomb,
        size: sampleFeedSize(box ? { width: box.clientWidth, height: box.clientHeight } : null),
      })
        .then((f) => {
          if (cancelled) return f.dispose()
          feed = f
          restore = lendStreamToNextCameraRequest(f.stream)
          void start()
        })
        .catch((e: unknown) => {
          if (cancelled) return
          latest.current.onSampleError?.(e instanceof Error ? e.message : 'The sample feed could not start.')
        })
    } else void start()
    return () => {
      cancelled = true
      restore()
      ar.stop()
      feed?.dispose()
    }
    // a new session only for a new attempt / mode / target / subject; placement changes go through setPlacement
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt, mode, target, creature.id, product.id, facing, sample])

  const { setPlacement, setMirror } = ar
  useEffect(() => setPlacement(placement), [placement, setPlacement])
  useEffect(() => setMirror(wantMirror), [wantMirror, setMirror])
  // captions outside the stage (Hold It Up) say which way the label moves, so they follow what the picture really is
  useEffect(() => publishPreviewMirrored(ar.mirrored), [ar.mirrored])
  useEffect(() => () => publishPreviewMirrored(false), [])

  const { state, hint, error, foundCount, starting } = ar
  useEffect(() => onStatus({ state, hint, error, foundCount, starting }), [state, hint, error, foundCount, starting, onStatus])

  // glare only matters while the label is not found (the guide ignores it while tracking)
  useGlareSampler(ar.containerRef, state === 'searching' || state === 'lost' ? onGlare : undefined)

  // only a laptop/desktop webcam offers the flip; the text is DOM above the picture, so it is never mirrored
  const cameraLive = state === 'searching' || state === 'tracking' || state === 'lost' || state === 'passthrough'
  return (
    <>
      <div ref={ar.containerRef} className={className} aria-hidden />
      {desktop && !sample && cameraLive && !error && (
        <StickerButton
          size="sm"
          variant="ghost"
          icon={<FlipHorizontal2 strokeWidth={1.75} />}
          aria-pressed={ar.mirrored}
          onClick={() => setMirrorPref(!ar.mirrored)}
          className="absolute bottom-3 left-3 min-h-11 bg-void/80"
        >
          Mirror
        </StickerButton>
      )}
    </>
  )
}

/**
 * Samples the session's RAW video (never the mirrored picture; the tracker reads the raw frames too) into a small
 * canvas and reports measureGlare(). At most 4 Hz, and only while a callback is set, so the cost is a 96 px readback.
 */
function useGlareSampler(containerRef: { current: HTMLDivElement | null }, onGlare: ((g: number) => void) | undefined) {
  const cb = useRef(onGlare)
  cb.current = onGlare
  const active = Boolean(onGlare)
  useEffect(() => {
    if (!active) return
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return
    const id = window.setInterval(() => {
      const video = containerRef.current?.querySelector('video')
      if (!video || video.readyState < 2 || !video.videoWidth || !video.videoHeight) return
      const k = GLARE_LONG_EDGE / Math.max(video.videoWidth, video.videoHeight)
      const w = Math.max(1, Math.round(video.videoWidth * k))
      const h = Math.max(1, Math.round(video.videoHeight * k))
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w
        canvas.height = h
      }
      try {
        ctx.drawImage(video, 0, 0, w, h)
        cb.current?.(measureGlare(ctx.getImageData(0, 0, w, h)))
      } catch {
        /* a frame that cannot be read (tab switching): skip it */
      }
    }, 250)
    return () => window.clearInterval(id)
  }, [active, containerRef])
}