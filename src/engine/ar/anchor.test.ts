/**
 * Anchoring maths: the proof that a creature placed in the anchor lands ON the packaging as seen by the camera.
 * Chain under test: MindAR world matrix  x  post matrix (unit = target width)  x  placement  ->  three camera
 * (fov/aspect from computeArViewport) -> screen, versus the Controller's own pinhole projection.
 */
import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { Matrix4, PerspectiveCamera, Vector3 } from 'three'
import { computePlacement } from './placement'
import { computeArViewport, controllerProjectionMatrix, targetPostMatrixElements } from './viewport'
import { DEFAULT_PLACEMENT } from './types'

/** Pinhole projection used by the MindAR controller: camera looks down -z, y up -> normalised device coords of the VIDEO frame. */
function videoNdc(p: Vector3, videoW: number, videoH: number) {
  const f = videoH / 2 / Math.tan((45 * Math.PI) / 360)
  return { x: (2 * f * p.x) / (videoW * -p.z), y: (2 * f * p.y) / (videoH * -p.z) }
}

describe('three camera reproduces the controller projection (the creature cannot slide off the label)', () => {
  it('property: for any container over any video, NDC = video NDC / visible fraction of the video', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 320, max: 1920 }),
        fc.integer({ min: 240, max: 1920 }),
        fc.integer({ min: 160, max: 1600 }),
        fc.integer({ min: 160, max: 1600 }),
        fc.double({ min: -150, max: 150, noNaN: true }),
        fc.double({ min: -150, max: 150, noNaN: true }),
        fc.double({ min: 300, max: 1500, noNaN: true }),
        (vw, vh, cw, ch, x, y, depth) => {
          const v = computeArViewport({ videoWidth: vw, videoHeight: vh, containerWidth: cw, containerHeight: ch, projection: controllerProjectionMatrix(vw, vh) })
          const cam = new PerspectiveCamera(v.fov, v.aspect, v.near, v.far)
          cam.updateMatrixWorld(true)
          const p = new Vector3(x, y, -depth)
          const got = p.clone().project(cam)
          const ref = videoNdc(p, vw, vh)
          // the container shows this fraction of the (cover-fitted) video along each axis
          const fx = cw / v.video.width
          const fy = ch / v.video.height
          expect(got.x).toBeCloseTo(ref.x / fx, 6)
          expect(got.y).toBeCloseTo(ref.y / fy, 6)
        },
      ),
    )
  })
})

describe('anchor space is measured in target widths', () => {
  const W = 800
  const H = 600
  const post = new Matrix4().fromArray(targetPostMatrixElements(W, H))

  it('the anchor origin is the marker centre and +x/+y span the marker (before the tracker pose)', () => {
    const c = new Vector3(0, 0, 0).applyMatrix4(post)
    expect([c.x, c.y, c.z]).toEqual([W / 2, H / 2, 0])
    // right edge middle is +0.5 target widths, top edge middle is +0.5*H/W target widths
    expect(new Vector3(0.5, 0, 0).applyMatrix4(post).x).toBeCloseTo(W, 9)
    expect(new Vector3(0, (0.5 * H) / W, 0).applyMatrix4(post).y).toBeCloseTo(H, 9)
  })

  it('a creature placed at offset (0,0) is centred on the label and moves with it (pose applied last)', () => {
    // a tracker pose that shifts and spins the marker in front of the camera
    const pose = new Matrix4().makeRotationZ(0.4).setPosition(30, -20, -700)
    const anchor = pose.clone().multiply(post)
    const t = computePlacement({ ...DEFAULT_PLACEMENT, lift: 0, scale: 0.5 }, 1) // creature is 0.5 wide, 0.5 tall, origin bottom-centre
    const creatureCentre = new Vector3(0, 0.5, 0) // centre of a 1-unit-wide square creature, local to its root (origin = bottom-centre)
      .multiplyScalar(t.scale)
      .add(new Vector3(...t.position))
      .applyMatrix4(anchor)
    const labelCentre = new Vector3(W / 2, H / 2, 0).applyMatrix4(pose)
    // the creature's centre coincides with the marker centre
    expect(creatureCentre.distanceTo(labelCentre)).toBeLessThan(1e-6)
  })

  it('lift moves the creature off the surface along the label normal, never sideways', () => {
    const pose = new Matrix4().makeRotationY(0.7).setPosition(0, 0, -600)
    const flat = computePlacement({ ...DEFAULT_PLACEMENT, lift: 0 }, 1)
    const lifted = computePlacement({ ...DEFAULT_PLACEMENT, lift: 0.1 }, 1)
    const at = (p: [number, number, number]) => new Vector3(...p).applyMatrix4(pose.clone().multiply(post))
    const delta = at(lifted.position).sub(at(flat.position))
    const normal = new Vector3(0, 0, 1).transformDirection(pose) // label normal in camera space
    expect(delta.length()).toBeCloseTo(0.1 * W, 6) // 0.1 target widths
    expect(Math.abs(delta.clone().normalize().dot(normal))).toBeCloseTo(1, 9)
  })
})
