import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { CONTROLLER_FOVY_DEG, computeArViewport, controllerProjectionMatrix, targetPostMatrixElements } from './viewport'

describe('controllerProjectionMatrix', () => {
  it('matches the documented MindAR layout (45 degree vertical FOV, centred principal point)', () => {
    const p = controllerProjectionMatrix(1280, 720)
    const f = 720 / 2 / Math.tan((45 * Math.PI) / 360)
    expect(p[0]).toBeCloseTo((2 * f) / 1280, 10)
    expect(p[5]).toBeCloseTo((2 * f) / 720, 10)
    expect(p[8]).toBeCloseTo(0, 10)
    expect(p[9]).toBeCloseTo(0, 10)
    expect(p[11]).toBe(-1)
    expect(p[15]).toBe(0)
    expect((2 * Math.atan(1 / p[5]) * 180) / Math.PI).toBeCloseTo(CONTROLLER_FOVY_DEG, 8)
  })
})

describe('computeArViewport', () => {
  const proj = (w: number, h: number) => controllerProjectionMatrix(w, h)
  it('same aspect: full FOV and the video exactly fills the container', () => {
    const v = computeArViewport({ videoWidth: 1280, videoHeight: 720, containerWidth: 640, containerHeight: 360, projection: proj(1280, 720) })
    expect(v.fov).toBeCloseTo(45, 6)
    expect(v.video.width).toBeCloseTo(640, 6)
    expect(v.video.height).toBeCloseTo(360, 6)
    expect(Math.abs(v.video.left)).toBeLessThan(1e-6)
    expect(Math.abs(v.video.top)).toBeLessThan(1e-6)
  })
  it('portrait container over landscape video: crops horizontally, keeps the vertical FOV', () => {
    const v = computeArViewport({ videoWidth: 1280, videoHeight: 720, containerWidth: 390, containerHeight: 844, projection: proj(1280, 720) })
    expect(v.fov).toBeCloseTo(45, 6)
    expect(v.video.height).toBeCloseTo(844, 6)
    expect(v.video.left).toBeLessThan(0)
  })
  it('wide container over portrait video: crops vertically, narrows the FOV', () => {
    const v = computeArViewport({ videoWidth: 720, videoHeight: 1280, containerWidth: 1000, containerHeight: 500, projection: proj(720, 1280) })
    expect(v.fov).toBeLessThan(45)
    expect(v.video.top).toBeLessThan(0)
  })
  it('near/far are recovered from the projection', () => {
    const v = computeArViewport({ videoWidth: 640, videoHeight: 480, containerWidth: 320, containerHeight: 240, projection: proj(640, 480) })
    expect(v.near).toBeCloseTo(10, 5)
    expect(v.far).toBeCloseTo(100000, 0)
  })
  it('property: video covers the container, is centred, keeps its ratio, and fov never exceeds the controller FOV', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 240, max: 4000 }),
        fc.integer({ min: 240, max: 4000 }),
        fc.integer({ min: 100, max: 3000 }),
        fc.integer({ min: 100, max: 3000 }),
        (vw, vh, cw, ch) => {
          const r = computeArViewport({ videoWidth: vw, videoHeight: vh, containerWidth: cw, containerHeight: ch, projection: proj(vw, vh) })
          expect(r.video.width).toBeGreaterThanOrEqual(cw - 1e-6)
          expect(r.video.height).toBeGreaterThanOrEqual(ch - 1e-6)
          expect(r.video.left + r.video.width / 2).toBeCloseTo(cw / 2, 6)
          expect(r.video.top + r.video.height / 2).toBeCloseTo(ch / 2, 6)
          expect(r.video.width / r.video.height).toBeCloseTo(vw / vh, 6)
          expect(r.fov).toBeLessThanOrEqual(CONTROLLER_FOVY_DEG + 1e-9)
          expect(r.aspect).toBeCloseTo(cw / ch, 9)
        },
      ),
    )
  })
})

describe('targetPostMatrixElements', () => {
  it('maps the unit square centred at the origin onto the marker rectangle', () => {
    const m = targetPostMatrixElements(800, 600)
    expect(m[0]).toBe(800)
    expect(m[5]).toBe(800)
    expect(m[12]).toBe(400)
    expect(m[13]).toBe(300)
    expect(m[15]).toBe(1)
  })
})
