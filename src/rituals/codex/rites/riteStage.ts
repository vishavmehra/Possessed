/**
 * The seam between the light rite (2D layer, timeline, creature, plea; always on screen from the first frame) and the
 * heavy 3D stage (three, R3F, postprocessing; lazy, compiled while the confirm dialog is still open). Type-only imports
 * from the FX kit keep this module free of three.js, so the rite itself never waits for the 3D chunk.
 */
import type { EctoHandle, FxHandle } from '@/components/fx3d'
import type { PostFXHandle } from '@/components/fx3d/PostFX'

export interface StageHandles {
  salt: FxHandle
  dissolve: FxHandle
  ecto: EctoHandle
  post: PostFXHandle | null
}

/** Plane-local box: centre relative to the creature billboard centre, size, in world units. */
export interface Quad {
  cx: number
  cy: number
  w: number
  h: number
}

export interface RiteStageBridge {
  /**
   * The fixed full-screen container the 3D stage is portalled into. It is also the rite's opaque void veil: the rite
   * fades it in on press and out at the end. While the dialog is open it is parked off-screen (the stage still compiles,
   * then pauses itself because it is out of view).
   */
  readonly el: HTMLDivElement
  /** the stage has compiled its shaders and drawn a few frames */
  readonly compiled: boolean
  /** the rite gave up on 3D for this run (the stage did not make it in time); the host unmounts the stage */
  readonly abandoned: boolean
  readonly handles: StageHandles | null
  /**
   * Copy the live creature canvas into the dissolve plane and show it (the plane is the same rectangle as the canvas,
   * so nothing moves). Safe to call again to refresh the pixels. Does nothing until the stage is compiled.
   */
  handoff(canvas: HTMLCanvasElement, quad: Quad): boolean
  /** call `cb` once the stage has drawn `n` more frames (while visible); returns a cancel function */
  whenFrames(n: number, cb: () => void): () => void
  /** call `cb` when the stage becomes compiled (immediately if it already is); returns a cancel function */
  whenCompiled(cb: () => void): () => void
  /**
   * The rite does not wait for a stage that is still loading or compiling: a shader compile in the middle of the ritual
   * freezes it for hundreds of ms, so a late stage is dropped and the 2D layer carries the whole rite.
   */
  abandon(): void
  onAbandon(cb: () => void): () => void

  // stage side
  markCompiled(handles: StageHandles): void
  setHandoff(fn: ((canvas: HTMLCanvasElement, quad: Quad) => void) | null): void
  tick(): void
  reset(): void
}

export function createStageBridge(el: HTMLDivElement): RiteStageBridge {
  let compiled = false
  let handles: StageHandles | null = null
  let handoffFn: ((canvas: HTMLCanvasElement, quad: Quad) => void) | null = null
  let frames = 0
  const frameWaiters = new Set<{ at: number; cb: () => void }>()
  const compiledWaiters = new Set<() => void>()
  const abandonWaiters = new Set<() => void>()
  let abandoned = false
  return {
    el,
    get compiled() {
      return compiled
    },
    get abandoned() {
      return abandoned
    },
    abandon() {
      if (abandoned || compiled) return
      abandoned = true
      compiledWaiters.clear()
      frameWaiters.clear()
      for (const cb of [...abandonWaiters]) cb()
    },
    onAbandon(cb) {
      abandonWaiters.add(cb)
      return () => void abandonWaiters.delete(cb)
    },
    get handles() {
      return handles
    },
    handoff(canvas, quad) {
      if (!compiled || !handoffFn) return false
      handoffFn(canvas, quad)
      return true
    },
    whenFrames(n, cb) {
      const w = { at: frames + n, cb }
      frameWaiters.add(w)
      return () => void frameWaiters.delete(w)
    },
    whenCompiled(cb) {
      if (compiled) {
        cb()
        return () => undefined
      }
      compiledWaiters.add(cb)
      return () => void compiledWaiters.delete(cb)
    },
    markCompiled(h) {
      handles = h
      compiled = true
      for (const cb of [...compiledWaiters]) cb()
      compiledWaiters.clear()
    },
    setHandoff(fn) {
      handoffFn = fn
    },
    tick() {
      frames++
      for (const w of [...frameWaiters])
        if (frames >= w.at) {
          frameWaiters.delete(w)
          w.cb()
        }
    },
    reset() {
      compiled = false
      handles = null
      handoffFn = null
      frameWaiters.clear()
      compiledWaiters.clear()
    },
  }
}
