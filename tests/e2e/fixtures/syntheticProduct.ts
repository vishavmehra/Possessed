// Synthetic, deterministic product photo for the Summon journey: a red "bottle" with a cream label and a dark cap,
// standing on a pale table against a soft grey wall (a real background the cutout has to remove). Generated in code so
// the fixture is licence-free and reproducible; no binary file is checked in.
import { deflateSync } from 'node:zlib'

const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()

function crc32(buf: Buffer): number {
  let c = 0xffffffff
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff]! ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(td))
  return Buffer.concat([len, td, crc])
}

type RGB = readonly [number, number, number]

/** Colour of pixel (x, y) in a w x h frame. Pure function of the coordinates. */
function pixel(x: number, y: number, w: number, h: number): RGB {
  const cx = w / 2
  const bodyTop = h * 0.3
  const bodyBottom = h * 0.86
  const halfW = w * 0.13
  // cap
  if (Math.abs(x - cx) < w * 0.05 && y > h * 0.14 && y < h * 0.22) return [30, 26, 34]
  // neck
  if (Math.abs(x - cx) < w * 0.065 && y >= h * 0.22 && y < bodyTop) return [196, 32, 38]
  // body with rounded bottom corners
  if (Math.abs(x - cx) < halfW && y >= bodyTop && y < bodyBottom) {
    const r = w * 0.04
    const dx = Math.abs(x - cx) - (halfW - r)
    const dy = y - (bodyBottom - r)
    if (dx > 0 && dy > 0 && dx * dx + dy * dy > r * r) return background(x, y, w, h)
    if (y > h * 0.46 && y < h * 0.66 && Math.abs(x - cx) < halfW * 0.82) {
      // label with two dark "text" bars
      if ((y > h * 0.52 && y < h * 0.545) || (y > h * 0.58 && y < h * 0.6 && Math.abs(x - cx) < halfW * 0.5)) return [60, 30, 30]
      return [244, 236, 214]
    }
    const shade = Math.round(30 * (1 - Math.abs(x - cx) / halfW)) // fake cylinder highlight
    return [200 + shade / 2, 30 + shade, 36 + shade]
  }
  return background(x, y, w, h)
}

function background(x: number, y: number, w: number, h: number): RGB {
  if (y > h * 0.8) {
    const v = 214 - Math.round(((y - h * 0.8) / (h * 0.2)) * 18) // table
    return [v, v - 6, v - 16]
  }
  const v = 176 + Math.round((x / w) * 22 - (y / h) * 10) // wall gradient
  return [v, v, v + 4]
}

/** PNG bytes of the synthetic product photo. */
export function syntheticProductPng(w = 640, h = 480): Buffer {
  const raw = Buffer.alloc((w * 3 + 1) * h)
  let o = 0
  for (let y = 0; y < h; y++) {
    raw[o++] = 0 // filter: none
    for (let x = 0; x < w; x++) {
      const [r, g, b] = pixel(x, y, w, h)
      raw[o++] = r
      raw[o++] = g
      raw[o++] = b
    }
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(w, 0)
  ihdr.writeUInt32BE(h, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 2 // truecolour RGB
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}
