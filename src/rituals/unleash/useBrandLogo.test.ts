import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearBrandLogoCache, loadBrandLogo } from './useBrandLogo'

const png = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' })
const bitmap = { width: 200, height: 80, close: vi.fn() }

beforeEach(() => clearBrandLogoCache())
afterEach(() => vi.unstubAllGlobals())

describe('loadBrandLogo', () => {
  it('decodes the stored blob once and serves the same bitmap afterwards', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn(() => Promise.resolve(bitmap)))
    const read = vi.fn(() => Promise.resolve(png))
    const a = await loadBrandLogo('blob_1', read)
    const b = await loadBrandLogo('blob_1', read)
    expect(a).toMatchObject({ width: 200, height: 80, plate: 'bone' })
    expect(b).toBe(a)
    expect(read).toHaveBeenCalledTimes(1)
  })

  it('falls back to undefined (the wordmark) when the blob is missing, storage throws, or the image cannot be decoded', async () => {
    vi.stubGlobal('createImageBitmap', () => Promise.reject(new Error('corrupt')))
    expect(await loadBrandLogo('gone', () => Promise.resolve(undefined))).toBeUndefined()
    expect(await loadBrandLogo('db', () => Promise.reject(new Error('IndexedDB unavailable')))).toBeUndefined()
    expect(await loadBrandLogo('bad', () => Promise.resolve(png))).toBeUndefined()
  })

  it('does not cache a failure: a later retry that succeeds is used', async () => {
    let ok = false
    vi.stubGlobal('createImageBitmap', () => (ok ? Promise.resolve(bitmap) : Promise.reject(new Error('not yet'))))
    expect(await loadBrandLogo('late', () => Promise.resolve(png))).toBeUndefined()
    ok = true
    expect(await loadBrandLogo('late', () => Promise.resolve(png))).toMatchObject({ width: 200 })
  })
})
