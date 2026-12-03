import { createContext } from 'react'
import { WebGLRenderTarget, type Camera, type Object3D, type Scene, type WebGLRenderer } from 'three'

/** true inside a LabStage whose scene is drawn through post-processing (into a render target, not to the screen) */
export const OffscreenScene = createContext(false)

/**
 * renderer.compileAsync for the pass that will really draw `object`: post-processing renders the scene into a render
 * target, which needs other program variants (no tone mapping, linear output) than drawing to the screen. Compiling the
 * screen variant there would leave the real one to compile synchronously, stalling the first frame anyway.
 */
export function compileAhead(gl: WebGLRenderer, object: Object3D, camera: Camera, scene: Scene, offscreen: boolean): Promise<unknown> {
  if (!offscreen) return gl.compileAsync(object, camera, scene)
  const prev = gl.getRenderTarget()
  const target = new WebGLRenderTarget(1, 1)
  gl.setRenderTarget(target)
  try {
    return gl.compileAsync(object, camera, scene)
  } finally {
    gl.setRenderTarget(prev)
    target.dispose()
  }
}
