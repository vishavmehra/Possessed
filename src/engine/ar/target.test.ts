/**
 * Node-testable parts of the compile path. The real compile needs WebGL + canvas (browser-only); it was run
 * in headless Chromium via /lab/ar?autocompile=1 (see docs/_handoff/AR.md for the measured result).
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TargetCompileError, ensureTrackingTarget, loadTargetBuffer } from './target'
import { MINDAR_ENTRY_PATH, MINDAR_VERSION } from './mindar'

afterEach(() => vi.unstubAllGlobals())

describe('loadTargetBuffer', () => {
  it('passes an ArrayBuffer straight through', async () => {
    const buf = new Uint8Array([1, 2, 3]).buffer
    expect(await loadTargetBuffer(buf)).toBe(buf)
  })
  it('reads a Blob exactly (no encoder padding)', async () => {
    const bytes = new Uint8Array([9, 8, 7, 6])
    const out = new Uint8Array(await loadTargetBuffer(new Blob([bytes])))
    expect([...out]).toEqual([9, 8, 7, 6])
  })
  it('fetches a url ref and rejects with a clear error on HTTP failure', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new Uint8Array([5, 5]), { status: 200 })))
    expect((await loadTargetBuffer({ kind: 'url', url: '/x.mind' })).byteLength).toBe(2)
    vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 404 })))
    await expect(loadTargetBuffer({ kind: 'url', url: '/missing.mind' })).rejects.toBeInstanceOf(TargetCompileError)
  })
})

describe('ensureTrackingTarget', () => {
  it('reuses an existing url target without compiling or touching IndexedDB', async () => {
    const ref = { kind: 'url', url: '/assets/targets/demo.mind' } as const
    const out = await ensureTrackingTarget({ trackingTarget: ref, cutout: { kind: 'url', url: '/c.png' } })
    expect(out).toEqual({ ref, reused: true })
  })
})

describe('vendored runtime pin', () => {
  it('points at the folder that exists in public/ and the version in PROVENANCE', async () => {
    expect(MINDAR_VERSION).toBe('1.2.5')
    expect(MINDAR_ENTRY_PATH).toBe('mindar/v1.2.5/mindar-image.prod.js')
    const fs = await import('node:fs')
    expect(fs.existsSync(`public/${MINDAR_ENTRY_PATH}`)).toBe(true)
    expect(fs.existsSync('public/mindar/v1.2.5/controller-mGt1s8dJ.js')).toBe(true)
  })
})
