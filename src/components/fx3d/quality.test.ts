import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { detectTier, FpsGovernor, QUALITY, useQuality, effectiveTier } from './quality'
import { makeTileableNoise } from '@/engine/shaders/noiseTexture'

describe('detectTier', () => {
  const desktop = { dpr: 1, cores: 12, memoryGB: 16, mobile: false }
  it('maps hardware to tiers', () => {
    expect(detectTier({ ...desktop, renderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11)' })).toBe('high')
    expect(detectTier({ ...desktop, renderer: 'Apple M2' })).toBe('high')
    expect(detectTier({ ...desktop, renderer: 'ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11)' })).toBe('mid')
    expect(detectTier({ ...desktop, renderer: 'ANGLE (Intel, Intel(R) Arc(TM) A770 Direct3D11)' })).toBe('high')
    expect(detectTier({ ...desktop, renderer: 'Google SwiftShader' })).toBe('low')
    expect(detectTier({ ...desktop, webgl: false })).toBe('low')
    expect(detectTier({ ...desktop, saveData: true })).toBe('low')
    expect(detectTier({ ...desktop, cores: 4, memoryGB: 4 })).toBe('mid')
    expect(detectTier({ dpr: 3, cores: 8, memoryGB: 6, mobile: true, renderer: 'Apple GPU' })).toBe('mid')
    expect(detectTier({ dpr: 2, cores: 8, memoryGB: 2, mobile: true, renderer: 'Adreno (TM) 640' })).toBe('low')
    expect(detectTier({ dpr: 2, cores: 8, memoryGB: 4, mobile: true, renderer: 'Mali-T880' })).toBe('low')
  })

  it('never returns high on mobile and always returns a known tier', () => {
    fc.assert(
      fc.property(
        fc.record({
          dpr: fc.double({ min: 0.5, max: 4, noNaN: true }),
          cores: fc.option(fc.integer({ min: 1, max: 64 }), { nil: undefined }),
          memoryGB: fc.option(fc.integer({ min: 1, max: 64 }), { nil: undefined }),
          mobile: fc.boolean(),
          renderer: fc.string(),
        }),
        (d) => {
          const t = detectTier(d)
          expect(Object.keys(QUALITY)).toContain(t)
          if (d.mobile) expect(t).not.toBe('high')
        },
      ),
    )
  })

  it('caps DPR per tier as specified', () => {
    expect(QUALITY.high.dpr[1]).toBe(1.75)
    expect(QUALITY.mid.dpr[1]).toBe(1.25)
    expect(QUALITY.low.dpr[1]).toBe(1)
    expect(QUALITY.low.postfx).toBe(false)
  })
})

describe('FpsGovernor', () => {
  const feed = (g: FpsGovernor, fps: number, seconds: number) => {
    const out: string[] = []
    for (let i = 0; i < fps * seconds; i++) out.push(g.sample(1000 / fps))
    return out
  }

  it('keeps a smooth scene where it is', () => {
    const g = new FpsGovernor()
    expect(feed(g, 60, 30)).not.toContain('downgrade')
    expect(g.lastFps).toBeCloseTo(60, 0)
  })

  it('downgrades a slow scene after grace + one window, then waits out the grace again', () => {
    const g = new FpsGovernor(3000, 40, 2000)
    const v = feed(g, 25, 5.2)
    expect(v.filter((x) => x === 'downgrade')).toHaveLength(1)
    const more = feed(g, 25, 4.9)
    expect(more.filter((x) => x === 'downgrade')).toHaveLength(1)
  })

  it('catches a crawling device (4 fps) but ignores a single long pause', () => {
    expect(feed(new FpsGovernor(), 4, 10)).toContain('downgrade')
    const g = new FpsGovernor()
    feed(g, 60, 3)
    expect(g.sample(5000)).toBe('measuring')
    expect(feed(g, 60, 10)).not.toContain('downgrade')
  })
})

describe('quality store', () => {
  it('downgrades one step at a time and respects a manual override', () => {
    useQuality.setState({ detected: 'high', runtime: null, override: null })
    useQuality.getState().downgrade()
    expect(effectiveTier(useQuality.getState())).toBe('mid')
    useQuality.getState().downgrade()
    useQuality.getState().downgrade()
    expect(effectiveTier(useQuality.getState())).toBe('low')
    useQuality.getState().setOverride('high')
    useQuality.getState().downgrade()
    expect(effectiveTier(useQuality.getState())).toBe('high')
  })
})

describe('makeTileableNoise', () => {
  it('is deterministic, full-range and wraps seamlessly', () => {
    const size = 64
    const a = makeTileableNoise(size, 3)
    expect(a).toEqual(makeTileableNoise(size, 3))
    for (let ch = 0; ch < 4; ch++) {
      let min = 255
      let max = 0
      let seam = 0
      let inner = 0
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const v = a[(y * size + x) * 4 + ch]
          min = Math.min(min, v)
          max = Math.max(max, v)
        }
        const px = (x: number) => a[(y * size + x) * 4 + ch]
        seam += Math.abs(px(size - 1) - px(0))
        inner += Math.abs(px(size / 2) - px(size / 2 - 1))
      }
      expect(min).toBe(0)
      expect(max).toBe(255)
      // the wrap-around step is no rougher than an ordinary neighbouring step
      expect(seam).toBeLessThan(inner * 2 + size)
    }
  })
})
