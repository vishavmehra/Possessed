/**
 * Sample feed: the demo's baked Haunted Label rendered on this device as a moving "camera" picture, so anyone without
 * the printed label (a judge, a laptop with no package nearby) can watch the SAME MindAR tracker lock the creature
 * onto the SAME label it would find on paper. Nothing is faked downstream: the frames go through the real session,
 * the real .mind target and the real anchor. The UI labels it "Sample feed", never as the shopper's camera.
 *
 * WORKAROUND (request to the AR owner): `createArSession` always calls `openCamera` (getUserMedia) and takes no
 * stream option, so the feed is handed over through a ONE-SHOT getUserMedia override that restores itself on the
 * first call (or on dispose). Remove once the session accepts a `stream` option.
 */
import type { ImageRef } from '@shared/schemas'

export interface FeedPose {
  /** label centre, as a fraction of the frame (0..1) */
  cx: number
  cy: number
  /** label height as a fraction of the frame height */
  heightFrac: number
  /** in-plane rotation, radians */
  rotation: number
}

export const SAMPLE_FEED_SIZE = { width: 1280, height: 720 } as const
/** one slow sway cycle, like a hand holding the label up */
export const SAMPLE_SWAY_MS = 9000

/**
 * Pure: where the label sits in frame `tMs`. A slow hand-held sway (small drift, tilt and push-in) that stays well
 * inside the frame and inside what the tracker follows; reduced motion holds the label still.
 */
export function sampleFeedPose(tMs: number, reducedMotion: boolean): FeedPose {
  if (reducedMotion || !Number.isFinite(tMs)) return { cx: 0.5, cy: 0.5, heightFrac: 0.78, rotation: 0 }
  const a = ((tMs % SAMPLE_SWAY_MS) / SAMPLE_SWAY_MS) * Math.PI * 2
  return {
    cx: 0.5 + 0.06 * Math.sin(a),
    cy: 0.5 + 0.03 * Math.sin(a * 2),
    heightFrac: 0.74 + 0.06 * Math.sin(a + Math.PI / 3),
    rotation: 0.07 * Math.sin(a * 0.5 + 0.4) * Math.cos(a * 0.5),
  }
}

/**
 * Feed size for a stage: the feed takes the stage's own shape (long side 1280 px, aspect clamped to 9:16..16:9), so the
 * cover-fitted video is not cropped and the whole label stays in view. Unknown stage: 16:9.
 */
export function sampleFeedSize(stage: { width: number; height: number } | null): { width: number; height: number } {
  const long = SAMPLE_FEED_SIZE.width
  if (!stage || !(stage.width > 0) || !(stage.height > 0)) return { ...SAMPLE_FEED_SIZE }
  const min = SAMPLE_FEED_SIZE.height / SAMPLE_FEED_SIZE.width
  const aspect = Math.min(1 / min, Math.max(min, stage.width / stage.height))
  const even = (n: number) => 2 * Math.round(n / 2) // video encoders and some trackers prefer even sizes
  return aspect >= 1 ? { width: long, height: even(long / aspect) } : { width: even(long * aspect), height: long }
}

/**
 * Pure: the label's drawn size for a pose in a frame. Height follows the pose, then the label shrinks if its rotated
 * box (plus the sway) would leave the frame sideways, which happens in a portrait frame.
 */
export function labelRect(p: FeedPose, frame: { width: number; height: number }, labelAspect: number): { w: number; h: number } {
  const a = labelAspect > 0 && Number.isFinite(labelAspect) ? labelAspect : 1
  let h = frame.height * p.heightFrac
  let w = h * a
  const c = Math.abs(Math.cos(p.rotation))
  const sn = Math.abs(Math.sin(p.rotation))
  const room = 2 * Math.min(p.cx, 1 - p.cx) * frame.width // widest box centred on cx that stays in frame
  const boxW = w * c + h * sn
  if (boxW > room) {
    const k = room / boxW
    w *= k
    h *= k
  }
  return { w, h }
}

export interface SampleFeed {
  stream: MediaStream
  dispose: () => void
}

/** Renders the label into a canvas stream at 30 fps. `backdrop` is a CSS colour (read from the palette by the caller). */
export async function createSampleFeed(
  label: ImageRef,
  o: { reducedMotion: boolean; backdrop: string; size?: { width: number; height: number } },
): Promise<SampleFeed> {
  const { loadImage } = await import('@/services/images')
  const img = await loadImage(label)
  const canvas = document.createElement('canvas')
  const size = o.size ?? SAMPLE_FEED_SIZE
  canvas.width = size.width
  canvas.height = size.height
  const ctx = canvas.getContext('2d')
  if (!ctx || typeof canvas.captureStream !== 'function') throw new Error('This browser cannot render the sample feed.')
  const t0 = performance.now()
  let raf = 0
  const draw = () => {
    const p = sampleFeedPose(performance.now() - t0, o.reducedMotion)
    const { w, h } = labelRect(p, canvas, img.naturalWidth / img.naturalHeight)
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.fillStyle = o.backdrop
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.translate(p.cx * canvas.width, p.cy * canvas.height)
    ctx.rotate(p.rotation)
    ctx.drawImage(img, -w / 2, -h / 2, w, h)
    raf = requestAnimationFrame(draw)
  }
  draw()
  const stream = canvas.captureStream(30)
  return {
    stream,
    dispose: () => {
      cancelAnimationFrame(raf)
      stream.getTracks().forEach((t) => t.stop())
    },
  }
}

/**
 * Hands `stream` to the NEXT getUserMedia call only, then puts the browser's own function back. Returns the restore
 * function (safe to call twice). Audio is never part of the sample feed.
 */
export function lendStreamToNextCameraRequest(stream: MediaStream): () => void {
  const md = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined
  if (!md || typeof md.getUserMedia !== 'function') return () => {}
  const original = md.getUserMedia
  let restored = false
  const restore = () => {
    if (restored) return
    restored = true
    md.getUserMedia = original
  }
  md.getUserMedia = async () => {
    restore()
    return stream
  }
  return restore
}
