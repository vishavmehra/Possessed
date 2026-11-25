/**
 * Header-level image inspection (pure, no decoding). Used to
 *  - reject non-images by magic bytes (never trust file.type / the extension),
 *  - read intrinsic size BEFORE decoding so a 100-megapixel file cannot exhaust memory (docs/06 §4.3),
 *  - read the EXIF orientation so callers know whether width/height will be swapped after normalisation.
 */

export type ImageMime = 'image/jpeg' | 'image/png' | 'image/webp'

export interface ImageMeta {
  mime: ImageMime
  /** stored (pre-orientation) pixel size */
  width: number
  height: number
  /** EXIF orientation 1..8 (1 = upright). Always 1 for PNG/WebP without EXIF. */
  exifOrientation: number
}

/** Bytes needed to read the header of any supported format (JPEG EXIF/ICC segments can be long). */
export const HEADER_BYTES = 262_144

export function sniffImageMime(b: Uint8Array): ImageMime | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg'
  if (
    b.length >= 8 &&
    b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 &&
    b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a
  ) {
    return 'image/png'
  }
  if (
    b.length >= 12 &&
    b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && // RIFF
    b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50 // WEBP
  ) {
    return 'image/webp'
  }
  return null
}

const u16be = (b: Uint8Array, o: number) => (b[o] << 8) | b[o + 1]
const u32be = (b: Uint8Array, o: number) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0
const u16le = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8)
const u32le = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0

/** Orientation tag (0x0112) from an APP1 "Exif\0\0" payload starting at `start` (the byte after the 6-byte id). */
function exifOrientationAt(b: Uint8Array, start: number, end: number): number {
  if (start + 8 > end) return 1
  const little = b[start] === 0x49 && b[start + 1] === 0x49
  const big = b[start] === 0x4d && b[start + 1] === 0x4d
  if (!little && !big) return 1
  const r16 = (o: number) => (little ? u16le(b, o) : u16be(b, o))
  const r32 = (o: number) => (little ? u32le(b, o) : u32be(b, o))
  if (r16(start + 2) !== 42) return 1
  const ifd = start + r32(start + 4)
  if (ifd + 2 > end) return 1
  const count = r16(ifd)
  for (let i = 0; i < count; i++) {
    const e = ifd + 2 + i * 12
    if (e + 12 > end) break
    if (r16(e) === 0x0112) {
      const v = r16(e + 8)
      return v >= 1 && v <= 8 ? v : 1
    }
  }
  return 1
}

function readJpeg(b: Uint8Array): ImageMeta | null {
  let o = 2
  let orientation = 1
  while (o + 4 <= b.length) {
    if (b[o] !== 0xff) {
      o++
      continue
    }
    let marker = b[o + 1]
    while (marker === 0xff && o + 2 < b.length) {
      o++
      marker = b[o + 1]
    }
    o += 2
    // standalone markers carry no length
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) continue
    if (marker === 0xd9) break
    if (o + 2 > b.length) break
    const len = u16be(b, o)
    if (len < 2) return null
    if (marker === 0xe1 && o + 8 <= b.length && b[o + 2] === 0x45 && b[o + 3] === 0x78 && b[o + 4] === 0x69 && b[o + 5] === 0x66) {
      orientation = exifOrientationAt(b, o + 8, Math.min(b.length, o + len))
    }
    const isSof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc
    if (isSof) {
      if (o + 7 > b.length) return null
      const height = u16be(b, o + 3)
      const width = u16be(b, o + 5)
      if (!width || !height) return null
      return { mime: 'image/jpeg', width, height, exifOrientation: orientation }
    }
    if (marker === 0xda) break // start of scan without a frame header: malformed
    o += len
  }
  return null
}

function readPng(b: Uint8Array): ImageMeta | null {
  if (b.length < 24) return null
  const width = u32be(b, 16)
  const height = u32be(b, 20)
  if (!width || !height) return null
  return { mime: 'image/png', width, height, exifOrientation: 1 }
}

function readWebp(b: Uint8Array): ImageMeta | null {
  if (b.length < 30) return null
  const tag = String.fromCharCode(b[12], b[13], b[14], b[15])
  let width: number
  let height: number
  if (tag === 'VP8 ') {
    width = u16le(b, 26) & 0x3fff
    height = u16le(b, 28) & 0x3fff
  } else if (tag === 'VP8L') {
    if (b[20] !== 0x2f) return null
    const bits = u32le(b, 21)
    width = (bits & 0x3fff) + 1
    height = ((bits >>> 14) & 0x3fff) + 1
  } else if (tag === 'VP8X') {
    width = (b[24] | (b[25] << 8) | (b[26] << 16)) + 1
    height = (b[27] | (b[28] << 8) | (b[29] << 16)) + 1
  } else return null
  if (!width || !height) return null
  return { mime: 'image/webp', width, height, exifOrientation: 1 }
}

/** Reads type, stored size and EXIF orientation from the first bytes of a file. Null = unsupported or corrupt header. */
export function readImageMeta(bytes: Uint8Array): ImageMeta | null {
  const mime = sniffImageMime(bytes)
  if (mime === 'image/jpeg') return readJpeg(bytes)
  if (mime === 'image/png') return readPng(bytes)
  if (mime === 'image/webp') return readWebp(bytes)
  return null
}

/** Size after EXIF orientation is applied (orientations 5..8 are 90-degree rotations: axes swap). */
export function orientedSize(meta: Pick<ImageMeta, 'width' | 'height' | 'exifOrientation'>): { width: number; height: number } {
  return meta.exifOrientation >= 5
    ? { width: meta.height, height: meta.width }
    : { width: meta.width, height: meta.height }
}
