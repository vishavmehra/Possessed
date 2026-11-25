/**
 * The Crypt: every product + creature the user owns (plus the Demo Crypt). Backed by Dexie.
 * Screens read from this store; only this store writes products/creatures to IndexedDB.
 *
 * Storage goes through a small `CryptStorage` adapter so the store logic is testable in node without IndexedDB
 * (`createCryptStore(memoryStorage)` in crypt.test.ts). The app uses `dexieStorage`.
 */
import { create } from 'zustand'
import type { Creature, Product } from '@shared/schemas'
import { isCursedUnlocked } from '@shared/personalities'
import { db, nowIso } from '@/services/db'

/** db.settings key of the monotonic "creatures ever created" counter owned by this store. */
export const CREATED_COUNT_KEY = 'crypt.createdCreatureCount'
/**
 * Older high-water marks written by screens before this store owned the counter. Read once on load (never written)
 * so existing progress toward the Cursed unlock is kept.
 */
export const LEGACY_CREATED_COUNT_KEYS = ['creaturesEverCreated', 'codex.createdHighWater'] as const

/** Minimal persistence surface the store needs. Every method may run inside `transaction`. */
export interface CryptStorage {
  /** runs `fn` atomically over products, creatures and settings */
  transaction<T>(fn: () => Promise<T>): Promise<T>
  allProducts(): Promise<Product[]>
  /** ordered by createdAt */
  allCreatures(): Promise<Creature[]>
  hasCreature(id: string): Promise<boolean>
  creatureIdsForProduct(productId: string): Promise<string[]>
  putProducts(products: Product[]): Promise<void>
  putCreatures(creatures: Creature[]): Promise<void>
  deleteProduct(id: string): Promise<void>
  deleteCreatures(ids: string[]): Promise<void>
  getSetting(key: string): Promise<unknown>
  putSetting(key: string, value: unknown): Promise<void>
}

export const dexieStorage: CryptStorage = {
  transaction: (fn) => db.transaction('rw', [db.products, db.creatures, db.settings], fn),
  allProducts: () => db.products.toArray(),
  allCreatures: () => db.creatures.orderBy('createdAt').toArray(),
  hasCreature: async (id) => (await db.creatures.get(id)) !== undefined,
  creatureIdsForProduct: async (productId) =>
    (await db.creatures.where('productId').equals(productId).primaryKeys()) as string[],
  putProducts: async (products) => void (await db.products.bulkPut(products)),
  putCreatures: async (creatures) => void (await db.creatures.bulkPut(creatures)),
  deleteProduct: (id) => db.products.delete(id),
  deleteCreatures: (ids) => db.creatures.bulkDelete(ids),
  getSetting: async (key) => (await db.settings.get(key))?.value,
  putSetting: async (key, value) => void (await db.settings.put({ key, value })),
}

/** A stored counter value as a non-negative integer (anything unusable reads as 0). */
export function readCount(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0
}

export type RemoveProductResult =
  | { ok: true; removedCreatureIds: string[] }
  /** refused: creatures still reference the product and `cascade` was not set. Nothing was deleted. */
  | { ok: false; reason: 'referenced'; creatureIds: string[] }

export interface CryptState {
  ready: boolean
  products: Record<string, Product>
  creatures: Creature[]
  /** creatures EVER created by the user (demo never counts). Monotonic: never lowered by remove or exorcise. */
  createdCreatureCount: number
  load: () => Promise<void>
  upsertProduct: (p: Product) => Promise<void>
  /** a non-demo creature whose id is not stored yet raises createdCreatureCount by 1 */
  upsertCreature: (c: Creature) => Promise<void>
  /** permanent delete. The Exorcise UI must offer its 5 s resurrection window BEFORE calling this. */
  removeCreature: (id: string) => Promise<void>
  /**
   * Permanent delete of a product. Refused while creatures reference it, unless `cascade` is set, in which case
   * those creatures are deleted too (createdCreatureCount is unchanged either way).
   */
  removeProduct: (id: string, opts?: { cascade?: boolean }) => Promise<RemoveProductResult>
  getCreature: (id: string) => { creature: Creature; product: Product } | null
}

export const selectCreatedCreatureCount = (s: CryptState) => s.createdCreatureCount
/** Cursed variants unlock (shared/personalities isCursedUnlocked) from the persisted counter. */
export const selectCursedUnlocked = (s: CryptState) => isCursedUnlocked(s.createdCreatureCount)

export function createCryptStore(storage: CryptStorage) {
  return create<CryptState>()((set, get) => ({
    ready: false,
    products: {},
    creatures: [],
    createdCreatureCount: 0,

    load: async () => {
      if (get().ready) return
      const { DEMO_PRODUCTS, DEMO_CREATURES } = await import('@/data/demoCrypt')
      const { products, creatures, count } = await storage.transaction(async () => {
        // Seed (or refresh) demo records; user creations are never touched.
        await storage.putProducts(DEMO_PRODUCTS)
        const existing = new Set((await storage.allCreatures()).map((c) => c.id))
        await storage.putCreatures(DEMO_CREATURES.filter((c) => !existing.has(c.id)))
        const [products, creatures] = await Promise.all([storage.allProducts(), storage.allCreatures()])
        // Counter: max of the stored value, the legacy high-water marks and the user's creatures right now.
        const stored = readCount(await storage.getSetting(CREATED_COUNT_KEY))
        let count = Math.max(stored, creatures.filter((c) => c.isDemo !== true).length)
        for (const key of LEGACY_CREATED_COUNT_KEYS) count = Math.max(count, readCount(await storage.getSetting(key)))
        if (count !== stored) await storage.putSetting(CREATED_COUNT_KEY, count)
        return { products, creatures, count }
      })
      set((s) => ({
        ready: true,
        products: Object.fromEntries(products.map((p) => [p.id, p])),
        creatures,
        createdCreatureCount: Math.max(s.createdCreatureCount, count),
      }))
    },

    upsertProduct: async (p) => {
      const next = { ...p, updatedAt: nowIso() }
      await storage.putProducts([next])
      set((s) => ({ products: { ...s.products, [p.id]: next } }))
    },

    upsertCreature: async (c) => {
      const next = { ...c, updatedAt: nowIso() }
      const count = await storage.transaction(async () => {
        const isNew = c.isDemo !== true && !(await storage.hasCreature(c.id))
        await storage.putCreatures([next])
        if (!isNew) return null
        const n = readCount(await storage.getSetting(CREATED_COUNT_KEY)) + 1
        await storage.putSetting(CREATED_COUNT_KEY, n)
        return n
      })
      set((s) => {
        const i = s.creatures.findIndex((x) => x.id === c.id)
        const creatures = i === -1 ? [...s.creatures, next] : s.creatures.map((x) => (x.id === c.id ? next : x))
        return { creatures, createdCreatureCount: count === null ? s.createdCreatureCount : Math.max(s.createdCreatureCount, count) }
      })
    },

    removeCreature: async (id) => {
      await storage.deleteCreatures([id])
      set((s) => ({ creatures: s.creatures.filter((c) => c.id !== id) }))
    },

    removeProduct: async (id, opts) => {
      const cascade = opts?.cascade === true
      const result = await storage.transaction(async (): Promise<RemoveProductResult> => {
        const creatureIds = await storage.creatureIdsForProduct(id)
        if (creatureIds.length > 0 && !cascade) return { ok: false, reason: 'referenced', creatureIds }
        if (creatureIds.length > 0) await storage.deleteCreatures(creatureIds)
        await storage.deleteProduct(id)
        return { ok: true, removedCreatureIds: creatureIds }
      })
      if (!result.ok) return result
      const gone = new Set(result.removedCreatureIds)
      set((s) => {
        const products = { ...s.products }
        delete products[id]
        return { products, creatures: s.creatures.filter((c) => !gone.has(c.id)) }
      })
      return result
    },

    getCreature: (id) => {
      const creature = get().creatures.find((c) => c.id === id)
      if (!creature) return null
      const product = get().products[creature.productId]
      return product ? { creature, product } : null
    },
  }))
}

export const useCrypt = createCryptStore(dexieStorage)
