import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import {
  cameraFailure,
  cameraReducer,
  cameraSupportFailure,
  classifyCameraError,
  fitWithin,
  initialCameraState,
  MAX_UPLOAD_BYTES,
  validateImageHeader,
  type CameraSession,
  type CameraState,
} from './capture'
import { orientedSize, readImageMeta, sniffImageMime } from './imageMeta'

/* ── crafted file headers ── */
const u16be = (n: number) => [(n >> 8) & 255, n & 255]
const u32be = (n: number) => [(n >>> 24) & 255, (n >> 16) & 255, (n >> 8) & 255, n & 255]

function jpeg(width: number, height: number, orientation?: number): Uint8Array {
  const bytes: number[] = [0xff, 0xd8]
  if (orientation) {
    // APP1 Exif, little-endian TIFF, one IFD0 entry: orientation (0x0112, SHORT, 1)
    const tiff = [0x49, 0x49, 0x2a, 0x00, 8, 0, 0, 0, 1, 0, 0x12, 0x01, 3, 0, 1, 0, 0, 0, orientation, 0, 0, 0, 0, 0, 0, 0]
    const payload = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff]
    bytes.push(0xff, 0xe1, ...u16be(payload.length + 2), ...payload)
  }
  // SOF0: len 17, precision 8, height, width, 3 components
  bytes.push(0xff, 0xc0, ...u16be(17), 8, ...u16be(height), ...u16be(width), 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1)
  bytes.push(0xff, 0xda, 0, 12, 3, 1, 0, 2, 0x11, 3, 0x11, 0, 63, 0)
  return Uint8Array.from(bytes)
}

function png(width: number, height: number): Uint8Array {
  return Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, ...u32be(width), ...u32be(height), 8, 6, 0, 0, 0])
}

function webpLossy(width: number, height: number): Uint8Array {
  const b = new Uint8Array(40)
  b.set([0x52, 0x49, 0x46, 0x46, 32, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20])
  b[26] = width & 255
  b[27] = (width >> 8) & 0x3f
  b[28] = height & 255
  b[29] = (height >> 8) & 0x3f
  return b
}

describe('upload validation', () => {
  it('reads size and type from JPEG, PNG and WebP headers', () => {
    expect(readImageMeta(jpeg(4000, 3000))).toMatchObject({ mime: 'image/jpeg', width: 4000, height: 3000, exifOrientation: 1 })
    expect(readImageMeta(png(800, 600))).toMatchObject({ mime: 'image/png', width: 800, height: 600 })
    expect(readImageMeta(webpLossy(640, 480))).toMatchObject({ mime: 'image/webp', width: 640, height: 480 })
  })

  it('reads EXIF orientation and swaps the oriented size for rotated photos', () => {
    const meta = readImageMeta(jpeg(4000, 3000, 6))!
    expect(meta.exifOrientation).toBe(6)
    expect(orientedSize(meta)).toEqual({ width: 3000, height: 4000 })
    expect(orientedSize(readImageMeta(jpeg(4000, 3000, 3))!)).toEqual({ width: 4000, height: 3000 })
  })

  it('rejects non-images by magic bytes, not by name', () => {
    const text = new TextEncoder().encode('<html><body>not an image</body></html>')
    const r = validateImageHeader(text, text.length)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.code).toBe('not-an-image')
    const pdf = new TextEncoder().encode('%PDF-1.7 fake')
    expect(validateImageHeader(pdf, pdf.length).ok).toBe(false)
  })

  it('gives a specific message for GIF / HEIC instead of "not an image"', () => {
    const gif = new TextEncoder().encode('GIF89a......')
    const r = validateImageHeader(gif, 100)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.code).toBe('unsupported-type')
    const heic = Uint8Array.from([0, 0, 0, 24, ...new TextEncoder().encode('ftypheic'), 0, 0, 0, 0])
    const r2 = validateImageHeader(heic, 100)
    if (!r2.ok) expect(r2.code).toBe('unsupported-type')
  })

  it('rejects empty, oversize and absurd-resolution files', () => {
    const ok = png(100, 100)
    const empty = validateImageHeader(ok, 0)
    expect(!empty.ok && empty.code).toBe('empty')
    const big = validateImageHeader(ok, MAX_UPLOAD_BYTES + 1)
    expect(!big.ok && big.code).toBe('too-large')
    const huge = validateImageHeader(png(20000, 20000), 1000)
    expect(!huge.ok && huge.code).toBe('too-many-pixels')
    expect(validateImageHeader(ok, 1000).ok).toBe(true)
  })

  it('rejects a truncated image header as corrupt', () => {
    const r = validateImageHeader(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0]), 500)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.code).toBe('corrupt')
  })

  it('sniffImageMime ignores everything but magic bytes', () => {
    expect(sniffImageMime(png(1, 1))).toBe('image/png')
    expect(sniffImageMime(new Uint8Array([1, 2, 3]))).toBeNull()
  })
})

describe('fitWithin (downscale to <= 1536)', () => {
  it('never upscales and keeps aspect ratio', () => {
    expect(fitWithin(800, 600, 1536)).toEqual({ width: 800, height: 600, scale: 1 })
    const f = fitWithin(4032, 3024, 1536)
    expect(f.width).toBe(1536)
    expect(f.height).toBe(1152)
  })

  it('property: result fits the bound and preserves aspect within a pixel', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 12000 }), fc.integer({ min: 1, max: 12000 }), fc.integer({ min: 64, max: 2048 }), (w, h, max) => {
        const f = fitWithin(w, h, max)
        expect(Math.max(f.width, f.height)).toBeLessThanOrEqual(max)
        expect(f.width).toBeGreaterThanOrEqual(1)
        expect(f.height).toBeGreaterThanOrEqual(1)
        expect(f.width).toBeLessThanOrEqual(w)
        expect(f.height).toBeLessThanOrEqual(h)
        // rounding moves each side by at most half a pixel, so the ratio error is bounded accordingly
        expect(Math.abs(f.width - w * f.scale)).toBeLessThanOrEqual(0.5 + 1e-9 + (f.width === 1 ? 1 : 0))
      }),
    )
  })
})

describe('camera failure classification', () => {
  it('maps DOMException names to a status with a recovery hint', () => {
    expect(classifyCameraError({ name: 'NotAllowedError' })).toMatchObject({ status: 'denied', code: 'permission-denied', canRetry: true })
    expect(classifyCameraError({ name: 'NotFoundError' })).toMatchObject({ status: 'unavailable', code: 'no-device' })
    expect(classifyCameraError({ name: 'NotReadableError' })).toMatchObject({ status: 'unavailable', code: 'in-use' })
    expect(classifyCameraError({ name: 'OverconstrainedError' })).toMatchObject({ code: 'overconstrained' })
    expect(classifyCameraError(new Error('weird'))).toMatchObject({ code: 'unknown' })
    expect(classifyCameraError(null).code).toBe('unknown')
  })

  it('a SecurityError / TypeError on an insecure page is insecure-context', () => {
    expect(classifyCameraError({ name: 'SecurityError' }, { secureContext: false }).status).toBe('insecure-context')
    expect(classifyCameraError({ name: 'TypeError' }, { secureContext: false }).status).toBe('insecure-context')
    expect(classifyCameraError({ name: 'TypeError' }, { secureContext: true }).code).toBe('no-api')
  })

  it('every failure offers a next action in its hint', () => {
    for (const code of ['permission-denied', 'insecure-context', 'no-api', 'no-device', 'in-use', 'overconstrained', 'aborted', 'unknown'] as const) {
      const f = cameraFailure(code)
      expect(f.hint.length).toBeGreaterThan(20)
      expect(f.hint.toLowerCase()).toMatch(/upload|retry|switch|try|open/)
    }
  })

  it('cameraSupportFailure reports insecure contexts and missing APIs, and null when fine', () => {
    expect(cameraSupportFailure({ isSecureContext: false, hasGetUserMedia: true })?.status).toBe('insecure-context')
    expect(cameraSupportFailure({ isSecureContext: true, hasGetUserMedia: false })?.code).toBe('no-api')
    expect(cameraSupportFailure({ isSecureContext: true, hasGetUserMedia: true })).toBeNull()
  })
})

describe('camera state machine', () => {
  const session = { stop() {} } as unknown as CameraSession
  const run = (events: Parameters<typeof cameraReducer>[1][], from: CameraState = initialCameraState) => events.reduce(cameraReducer, from)

  it('prompt -> requesting -> granted -> (stop) prompt', () => {
    const s1 = run([{ type: 'request' }])
    expect(s1.status).toBe('requesting')
    const s2 = run([{ type: 'granted', session }], s1)
    expect(s2.status).toBe('granted')
    expect(run([{ type: 'stop' }], s2).status).toBe('prompt')
  })

  it('failures land in denied / unavailable / insecure-context and carry the failure', () => {
    const req = run([{ type: 'request' }])
    const denied = run([{ type: 'failed', failure: cameraFailure('permission-denied') }], req)
    expect(denied.status).toBe('denied')
    expect(run([{ type: 'failed', failure: cameraFailure('no-device') }], req).status).toBe('unavailable')
    expect(run([{ type: 'failed', failure: cameraFailure('insecure-context') }], req).status).toBe('insecure-context')
  })

  it('denied and unavailable can retry; insecure-context cannot', () => {
    expect(run([{ type: 'request' }], run([{ type: 'failed', failure: cameraFailure('permission-denied') }])).status).toBe('requesting')
    expect(run([{ type: 'request' }], run([{ type: 'failed', failure: cameraFailure('no-device') }])).status).toBe('requesting')
    expect(run([{ type: 'request' }], run([{ type: 'failed', failure: cameraFailure('insecure-context') }])).status).toBe('insecure-context')
  })

  it('a late "granted" cannot resurrect a stream after the user left; duplicate requests are ignored', () => {
    expect(run([{ type: 'granted', session }]).status).toBe('prompt')
    expect(run([{ type: 'request' }, { type: 'request' }]).status).toBe('requesting')
  })

  it('the permission API can pre-empt the prompt with "denied", but never overrides a live stream', () => {
    expect(run([{ type: 'permission', state: 'denied' }]).status).toBe('denied')
    const granted = run([{ type: 'request' }, { type: 'granted', session }])
    expect(run([{ type: 'permission', state: 'denied' }], granted).status).toBe('granted')
  })
})
