import { afterEach, describe, expect, it, vi } from 'vitest'
import fc from 'fast-check'
import { contrastRatio } from '@/styles/tokens'
import { endCardColours, fitInside, inkOn, legibleOnVoid, loadReelLogo, MIN_MARK_CONTRAST, normaliseHex, plateForPixels } from './brandKit'
import { C } from './palette'

afterEach(() => vi.unstubAllGlobals())

describe('normaliseHex', () => {
  it('accepts #RRGGBB and #RGB in any case, trims, and returns upper-case #RRGGBB', () => {
    expect(normaliseHex('#8b5cf6')).toBe('#8B5CF6')
    expect(normaliseHex('  #B6FF3B ')).toBe('#B6FF3B')
    expect(normaliseHex('#f0a')).toBe('#FF00AA')
  })
  it('rejects named colours, functions, wrong lengths, missing # and non-strings', () => {
    for (const bad of ['red', 'rgb(1,2,3)', '#12345', '#1234567', '8B5CF6', '#GGGGGG', '', '#', null, undefined, 42, {}]) expect(normaliseHex(bad)).toBeUndefined()
  })
})

describe('legibleOnVoid', () => {
  it('keeps a colour that already reads on Void, and lightens one that does not', () => {
    expect(legibleOnVoid('#B6FF3B')).toBe('#B6FF3B')
    const lifted = legibleOnVoid('#101010')
    expect(lifted).not.toBe('#101010')
    expect(contrastRatio(lifted, C.void)).toBeGreaterThanOrEqual(MIN_MARK_CONTRAST)
  })
  it('property: every hex ends up at least 3:1 against Void and is still a valid #RRGGBB', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 0xffffff }), (n) => {
        const out = legibleOnVoid(`#${n.toString(16).padStart(6, '0')}`)
        expect(normaliseHex(out)).toBe(out.toUpperCase())
        expect(contrastRatio(out, C.void)).toBeGreaterThanOrEqual(MIN_MARK_CONTRAST - 1e-9)
      }),
    )
  })
})

describe('inkOn', () => {
  it('picks Void on light fills and Bone on dark ones', () => {
    expect(inkOn(C.ecto)).toBe(C.void)
    expect(inkOn('#1E1B4B')).toBe(C.bone)
  })
  it('property: text on any fill gets at least 4:1 (the worst case is a mid-tone, ~4.2:1)', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 0xffffff }), (n) => {
        const fill = `#${n.toString(16).padStart(6, '0')}`
        expect(contrastRatio(fill, inkOn(fill))).toBeGreaterThanOrEqual(4)
      }),
    )
  })
})

describe('endCardColours', () => {
  it('uses the theme primary and marks the brand unbranded when the accent is missing or not a hex', () => {
    for (const accent of [undefined, 'not-a-colour', 'rgb(0,0,0)', '']) {
      expect(endCardColours({ accent }, C.blood)).toEqual({ accent: C.blood, secondary: undefined, branded: false })
    }
  })
  it('normalises valid colours and drops an invalid secondary', () => {
    expect(endCardColours({ accent: '#ff7a1a', secondary: '#8b5cf6' }, C.blood)).toEqual({ accent: '#FF7A1A', secondary: '#8B5CF6', branded: true })
    expect(endCardColours({ accent: '#ff7a1a', secondary: 'purple' }, C.blood).secondary).toBeUndefined()
  })
  it('lightens a colour that would vanish on the Void background', () => {
    const c = endCardColours({ accent: '#0A0A0A', secondary: '#111111' }, C.blood)
    expect(contrastRatio(c.accent, C.void)).toBeGreaterThanOrEqual(MIN_MARK_CONTRAST)
    expect(contrastRatio(c.secondary ?? C.void, C.void)).toBeGreaterThanOrEqual(MIN_MARK_CONTRAST)
  })
})

describe('fitInside', () => {
  it('keeps the aspect ratio and fills the limiting side, scaling up or down', () => {
    expect(fitInside(512, 256, 360, 180)).toEqual({ w: 360, h: 180 })
    expect(fitInside(100, 400, 360, 180)).toEqual({ w: 45, h: 180 })
    expect(fitInside(32, 32, 360, 180)).toEqual({ w: 180, h: 180 })
  })
  it('returns an empty box for a degenerate image', () => {
    expect(fitInside(0, 10, 100, 100)).toEqual({ w: 0, h: 0 })
    expect(fitInside(Number.NaN, 10, 100, 100)).toEqual({ w: 0, h: 0 })
  })
})

describe('plateForPixels', () => {
  const px = (n: number, rgba: [number, number, number, number]) => Array.from({ length: n }, () => rgba).flat()
  it('opaque images always get a Bone plate, even a white one', () => {
    expect(plateForPixels(px(64, [255, 255, 255, 255]))).toBe('bone')
  })
  it('light marks on transparency get a Void plate; dark marks on transparency stay on Bone', () => {
    expect(plateForPixels([...px(48, [0, 0, 0, 0]), ...px(16, [250, 250, 250, 255])])).toBe('void')
    expect(plateForPixels([...px(48, [0, 0, 0, 0]), ...px(16, [20, 20, 30, 255])])).toBe('bone')
  })
  it('an empty or fully transparent image falls back to Bone', () => {
    expect(plateForPixels([])).toBe('bone')
    expect(plateForPixels(px(64, [255, 255, 255, 0]))).toBe('bone')
  })
})

describe('loadReelLogo (failure falls back to the wordmark: undefined)', () => {
  const blob = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' })
  it('resolves undefined when createImageBitmap is missing', async () => {
    vi.stubGlobal('createImageBitmap', undefined)
    expect(await loadReelLogo(blob)).toBeUndefined()
  })
  it('resolves undefined when decoding rejects', async () => {
    vi.stubGlobal('createImageBitmap', () => Promise.reject(new Error('corrupt')))
    expect(await loadReelLogo(blob)).toBeUndefined()
  })
  it('resolves undefined for an empty bitmap and closes it', async () => {
    const close = vi.fn()
    vi.stubGlobal('createImageBitmap', () => Promise.resolve({ width: 0, height: 0, close }))
    expect(await loadReelLogo(blob)).toBeUndefined()
    expect(close).toHaveBeenCalledOnce()
  })
  it('returns the bitmap with its size; with no canvas to sample the plate is Bone', async () => {
    const bmp = { width: 320, height: 120, close: vi.fn() }
    vi.stubGlobal('createImageBitmap', () => Promise.resolve(bmp))
    expect(await loadReelLogo(blob)).toEqual({ image: bmp, width: 320, height: 120, plate: 'bone' })
    expect(bmp.close).not.toHaveBeenCalled()
  })
})
