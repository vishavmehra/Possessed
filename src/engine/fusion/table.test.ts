import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { TABLE_NODES, fusedPlacement, parentPlacement, seamCentroid } from './table'

const size = fc.record({ w: fc.integer({ min: 40, max: 2000 }), h: fc.integer({ min: 40, max: 2000 }) })
const seam = fc.array(fc.record({ x: fc.double({ min: 0, max: 1, noNaN: true }), y: fc.double({ min: 0, max: 1, noNaN: true }) }), { minLength: 2, maxLength: 64 })

describe('table placement', () => {
  it('a parent stands on its slot: bottom-centre on the platform, aspect kept, never wider than the platform', () => {
    fc.assert(
      fc.property(size, fc.constantFrom(TABLE_NODES.slot_A, TABLE_NODES.slot_B), (s, slot) => {
        const p = parentPlacement(s, slot)
        expect(p.center[0]).toBeCloseTo(slot[0], 10)
        expect(p.center[1] - p.height / 2).toBeCloseTo(slot[1], 10)
        expect(p.width / p.height).toBeCloseTo(s.w / s.h, 8)
        expect(p.width).toBeLessThanOrEqual(0.62 + 1e-9)
        expect(p.height).toBeLessThanOrEqual(0.55 + 1e-9)
        expect(p.frame).toEqual([p.width, p.height])
      }),
    )
  })

  it('the fused creature is placed so the middle of its seam lands exactly on seam_focus (y flips from image space to world)', () => {
    fc.assert(
      fc.property(size, seam, (s, path) => {
        const p = fusedPlacement(s, path)
        const c = seamCentroid(path)
        const world = [p.center[0] + (c.x - 0.5) * p.width, p.center[1] + (0.5 - c.y) * p.height, p.center[2]]
        expect(world[0]).toBeCloseTo(TABLE_NODES.seam_focus[0], 9)
        expect(world[1]).toBeCloseTo(TABLE_NODES.seam_focus[1], 9)
        expect(world[2]).toBeCloseTo(TABLE_NODES.seam_focus[2], 9)
        expect(p.width / p.height).toBeCloseTo(s.w / s.h, 8)
      }),
    )
  })

  it('a horizontal seam at 40% from the top sits above the plane centre', () => {
    const p = fusedPlacement({ w: 500, h: 1000 }, [{ x: 0, y: 0.4 }, { x: 1, y: 0.4 }])
    expect(p.center[1]).toBeLessThan(TABLE_NODES.seam_focus[1]) // plane centre is BELOW the seam (seam is in the upper part)
    expect(p.center[1]).toBeCloseTo(1.5 - 0.1 * p.height, 10)
  })
})
