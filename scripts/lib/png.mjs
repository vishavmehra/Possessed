// Zero-dependency PNG decode/encode + pixel diff, for scripts/golden-frames.mjs.
// Decodes 8-bit RGB / RGBA non-interlaced PNGs (what Chromium/Playwright screenshots are); encodes RGBA.
import { inflateSync, deflateSync, crc32 } from 'node:zlib' // zlib.crc32: Node >= 22.2

const SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])

/** @returns {{width:number,height:number,data:Buffer}} data = RGBA, 4 bytes/pixel */
export function decodePng(buf) {
  if (!buf.subarray(0, 8).equals(SIG)) throw new Error('not a PNG')
  let o = 8, w = 0, h = 0, depth = 0, ctype = 0, interlace = 0
  const idat = []
  while (o < buf.length) {
    const len = buf.readUInt32BE(o)
    const type = buf.toString('latin1', o + 4, o + 8)
    const data = buf.subarray(o + 8, o + 8 + len)
    o += 12 + len
    if (type === 'IHDR') {
      w = data.readUInt32BE(0)
      h = data.readUInt32BE(4)
      depth = data[8]
      ctype = data[9]
      interlace = data[12]
    } else if (type === 'IDAT') idat.push(data)
    else if (type === 'IEND') break
  }
  if (depth !== 8 || interlace !== 0 || (ctype !== 2 && ctype !== 6)) throw new Error(`unsupported PNG (depth ${depth}, colour type ${ctype}, interlace ${interlace})`)
  const ch = ctype === 6 ? 4 : 3
  const stride = w * ch
  const raw = inflateSync(Buffer.concat(idat))
  const out = Buffer.alloc(w * h * 4)
  let prev = Buffer.alloc(stride)
  let cur = Buffer.alloc(stride)
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)]
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1))
    for (let x = 0; x < stride; x++) {
      const a = x >= ch ? cur[x - ch] : 0
      const b = prev[x]
      const c = x >= ch ? prev[x - ch] : 0
      let p
      if (f === 0) p = 0
      else if (f === 1) p = a
      else if (f === 2) p = b
      else if (f === 3) p = (a + b) >> 1
      else if (f === 4) {
        const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c)
        p = pa <= pb && pa <= pc ? a : pb <= pc ? b : c
      } else throw new Error(`bad PNG filter ${f}`)
      cur[x] = (line[x] + p) & 255
    }
    for (let x = 0; x < w; x++) {
      const s = x * ch, d = (y * w + x) * 4
      out[d] = cur[s]
      out[d + 1] = cur[s + 1]
      out[d + 2] = cur[s + 2]
      out[d + 3] = ch === 4 ? cur[s + 3] : 255
    }
    ;[prev, cur] = [cur, prev]
  }
  return { width: w, height: h, data: out }
}

export function encodePng(width, height, rgba) {
  const stride = width * 4
  const raw = Buffer.alloc((stride + 1) * height) // filter byte 0 (None) per row
  for (let y = 0; y < height; y++) rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride)
  const chunk = (type, data) => {
    const b = Buffer.alloc(12 + data.length)
    b.writeUInt32BE(data.length, 0)
    b.write(type, 4, 'latin1')
    data.copy(b, 8)
    b.writeUInt32BE(crc32(b.subarray(4, 8 + data.length)) >>> 0, 8 + data.length)
    return b
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 6 // RGBA
  return Buffer.concat([SIG, chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}

/**
 * Pixel diff. A pixel "differs" when any channel differs by more than `tolerance` (0..255).
 * Returns the diff image as RGBA: differing pixels blood-red (#FF2E63), the rest a dimmed copy of `a`.
 */
export function diffImages(a, b, { tolerance = 16 } = {}) {
  if (a.width !== b.width || a.height !== b.height) return { sizeMismatch: true, diffPixels: Infinity, ratio: 1, width: a.width, height: a.height, diff: null }
  const n = a.width * a.height
  const diff = Buffer.alloc(n * 4)
  let count = 0
  for (let i = 0; i < n * 4; i += 4) {
    const d = Math.max(Math.abs(a.data[i] - b.data[i]), Math.abs(a.data[i + 1] - b.data[i + 1]), Math.abs(a.data[i + 2] - b.data[i + 2]), Math.abs(a.data[i + 3] - b.data[i + 3]))
    if (d > tolerance) {
      count++
      diff[i] = 0xff, diff[i + 1] = 0x2e, diff[i + 2] = 0x63, diff[i + 3] = 255
    } else {
      diff[i] = a.data[i] * 0.3, diff[i + 1] = a.data[i + 1] * 0.3, diff[i + 2] = a.data[i + 2] * 0.3, diff[i + 3] = 255
    }
  }
  return { sizeMismatch: false, diffPixels: count, ratio: count / n, width: a.width, height: a.height, diff }
}
