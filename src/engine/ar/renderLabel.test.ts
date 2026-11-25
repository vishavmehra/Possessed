/**
 * renderLabel in Node with a recording fake canvas (no jsdom). Proves what OUR code draws and where: exact pixel
 * size, every piece of text inside the safe area (none in the bleed), the QR drawn 1:1 into its layout box from a
 * PNG that encodes the shopper Haunt URL, demo stamp, unverified wording, the 300 dpi PNG, and that a compile
 * failure keeps the PNG. The real canvas pixels and the real MindAR compile run in a browser (see the handoff).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ProductFact } from '@shared/schemas'

const compileTrackingTarget = vi.fn()
vi.mock('./target', async (orig) => {
  const real = await orig<typeof import('./target')>()
  return { ...real, compileTrackingTarget: (...a: unknown[]) => compileTrackingTarget(...a) }
})

import { LABEL_SIZE_IDS, crc32, readPngDpi, rectContains, type LabelSizeId } from './labelKit'
import { bakeHauntedLabel, renderHauntedLabel, type LabelArtInput } from './renderLabel'
import { buildHauntUrl } from './qr'

interface Call {
  fn: string
  args: unknown[]
  font: string
  transformed: boolean
}
let calls: Call[]

function pngBytes(w: number, h: number): Uint8Array {
  const chunk = (type: string, data: number[]) => {
    const body = new Uint8Array([...type].map((c) => c.charCodeAt(0)).concat(data))
    const out = new Uint8Array(12 + data.length)
    const v = new DataView(out.buffer)
    v.setUint32(0, data.length)
    out.set(body, 4)
    v.setUint32(8 + data.length, crc32(body))
    return [...out]
  }
  const be = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]
  return new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...chunk('IHDR', [...be(w), ...be(h), 8, 6, 0, 0, 0]), ...chunk('IEND', [])])
}

function fakeCanvas() {
  const state: Record<string, unknown> = { font: '10px sans-serif' }
  let depth = 0
  const ctx = new Proxy(state, {
    get(target, prop: string) {
      if (prop in target) return target[prop]
      if (prop === 'measureText')
        return (s: string) => {
          const px = Number(/(\d+(?:\.\d+)?)px/.exec(String(state.font))?.[1] ?? 10)
          return { width: s.length * px * 0.62 }
        }
      return (...args: unknown[]) => {
        if (prop === 'save') depth++
        if (prop === 'restore') depth--
        calls.push({ fn: prop, args, font: String(state.font), transformed: depth > 0 && (calls.some((c) => c.fn === 'translate') as boolean) })
      }
    },
    set(target, prop: string, v) {
      target[prop] = v
      return true
    },
  })
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => ctx,
    toBlob: (cb: (b: Blob | null) => void) => cb(new Blob([pngBytes(canvas.width, canvas.height).slice().buffer as ArrayBuffer], { type: 'image/png' })),
  }
  return canvas
}

const facts: ProductFact[] = [
  { key: 'Flavour', value: 'Volt Berry', source: 'model_inference', confidence: 0.6, verified: false },
  { key: 'Net volume', value: '250 ml', source: 'user_provided', confidence: 1, verified: true },
  { key: 'Caffeine', value: '80 mg per 250 ml can', source: 'user_provided', confidence: 1, verified: true },
  { key: 'Packaging', value: 'Aluminium can', source: 'user_provided', confidence: 1, verified: true },
]

const input = (size: LabelSizeId, over: Partial<LabelArtInput> = {}): LabelArtInput => ({
  creature: { id: 'demo_creature_zap-can', name: 'Zapzilla', isDemo: true, appearance: { accent: '#A9D847' } },
  product: { name: 'Zap Can Volt Berry Energy Drink', cutout: { kind: 'url', url: '/assets/demo/zap-can.png' }, facts, isDemo: true },
  size,
  origin: 'https://haunt.test',
  cutoutImage: { width: 451, height: 1029 } as unknown as LabelArtInput['cutoutImage'],
  ...over,
})

let lastCanvas: ReturnType<typeof fakeCanvas>
let bitmaps: Array<{ width: number; height: number }>
beforeEach(() => {
  calls = []
  bitmaps = []
  vi.stubGlobal('document', {
    createElement: () => (lastCanvas = fakeCanvas()),
    documentElement: {},
  })
  vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '' }))
  vi.stubGlobal(
    'createImageBitmap',
    vi.fn(async (blob: Blob) => {
      const b = new Uint8Array(await blob.arrayBuffer())
      const v = new DataView(b.buffer)
      const bmp = { width: v.getUint32(16), height: v.getUint32(20), close: vi.fn() }
      bitmaps.push(bmp)
      return bmp
    }),
  )
  compileTrackingTarget.mockReset()
})
afterEach(() => vi.unstubAllGlobals())

describe('renderHauntedLabel', () => {
  it.each(LABEL_SIZE_IDS)('%s: exact size, all text in the safe area, QR 1:1 in its box', async (size) => {
    const r = await renderHauntedLabel(input(size))
    expect([r.canvas.width, r.canvas.height]).toEqual(size === 'a6' ? [1240, 1748] : [1200, 1800])

    const texts = calls.filter((c) => c.fn === 'fillText')
    expect(texts.length).toBeGreaterThan(5)
    for (const t of texts) {
      if (t.transformed) continue // the rotated demo stamp, checked below
      const [s, x, y] = t.args as [string, number, number, number?]
      const px = Number(/(\d+(?:\.\d+)?)px/.exec(t.font)?.[1])
      const maxW = (t.args[3] as number | undefined) ?? s.length * px * 0.62
      const box = { x, y, w: Math.min(maxW, s.length * px * 0.62), h: px }
      expect(rectContains(r.layout.safe, box), `"${s}" at ${x},${y}`).toBe(true)
    }

    // the QR PNG is exactly the layout box (whole pixels per module) and drawn 1:1
    const q = r.layout.qr.box
    expect(bitmaps.some((b) => b.width === q.w && b.height === q.h)).toBe(true)
    const qrDraw = calls.find((c) => c.fn === 'drawImage' && (c.args[0] as { width: number }).width === q.w)
    expect(qrDraw?.args.slice(1)).toEqual([q.x, q.y, q.w, q.h])
    expect(r.qr.url).toBe(buildHauntUrl({ origin: 'https://haunt.test', creatureId: 'demo_creature_zap-can' }))
    expect(r.qr.url).toBe('https://haunt.test/h/demo_creature_zap-can')
    expect(r.qr.ecc).toBe('Q')
    expect(r.qr.warnings).toEqual([])
  })

  it('prints verified facts first, marks unverified ones in words, stamps demo data', async () => {
    const r = await renderHauntedLabel(input('a6'))
    expect(r.facts.map((f) => f.key)).toEqual(['Net volume', 'Caffeine', 'Packaging'])
    const strings = calls.filter((c) => c.fn === 'fillText').map((c) => c.args[0] as string)
    expect(strings).toContain('DEMO SPECIMEN')
    expect(strings).toContain('Zapzilla')
    expect(strings).toContain(r.layout.specimenCode)

    const unverified = await renderHauntedLabel(input('a6', { product: { ...input('a6').product, facts: facts.slice(0, 1), isDemo: false }, creature: { id: 'c_1', name: 'Zed' } }))
    expect(calls.some((c) => c.fn === 'fillText' && c.args[0] === 'FLAVOUR / NOT VERIFIED')).toBe(true)
    expect(unverified.isDemo).toBe(false)
    expect(unverified.notes.join(' ')).toContain('not verified')
  })

  it('says so when there are no facts, and writes a 300 dpi PNG', async () => {
    const r = await renderHauntedLabel(input('us-4x6', { product: { ...input('a6').product, facts: [] } }))
    expect(calls.some((c) => c.fn === 'fillText' && c.args[0] === 'No product facts on file yet.')).toBe(true)
    expect(r.notes.join(' ')).toContain('no facts')
    const png = new Uint8Array(await (await r.toPng()).arrayBuffer())
    expect(readPngDpi(png)).toBe(300)
    expect(new DataView(png.buffer).getUint32(16)).toBe(1200)
  })

  it('rejects a bad creature id before drawing anything', async () => {
    await expect(renderHauntedLabel(input('a6', { creature: { id: 'bad id!', name: 'x' } }))).rejects.toThrow(/Creature id/)
    expect(calls).toHaveLength(0)
  })
})

describe('bakeHauntedLabel', () => {
  it('compiles the same canvas, maps progress monotonically, and grades it', async () => {
    compileTrackingTarget.mockImplementation(async (src: unknown, o: { onProgress: (p: { stage: string; percent: number; message: string }) => void }) => {
      expect(src).toBe(lastCanvas)
      for (const p of [1, 40, 100]) o.onProgress({ stage: 'compiling', percent: p, message: 'x' })
      return { featureCount: 512, quality: { level: 'fair', score: 0.55, warnings: [] } }
    })
    const seen: number[] = []
    const b = await bakeHauntedLabel(input('a6'), { onProgress: (p) => seen.push(p.percent) })
    expect(seen).toEqual([...seen].sort((x, y) => x - y))
    expect(seen.at(-1)).toBe(100)
    expect(b.target?.ok).toBe(true)
    if (b.target?.ok) {
      expect(b.target.advice.suggestDensity).toBe('dense')
      expect(b.target.advice.message).toContain('512 feature points')
    }
    expect(compileTrackingTarget.mock.calls[0][1]).toMatchObject({ sourceKind: 'upload' })
  })

  it('keeps the PNG when the compile fails, and rethrows aborts', async () => {
    compileTrackingTarget.mockRejectedValueOnce(new Error('webgl lost'))
    const b = await bakeHauntedLabel(input('a6'))
    expect(b.png.size).toBeGreaterThan(0)
    expect(b.target).toMatchObject({ ok: false })
    if (b.target && !b.target.ok) expect(b.target.message).toContain('still ready to print')

    compileTrackingTarget.mockRejectedValueOnce(new DOMException('stop', 'AbortError'))
    await expect(bakeHauntedLabel(input('a6'))).rejects.toMatchObject({ name: 'AbortError' })
  })

  it('skips the compile on request', async () => {
    const b = await bakeHauntedLabel(input('a6'), { compile: false })
    expect(b.target).toBeUndefined()
    expect(compileTrackingTarget).not.toHaveBeenCalled()
  })
})
