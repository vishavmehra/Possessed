import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { Matrix4, Quaternion, Vector3 } from 'three'
import {
  DEFAULT_SMOOTHING,
  adaptiveTau,
  clonePose,
  createPose,
  poseFromMatrix,
  poseToMatrix,
  smoothPoseToward,
  smoothingAlpha,
  type Pose,
} from './pose'

const pose = (x: number, y: number, z: number, rotY = 0, scale = 800): Pose => ({
  position: new Vector3(x, y, z),
  quaternion: new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), rotY),
  scale: new Vector3(scale, scale, scale),
})

describe('smoothingAlpha', () => {
  it('is 0 for no time, 1 for no smoothing, and monotone in dt', () => {
    expect(smoothingAlpha(0, 100)).toBe(0)
    expect(smoothingAlpha(16, 0)).toBe(1)
    expect(smoothingAlpha(32, 100)).toBeGreaterThan(smoothingAlpha(16, 100))
  })
  it('is frame-rate independent: two 8ms steps equal one 16ms step', () => {
    const a = smoothingAlpha(8, 90)
    expect(1 - (1 - a) * (1 - a)).toBeCloseTo(smoothingAlpha(16, 90), 12)
  })
})

describe('adaptiveTau', () => {
  it('is the still constant at rest and the fast constant at/above the reference speed', () => {
    expect(adaptiveTau(0, 0)).toBe(DEFAULT_SMOOTHING.tauStillMs)
    expect(adaptiveTau(DEFAULT_SMOOTHING.speedRef * 5, 0)).toBe(DEFAULT_SMOOTHING.tauFastMs)
    expect(adaptiveTau(0, DEFAULT_SMOOTHING.angularSpeedRef * 5)).toBe(DEFAULT_SMOOTHING.tauFastMs)
  })
})

describe('poseFromMatrix / poseToMatrix', () => {
  it('round-trips', () => {
    const p = pose(10, -20, -300, 0.7, 640)
    const back = poseFromMatrix(poseToMatrix(p))
    expect(back.position.distanceTo(p.position)).toBeLessThan(1e-6)
    expect(back.quaternion.angleTo(p.quaternion)).toBeLessThan(1e-6)
    expect(back.scale.x).toBeCloseTo(640, 6)
  })
  it('accepts a plain column-major array (what MindAR gives us)', () => {
    const m = new Matrix4().makeTranslation(5, 6, 7)
    expect(poseFromMatrix(m.elements).position.toArray()).toEqual([5, 6, 7])
  })
})

describe('smoothPoseToward', () => {
  it('dt = 0 leaves the pose untouched', () => {
    const cur = pose(0, 0, -300)
    const before = clonePose(cur)
    smoothPoseToward(cur, pose(50, 0, -300), 0)
    expect(cur.position.equals(before.position)).toBe(true)
  })
  it('moves monotonically toward the target without overshooting and converges', () => {
    const cur = pose(0, 0, -300)
    const tgt = pose(100, 40, -340, 0.5)
    let prev = cur.position.distanceTo(tgt.position)
    for (let i = 0; i < 40; i++) {
      smoothPoseToward(cur, tgt, 16)
      const d = cur.position.distanceTo(tgt.position)
      expect(d).toBeLessThanOrEqual(prev + 1e-9)
      prev = d
    }
    expect(prev).toBeLessThan(1)
    expect(cur.quaternion.angleTo(tgt.quaternion)).toBeLessThan(0.01)
  })
  it('is stable at the fixed point', () => {
    const cur = pose(0, 0, -300)
    const tgt = pose(10, 5, -310, 0.2)
    for (let i = 0; i < 400; i++) smoothPoseToward(cur, tgt, 16)
    const snap = clonePose(cur)
    smoothPoseToward(cur, tgt, 16)
    expect(cur.position.distanceTo(snap.position)).toBeLessThan(1e-6)
  })
  it('a nearly-still target is smoothed harder than a fast jump (jitter rejection vs lag)', () => {
    const jitter = pose(0, 0, -300)
    smoothPoseToward(jitter, pose(1, 0, -300), 16) // 1 px of jitter on an 800 px marker
    const jump = pose(0, 0, -300)
    smoothPoseToward(jump, pose(400, 0, -300), 16) // half a marker in one frame
    expect(jitter.position.x / 1).toBeLessThan(jump.position.x / 400)
  })
  it('rotation takes the shortest arc across the +-pi seam', () => {
    const cur = pose(0, 0, -300, Math.PI - 0.1)
    const tgt = pose(0, 0, -300, -Math.PI + 0.1) // 0.2 rad away the short way
    const startAngle = cur.quaternion.angleTo(tgt.quaternion)
    smoothPoseToward(cur, tgt, 16)
    expect(startAngle).toBeLessThan(0.21)
    expect(cur.quaternion.angleTo(tgt.quaternion)).toBeLessThan(startAngle)
  })
  it('property: quaternion stays unit length and the result lies between start and target', () => {
    fc.assert(
      fc.property(
        fc.double({ min: -500, max: 500, noNaN: true }),
        fc.double({ min: -500, max: 500, noNaN: true }),
        fc.double({ min: -3, max: 3, noNaN: true }),
        fc.integer({ min: 1, max: 100 }),
        (x, y, r, dt) => {
          const cur = createPose()
          const tgt = pose(x, y, 0, r, 1)
          smoothPoseToward(cur, tgt, dt)
          expect(cur.quaternion.length()).toBeCloseTo(1, 9)
          expect(Math.abs(cur.position.x)).toBeLessThanOrEqual(Math.abs(x) + 1e-9)
          expect(Math.abs(cur.position.y)).toBeLessThanOrEqual(Math.abs(y) + 1e-9)
        },
      ),
    )
  })
})
