/**
 * The Crypt: every product + creature the user owns (plus the Demo Crypt). Backed by Dexie.
 * Screens read from this store; only this store writes products/creatures to IndexedDB.
 *
 * Storage goes through a small `CryptStorage` adapter so the store logic is testable in node without IndexedDB
 * (`createCryptStore(memoryStorage)` in crypt.test.ts). The app uses `dexieStorage`, which imports
 * `@/services/db` (and so Dexie) lazily on first use, so importing this store is cheap on the startup path.
 */
import { create } from 'zustand'
import type { Creature, Product } from '@shared/schemas'
import { isCursedUnlocked } from '@shared/cursed'

type DbModule = typeof import('@/services/db')
type Db = DbModule['db']

const nowIso = () => new Date().toISOString()

let dbModule: DbModule | undefined
let dbLoading: Promise<DbModule> | undefined

/**
 * Runs `fn` with the Dexie db, importing it on first use. Once loaded, `fn` runs synchronously (no `await` before the
 * Dexie call), so calls made inside `db.transaction` stay inside the transaction zone.
 */
function withDb<T>(fn: (db: Db) => Promise<T>): Promise<T> {
  if (dbModule) return fn(dbModule.db)
  dbLoading ??= import('@/services/db').then((m) => (dbModule = m))
  return dbLoading.then((m) => fn(m.db))
}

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
  transaction: (fn) => withDb((db) => db.transaction('rw', [db.products, db.creatures, db.settings], fn)),
  allProducts: () => withDb((db) => db.products.toArray()),
  allCreatures: () => withDb((db) => db.creatures.orderBy('createdAt').toArray()),
  hasCreature: (id) => withDb(async (db) => (await db.creatures.get(id)) !== undefined),
  creatureIdsForProduct: (productId) =>
    withDb(async (db) => (await db.creatures.where('productId').equals(productId).primaryKeys()) as string[]),
  putProducts: (products) => withDb(async (db) => void (await db.products.bulkPut(products))),
  putCreatures: (creatures) => withDb(async (db) => void (await db.creatures.bulkPut(creatures))),
  deleteProduct: (id) => withDb((db) => db.products.delete(id)),
  deleteCreatures: (ids) => withDb((db) => db.creatures.bulkDelete(ids)),
  getSetting: (key) => withDb(async (db) => (await db.settings.get(key))?.value),
  putSetting: (key, value) => withDb(async (db) => void (await db.settings.put({ key, value }))),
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
  /**
   * Stores ready-made records (the Judge's Lab pack) that are not stored yet, keeping their own ids and timestamps.
   * Records already present are left as they are, so importing twice never duplicates or overwrites an edit.
   */
  importRecords: (products: Product[], creatures: Creature[]) => Promise<{ products: number; creatures: number }>
}

export const selectCreatedCreatureCount = (s: CryptState) => s.createdCreatureCount
/** Cursed variants unlock (shared/cursed isCursedUnlocked) from the persisted counter. */
export const selectCursedUnlocked = (s: CryptState) => isCursedUnlocked(s.createdCreatureCount)

/**
 * `onRemoved` runs for every permanent creature delete (removeCreature and the removeProduct cascade). The app uses it
 * to take a published shelf copy down; the unpublish key lives in this device's settings, so it must not outlive the creature.
 */
export function createCryptStore(storage: CryptStorage, onRemoved?: (creatureIds: string[]) => void) {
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
      onRemoved?.([id])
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
      if (result.removedCreatureIds.length > 0) onRemoved?.(result.removedCreatureIds)
      const gone = new Set(result.removedCreatureIds)
      set((s) => {
        const products = { ...s.products }
        delete products[id]
        return { products, creatures: s.creatures.filter((c) => !gone.has(c.id)) }
      })
      return result
    },

    importRecords: async (products, creatures) => {
      const added = await storage.transaction(async () => {
        const haveP = new Set((await storage.allProducts()).map((p) => p.id))
        const haveC = new Set((await storage.allCreatures()).map((c) => c.id))
        const ps = products.filter((p) => !haveP.has(p.id))
        const cs = creatures.filter((c) => !haveC.has(c.id))
        await storage.putProducts(ps)
        await storage.putCreatures(cs)
        return { ps, cs }
      })
      set((s) => ({
        products: { ...s.products, ...Object.fromEntries(added.ps.map((p) => [p.id, p])) },
        creatures: [...s.creatures, ...added.cs.filter((c) => !s.creatures.some((x) => x.id === c.id))],
      }))
      return { products: added.ps.length, creatures: added.cs.length }
    },

    getCreature: (id) => {
      const creature = get().creatures.find((c) => c.id === id)
      if (!creature) return null
      const product = get().products[creature.productId]
      return product ? { creature, product } : null
    },
  }))
}

export const useCrypt = createCryptStore(dexieStorage, (ids) => {
  // fire and forget; unpublishIfPublished never throws, the catch only covers the lazy import
  void import('@/services/publish')
    .then((m) => Promise.all(ids.map((id) => m.unpublishIfPublished(id))))
    .catch(() => undefined)
})
