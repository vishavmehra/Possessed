import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { SAMPLE_FEED_SIZE, SAMPLE_SWAY_MS, labelRect, sampleFeedPose, sampleFeedSize } from './sampleFeed'

describe('sampleFeedPose', () => {
  it('holds the label still and centred under reduced motion', () => {
    for (const t of [0, 1234, 99_999]) expect(sampleFeedPose(t, true)).toEqual({ cx: 0.5, cy: 0.5, heightFrac: 0.78, rotation: 0 })
  })

  it('property: the whole label stays inside the frame, small tilt, any time', () => {
    const labelAspect = 4 / 6 // the portrait kit is the narrowest-tall case
    fc.assert(
      fc.property(fc.double({ min: 0, max: 1e7, noNaN: true }), (t) => {
        const p = sampleFeedPose(t, false)
        const h = p.heightFrac * SAMPLE_FEED_SIZE.height
        const w = h * labelAspect
        // bounding box of the rotated label
        const bw = Math.abs(w * Math.cos(p.rotation)) + Math.abs(h * Math.sin(p.rotation))
        const bh = Math.abs(w * Math.sin(p.rotation)) + Math.abs(h * Math.cos(p.rotation))
        const cx = p.cx * SAMPLE_FEED_SIZE.width
        const cy = p.cy * SAMPLE_FEED_SIZE.height
        expect(cx - bw / 2).toBeGreaterThanOrEqual(0)
        expect(cx + bw / 2).toBeLessThanOrEqual(SAMPLE_FEED_SIZE.width)
        expect(cy - bh / 2).toBeGreaterThanOrEqual(0)
        expect(cy + bh / 2).toBeLessThanOrEqual(SAMPLE_FEED_SIZE.height)
        expect(Math.abs(p.rotation)).toBeLessThanOrEqual(0.08)
      }),
    )
  })

  it('is deterministic and loops every sway cycle', () => {
    expect(sampleFeedPose(1500, false)).toEqual(sampleFeedPose(1500, false))
    const a = sampleFeedPose(700, false)
    const b = sampleFeedPose(700 + SAMPLE_SWAY_MS, false)
    expect(b.cx).toBeCloseTo(a.cx, 9)
    expect(b.heightFrac).toBeCloseTo(a.heightFrac, 9)
  })

  it('falls back to the still pose for a non-finite clock', () => {
    expect(sampleFeedPose(Number.NaN, false).rotation).toBe(0)
  })
})

describe('sampleFeedSize + labelRect', () => {
  it('a portrait stage gets a portrait feed, a landscape or unknown stage a landscape one', () => {
    expect(sampleFeedSize({ width: 390, height: 520 })).toEqual({ width: 720, height: 1280 })
    expect(sampleFeedSize({ width: 820, height: 900 })).toEqual({ width: 720, height: 1280 })
    expect(sampleFeedSize({ width: 1200, height: 800 })).toEqual({ width: 1280, height: 720 })
    expect(sampleFeedSize(null)).toEqual({ width: 1280, height: 720 })
  })

  it('property: in either frame the rotated label never leaves the frame', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0, max: 1e7, noNaN: true }),
        fc.boolean(),
        fc.double({ min: 0.4, max: 1.6, noNaN: true }),
        fc.boolean(),
        (t, portrait, aspect, still) => {
          const frame = portrait ? { width: 720, height: 1280 } : { width: 1280, height: 720 }
          const p = sampleFeedPose(t, still)
          const { w, h } = labelRect(p, frame, aspect)
          const c = Math.abs(Math.cos(p.rotation))
          const s = Math.abs(Math.sin(p.rotation))
          const bw = w * c + h * s
          const bh = w * s + h * c
          const eps = 1e-6
          expect(p.cx * frame.width - bw / 2).toBeGreaterThanOrEqual(-eps)
          expect(p.cx * frame.width + bw / 2).toBeLessThanOrEqual(frame.width + eps)
          expect(p.cy * frame.height - bh / 2).toBeGreaterThanOrEqual(-eps)
          expect(p.cy * frame.height + bh / 2).toBeLessThanOrEqual(frame.height + eps)
          expect(w / h).toBeCloseTo(aspect, 6) // never stretched
        },
      ),
    )
  })
})
