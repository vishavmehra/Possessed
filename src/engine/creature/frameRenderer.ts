/**
 * CreatureFrameRenderer (contracts.ts) — draws a creature pose into any 2D canvas: reels, calling cards, Codex and
 * Crypt thumbnails. ONE shared offscreen WebGL context serves every frame renderer (browsers cap live contexts at
 * ~16), reused across draws and released a few seconds after the last renderer is disposed.
 */
import * as THREE from 'three'
import type { Creature, Product } from '@shared/schemas'
import type { CreatureFrameRenderer, Rect } from '../contracts'
import { CreatureView, type PoseLike } from './CreatureView'
import { frameCamera } from './framing'
import type { CreatureImageSource } from './source'

let shared: { renderer: THREE.WebGLRenderer; refs: number; timer: ReturnType<typeof setTimeout> | null } | null = null

function acquireRenderer(): THREE.WebGLRenderer {
  if (shared) {
    shared.refs++
    if (shared.timer) {
      clearTimeout(shared.timer)
      shared.timer = null
    }
    return shared.renderer
  }
  const canvas: HTMLCanvasElement | OffscreenCanvas = typeof document !== 'undefined' ? document.createElement('canvas') : new OffscreenCanvas(1, 1)
  const renderer = new THREE.WebGLRenderer({
    canvas,
    alpha: true,
    antialias: true,
    premultipliedAlpha: true,
    preserveDrawingBuffer: true,
    powerPreference: 'high-performance',
  })
  renderer.setPixelRatio(1)
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.setClearColor(0x000000, 0)
  shared = { renderer, refs: 1, timer: null }
  return renderer
}

function releaseRenderer(): void {
  if (!shared) return
  shared.refs--
  if (shared.refs > 0 || shared.timer) return
  shared.timer = setTimeout(() => {
    if (shared && shared.refs <= 0) {
      shared.renderer.dispose()
      shared.renderer.forceContextLoss()
      shared = null
    }
  }, 8000)
}

/** square box around the face, in creature-local units */
function faceBox(view: CreatureView) {
  const c = view.faceCenter()
  const r = view.faceSize * 0.6
  return { minX: c.x - r, maxX: c.x + r, minY: c.y - r, maxY: c.y + r }
}

export interface CreatureFrameRendererEx extends CreatureFrameRenderer {
  readonly view: CreatureView
  /** re-apply appearance (eye/mouth style, accent) after the creature is edited */
  setCreature(creature: Creature): void
  /**
   * Compile the shaders without blocking (KHR_parallel_shader_compile); resolves when a draw() will not stall on them.
   * Optional: draw() works without it, it just compiles synchronously on first use.
   */
  compile(): Promise<unknown>
}

export interface FrameRendererOptions {
  quality?: 'high' | 'low'
  shadow?: boolean
  /** framing padding in creature heights (default 0.04) */
  padding?: number
  /** vertical alignment when the rect is taller than the creature: 0 bottom … 0.5 centre (default 0.35) */
  align?: number
  /** > 1 crops in toward the creature */
  zoom?: number
  /** 'face' = close-up on the face (reel close-ups, pose sheets); default 'body' */
  focus?: 'body' | 'face'
}

/**
 * Create a frame renderer for one creature. `image` must be decoded (loadImage() from @/services/images, an
 * ImageBitmap in workers, or a canvas). Pose comes from createAnimator(...).update(t, inputs) or any CreaturePose.
 */
export function createCreatureFrameRenderer(
  product: Product,
  creature: Creature,
  image: CreatureImageSource,
  opts: FrameRendererOptions = {},
): CreatureFrameRendererEx {
  const renderer = acquireRenderer()
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(28, 1, 0.01, 100)
  const view = new CreatureView({
    image,
    faceAnchor: product.faceAnchor,
    appearance: creature.appearance,
    quality: opts.quality ?? 'high',
    shadow: opts.shadow,
  })
  scene.add(view)
  const box = opts.focus === 'face' ? faceBox(view) : view.frameBox(0.02)
  let disposed = false

  return {
    view,
    setCreature(c: Creature) {
      view.setAppearance(c.appearance)
    },
    compile() {
      return renderer.compileAsync(scene, camera)
    },
    draw(ctx, rect: Rect, pose: PoseLike) {
      if (disposed) return
      const w = Math.max(1, Math.round(rect.w))
      const h = Math.max(1, Math.round(rect.h))
      const el = renderer.domElement as HTMLCanvasElement | OffscreenCanvas
      if (el.width !== w || el.height !== h) renderer.setSize(w, h, false)
      view.setPose(pose)
      frameCamera(camera, box, w / h, { padding: opts.padding, align: opts.align ?? 0.35, zoom: opts.zoom })
      renderer.setRenderTarget(null)
      renderer.setClearColor(0x000000, 0)
      renderer.clear(true, true, true)
      renderer.render(scene, camera)
      ctx.drawImage(el as CanvasImageSource, 0, 0, w, h, rect.x, rect.y, rect.w, rect.h)
    },
    dispose() {
      if (disposed) return
      disposed = true
      view.dispose()
      releaseRenderer()
    },
  }
}
