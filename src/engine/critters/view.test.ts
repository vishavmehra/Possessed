import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { mulberry32 } from '@/engine/particles/rng'
import { addThread, createSilk, cullSilk, reanchorSilk, type Rect } from './silk'
import { pushOut, rectDist, toPage, toPageRect, toView, viewportScale } from './view'

const coord = fc.double({ min: -5000, max: 5000, noNaN: true })
const scroll = fc.double({ min: 0, max: 20000, noNaN: true })
const size = fc.double({ min: 1, max: 1200, noNaN: true })

describe('page and viewport coordinates', () => {
  it('a page box measured at any scroll is the same box, and draws where the element is on screen', () => {
    fc.assert(
      fc.property(coord, coord, size, size, scroll, scroll, scroll, (px, py, w, h, sx, sy, sy2) => {
        // the element lives at (px, py) on the page; at scroll (sx, sy) the browser reports it at page - scroll
        const page = toPageRect({ left: px - sx, top: py - sy, width: w, height: h }, sx, sy, 3)
        const again = toPageRect({ left: px - sx, top: py - sy2, width: w, height: h }, sx, sy2, 3)
        expect(page.x).toBeCloseTo(px, 6)
        expect(page.y).toBeCloseTo(py, 6)
        expect(again.y).toBeCloseTo(page.y, 6)
        expect([page.w, page.h, page.id]).toEqual([w, h, 3])
        // a thread pinned at a point of that element is drawn exactly where the element is on screen, at any scroll
        const v = toView(page.x + w * 0.3, page.y, sx, sy2, { x: 0, y: 0 })
        expect(v.x).toBeCloseTo(px - sx + w * 0.3, 6)
        expect(v.y).toBeCloseTo(py - sy2, 6)
        // and pointer client coordinates round-trip through page space
        const p = toPage(v.x, v.y, sx, sy2, { x: 0, y: 0 })
        const back = toView(p.x, p.y, sx, sy2, { x: 0, y: 0 })
        expect(back.x).toBeCloseTo(v.x, 6)
        expect(back.y).toBeCloseTo(v.y, 6)
      }),
      { numRuns: 500 },
    )
  })

  it('pushOut leaves a point off every keep-out box when the stage has room, and always on the stage', () => {
    const rect = fc.record({ x: fc.double({ min: 0, max: 900, noNaN: true }), y: fc.double({ min: 0, max: 600, noNaN: true }), w: fc.double({ min: 5, max: 200, noNaN: true }), h: fc.double({ min: 5, max: 120, noNaN: true }) })
    fc.assert(
      fc.property(fc.array(rect, { maxLength: 3 }), fc.double({ min: 0, max: 1000, noNaN: true }), fc.double({ min: 0, max: 700, noNaN: true }), (rects, x, y) => {
        const stage = { x: -200, y: -200, w: 1400, h: 1100 }
        const p = pushOut({ x, y }, [rects], [10], stage)
        expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true)
        expect(p.x >= stage.x - 1 && p.x <= stage.x + stage.w + 1 && p.y >= stage.y - 1 && p.y <= stage.y + stage.h + 1).toBe(true)
        // one box always has a free exit on this roomy stage
        if (rects.length === 1) expect(rectDist(rects[0], p.x, p.y)).toBeGreaterThanOrEqual(10)
      }),
      { numRuns: 500 },
    )
  })

  it('sizes critters to the viewport: full on desktop, about half on a phone, monotone', () => {
    expect(viewportScale(1440)).toBeCloseTo(1.6, 2)
    const phone = viewportScale(390) / viewportScale(1440)
    expect(phone).toBeGreaterThan(0.5)
    expect(phone).toBeLessThan(0.6)
    fc.assert(fc.property(fc.double({ min: 200, max: 4000, noNaN: true }), fc.double({ min: 0, max: 500, noNaN: true }), (a, d) => viewportScale(a + d) >= viewportScale(a)))
  })
})

type Op =
  | { k: 'thread'; ra: number; rb: number; x: number; y: number }
  | { k: 'anchors'; keep: number; dx: number; dy: number; grow: number; fresh: number }
  | { k: 'cull'; oy: number }

describe('silk pinned to page elements', () => {
  const op: fc.Arbitrary<Op> = fc.oneof(
    fc.record({ k: fc.constant('thread' as const), ra: fc.integer({ min: -1, max: 12 }), rb: fc.integer({ min: -1, max: 12 }), x: coord, y: coord }),
    fc.record({ k: fc.constant('anchors' as const), keep: fc.integer({ min: 0, max: 255 }), dx: fc.double({ min: -300, max: 300, noNaN: true }), dy: fc.double({ min: -300, max: 300, noNaN: true }), grow: fc.double({ min: 0.9, max: 1.1, noNaN: true }), fresh: fc.integer({ min: 0, max: 3 }) }),
    fc.record({ k: fc.constant('cull' as const), oy: fc.double({ min: -3000, max: 3000, noNaN: true }) }),
  )

  it('never exceeds the thread cap, never keeps a thread on a removed element, and moves pinned ends with their element', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 40 }), fc.array(op, { maxLength: 60 }), (cap, ops) => {
        const silk = createSilk(cap, 2)
        const rng = mulberry32(1)
        let nextId = 8
        let anchors: Rect[] = Array.from({ length: 8 }, (_, i) => ({ x: i * 120, y: i * 90, w: 100, h: 40, id: i }))
        let time = 0
        for (const o of ops) {
          time += 0.1
          if (o.k === 'thread') {
            // pin each end on the border of its element (or the bare wall)
            const at = (ref: number) => {
              const r = anchors.find((a) => a.id === ref)
              return r ? { x: r.x + r.w * rng(), y: r.y, ref } : { x: o.x, y: o.y, ref: -1 }
            }
            const a = at(o.ra)
            const b = at(o.rb)
            addThread(silk, { ax: a.x, ay: a.y, bx: b.x, by: b.y, slack: 0.02, born: time, life: 30, grow: 1, discA: true, discB: true, ra: a.ref, rb: b.ref })
          } else if (o.k === 'anchors') {
            // some elements vanish, the rest move and resize, new ones appear
            const next: Rect[] = anchors
              .filter((_, i) => (o.keep >> i) & 1)
              .map((r) => ({ ...r, x: r.x + o.dx, y: r.y + o.dy, w: r.w * o.grow, h: r.h * o.grow }))
            for (let f = 0; f < o.fresh; f++) next.push({ x: f * 50, y: 2000 + f * 40, w: 80, h: 30, id: nextId++ })
            const before = silk.threads.map((t) => ({ t, ax: t.ax, ay: t.ay, bx: t.bx, by: t.by }))
            const prev = anchors
            reanchorSilk(silk, prev, next)
            // every surviving end pinned to an element sits at the same relative spot of its box
            for (const s of before) {
              if (!silk.threads.includes(s.t)) continue
              for (const [ref, x0, y0, x1, y1] of [
                [s.t.ra, s.ax, s.ay, s.t.ax, s.t.ay],
                [s.t.rb, s.bx, s.by, s.t.bx, s.t.by],
              ]) {
                if (ref < 0) {
                  expect([x1, y1]).toEqual([x0, y0])
                  continue
                }
                const a = prev.find((r) => r.id === ref)!
                const b = next.find((r) => r.id === ref)!
                expect((x1 - b.x) / b.w).toBeCloseTo((x0 - a.x) / a.w, 6)
                expect((y1 - b.y) / b.h).toBeCloseTo((y0 - a.y) / a.h, 6)
              }
            }
            anchors = next
          } else {
            cullSilk(silk, { x: 0, y: o.oy, w: 1440, h: 900 }, time)
          }
          expect(silk.threads.length).toBeLessThanOrEqual(cap)
          const live = new Set(anchors.map((a) => a.id))
          for (const t of silk.threads) {
            expect(t.ra === -1 || live.has(t.ra)).toBe(true)
            expect(t.rb === -1 || live.has(t.rb)).toBe(true)
          }
        }
      }),
      { numRuns: 300 },
    )
  })

  it('recycles silk that scrolled far away: fading past half a screen, gone past a screen and a half', () => {
    const silk = createSilk(10, 2)
    addThread(silk, { ax: 0, ay: 100, bx: 300, by: 120, slack: 0.02, born: 0, life: 30, grow: 1, discA: true, discB: true })
    addThread(silk, { ax: 0, ay: 1700, bx: 300, by: 1720, slack: 0.02, born: 0, life: 30, grow: 1, discA: true, discB: true })
    addThread(silk, { ax: 0, ay: 9000, bx: 300, by: 9020, slack: 0.02, born: 0, life: 30, grow: 1, discA: true, discB: true })
    cullSilk(silk, { x: 0, y: 0, w: 1440, h: 900 }, 5)
    expect(silk.threads.length).toBe(2)
    expect(silk.threads[0].life).toBe(30)
    expect(silk.threads[1].life).toBeLessThan(10)
  })
})
