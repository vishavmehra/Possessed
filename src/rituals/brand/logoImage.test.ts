import { describe, expect, it } from 'vitest'
import { LOGO_MAX_BYTES, LOGO_MESSAGES, checkLogoFile, fitWithin } from './logoImage'

describe('checkLogoFile', () => {
  it('accepts PNG, JPEG and WebP up to 5 MB', () => {
    for (const type of ['image/png', 'image/jpeg', 'image/webp']) expect(checkLogoFile({ type, size: 1000 })).toEqual({ ok: true })
    expect(checkLogoFile({ type: 'image/png', size: LOGO_MAX_BYTES })).toEqual({ ok: true })
  })
  it('rejects SVG, other types, oversize and empty files', () => {
    expect(checkLogoFile({ type: 'image/svg+xml', size: 10 })).toEqual({ ok: false, message: LOGO_MESSAGES.type })
    expect(checkLogoFile({ type: 'application/pdf', size: 10 })).toEqual({ ok: false, message: LOGO_MESSAGES.type })
    expect(checkLogoFile({ type: 'image/png', size: LOGO_MAX_BYTES + 1 })).toEqual({ ok: false, message: LOGO_MESSAGES.size })
    expect(checkLogoFile({ type: 'image/png', size: 0 })).toEqual({ ok: false, message: LOGO_MESSAGES.read })
  })
})

describe('fitWithin', () => {
  it('downscales the long side to 512 and never upscales', () => {
    expect(fitWithin(2048, 1024)).toEqual({ w: 512, h: 256 })
    expect(fitWithin(300, 200)).toEqual({ w: 300, h: 200 })
    expect(fitWithin(1, 4000)).toEqual({ w: 1, h: 512 })
  })
})
