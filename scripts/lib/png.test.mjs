// node --test scripts/lib/png.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { encodePng, decodePng, diffImages } from './png.mjs'

const img = (w, h, fn) => {
  const data = Buffer.alloc(w * h * 4)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set(fn(x, y), (y * w + x) * 4)
  return { width: w, height: h, data }
}
const grad = (x, y) => [x * 3 & 255, y * 5 & 255, (x + y) & 255, 255]

test('encode -> decode round trip is lossless', () => {
  const a = img(37, 23, grad)
  const b = decodePng(encodePng(a.width, a.height, a.data))
  assert.equal(b.width, 37)
  assert.equal(b.height, 23)
  assert.ok(a.data.equals(b.data))
})

test('decodes filtered rows (Sub/Up/Average/Paeth) (hand-built PNG with Sub + Paeth)', async () => {
  // Hand-built 2-row RGB PNG using filters Sub(1) and Paeth(4) — exercises the unfilter paths the identity encoder never emits.
  const { deflateSync, crc32 } = await import('node:zlib')
  const row0 = [10, 20, 30, 15, 25, 35] // raw RGB, 2 px
  const sub = [10, 20, 30, 5, 5, 5] // Sub filter of row0
  const row1 = [12, 22, 32, 18, 28, 38]
  // Paeth of row1 against row0: px0 pred = b (up) since a=c=0 -> up; px1 pred from (a=row1[0..2], b=row0[3..5], c=row0[0..2])
  const paeth = (a, b, c) => { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); return pa <= pb && pa <= pc ? a : pb <= pc ? b : c }
  const f1 = row1.map((v, i) => (v - (i < 3 ? paeth(0, row0[i], 0) : paeth(row1[i - 3], row0[i], row0[i - 3]))) & 255)
  const raw = Buffer.from([1, ...sub, 4, ...f1])
  const chunk = (t, d) => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length, 0); b.write(t, 4, 'latin1'); d.copy(b, 8); b.writeUInt32BE(crc32(b.subarray(4, 8 + d.length)) >>> 0, 8 + d.length); return b }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(2, 0); ihdr.writeUInt32BE(2, 4); ihdr[8] = 8; ihdr[9] = 2
  const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
  const d = decodePng(png)
  assert.deepEqual([...d.data], [10, 20, 30, 255, 15, 25, 35, 255, 12, 22, 32, 255, 18, 28, 38, 255])
})

test('diff: identical -> 0; within tolerance -> 0; beyond -> counted; size mismatch flagged', () => {
  const a = img(10, 10, grad)
  assert.equal(diffImages(a, a).diffPixels, 0)
  const near = img(10, 10, (x, y) => grad(x, y).map((v, i) => (i < 3 ? Math.min(255, v + 10) : v)))
  assert.equal(diffImages(a, near, { tolerance: 16 }).diffPixels, 0)
  assert.equal(diffImages(a, near, { tolerance: 5 }).diffPixels, 100)
  const one = img(10, 10, (x, y) => (x === 3 && y === 4 ? [255, 255, 255, 255] : grad(x, y)))
  const r = diffImages(a, one, { tolerance: 16 })
  assert.equal(r.diffPixels, 1)
  assert.equal(r.ratio, 0.01)
  assert.deepEqual([...r.diff.subarray((4 * 10 + 3) * 4, (4 * 10 + 3) * 4 + 4)], [0xff, 0x2e, 0x63, 255])
  assert.equal(diffImages(a, img(9, 10, grad)).sizeMismatch, true)
})
