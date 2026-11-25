/**
 * The Crypt: every product + creature the user owns (plus the Demo Crypt). Backed by Dexie.
 * Screens read from this store; only this store writes products/creatures to IndexedDB.
 */
import { create } from 'zustand'
import type { Creature, Product } from '@shared/schemas'
import { db, nowIso } from '@/services/db'

interface CryptState {
  ready: boolean
  products: Record<string, Product>
  creatures: Creature[]
  load: () => Promise<void>
  upsertProduct: (p: Product) => Promise<void>
  upsertCreature: (c: Creature) => Promise<void>
  /** permanent delete. The Exorcise UI must offer its 5 s resurrection window BEFORE calling this. */
  removeCreature: (id: string) => Promise<void>
  getCreature: (id: string) => { creature: Creature; product: Product } | null
}

export const useCrypt = create<CryptState>()((set, get) => ({
  ready: false,
  products: {},
  creatures: [],

  load: async () => {
    if (get().ready) return
    const { DEMO_PRODUCTS, DEMO_CREATURES } = await import('@/data/demoCrypt')
    // Seed (or refresh) demo records; user creations are never touched.
    await db.transaction('rw', db.products, db.creatures, async () => {
      await db.products.bulkPut(DEMO_PRODUCTS)
      const existing = new Set((await db.creatures.toArray()).map((c) => c.id))
      await db.creatures.bulkPut(DEMO_CREATURES.filter((c) => !existing.has(c.id)))
    })
    const [products, creatures] = await Promise.all([db.products.toArray(), db.creatures.orderBy('createdAt').toArray()])
    set({ ready: true, products: Object.fromEntries(products.map((p) => [p.id, p])), creatures })
  },

  upsertProduct: async (p) => {
    const next = { ...p, updatedAt: nowIso() }
    await db.products.put(next)
    set((s) => ({ products: { ...s.products, [p.id]: next } }))
  },

  upsertCreature: async (c) => {
    const next = { ...c, updatedAt: nowIso() }
    await db.creatures.put(next)
    set((s) => {
      const i = s.creatures.findIndex((x) => x.id === c.id)
      const creatures = i === -1 ? [...s.creatures, next] : s.creatures.map((x) => (x.id === c.id ? next : x))
      return { creatures }
    })
  },

  removeCreature: async (id) => {
    await db.creatures.delete(id)
    set((s) => ({ creatures: s.creatures.filter((c) => c.id !== id) }))
  },

  getCreature: (id) => {
    const creature = get().creatures.find((c) => c.id === id)
    if (!creature) return null
    const product = get().products[creature.productId]
    return product ? { creature, product } : null
  },
}))
