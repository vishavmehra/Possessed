import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { flipFrom, photoRect, PHOTO_FILL, specimenRect } from './geometry'

const dim = fc.integer({ min: 40, max: 4000 })

describe('summon stage geometry', () => {
  it('property: the photo stays inside the stage, centred, at most PHOTO_FILL of the shorter side', () => {
    fc.assert(
      fc.property(dim, dim, dim, dim, (iw, ih, sw, sh) => {
        const r = photoRect({ w: iw, h: ih }, { w: sw, h: sh })
        expect(r.x).toBeGreaterThanOrEqual(0)
        expect(r.y).toBeGreaterThanOrEqual(0)
        expect(r.x + r.w).toBeLessThanOrEqual(sw + 1e-6)
        expect(r.y + r.h).toBeLessThanOrEqual(sh + 1e-6)
        expect(Math.abs(r.x + r.w / 2 - sw / 2)).toBeLessThan(1e-6)
        expect(Math.abs(r.w / r.h - iw / ih)).toBeLessThan(1e-6 * (iw / ih) + 1e-9)
        const short = Math.min(sw, sh)
        if (short * (1 - PHOTO_FILL) / 2 >= 12) expect(Math.min(r.w, r.h)).toBeLessThanOrEqual(short * PHOTO_FILL + 1e-6)
      }),
    )
  })

  it('property: the FLIP offsets put the scaled specimen exactly on the product (bottom-centre origin)', () => {
    fc.assert(
      fc.property(dim, dim, dim, dim, fc.integer({ min: 10, max: 900 }), fc.integer({ min: 10, max: 900 }), (cw, ch, sw, sh, fx, fy) => {
        const to = specimenRect({ w: cw, h: ch }, { w: sw, h: sh }, 0.76)
        const k = 0.3 + (fx % 7) / 10
        const from = { x: fx, y: fy, w: to.w * k, h: to.h * k }
        const f = flipFrom(from, to)
        // apply: scale s about (to.x + to.w/2, to.y + to.h), then translate by (x, y)
        const left = to.x + to.w / 2 - (to.w * f.s) / 2 + f.x
        const bottom = to.y + to.h + f.y
        expect(f.s).toBeCloseTo(k, 9)
        expect(left).toBeCloseTo(from.x, 6)
        expect(bottom).toBeCloseTo(from.y + from.h, 6)
      }),
    )
  })
})
