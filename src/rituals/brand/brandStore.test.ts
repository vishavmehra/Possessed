import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BrandProfile } from '@shared/schemas'
import { createBrandStore, type BrandStorage, type StoredBrands } from './brandStore'
import { emptyDraft, exampleDraft, type BrandKit } from './brandDraft'

/** in-memory stand-in for the Dexie adapter (same contract, no IndexedDB) */
function memoryStorage(seed: Partial<StoredBrands> = {}) {
  const state = {
    brands: new Map<string, BrandProfile>((seed.brands ?? []).map((b) => [b.id, b])),
    kits: new Map<string, BrandKit>(Object.entries(seed.kits ?? {})),
    blobs: new Map<string, Blob>(),
    activeId: seed.activeId ?? null,
    failWrites: false,
  }
  let blobSeq = 0
  const storage: BrandStorage = {
    async loadAll() {
      return { brands: [...state.brands.values()], kits: Object.fromEntries(state.kits), activeId: state.activeId, invalidKits: [] }
    },
    async save({ profile, kit, newLogo, dropBlobId, makeActive }) {
      if (state.failWrites) throw new Error('write blocked')
      let stored = kit
      if (newLogo) {
        const blobId = `blob_${++blobSeq}`
        state.blobs.set(blobId, newLogo)
        stored = { ...kit, logo: { kind: 'blob', blobId } }
      }
      state.brands.set(profile.id, profile)
      state.kits.set(profile.id, stored)
      if (makeActive) state.activeId = profile.id
      if (dropBlobId && dropBlobId !== stored.logo?.blobId) state.blobs.delete(dropBlobId)
      return stored
    },
    async remove(id, logoBlobId) {
      if (state.failWrites) throw new Error('delete blocked')
      state.brands.delete(id)
      state.kits.delete(id)
      if (logoBlobId) state.blobs.delete(logoBlobId)
      if (state.activeId === id) state.activeId = null
    },
    async setActive(id) {
      state.activeId = id
    },
  }
  return { state, storage }
}

const named = (id: string, name: string) => ({ ...emptyDraft(id), name })

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('brand store', () => {
  it('the first saved brand becomes active, the second does not', async () => {
    const { state, storage } = memoryStorage()
    const store = createBrandStore(storage)
    await store.getState().load()
    expect((await store.getState().save(named('a', 'Alpha'))).ok).toBe(true)
    expect(store.getState().activeId).toBe('a')
    expect(state.activeId).toBe('a')
    await store.getState().save(named('b', 'Beta'))
    expect(store.getState().activeId).toBe('a')
    expect(store.getState().brands.map((b) => b.id)).toEqual(['a', 'b'])
  })

  it('an invalid save writes nothing', async () => {
    const { state, storage } = memoryStorage()
    const store = createBrandStore(storage)
    const r = await store.getState().save(emptyDraft('a'))
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.problems.map((p) => p.fieldId)).toContain('brand-name')
    expect(state.brands.size).toBe(0)
    expect(store.getState().brands).toHaveLength(0)
  })

  it('a failed write reports the error and leaves state untouched', async () => {
    const { state, storage } = memoryStorage()
    const store = createBrandStore(storage)
    state.failWrites = true
    const r = await store.getState().save(exampleDraft('a'))
    expect(r).toMatchObject({ ok: false, error: 'write blocked' })
    expect(store.getState().brands).toHaveLength(0)
  })

  it('stores a new logo, swaps it on replace and drops it on removal', async () => {
    const { state, storage } = memoryStorage()
    const store = createBrandStore(storage)
    const blob = (t: string) => new Blob([t], { type: 'image/png' })
    await store.getState().save({ ...named('a', 'Alpha'), logo: { blob: blob('one') } })
    const first = store.getState().kits.a.logo!.blobId
    expect(state.blobs.has(first)).toBe(true)
    await store.getState().save({ ...named('a', 'Alpha'), logo: { blob: blob('two') } })
    const second = store.getState().kits.a.logo!.blobId
    expect(second).not.toBe(first)
    expect(state.blobs.has(first)).toBe(false)
    expect(state.blobs.has(second)).toBe(true)
    await store.getState().save({ ...named('a', 'Alpha'), logo: null })
    expect(store.getState().kits.a.logo).toBeUndefined()
    expect(state.blobs.size).toBe(0)
  })

  it('removal is two-phase: hidden now, deleted after the window, undo restores everything', async () => {
    const { state, storage } = memoryStorage()
    const store = createBrandStore(storage)
    await store.getState().save(named('a', 'Alpha'))
    await store.getState().save(named('b', 'Beta'))
    expect(store.getState().remove('a')).toBe(true)
    expect(store.getState().brands.map((b) => b.id)).toEqual(['b'])
    expect(store.getState().activeId).toBeNull()
    expect(state.brands.has('a')).toBe(true) // not deleted yet

    store.getState().undoRemove('a')
    expect(store.getState().brands.map((b) => b.id)).toEqual(['a', 'b'])
    expect(store.getState().activeId).toBe('a')
    await vi.advanceTimersByTimeAsync(6000)
    expect(state.brands.has('a')).toBe(true)

    store.getState().remove('b')
    await vi.advanceTimersByTimeAsync(5100)
    expect(state.brands.has('b')).toBe(false)
    expect(state.kits.has('b')).toBe(false)
  })

  it('a failed delayed delete puts the brand back and says why', async () => {
    const { state, storage } = memoryStorage()
    const store = createBrandStore(storage)
    await store.getState().save(named('a', 'Alpha'))
    state.failWrites = true
    store.getState().remove('a')
    await vi.advanceTimersByTimeAsync(5100)
    expect(store.getState().brands.map((b) => b.id)).toEqual(['a'])
    expect(store.getState().removeError).toMatch(/blocked/)
  })

  it('load failure is reported and retryable', async () => {
    const { storage } = memoryStorage()
    let fail = true
    const flaky: BrandStorage = { ...storage, loadAll: () => (fail ? Promise.reject(new Error('IndexedDB blocked')) : storage.loadAll()) }
    const store = createBrandStore(flaky)
    await store.getState().load()
    expect(store.getState()).toMatchObject({ status: 'error', error: 'IndexedDB blocked' })
    fail = false
    await store.getState().load()
    expect(store.getState().status).toBe('ready')
  })
})
