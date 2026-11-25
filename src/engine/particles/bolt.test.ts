import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { generateBolt, strikeEnvelope, MAX_RESTRIKES, LEADER_END, type Vec3 } from './bolt'

const coord = fc.double({ min: -6, max: 6, noNaN: true, noDefaultInfinity: true })
const vec = fc.tuple(coord, coord, coord) as fc.Arbitrary<Vec3>
const endpoints = fc
  .tuple(vec, vec)
  .filter(([a, b]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) > 0.05)
const opts = fc.record({
  seed: fc.integer({ min: 0, max: 1_000_000 }),
  generations: fc.integer({ min: 1, max: 7 }),
  branchChance: fc.double({ min: 0, max: 1, noNaN: true }),
  maxDepth: fc.integer({ min: 0, max: 3 }),
  maxBranches: fc.integer({ min: 0, max: 12 }),
})

describe('generateBolt', () => {
  it('is deterministic for a seed', () => {
    fc.assert(
      fc.property(endpoints, opts, ([a, b], o) => {
        expect(generateBolt(a, b, o)).toEqual(generateBolt(a, b, o))
      }),
      { numRuns: 60 },
    )
  })

  it('different seeds give different channels', () => {
    const a = generateBolt([0, 3, 0], [0, 0, 0], { seed: 1 })
    const b = generateBolt([0, 3, 0], [0, 0, 0], { seed: 2 })
    expect(a.paths[0].points).not.toEqual(b.paths[0].points)
  })

  it('trunk connects from → to exactly, branches attach to a parent vertex, t is monotonic', () => {
    fc.assert(
      fc.property(endpoints, opts, ([from, to], o) => {
        const bolt = generateBolt(from, to, o)
        const trunk = bolt.paths[0]
        expect(trunk.depth).toBe(0)
        expect(trunk.points).toHaveLength(2 ** o.generations + 1)
        expect(trunk.points[0]).toEqual([...from])
        expect(trunk.points[trunk.points.length - 1]).toEqual([...to])
        expect(trunk.t[0]).toBe(0)
        expect(trunk.t[trunk.t.length - 1]).toBe(1)
        expect(bolt.paths.length - 1).toBeLessThanOrEqual(o.maxBranches)
        for (const [i, p] of bolt.paths.entries()) {
          for (const pt of p.points) expect(pt.every(Number.isFinite)).toBe(true)
          for (let k = 1; k < p.t.length; k++) expect(p.t[k]).toBeGreaterThanOrEqual(p.t[k - 1])
          if (i === 0) continue
          expect(p.parent).toBeGreaterThanOrEqual(0)
          expect(p.parent).toBeLessThan(i)
          expect(p.depth).toBe(bolt.paths[p.parent].depth + 1)
          expect(p.depth).toBeLessThanOrEqual(o.maxDepth)
          const parent = bolt.paths[p.parent]
          const at = parent.points.findIndex((q) => q[0] === p.points[0][0] && q[1] === p.points[0][1] && q[2] === p.points[0][2])
          expect(at).toBeGreaterThan(0)
          expect(p.t[0]).toBeCloseTo(parent.t[at], 9)
        }
        expect(bolt.tMax).toBeGreaterThanOrEqual(1)
      }),
      { numRuns: 120 },
    )
  })
})

describe('strikeEnvelope', () => {
  const sample = (restrikes: number, n = 4000) =>
    Array.from({ length: n + 1 }, (_, i) => ({ ...strikeEnvelope(i / n, restrikes) }))

  it('is dark at both ends and bounded', () => {
    for (const r of [0, 1, 2, 5]) {
      const s = sample(r)
      expect(s[0].brightness).toBe(0)
      expect(s[s.length - 1].brightness).toBe(0)
      for (const x of s) {
        expect(x.brightness).toBeGreaterThanOrEqual(0)
        expect(x.brightness).toBeLessThanOrEqual(1)
        expect(x.flash).toBeGreaterThanOrEqual(0)
        expect(x.flash).toBeLessThanOrEqual(1)
      }
    }
  })

  it('never produces more than 3 flashes per strike (photosensitivity cap)', () => {
    for (const r of [0, 1, 2, 3, 9]) {
      const s = sample(r).map((x) => x.brightness)
      let peaks = 0
      for (let i = 1; i < s.length - 1; i++) if (s[i] > 0.5 && s[i] >= s[i - 1] && s[i] > s[i + 1]) peaks++
      expect(peaks).toBe(1 + Math.min(r, MAX_RESTRIKES))
      expect(peaks).toBeLessThanOrEqual(3)
    }
  })

  it('leader grows monotonically and the variant only steps forward', () => {
    const s = sample(2)
    for (let i = 1; i < s.length; i++) {
      expect(s[i].leader).toBeGreaterThanOrEqual(s[i - 1].leader)
      expect(s[i].variant).toBeGreaterThanOrEqual(s[i - 1].variant)
    }
    expect(strikeEnvelope(LEADER_END / 2).leader).toBeCloseTo(0.5)
    expect(s[s.length - 1].variant).toBe(2)
  })

  it('writes into the provided object (no allocation per frame)', () => {
    const out = { leader: 0, brightness: 0, variant: 0, flash: 0, branches: 0 }
    expect(strikeEnvelope(0.3, 2, out)).toBe(out)
  })
})
