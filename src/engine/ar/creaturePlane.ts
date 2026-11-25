/**
 * Default AR creature: the product's cutout as a textured plane (a honest stand-in until the Haunt screen
 * supplies the animated CreatureView through an ArCreatureFactory). It shows the REAL cutout, not an
 * illustration, and is unlit so the packaging's lighting does not matter.
 */
import { DoubleSide, Group, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace, Texture } from 'three'
import type { ImageRef } from '@shared/schemas'
import type { ArCreatureFactory, ArCreatureNode, ArFrameContext } from './types'
import { presenceAlpha, presenceScale } from './tracking'

export interface CutoutPlaneOptions {
  /** known pixel size; otherwise read from the decoded image */
  size?: { w: number; h: number }
}

/** Builds a node from an already-decoded image (testable without IndexedDB). */
export function createCutoutPlaneNode(image: TexImageSource & { width: number; height: number }, size?: { w: number; h: number }): ArCreatureNode {
  const w = size?.w ?? image.width
  const h = size?.h ?? image.height
  const aspect = w > 0 && h > 0 ? w / h : 1
  const geometry = new PlaneGeometry(1, 1 / aspect)
  geometry.translate(0, 1 / aspect / 2, 0) // origin at bottom-centre
  const texture = new Texture(image as unknown as HTMLImageElement)
  texture.colorSpace = SRGBColorSpace
  texture.needsUpdate = true
  const material = new MeshBasicMaterial({ map: texture, transparent: true, opacity: 0, side: DoubleSide, depthWrite: false, alphaTest: 0.01 })
  const mesh = new Mesh(geometry, material)
  mesh.renderOrder = 10
  const root = new Group()
  root.add(mesh)
  root.name = 'ar-cutout-creature'

  return {
    root,
    aspect,
    update(f: ArFrameContext) {
      material.opacity = presenceAlpha(f.presence)
      const breath = f.reducedMotion ? 0 : Math.sin(f.tMs / 950) * 0.008
      const s = presenceScale(f.presence)
      root.scale.set(s, s * (1 + breath), s)
    },
    dispose() {
      geometry.dispose()
      material.dispose()
      texture.dispose()
    },
  }
}

/** Factory for the session: loads the product cutout from IndexedDB / URL, then builds the plane. */
export function cutoutPlaneFactory(cutout: ImageRef, opts: CutoutPlaneOptions = {}): ArCreatureFactory {
  return async () => {
    const { loadImage } = await import('@/services/images')
    const img = await loadImage(cutout)
    return createCutoutPlaneNode(img, opts.size)
  }
}
