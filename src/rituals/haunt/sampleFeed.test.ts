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
  it('the feed takes the stage shape (long side 1280, clamped to 9:16..16:9); an unknown stage gets 16:9', () => {
    expect(sampleFeedSize({ width: 390, height: 520 })).toEqual({ width: 960, height: 1280 })
    expect(sampleFeedSize({ width: 820, height: 900 })).toEqual({ width: 1166, height: 1280 })
    expect(sampleFeedSize({ width: 1200, height: 800 })).toEqual({ width: 1280, height: 854 })
    expect(sampleFeedSize({ width: 300, height: 900 })).toEqual({ width: 720, height: 1280 })
    expect(sampleFeedSize({ width: 3000, height: 900 })).toEqual({ width: 1280, height: 720 })
    expect(sampleFeedSize({ width: 0, height: 0 })).toEqual({ width: 1280, height: 720 })
    expect(sampleFeedSize(null)).toEqual({ width: 1280, height: 720 })
  })

  it('property: the feed matches the stage aspect within the clamp, with even sides and a 1280 long side', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 4000 }), fc.integer({ min: 1, max: 4000 }), (w, h) => {
        const s = sampleFeedSize({ width: w, height: h })
        expect(Math.max(s.width, s.height)).toBe(1280)
        expect(s.width % 2 + (s.height % 2)).toBe(0)
        const clamped = Math.min(16 / 9, Math.max(9 / 16, w / h))
        expect(Math.abs(s.width / s.height - clamped)).toBeLessThan(0.01)
      }),
    )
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
