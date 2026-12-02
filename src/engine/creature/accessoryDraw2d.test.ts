/**
 * The 2D (reel fallback) accessory path: same placements as WebGL, mapped rig space -> canvas px.
 * The sprite canvas is faked (no browser here); what is verified is WHERE and HOW BIG each sprite lands.
 */
import { describe, expect, it, vi } from 'vitest'
import { EYE_LINE_Y, SPRITE_RECTS } from './accessories'
import { createAccessories2D, readAlphaMask } from './accessoryDraw2d'

vi.mock('./accessorySprites', async (orig) => ({
  ...(await orig<typeof import('./accessorySprites')>()),
  getSpriteCanvas: () => ({ width: 2000, height: 500 }) as unknown as HTMLCanvasElement,
}))

interface Call {
  op: string
  args: number[]
}
function fakeCtx() {
  const calls: Call[] = []
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (_t, k: string) => (...args: number[]) => calls.push({ op: k, args }),
    set: () => true,
  }) as unknown as CanvasRenderingContext2D
  return { ctx, calls }
}

describe('accessories on the 2D canvas', () => {
  const frame = { x: 100, y: 50, w: 400, h: 500 }
  const anchor = { x: 0.5, y: 0.45, scale: 0.4 }
  const size = { w: 400, h: 500 }

  it('draws nothing (and builds nothing) for a creature without accessories, ignoring unknown ids', () => {
    expect(createAccessories2D([], anchor, null, size)).toBeNull()
    expect(createAccessories2D(['tophat'], anchor, null, size)).toBeNull()
  })

  it('lands the sunglasses on the eye line of the face anchor, scaled to the face width', () => {
    const acc = createAccessories2D(['sunglasses'], anchor, null, size)!
    const { ctx, calls } = fakeCtx()
    acc.draw(ctx, { lean: 0, breath: 0.4, mouthOpen: 0, cursed: false }, frame)
    const tr = calls.find((c) => c.op === 'translate')!
    const faceW = anchor.scale * frame.w // px
    expect(tr.args[0]).toBeCloseTo(frame.x + anchor.x * frame.w, 3)
    expect(tr.args[1]).toBeCloseTo(frame.y + anchor.y * frame.h - EYE_LINE_Y * faceW, 3)
    const sc = calls.find((c) => c.op === 'scale')!
    expect(sc.args[0]).toBeCloseTo(faceW, 3) // sprite local unit = one face width
    const img = calls.find((c) => c.op === 'drawImage')!
    const r = SPRITE_RECTS.sunglasses
    expect(img.args.slice(5)).toEqual([r.x0, -r.y1, r.x1 - r.x0, r.y1 - r.y0])
    expect(img.args[1]).toBe(0) // the living look is the left half of the sprite
  })

  it('uses the cursed half of the sprite when the creature is cursed', () => {
    const acc = createAccessories2D(['crown'], anchor, null, size)!
    const living = fakeCtx()
    acc.draw(living.ctx, { lean: 0, breath: 0.4, mouthOpen: 0, cursed: false }, frame)
    const cursed = fakeCtx()
    acc.draw(cursed.ctx, { lean: 0, breath: 0.4, mouthOpen: 0, cursed: true }, frame)
    const a = living.calls.find((c) => c.op === 'drawImage')!
    const b = cursed.calls.find((c) => c.op === 'drawImage')!
    expect(a.args[1]).toBe(0)
    expect(b.args[1]).toBeGreaterThan(0)
  })

  it('puts a crown above the face and never below the brow line', () => {
    const acc = createAccessories2D(['crown'], anchor, null, size)!
    const { ctx, calls } = fakeCtx()
    acc.draw(ctx, { lean: 0, breath: 0.4, mouthOpen: 0, cursed: false }, frame)
    const tr = calls.find((c) => c.op === 'translate')!
    const faceCentreY = frame.y + anchor.y * frame.h
    expect(tr.args[1]!).toBeLessThan(faceCentreY - 0.4 * anchor.scale * frame.w)
  })

  it('reads no mask where pixels cannot be read (Node): falls back to a face-shaped head', () => {
    expect(readAlphaMask({ width: 10, height: 10 } as CanvasImageSource, 10, 10)).toBeNull()
    expect(readAlphaMask(null, 10, 10)).toBeNull()
  })
})
