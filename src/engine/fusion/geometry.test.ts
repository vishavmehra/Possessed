import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import {
  area,
  bbox,
  chaikin,
  cumulative,
  dedupe,
  isClosedPolygon,
  orientation,
  pointInPolygon,
  polylineLength,
  resample,
  segmentsIntersect,
  selfIntersects,
  signedArea,
  withWinding,
  type Pt,
} from './geometry'

const square: Pt[] = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }]
const bowtie: Pt[] = [{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 1, y: 0 }, { x: 0, y: 1 }]

describe('polygon basics', () => {
  it('shoelace area and winding (screen space: clockwise is positive)', () => {
    expect(signedArea(square)).toBeCloseTo(1)
    expect(orientation(square)).toBe(1)
    expect(orientation([...square].reverse())).toBe(-1)
    expect(area([...square].reverse())).toBeCloseTo(1)
    expect(orientation([{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 2, y: 2 }])).toBe(0)
    expect(orientation(withWinding([...square].reverse(), 1))).toBe(1)
  })

  it('closedness rejects degenerate rings', () => {
    expect(isClosedPolygon(square)).toBe(true)
    expect(isClosedPolygon(square.slice(0, 2))).toBe(false)
    expect(isClosedPolygon([...square, square[0]])).toBe(false) // repeated closing vertex = zero-length edge
    expect(isClosedPolygon([{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 2, y: 2 }])).toBe(false) // zero area
    expect(isClosedPolygon([{ x: NaN, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }])).toBe(false)
    expect(isClosedPolygon(dedupe([...square, square[0]]))).toBe(true)
  })
})

describe('intersections', () => {
  const p = (x: number, y: number) => ({ x, y })
  it('segment cases', () => {
    expect(segmentsIntersect(p(0, 0), p(1, 1), p(0, 1), p(1, 0))).toBe(true) // X
    expect(segmentsIntersect(p(0, 0), p(1, 0), p(0, 1), p(1, 1))).toBe(false) // parallel
    expect(segmentsIntersect(p(0, 0), p(1, 0), p(1, 0), p(2, 5))).toBe(true) // shared end point
    expect(segmentsIntersect(p(0, 0), p(2, 0), p(1, 0), p(3, 0))).toBe(true) // collinear overlap
    expect(segmentsIntersect(p(0, 0), p(1, 0), p(2, 0), p(3, 0))).toBe(false) // collinear, apart
    expect(segmentsIntersect(p(0, 0), p(1, 0), p(0.5, 0), p(0.5, 1))).toBe(true) // T touch
  })

  it('self-intersection', () => {
    expect(selfIntersects(square)).toBe(false)
    expect(selfIntersects(bowtie)).toBe(true)
  })

  it('regular polygons never self-intersect; swapping two adjacent vertices of a >=5-gon does', () => {
    fc.assert(
      fc.property(fc.integer({ min: 5, max: 40 }), fc.double({ min: 0.5, max: 100, noNaN: true }), (n, r) => {
        const poly = Array.from({ length: n }, (_, i) => ({ x: r * Math.cos((2 * Math.PI * i) / n), y: r * Math.sin((2 * Math.PI * i) / n) }))
        expect(selfIntersects(poly)).toBe(false)
        expect(selfIntersects([poly[0], poly[2], poly[1], ...poly.slice(3)])).toBe(true)
      }),
    )
  })

  it('point in polygon', () => {
    expect(pointInPolygon({ x: 0.5, y: 0.5 }, square)).toBe(true)
    expect(pointInPolygon({ x: 1.5, y: 0.5 }, square)).toBe(false)
    const L: Pt[] = [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 1 }, { x: 1, y: 1 }, { x: 1, y: 2 }, { x: 0, y: 2 }]
    expect(pointInPolygon({ x: 0.5, y: 1.5 }, L)).toBe(true)
    expect(pointInPolygon({ x: 1.5, y: 1.5 }, L)).toBe(false)
  })
})

describe('polylines', () => {
  const wavy = (n: number): Pt[] => Array.from({ length: n }, (_, i) => ({ x: i / (n - 1), y: 0.5 + 0.1 * Math.sin(i) }))

  it('chaikin keeps the end points and stays inside the control hull bounds', () => {
    fc.assert(
      fc.property(fc.integer({ min: 2, max: 20 }), fc.integer({ min: 0, max: 4 }), (n, it) => {
        const pts = wavy(n)
        const out = chaikin(pts, it)
        expect(out[0]).toEqual(pts[0])
        expect(out[out.length - 1]).toEqual(pts[pts.length - 1])
        const a = bbox(pts)
        const b = bbox(out)
        expect(b.minX).toBeGreaterThanOrEqual(a.minX - 1e-12)
        expect(b.maxX).toBeLessThanOrEqual(a.maxX + 1e-12)
        expect(b.minY).toBeGreaterThanOrEqual(a.minY - 1e-12)
        expect(b.maxY).toBeLessThanOrEqual(a.maxY + 1e-12)
      }),
    )
  })

  it('resample returns n points, pinned ends, and even arc-length spacing', () => {
    fc.assert(
      fc.property(fc.integer({ min: 2, max: 15 }), fc.integer({ min: 2, max: 60 }), (m, n) => {
        const pts = wavy(m)
        const out = resample(pts, n)
        expect(out).toHaveLength(n)
        expect(out[0]).toEqual(pts[0])
        expect(out[n - 1]).toEqual(pts[m - 1])
      }),
    )
    const line: Pt[] = [{ x: 0, y: 0 }, { x: 3, y: 4 }, { x: 6, y: 8 }]
    const out = resample(line, 11)
    const cum = cumulative(out)
    for (let i = 1; i < out.length; i++) expect(cum[i] - cum[i - 1]).toBeCloseTo(polylineLength(line) / 10, 9)
  })
})
