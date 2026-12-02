import { describe, expect, it, vi } from 'vitest'
import type { Creature, Product } from '@shared/schemas'
import { CURSED_UNLOCK_COUNT } from '@shared/cursed'
import { DEMO_CREATURES, DEMO_PRODUCTS } from '@/data/demoCrypt'

// No IndexedDB in node (fake-indexeddb is not installed): keep Dexie out and test through an in-memory adapter.
// The fake db only backs the dexieStorage lazy-import test; `dbImports` counts how often the module is evaluated.
const dbMock = vi.hoisted(() => {
  const settings = new Map<string, unknown>([['k', 7]])
  const db = {
    products: {},
    creatures: {},
    settings: {
      get: async (key: string) => (settings.has(key) ? { key, value: settings.get(key) } : undefined),
      put: async (r: { key: string; value: unknown }) => void settings.set(r.key, r.value),
    },
    transaction: (_mode: string, _tables: unknown[], fn: () => Promise<unknown>) => fn(),
  }
  return { db, settings, imports: 0 }
})
vi.mock('@/services/db', () => {
  dbMock.imports++
  return { db: dbMock.db, nowIso: () => '2026-11-25T00:00:00.000Z' }
})

const { createCryptStore, dexieStorage, readCount, selectCursedUnlocked, CREATED_COUNT_KEY } = await import('./crypt')
type CryptStorage = import('./crypt').CryptStorage

/** In-memory CryptStorage. `transaction` snapshots and restores on throw, like a Dexie rw transaction. */
function memoryStorage() {
  const products = new Map<string, Product>()
  const creatures = new Map<string, Creature>()
  const settings = new Map<string, unknown>()
  const storage: CryptStorage = {
    transaction: async (fn) => {
      const snap = [new Map(products), new Map(creatures), new Map(settings)] as const
      try {
        return await fn()
      } catch (e) {
        for (const [live, saved] of [
          [products, snap[0]],
          [creatures, snap[1]],
          [settings, snap[2]],
        ] as Array<[Map<string, unknown>, Map<string, unknown>]>) {
          live.clear()
          saved.forEach((v, k) => live.set(k, v))
        }
        throw e
      }
    },
    allProducts: async () => [...products.values()],
    allCreatures: async () => [...creatures.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    hasCreature: async (id) => creatures.has(id),
    creatureIdsForProduct: async (pid) => [...creatures.values()].filter((c) => c.productId === pid).map((c) => c.id),
    putProducts: async (list) => list.forEach((p) => products.set(p.id, p)),
    putCreatures: async (list) => list.forEach((c) => creatures.set(c.id, c)),
    deleteProduct: async (id) => void products.delete(id),
    deleteCreatures: async (ids) => ids.forEach((id) => creatures.delete(id)),
    getSetting: async (k) => settings.get(k),
    putSetting: async (k, v) => void settings.set(k, v),
  }
  return { storage, products, creatures, settings }
}

const userProduct = (id = 'prod_user1'): Product => ({ ...DEMO_PRODUCTS[0]!, id, isDemo: false })
const userCreature = (id: string, productId = 'prod_user1'): Creature => ({
  ...DEMO_CREATURES[0]!,
  id,
  productId,
  isDemo: false,
  createdAt: `2026-11-25T00:00:0${id.length % 10}.000Z`,
})

async function loadedStore(mem = memoryStorage()) {
  const store = createCryptStore(mem.storage)
  await store.getState().load()
  return { store, mem }
}

describe('dexieStorage (lazy db)', () => {
  it('importing the store does not load @/services/db; first use loads it once', async () => {
    // runs first: no earlier test touches dexieStorage, and createCryptStore(memoryStorage) never imports db
    expect(dbMock.imports).toBe(0)
    expect(await dexieStorage.getSetting('k')).toBe(7)
    expect(dbMock.imports).toBe(1)
    await dexieStorage.transaction(async () => {
      await dexieStorage.putSetting('k2', 3)
      return dexieStorage.getSetting('k2')
    })
    expect(dbMock.settings.get('k2')).toBe(3)
    expect(dbMock.imports).toBe(1)
  })
})

describe('readCount', () => {
  it('accepts non-negative finite numbers only', () => {
    expect(readCount(3)).toBe(3)
    expect(readCount(3.9)).toBe(3)
    for (const bad of [undefined, null, '5', -2, Number.NaN, Number.POSITIVE_INFINITY, {}]) expect(readCount(bad)).toBe(0)
  })
})

describe('removeProduct', () => {
  it('deletes an unreferenced product from storage and the store', async () => {
    const { store, mem } = await loadedStore()
    await store.getState().upsertProduct(userProduct())
    const r = await store.getState().removeProduct('prod_user1')
    expect(r).toEqual({ ok: true, removedCreatureIds: [] })
    expect(mem.products.has('prod_user1')).toBe(false)
    expect(store.getState().products['prod_user1']).toBeUndefined()
  })

  it('refuses while a creature references it and deletes nothing', async () => {
    const { store, mem } = await loadedStore()
    await store.getState().upsertProduct(userProduct())
    await store.getState().upsertCreature(userCreature('cr_a'))
    const r = await store.getState().removeProduct('prod_user1')
    expect(r).toEqual({ ok: false, reason: 'referenced', creatureIds: ['cr_a'] })
    expect(mem.products.has('prod_user1')).toBe(true)
    expect(mem.creatures.has('cr_a')).toBe(true)
    expect(store.getState().products['prod_user1']).toBeDefined()
    expect(store.getState().getCreature('cr_a')).not.toBeNull()
  })

  it('cascade deletes the referencing creatures too, other creatures stay', async () => {
    const { store, mem } = await loadedStore()
    await store.getState().upsertProduct(userProduct())
    await store.getState().upsertProduct(userProduct('prod_user2'))
    await store.getState().upsertCreature(userCreature('cr_a'))
    await store.getState().upsertCreature(userCreature('cr_bb'))
    await store.getState().upsertCreature(userCreature('cr_other', 'prod_user2'))
    const r = await store.getState().removeProduct('prod_user1', { cascade: true })
    expect(r.ok).toBe(true)
    expect(r.ok && [...r.removedCreatureIds].sort()).toEqual(['cr_a', 'cr_bb'])
    expect(mem.products.has('prod_user1')).toBe(false)
    expect([...mem.creatures.keys()]).not.toContain('cr_a')
    expect(mem.creatures.has('cr_other')).toBe(true)
    const ids = store.getState().creatures.map((c) => c.id)
    expect(ids).not.toContain('cr_a')
    expect(ids).not.toContain('cr_bb')
    expect(ids).toContain('cr_other')
    expect(store.getState().createdCreatureCount).toBe(3)
  })
})

describe('onRemoved hook (shelf copy takedown)', () => {
  it('fires for removeCreature and for the removeProduct cascade, never for a refused removal', async () => {
    const onRemoved = vi.fn()
    const mem = memoryStorage()
    const store = createCryptStore(mem.storage, onRemoved)
    await store.getState().load()
    await store.getState().upsertProduct(userProduct())
    await store.getState().upsertCreature(userCreature('cr_a'))
    await store.getState().upsertCreature(userCreature('cr_bb'))
    await store.getState().removeCreature('cr_a')
    expect(onRemoved).toHaveBeenLastCalledWith(['cr_a'])
    await store.getState().upsertCreature(userCreature('cr_c'))
    onRemoved.mockClear()
    expect((await store.getState().removeProduct('prod_user1')).ok).toBe(false)
    expect(onRemoved).not.toHaveBeenCalled()
    await store.getState().removeProduct('prod_user1', { cascade: true })
    expect(onRemoved).toHaveBeenCalledTimes(1)
    expect([...onRemoved.mock.calls[0]![0]].sort()).toEqual(['cr_bb', 'cr_c'])
  })
})

describe('createdCreatureCount', () => {
  it('starts at 0 with only the Demo Crypt (demo creatures never count)', async () => {
    const { store, mem } = await loadedStore()
    expect(store.getState().creatures.length).toBe(DEMO_CREATURES.length)
    expect(store.getState().createdCreatureCount).toBe(0)
    await store.getState().upsertCreature({ ...DEMO_CREATURES[0]!, name: 'Renamed demo' })
    expect(store.getState().createdCreatureCount).toBe(0)
    expect(readCount(mem.settings.get(CREATED_COUNT_KEY))).toBe(0)
  })

  it('increments once per new non-demo creature, not on update of an existing one', async () => {
    const { store, mem } = await loadedStore()
    await store.getState().upsertCreature(userCreature('cr_a'))
    await store.getState().upsertCreature({ ...userCreature('cr_a'), name: 'Edited' })
    await store.getState().upsertCreature(userCreature('cr_bb'))
    expect(store.getState().createdCreatureCount).toBe(2)
    expect(mem.settings.get(CREATED_COUNT_KEY)).toBe(2)
  })

  it('never decreases on removeCreature (exorcise) or cascade removeProduct', async () => {
    const { store } = await loadedStore()
    await store.getState().upsertCreature(userCreature('cr_a'))
    await store.getState().upsertCreature(userCreature('cr_bb'))
    await store.getState().removeCreature('cr_a')
    expect(store.getState().createdCreatureCount).toBe(2)
    await store.getState().removeProduct('prod_user1', { cascade: true })
    expect(store.getState().createdCreatureCount).toBe(2)
  })

  it('survives a reload (new store over the same storage)', async () => {
    const mem = memoryStorage()
    const first = (await loadedStore(mem)).store
    await first.getState().upsertCreature(userCreature('cr_a'))
    await first.getState().upsertCreature(userCreature('cr_bb'))
    await first.getState().removeCreature('cr_a')
    await first.getState().removeCreature('cr_bb')
    const second = (await loadedStore(mem)).store
    expect(second.getState().createdCreatureCount).toBe(2)
    await second.getState().upsertCreature(userCreature('cr_ccc'))
    expect(second.getState().createdCreatureCount).toBe(3)
  })

  it('on load keeps the higher of stored, legacy keys and current user creatures', async () => {
    const mem = memoryStorage()
    mem.settings.set(CREATED_COUNT_KEY, 1)
    mem.settings.set('creaturesEverCreated', 4)
    mem.settings.set('codex.createdHighWater', 'garbage')
    const { store } = await loadedStore(mem)
    expect(store.getState().createdCreatureCount).toBe(4)
    expect(mem.settings.get(CREATED_COUNT_KEY)).toBe(4)

    const mem2 = memoryStorage()
    mem2.creatures.set('cr_a', userCreature('cr_a'))
    mem2.creatures.set('cr_bb', userCreature('cr_bb'))
    expect((await loadedStore(mem2)).store.getState().createdCreatureCount).toBe(2)
  })

  it('a failed write leaves the counter unchanged', async () => {
    const mem = memoryStorage()
    const { store } = await loadedStore(mem)
    const put = mem.storage.putSetting
    mem.storage.putSetting = async () => {
      throw new Error('quota')
    }
    await expect(store.getState().upsertCreature(userCreature('cr_a'))).rejects.toThrow('quota')
    mem.storage.putSetting = put
    expect(store.getState().createdCreatureCount).toBe(0)
    expect(mem.creatures.has('cr_a')).toBe(false)
  })

  it('selectCursedUnlocked flips at CURSED_UNLOCK_COUNT', async () => {
    const { store } = await loadedStore()
    for (let i = 0; i < CURSED_UNLOCK_COUNT - 1; i++) await store.getState().upsertCreature(userCreature(`cr_${i}`))
    expect(selectCursedUnlocked(store.getState())).toBe(false)
    await store.getState().upsertCreature(userCreature('cr_last'))
    expect(store.getState().createdCreatureCount).toBe(CURSED_UNLOCK_COUNT)
    expect(selectCursedUnlocked(store.getState())).toBe(true)
  })
})
