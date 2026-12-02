/**
 * The Entrance business band and reel shelf make factual claims (file sizes, durations, a Whispers headline, a guardrail
 * verdict). These tests read the real files and run the real engines, so a changed asset or engine fails here instead of
 * leaving a stale claim on the page.
 */
import { existsSync, readFileSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { checkText } from '@shared/guardrails'
import { DEMO_CREATURES, DEMO_PRODUCTS } from '@/data/demoCrypt'
import { COPY, allCopy } from './copy'
import { noDash } from './noDash'
import { REELS, REEL_SIZE, clock, megabytes } from './reels'
import { SAMPLE_PRODUCT_ID, buildWhisperSample } from './whispersSample'

const pub = (url: string) => resolve(__dirname, '..', '..', '..', 'public', url.replace(/^\//, ''))
const DASH = /[–—]/

/** Top-level ISO BMFF boxes: [type, start, size]. */
function boxes(buf: Buffer, start = 0, end = buf.length): Array<[string, number, number]> {
  const out: Array<[string, number, number]> = []
  let o = start
  while (o + 8 <= end) {
    let size = buf.readUInt32BE(o)
    const type = buf.toString('latin1', o + 4, o + 8)
    if (size === 1) size = Number(buf.readBigUInt64BE(o + 8))
    if (size === 0) size = end - o
    if (size < 8) break
    out.push([type, o, size])
    o += size
  }
  return out
}

describe('reel shelf: the MP4s are real, small and described truthfully', () => {
  it('has two or three reels with unique ids', () => {
    expect(REELS.length).toBeGreaterThanOrEqual(2)
    expect(REELS.length).toBeLessThanOrEqual(3)
    expect(new Set(REELS.map((r) => r.id)).size).toBe(REELS.length)
  })

  for (const reel of REELS) {
    describe(reel.id, () => {
      const file = pub(reel.src)
      const buf = existsSync(file) ? readFileSync(file) : Buffer.alloc(0)

      it('exists, is at most 1.5 MB and matches the byte count on the page', () => {
        expect(existsSync(file), file).toBe(true)
        expect(statSync(file).size).toBe(reel.bytes)
        expect(reel.bytes).toBeLessThanOrEqual(1_500_000)
      })
      it('is an MP4 with the index first (plays before it has finished downloading)', () => {
        const top = boxes(buf)
        expect(top[0]?.[0]).toBe('ftyp')
        const types = top.map((b) => b[0])
        expect(types).toContain('moov')
        expect(types.indexOf('moov')).toBeLessThan(types.indexOf('mdat'))
      })
      it('is H.264 + AAC at 720 x 1280 and as long as the page says', () => {
        const moov = boxes(buf).find((b) => b[0] === 'moov')!
        // the sample entries live inside moov (the ftyp brand list also says "avc1", so search from moov on)
        const i = buf.indexOf(Buffer.from('avc1'), moov[1])
        expect(i).toBeGreaterThan(moov[1])
        expect(buf.indexOf(Buffer.from('mp4a'), moov[1])).toBeGreaterThan(moov[1])
        expect(buf.readUInt16BE(i + 4 + 24)).toBe(REEL_SIZE.w)
        expect(buf.readUInt16BE(i + 4 + 26)).toBe(REEL_SIZE.h)
        const mvhd = boxes(buf, moov[1] + 8, moov[1] + moov[2]).find((b) => b[0] === 'mvhd')!
        const v = buf[mvhd[1] + 8]!
        const timescale = buf.readUInt32BE(mvhd[1] + 8 + (v === 1 ? 20 : 12))
        const dur = v === 1 ? Number(buf.readBigUInt64BE(mvhd[1] + 8 + 24)) : buf.readUInt32BE(mvhd[1] + 8 + 16)
        expect(Math.abs(dur / timescale - reel.seconds)).toBeLessThan(0.05)
      })
      it('has a poster PNG', () => {
        const png = readFileSync(pub(reel.poster))
        expect(png.subarray(1, 4).toString('ascii')).toBe('PNG')
        expect(png.length).toBeLessThan(400_000)
      })
      it('stars Demo Crypt creatures only, and names its star in the title', () => {
        for (const id of reel.creatureIds) expect(DEMO_CREATURES.find((c) => c.id === id)?.isDemo, id).toBe(true)
        const first = DEMO_CREATURES.find((c) => c.id === reel.creatureIds[0])!
        expect(reel.title).toContain(first.name)
      })
    })
  }

  it('formats are the two that are ready (Roast Battle and Product Confession)', () => {
    for (const r of REELS) expect(['Roast Battle', 'Product Confession']).toContain(r.format)
  })
  it('clock and megabytes format', () => {
    expect(clock(22.61)).toBe('0:23')
    expect(clock(61)).toBe('1:01')
    expect(clock(-3)).toBe('0:00')
    expect(megabytes(1_357_343)).toBe('1.4 MB')
  })
})

describe('whispers sample: computed by the real engine from the labelled demo questions', () => {
  const s = buildWhisperSample()!
  it('exists for the Demo Crypt ketchup', () => {
    expect(DEMO_PRODUCTS.some((p) => p.id === SAMPLE_PRODUCT_ID)).toBe(true)
    expect(s).toBeTruthy()
  })
  it('tells the vegan story the label cannot answer, with a real count', () => {
    expect(s.headline).toMatch(/vegan/i)
    expect(s.headline).toContain(String(s.gapCount))
    expect(s.gapCount).toBeGreaterThan(1)
    expect(s.questions).toBeGreaterThanOrEqual(s.gapCount)
    expect(s.wallTotal).toBeGreaterThanOrEqual(s.questions)
  })
  it('never prints a dash and keeps quotes real', () => {
    for (const t of [s.headline, s.support, ...s.fixes.map((f) => f.advice)]) expect(t).not.toMatch(DASH)
    expect(s.examples.length).toBeGreaterThan(0)
    for (const q of s.examples) expect(q.text.length).toBeGreaterThan(3)
  })
  it('bars are ranked, the gap topic is marked, counts add up to no more than the product total', () => {
    const counts = s.bars.map((b) => b.count)
    expect([...counts].sort((a, b) => b - a)).toEqual(counts)
    expect(s.bars.some((b) => b.gap)).toBe(true)
    expect(counts.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(s.questions)
  })
  it('offers at most one fix per kind', () => {
    const kinds = s.fixes.map((f) => f.kind)
    expect(new Set(kinds).size).toBe(kinds.length)
    expect(kinds.length).toBeGreaterThan(0)
  })
  it('is deterministic', () => {
    expect(buildWhisperSample()).toEqual(s)
  })
})

describe('brand rules proof: the sample claims get the verdict the page implies', () => {
  const product = DEMO_PRODUCTS.find((p) => p.id === SAMPLE_PRODUCT_ID)!
  const verdict = (t: string) => checkText(t, { facts: product.facts, language: 'en', mode: 'marketing' })
  const [claim1, claim2, claim3, factLine] = COPY.business.proof.rules.samples
  it('catches the three unsupported claims and passes the one a verified fact backs', () => {
    expect(verdict(claim1).ok).toBe(false)
    expect(verdict(claim2).ok).toBe(false)
    expect(verdict(claim3).ok).toBe(false)
    expect(verdict(factLine).ok).toBe(true)
    expect(product.facts.some((f) => f.verified && factLine.toLowerCase().includes(f.value.toLowerCase()))).toBe(true)
  })
  it('every reason code the checker returns for them has a label', () => {
    for (const t of [claim1, claim2, claim3]) for (const r of verdict(t).reasons) expect(COPY.business.proof.rules.reasons[r], r).toBeTruthy()
  })
  it('the rewritten line is itself safe and, after noDash, dash-free', () => {
    for (const t of [claim1, claim2, claim3]) {
      const v = verdict(t)
      expect(verdict(v.safeText).ok).toBe(true)
      expect(noDash(v.safeText)).not.toMatch(DASH)
    }
  })
})

describe('noDash', () => {
  it('removes every em and en dash from any text', () => {
    fc.assert(
      fc.property(fc.string(), fc.constantFrom('—', '–', ' — ', ' – '), fc.string(), (a, d, b) => !DASH.test(noDash(`${a}${d}${b}`))),
    )
  })
  it('turns an aside into a sentence break', () => {
    expect(noDash('I cannot promise that — check the label.')).toBe('I cannot promise that. Check the label.')
  })
})

describe('proof images and copy', () => {
  it('the label kit and pitch pack pictures exist and are small', () => {
    for (const f of ['label-kit-sauce-boss.jpg', 'pitch-pack-sauce-boss.jpg']) {
      const p = pub(`/assets/demo/proof/${f}`)
      expect(existsSync(p), f).toBe(true)
      expect(statSync(p).size, f).toBeLessThan(150_000)
    }
  })
  it('the full copy table (new strings included) has no dashes', () => {
    expect(allCopy().filter((x) => DASH.test(x))).toEqual([])
  })
})
