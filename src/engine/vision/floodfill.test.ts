import { describe, expect, it } from 'vitest'
import { segmentByColor } from './floodfill'
import { cleanupMask } from './mask'
import { addNoise, iou, makeBottleScene, paintShape, solidImage } from './synthetic'

describe('colour flood-fill fallback', () => {
  it('recovers a multi-coloured bottle on a plain wall (background mode) after cleanup', () => {
    const s = makeBottleScene(480, 640)
    const r = segmentByColor(s.image, [{ ...s.tap, kind: 'add' }], { mode: 'background' })
    const cleaned = cleanupMask(r.mask, { openRadius: 1, closeRadius: 2, keepPoints: [{ x: s.tap.x * 480, y: s.tap.y * 640 }] })
    expect(r.mode).toBe('background')
    expect(iou(cleaned, s.truth)).toBeGreaterThan(0.93)
  })

  it('auto mode picks background mode on a plain wall and still recovers the blob', () => {
    const s = makeBottleScene(480, 640, 11)
    const r = segmentByColor(s.image, [{ ...s.tap, kind: 'add' }])
    expect(r.mode).toBe('background')
    expect(iou(cleanupMask(r.mask), s.truth)).toBeGreaterThan(0.93)
  })

  it('seed mode recovers a single-colour shaded disc against a contrasting background', () => {
    const w = 300
    const h = 300
    const img = solidImage(w, h, [30, 90, 150]) // blue wall
    const truth = paintShape(
      img,
      (x, y) => (x - 150) ** 2 + (y - 150) ** 2 <= 90 ** 2,
      (x, y) => {
        const shade = 1 - 0.3 * (Math.hypot(x - 150, y - 150) / 90) ** 2
        return [Math.round(230 * shade), Math.round(170 * shade), Math.round(40 * shade)]
      },
    )
    addNoise(img, 4, 3)
    const r = segmentByColor(img, [{ x: 0.5, y: 0.5, kind: 'add' }], { mode: 'seed' })
    expect(r.mode).toBe('seed')
    expect(iou(cleanupMask(r.mask), truth)).toBeGreaterThan(0.93)
  })

  it('a remove tap subtracts the tapped region', () => {
    const s = makeBottleScene(480, 640)
    const base = segmentByColor(s.image, [{ ...s.tap, kind: 'add' }], { mode: 'background' })
    // tap the dark cap and remove it
    const withRemove = segmentByColor(
      s.image,
      [
        { ...s.tap, kind: 'add' },
        { x: 0.5, y: 0.16, kind: 'remove' },
      ],
      { mode: 'background' },
    )
    const capPixel = Math.floor(0.16 * 640) * 480 + Math.floor(0.5 * 480)
    expect(base.mask.data[capPixel]).toBe(255)
    expect(withRemove.mask.data[capPixel]).toBe(0)
  })

  it('output mask has the input dimensions', () => {
    const s = makeBottleScene(480, 640)
    const r = segmentByColor(s.image, [{ ...s.tap, kind: 'add' }])
    expect(r.mask.width).toBe(480)
    expect(r.mask.height).toBe(640)
  })

  it('requires at least one add prompt', () => {
    const s = makeBottleScene(120, 160)
    expect(() => segmentByColor(s.image, [{ x: 0.5, y: 0.5, kind: 'remove' }])).toThrow()
  })
})
