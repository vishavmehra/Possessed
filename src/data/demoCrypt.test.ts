import { readFileSync, existsSync } from 'node:fs'
import { inflateSync } from 'node:zlib'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { Creature, Product } from '@shared/schemas'
import { defaultPersonalityForCategory } from '@shared/personalities'
import { DEMO_CREATURES, DEMO_PRODUCTS } from './demoCrypt'

const publicPath = (url: string) => fileURLToPath(new URL(`../../public${url}`, import.meta.url))

/** Minimal 8-bit RGBA PNG decoder (enough to read Blender's output): returns size + alpha plane. */
function readPng(file: string) {
  const buf = readFileSync(file)
  expect(buf.subarray(1, 4).toString('latin1')).toBe('PNG')
  let w = 0, h = 0, colorType = 0, bitDepth = 0
  const idat: Buffer[] = []
  for (let o = 8; o < buf.length; ) {
    const len = buf.readUInt32BE(o)
    const type = buf.subarray(o + 4, o + 8).toString('latin1')
    const data = buf.subarray(o + 8, o + 8 + len)
    if (type === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); bitDepth = data[8]; colorType = data[9] }
    if (type === 'IDAT') idat.push(data)
    o += 12 + len
  }
  return { w, h, bitDepth, colorType, idat: Buffer.concat(idat) }
}

function alphaPlane(png: ReturnType<typeof readPng>): Uint8Array {
  expect([png.bitDepth, png.colorType]).toEqual([8, 6]) // 8-bit RGBA
  const { w, h } = png
  const bpp = 4, stride = w * bpp
  const raw = inflateSync(png.idat)
  const out = new Uint8Array(h * stride)
  for (let y = 0; y < h; y++) {
    const ft = raw[y * (stride + 1)]
    const src = y * (stride + 1) + 1
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? out[y * stride + x - bpp] : 0
      const b = y > 0 ? out[(y - 1) * stride + x] : 0
      const c = x >= bpp && y > 0 ? out[(y - 1) * stride + x - bpp] : 0
      let v = raw[src + x]
      if (ft === 1) v += a
      else if (ft === 2) v += b
      else if (ft === 3) v += (a + b) >> 1
      else if (ft === 4) {
        const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c)
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c
      }
      out[y * stride + x] = v & 255
    }
  }
  const alpha = new Uint8Array(w * h)
  for (let i = 0; i < w * h; i++) alpha[i] = out[i * 4 + 3]
  return alpha
}

const PERSONALITY_BY_SLUG: Record<string, string> = {
  'sauce-boss': 'dramatic-diva', 'grandpa-mug': 'sleepy-grandpa', 'zap-can': 'hype-monster',
  'gravehopper-sneaker': 'gym-bro', 'maison-spectre': 'royal-snob', 'dhamaka-cooker': 'bollywood-hero',
  'telebrick-phone': 'conspiracy-uncle', 'moonwell-pot': 'cosmic-oracle', 'gloomies-snack': 'savage-critic',
  'dimly-lamp': 'shy-ghost', 'captain-grudge': 'grumpy-pirate', 'stuckup-memo': 'nervous-intern',
}

describe('Demo Crypt data', () => {
  it('has the 12 products and one creature each', () => {
    expect(DEMO_PRODUCTS).toHaveLength(12)
    expect(DEMO_CREATURES).toHaveLength(12)
  })

  it('validates against the Zod schemas', () => {
    for (const p of DEMO_PRODUCTS) expect(() => Product.parse(p), p.id).not.toThrow()
    for (const c of DEMO_CREATURES) expect(() => Creature.parse(c), c.id).not.toThrow()
  })

  it('has unique ids and every creature points at an existing product', () => {
    const pids = DEMO_PRODUCTS.map((p) => p.id)
    const cids = DEMO_CREATURES.map((c) => c.id)
    expect(new Set(pids).size).toBe(pids.length)
    expect(new Set(cids).size).toBe(cids.length)
    for (const c of DEMO_CREATURES) expect(pids, c.id).toContain(c.productId)
    for (const p of DEMO_PRODUCTS) expect(DEMO_CREATURES.filter((c) => c.productId === p.id), p.id).toHaveLength(1)
  })

  it('is honest: everything is flagged demo, facts are user_provided + verified, no fusion/cursed', () => {
    for (const p of DEMO_PRODUCTS) {
      expect(p.isDemo).toBe(true)
      expect(p.facts).toEqual(p.identity.productFacts)
      expect(p.faceAnchor).toEqual(p.identity.faceAnchor)
      for (const f of p.facts) expect([f.source, f.verified], `${p.id}/${f.key}`).toEqual(['user_provided', true])
    }
    for (const c of DEMO_CREATURES) expect([c.isDemo, c.isFusion, c.cursedVariant]).toEqual([true, false, false])
  })

  it('matches the CLAUDE.md default personality table (and the category -> personality router)', () => {
    for (const p of DEMO_PRODUCTS) {
      const slug = p.id.replace('demo_', '')
      expect(p.identity.defaultPersonality, slug).toBe(PERSONALITY_BY_SLUG[slug])
      expect(defaultPersonalityForCategory(p.category), slug).toBe(PERSONALITY_BY_SLUG[slug])
      const c = DEMO_CREATURES.find((x) => x.productId === p.id)!
      expect(c.personalityCardId, slug).toBe(PERSONALITY_BY_SLUG[slug])
    }
  })

  it('ships every cutout with the declared pixel size, and each face box sits on opaque product pixels', () => {
    for (const p of DEMO_PRODUCTS) {
      expect(p.cutout.kind).toBe('url')
      const url = (p.cutout as { kind: 'url'; url: string }).url
      const file = publicPath(url)
      expect(existsSync(file), url).toBe(true)
      const png = readPng(file)
      expect({ w: png.w, h: png.h }, p.id).toEqual(p.cutoutSize)
      const alpha = alphaPlane(png)
      const { x, y, width = 0, height = 0 } = p.faceAnchor
      expect(p.faceAnchor.scale).toBe(width)
      let inside = 0, total = 0
      for (let i = 0; i <= 20; i++) {
        for (let j = 0; j <= 20; j++) {
          const px = Math.min(png.w - 1, Math.max(0, Math.round((x - width / 2 + (width * i) / 20) * png.w)))
          const py = Math.min(png.h - 1, Math.max(0, Math.round((y - height / 2 + (height * j) / 20) * png.h)))
          total++
          if (alpha[py * png.w + px] > 230) inside++
        }
      }
      expect(inside / total, `${p.id} face box coverage`).toBeGreaterThanOrEqual(0.95)
    }
  })
})
