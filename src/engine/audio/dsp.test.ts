import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import {
  MAX_PITCH,
  MIN_GAIN,
  MIN_PITCH,
  NOISE_RMS,
  adsrEnvelope,
  applyBreakpoints,
  clamp,
  clampPitch,
  dbToGain,
  duckGainFor,
  evalEnvelope,
  gainToDb,
  generateImpulse,
  generateLoopableNoise,
  generateNoise,
  intensityGain,
  makeDistortionCurve,
  mulberry32,
  nextGapSeconds,
  percEnvelope,
  semitoneRatio,
  type NoiseKind,
} from './dsp'
import { FakeParam } from './testing/fakeAudio'

const rms = (d: Float32Array) => Math.sqrt(d.reduce((s, v) => s + v * v, 0) / d.length)

describe('basic maths', () => {
  it('semitoneRatio: 12 semitones is an octave, inverse is symmetric', () => {
    expect(semitoneRatio(12)).toBeCloseTo(2, 10)
    expect(semitoneRatio(-12)).toBeCloseTo(0.5, 10)
    fc.assert(fc.property(fc.double({ min: -24, max: 24, noNaN: true }), (s) => Math.abs(semitoneRatio(s) * semitoneRatio(-s) - 1) < 1e-9))
  })

  it('dB <-> gain round-trips', () => {
    fc.assert(fc.property(fc.double({ min: -80, max: 12, noNaN: true }), (db) => Math.abs(gainToDb(dbToGain(db)) - db) < 1e-6))
  })

  it('mulberry32 is deterministic and stays in [0, 1)', () => {
    const a = mulberry32(42)
    const b = mulberry32(42)
    for (let i = 0; i < 1000; i++) {
      const x = a()
      expect(x).toBe(b())
      expect(x).toBeGreaterThanOrEqual(0)
      expect(x).toBeLessThan(1)
    }
  })

  it('intensityGain is monotone, 0 dB at 1, -18 dB at 0, and clamps its input', () => {
    expect(intensityGain(1)).toBeCloseTo(1, 10)
    expect(gainToDb(intensityGain(0))).toBeCloseTo(-18, 6)
    expect(intensityGain(5)).toBe(intensityGain(1))
    expect(intensityGain(-5)).toBe(intensityGain(0))
    fc.assert(
      fc.property(fc.double({ min: 0, max: 1, noNaN: true }), fc.double({ min: 0, max: 1, noNaN: true }), (a, b) => {
        const [lo, hi] = a <= b ? [a, b] : [b, a]
        return intensityGain(lo) <= intensityGain(hi) + 1e-12
      }),
    )
  })

  it('clampPitch bounds any input, including NaN/Infinity', () => {
    fc.assert(
      fc.property(fc.double(), (p) => {
        const c = clampPitch(p)
        return c >= MIN_PITCH && c <= MAX_PITCH
      }),
    )
    expect(clampPitch(Number.NaN)).toBe(1)
  })
})

describe('envelopes', () => {
  const spec = fc.record({
    peak: fc.double({ min: 0.001, max: 1, noNaN: true }),
    attack: fc.double({ min: 0, max: 3, noNaN: true }),
    dur: fc.double({ min: 0.005, max: 4, noNaN: true }),
    t0: fc.double({ min: 0, max: 10, noNaN: true }),
    curve: fc.constantFrom('exp' as const, 'lin' as const),
  })

  it('percEnvelope: ordered, strictly positive, bounded by [floor, peak], hits the peak and ends at the floor', () => {
    fc.assert(
      fc.property(spec, ({ t0, ...s }) => {
        const pts = percEnvelope(s, t0)
        const peak = Math.max(s.peak, MIN_GAIN)
        for (let i = 1; i < pts.length; i++) expect(pts[i].t).toBeGreaterThanOrEqual(pts[i - 1].t)
        for (const p of pts) {
          expect(Number.isFinite(p.t) && Number.isFinite(p.v)).toBe(true)
          expect(p.v).toBeGreaterThanOrEqual(MIN_GAIN)
        }
        const end = pts[pts.length - 1]
        expect(evalEnvelope(pts, end.t)).toBeCloseTo(MIN_GAIN, 9)
        expect(evalEnvelope(pts, t0 - 1)).toBeCloseTo(MIN_GAIN, 9)
        expect(evalEnvelope(pts, pts[1].t)).toBeCloseTo(peak, 9)
        for (let k = 0; k <= 20; k++) {
          const v = evalEnvelope(pts, t0 + ((end.t - t0) * k) / 20)
          expect(v).toBeGreaterThanOrEqual(MIN_GAIN - 1e-12)
          expect(v).toBeLessThanOrEqual(peak + 1e-12)
        }
      }),
      { numRuns: 200 },
    )
  })

  it('percEnvelope: decay after the peak never increases', () => {
    fc.assert(
      fc.property(spec, ({ t0, ...s }) => {
        const pts = percEnvelope(s, t0)
        const a = pts[1].t
        const b = pts[2].t
        let prev = Infinity
        for (let k = 0; k <= 30; k++) {
          const v = evalEnvelope(pts, a + ((b - a) * k) / 30)
          expect(v).toBeLessThanOrEqual(prev + 1e-12)
          prev = v
        }
      }),
      { numRuns: 100 },
    )
  })

  it('adsrEnvelope: bounded, holds the sustain level, returns to the floor', () => {
    fc.assert(
      fc.property(
        fc.record({
          peak: fc.double({ min: 0.01, max: 1, noNaN: true }),
          attack: fc.double({ min: 0.001, max: 1, noNaN: true }),
          decay: fc.double({ min: 0.001, max: 1, noNaN: true }),
          sustain: fc.double({ min: 0, max: 1, noNaN: true }),
          hold: fc.double({ min: 0, max: 2, noNaN: true }),
          release: fc.double({ min: 0.001, max: 2, noNaN: true }),
        }),
        (s) => {
          const pts = adsrEnvelope(s, 0)
          const sustainLevel = Math.max(s.peak * s.sustain, MIN_GAIN)
          const mid = (pts[2].t + pts[3].t) / 2
          expect(evalEnvelope(pts, mid)).toBeCloseTo(sustainLevel, 9)
          expect(evalEnvelope(pts, pts[pts.length - 1].t)).toBeCloseTo(MIN_GAIN, 9)
          for (let k = 0; k <= 40; k++) {
            const v = evalEnvelope(pts, (pts[pts.length - 1].t * k) / 40)
            expect(v).toBeLessThanOrEqual(s.peak + 1e-12)
            expect(v).toBeGreaterThanOrEqual(MIN_GAIN - 1e-12)
          }
        },
      ),
      { numRuns: 100 },
    )
  })

  it('applyBreakpoints schedules valid automation (strict fake param rejects exp ramps to/from <= 0)', () => {
    fc.assert(
      fc.property(spec, ({ t0, ...s }) => {
        const p = new FakeParam('gain', 0)
        expect(() => applyBreakpoints(p, percEnvelope(s, t0))).not.toThrow()
        expect(p.events.length).toBe(3)
      }),
    )
  })

  it('the fake param really is strict (guards against a vacuous test)', () => {
    const p = new FakeParam('gain', 0)
    expect(() => p.exponentialRampToValueAtTime(0, 1)).toThrow(RangeError)
    p.setValueAtTime(0, 0)
    expect(() => p.exponentialRampToValueAtTime(1, 1)).toThrow(RangeError)
  })
})

describe('noise', () => {
  const kinds: NoiseKind[] = ['white', 'pink', 'brown']

  it.each(kinds)('%s noise: finite, in [-1, 1], at the documented RMS', (kind) => {
    const d = generateNoise(kind, 44100, mulberry32(3))
    expect(d.length).toBe(44100)
    expect(d.every((v) => Number.isFinite(v) && Math.abs(v) <= 1)).toBe(true)
    expect(rms(d)).toBeGreaterThan(NOISE_RMS - 0.04)
    expect(rms(d)).toBeLessThan(NOISE_RMS + 0.01)
  })

  it('white noise is roughly zero-mean; brown noise is much smoother than white', () => {
    const w = generateNoise('white', 20000, mulberry32(9))
    const b = generateNoise('brown', 20000, mulberry32(9))
    expect(Math.abs(w.reduce((s, v) => s + v, 0) / w.length)).toBeLessThan(0.02)
    const diff = (d: Float32Array) => d.reduce((s, v, i) => (i ? s + Math.abs(v - d[i - 1]) : s), 0) / d.length
    expect(diff(b)).toBeLessThan(diff(w) / 5)
  })

  it('loopable noise has no click at the loop point (seam jump is no bigger than ordinary sample steps)', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const L = 22050
      const d = generateLoopableNoise('brown', L, mulberry32(seed), 1024)
      expect(d.length).toBe(L)
      let sum = 0
      for (let i = 1; i < L; i++) sum += Math.abs(d[i] - d[i - 1])
      const typical = sum / (L - 1)
      expect(Math.abs(d[0] - d[L - 1])).toBeLessThan(typical * 8)
      expect(d.every((v) => Number.isFinite(v) && Math.abs(v) <= 1)).toBe(true)
    }
  })
})

describe('generateImpulse', () => {
  const sr = 22050

  it('has the requested length and channel count, is finite, and decays', () => {
    const ir = generateImpulse(sr, 1.3, mulberry32(7))
    expect(ir).toHaveLength(2)
    for (const ch of ir) {
      expect(ch.length).toBe(Math.floor(sr * 1.3))
      expect(ch.every(Number.isFinite)).toBe(true)
      const q = Math.floor(ch.length / 4)
      const e = (a: number, b: number) => ch.slice(a, b).reduce((s, v) => s + v * v, 0)
      expect(e(0, q)).toBeGreaterThan(e(3 * q, 4 * q) * 20)
    }
  })

  it('respects the pre-delay (silence before the first reflection) and decorrelates channels', () => {
    const ir = generateImpulse(sr, 1, mulberry32(7), { preDelaySec: 0.02 })
    const pre = Math.floor(sr * 0.02)
    for (const ch of ir) expect(ch.slice(0, pre).every((v) => v === 0)).toBe(true)
    expect(ir[0].some((v, i) => v !== ir[1][i])).toBe(true)
  })
})

describe('makeDistortionCurve', () => {
  it('is bounded, odd-symmetric and monotone for any drive', () => {
    // plain booleans in the hot loop (thousands of expect() calls made this time out on a loaded machine)
    fc.assert(
      fc.property(fc.double({ min: 0.5, max: 30, noNaN: true }), (drive) => {
        const c = makeDistortionCurve(drive)
        const n = c.length
        for (let i = 0; i < n; i++) {
          if (Math.abs(c[i]) > 1 + 1e-6) return false
          if (Math.abs(c[i] + c[n - 1 - i]) > 1e-5) return false
          if (i && c[i] < c[i - 1] - 1e-9) return false
        }
        return true
      }),
    )
  })
})

describe('ducking and scheduling helpers', () => {
  it('duckGainFor: no ducks = unity, the deepest duck wins, never fully silent', () => {
    expect(duckGainFor([])).toBe(1)
    expect(duckGainFor([0.3, 0.6, 0.1])).toBeCloseTo(0.4, 10)
    fc.assert(
      fc.property(fc.array(fc.double({ min: -1, max: 2, noNaN: true }), { maxLength: 8 }), (depths) => {
        const g = duckGainFor(depths)
        return g >= 0.05 - 1e-12 && g <= 1
      }),
    )
  })

  it('nextGapSeconds is always positive and inside the requested window', () => {
    fc.assert(
      fc.property(fc.double({ min: 0.1, max: 60, noNaN: true }), fc.double({ min: 0.1, max: 120, noNaN: true }), fc.integer(), (a, b, seed) => {
        const g = nextGapSeconds(a, b, mulberry32(seed))
        const lo = Math.min(a, b)
        const hi = Math.max(a, b)
        return g > 0 && g >= lo - 1e-9 && g <= hi + 1e-9
      }),
    )
  })

  it('clamp', () => {
    expect(clamp(5, 0, 1)).toBe(1)
    expect(clamp(-5, 0, 1)).toBe(0)
    expect(clamp(0.5, 0, 1)).toBe(0.5)
  })
})
