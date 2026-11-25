import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import {
  circleIntersectsRect,
  closestPointOnRect,
  diffLit,
  distanceToRect,
  litItems,
  moveLight,
  rectCenter,
  smoothToward,
  toLocalRect,
  type LightDirection,
  type Rect,
} from './ghostLight'

const R: Rect = { x: 100, y: 50, width: 80, height: 40 } // spans x 100..180, y 50..90

describe('closestPointOnRect / distanceToRect', () => {
  it('returns the point itself when inside', () => {
    expect(closestPointOnRect({ x: 120, y: 60 }, R)).toEqual({ x: 120, y: 60 })
    expect(distanceToRect({ x: 120, y: 60 }, R)).toBe(0)
  })
  it('clamps to an edge or a corner', () => {
    expect(closestPointOnRect({ x: 90, y: 70 }, R)).toEqual({ x: 100, y: 70 })
    expect(closestPointOnRect({ x: 200, y: 100 }, R)).toEqual({ x: 180, y: 90 })
    expect(distanceToRect({ x: 90, y: 40 }, R)).toBeCloseTo(Math.hypot(10, 10), 10)
  })
})

describe('circleIntersectsRect', () => {
  it('centre inside always hits, whatever the radius', () => {
    expect(circleIntersectsRect({ x: 140, y: 70 }, 0, R)).toBe(true)
    expect(circleIntersectsRect({ x: 140, y: 70 }, 500, R)).toBe(true)
  })
  it('a circle outside hits only once the radius reaches the nearest edge (inclusive)', () => {
    const c = { x: 60, y: 70 } // 40 px left of the rect
    expect(circleIntersectsRect(c, 39.99, R)).toBe(false)
    expect(circleIntersectsRect(c, 40, R)).toBe(true)
    expect(circleIntersectsRect(c, 41, R)).toBe(true)
  })
  it('corner case: the circle must reach the CORNER, not the bounding box', () => {
    const c = { x: 90, y: 40 } // diagonal distance sqrt(200) ~ 14.14 from corner (100,50)
    expect(circleIntersectsRect(c, 10, R)).toBe(false) // inside the expanded bounding box but not touching
    expect(circleIntersectsRect(c, 14.2, R)).toBe(true)
  })
  it('rejects degenerate input: empty rect, negative / non-finite radius, NaN centre', () => {
    expect(circleIntersectsRect({ x: 5, y: 5 }, 10, { x: 0, y: 0, width: 0, height: 10 })).toBe(false)
    expect(circleIntersectsRect({ x: 5, y: 5 }, 10, { x: 0, y: 0, width: 10, height: -1 })).toBe(false)
    expect(circleIntersectsRect({ x: 140, y: 70 }, -1, R)).toBe(false)
    expect(circleIntersectsRect({ x: 140, y: 70 }, NaN, R)).toBe(false)
    expect(circleIntersectsRect({ x: 140, y: 70 }, Infinity, R)).toBe(false)
    expect(circleIntersectsRect({ x: NaN, y: 70 }, 100, R)).toBe(false)
  })

  const rectArb = fc.record({
    x: fc.double({ min: -500, max: 500, noNaN: true }),
    y: fc.double({ min: -500, max: 500, noNaN: true }),
    width: fc.double({ min: 1, max: 300, noNaN: true }),
    height: fc.double({ min: 1, max: 300, noNaN: true }),
  })
  const pt = fc.record({ x: fc.double({ min: -800, max: 800, noNaN: true }), y: fc.double({ min: -800, max: 800, noNaN: true }) })

  it('property: hit <=> distance <= radius; monotonic in radius; centre-inside always hits', () => {
    fc.assert(
      fc.property(rectArb, pt, fc.double({ min: 0, max: 600, noNaN: true }), (rect, c, r) => {
        const d = distanceToRect(c, rect)
        expect(circleIntersectsRect(c, r, rect)).toBe(d <= r)
        if (circleIntersectsRect(c, r, rect)) expect(circleIntersectsRect(c, r + 10, rect)).toBe(true)
        const inside = c.x >= rect.x && c.x <= rect.x + rect.width && c.y >= rect.y && c.y <= rect.y + rect.height
        if (inside) expect(circleIntersectsRect(c, 0, rect)).toBe(true)
      }),
    )
  })

  it('property: the closest point is inside the rect and no other rect point is closer to the centre', () => {
    fc.assert(
      fc.property(rectArb, pt, fc.double({ min: 0, max: 1, noNaN: true }), fc.double({ min: 0, max: 1, noNaN: true }), (rect, c, u, v) => {
        const cp = closestPointOnRect(c, rect)
        expect(cp.x).toBeGreaterThanOrEqual(rect.x)
        expect(cp.x).toBeLessThanOrEqual(rect.x + rect.width)
        expect(cp.y).toBeGreaterThanOrEqual(rect.y)
        expect(cp.y).toBeLessThanOrEqual(rect.y + rect.height)
        const other = { x: rect.x + u * rect.width, y: rect.y + v * rect.height }
        expect(Math.hypot(c.x - cp.x, c.y - cp.y)).toBeLessThanOrEqual(Math.hypot(c.x - other.x, c.y - other.y) + 1e-9)
      }),
    )
  })
})

describe('litItems', () => {
  const items = [
    { id: 'mug', rect: { x: 0, y: 0, width: 100, height: 100 } },
    { id: 'lamp', rect: { x: 300, y: 0, width: 100, height: 100 } },
    { id: 'shoe', rect: { x: 150, y: 0, width: 100, height: 100 } },
    { id: 'hidden', rect: { x: 0, y: 0, width: 0, height: 0 } },
  ]
  it('returns nothing when the light is off (radius <= 0)', () => {
    expect(litItems(items, { x: 50, y: 50 }, 0)).toEqual([])
    expect(litItems(items, { x: 50, y: 50 }, -5)).toEqual([])
  })
  it('lights every touched item, nearest first, ignoring zero-area items', () => {
    const lit = litItems(items, { x: 120, y: 50 }, 40)
    expect(lit.map((l) => l.id)).toEqual(['mug', 'shoe']) // mug 20px, shoe 30px away
    expect(lit[0].distance).toBe(20)
  })
  it('breaks distance ties by id for a deterministic order', () => {
    const tied = [
      { id: 'b', rect: { x: 100, y: 0, width: 10, height: 10 } },
      { id: 'a', rect: { x: -20, y: 0, width: 10, height: 10 } },
    ]
    expect(litItems(tied, { x: 40, y: 5 }, 200).map((l) => l.id)).toEqual(['a', 'b'])
  })
})

describe('diffLit', () => {
  it('reports entered / left ids and whether anything changed', () => {
    expect(diffLit(new Set(['a', 'b']), new Set(['b', 'c']))).toEqual({ entered: ['c'], left: ['a'], changed: true })
    expect(diffLit(new Set(['a']), new Set(['a']))).toEqual({ entered: [], left: [], changed: false })
    expect(diffLit(new Set(), new Set())).toEqual({ entered: [], left: [], changed: false })
  })
})

describe('moveLight (keyboard)', () => {
  const bounds = { width: 400, height: 300 }
  it('moves by one step in each direction', () => {
    expect(moveLight({ x: 100, y: 100 }, 'left', 40, bounds)).toEqual({ x: 60, y: 100 })
    expect(moveLight({ x: 100, y: 100 }, 'right', 40, bounds)).toEqual({ x: 140, y: 100 })
    expect(moveLight({ x: 100, y: 100 }, 'up', 40, bounds)).toEqual({ x: 100, y: 60 })
    expect(moveLight({ x: 100, y: 100 }, 'down', 40, bounds)).toEqual({ x: 100, y: 140 })
  })
  it('property: never leaves the container', () => {
    fc.assert(
      fc.property(
        fc.double({ min: -100, max: 600, noNaN: true }),
        fc.double({ min: -100, max: 500, noNaN: true }),
        fc.constantFrom<LightDirection>('left', 'right', 'up', 'down'),
        fc.double({ min: 0, max: 1000, noNaN: true }),
        (x, y, dir, step) => {
          const p = moveLight({ x, y }, dir, step, bounds)
          expect(p.x).toBeGreaterThanOrEqual(0)
          expect(p.x).toBeLessThanOrEqual(bounds.width)
          expect(p.y).toBeGreaterThanOrEqual(0)
          expect(p.y).toBeLessThanOrEqual(bounds.height)
        },
      ),
    )
  })
})

describe('smoothToward', () => {
  it('moves toward the target without overshooting, and converges', () => {
    let v = 0
    for (let i = 0; i < 200; i++) {
      const n = smoothToward(v, 100, 16, 70)
      expect(n).toBeGreaterThanOrEqual(v)
      expect(n).toBeLessThanOrEqual(100)
      v = n
    }
    expect(v).toBeCloseTo(100, 3)
  })
  it('is frame-rate independent: two 8 ms steps equal one 16 ms step', () => {
    const one = smoothToward(0, 100, 16, 70)
    const two = smoothToward(smoothToward(0, 100, 8, 70), 100, 8, 70)
    expect(two).toBeCloseTo(one, 8)
  })
  it('snaps when tau <= 0 and holds when dt <= 0', () => {
    expect(smoothToward(0, 100, 16, 0)).toBe(100)
    expect(smoothToward(5, 100, 0, 70)).toBe(5)
  })
})

describe('toLocalRect / rectCenter', () => {
  it('translates a viewport rect into container space', () => {
    expect(toLocalRect({ left: 210, top: 130, width: 50, height: 20 }, { left: 200, top: 100 })).toEqual({
      x: 10,
      y: 30,
      width: 50,
      height: 20,
    })
    expect(rectCenter({ x: 10, y: 30, width: 50, height: 20 })).toEqual({ x: 35, y: 40 })
  })
})
