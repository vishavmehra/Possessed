import { describe, expect, it, vi } from 'vitest'

// images.ts sits on the startup path (shell SpecimenChip): it must not load @/services/db (Dexie) until a blob is read.
const dbMock = vi.hoisted(() => {
  const blobs = new Map<string, { id: string; blob: Blob }>()
  return { blobs, imports: 0, db: { blobs: { get: async (id: string) => blobs.get(id) } } }
})
vi.mock('@/services/db', () => {
  dbMock.imports++
  return { db: dbMock.db }
})

const { loadImage } = await import('./images')

describe('images service', () => {
  it('importing it does not load the db; url refs never load it', async () => {
    expect(dbMock.imports).toBe(0)
    // a url ref goes straight to Image(): stub a minimal decoder (node has no DOM)
    vi.stubGlobal(
      'Image',
      class {
        decoding = ''
        src = ''
        decode = async () => undefined
      },
    )
    const img = await loadImage({ kind: 'url', url: '/demo/a.webp' })
    expect(img.src).toBe('/demo/a.webp')
    expect(dbMock.imports).toBe(0)
  })

  it('a blob ref loads the db once and reports a missing blob', async () => {
    await expect(loadImage({ kind: 'blob', blobId: 'nope' })).rejects.toThrow('missing blob nope')
    expect(dbMock.imports).toBe(1)
    dbMock.blobs.set('b1', { id: 'b1', blob: new Blob(['x'], { type: 'image/png' }) })
    vi.stubGlobal('URL', Object.assign(Object.create(URL), { createObjectURL: () => 'blob:test-1' }))
    const img = await loadImage({ kind: 'blob', blobId: 'b1' })
    expect(img.src).toBe('blob:test-1')
    expect(dbMock.imports).toBe(1)
    vi.unstubAllGlobals()
  })
})
