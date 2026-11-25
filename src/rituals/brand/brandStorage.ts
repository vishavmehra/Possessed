/**
 * Dexie adapter for the brand store. Everything lives on this device (docs/16: local-first, nothing uploaded).
 *   db.brands     BrandProfile rows, exactly the shape spirit requests carry
 *   db.settings   "brandkit:<id>" = BrandKit (logo, palette, tagline, CTA, language), "brand:active" = id | null
 *   db.blobs      the logo image (<= 512 px, re-encoded locally)
 * db.ts is not owned by this screen, so the kit rides in `settings`. If the DB owner adds a brandKits table, migrate.
 */
import { BrandProfile } from '@shared/schemas'
import { db, newId, nowIso } from '@/services/db'
import { parseKit, type BrandKit } from './brandDraft'
import type { BrandStorage, StoredBrands } from './brandStore'

const KIT_PREFIX = 'brandkit:'
const ACTIVE_KEY = 'brand:active'

export const dexieStorage: BrandStorage = {
  async loadAll(): Promise<StoredBrands> {
    const [rows, settings] = await Promise.all([db.brands.toArray(), db.settings.toArray()])
    const byKey = new Map(settings.map((s) => [s.key, s.value]))
    const brands: BrandProfile[] = []
    const kits: Record<string, BrandKit> = {}
    const invalidKits: string[] = []
    for (const row of rows) {
      const parsed = BrandProfile.safeParse(row)
      if (!parsed.success) continue
      brands.push(parsed.data)
      const { kit, invalid } = parseKit(byKey.get(KIT_PREFIX + parsed.data.id))
      kits[parsed.data.id] = kit
      if (invalid) invalidKits.push(parsed.data.id)
    }
    const active = byKey.get(ACTIVE_KEY)
    const activeId = typeof active === 'string' && brands.some((b) => b.id === active) ? active : null
    return { brands, kits, activeId, invalidKits }
  },

  async save({ profile, kit, newLogo, dropBlobId, makeActive }) {
    return db.transaction('rw', db.brands, db.settings, db.blobs, async () => {
      let stored = kit
      if (newLogo) {
        const blobId = newId('blob')
        await db.blobs.put({ id: blobId, blob: newLogo, mime: newLogo.type || 'image/png', createdAt: nowIso() })
        stored = { ...kit, logo: { kind: 'blob', blobId } }
      }
      await db.brands.put(profile)
      await db.settings.put({ key: KIT_PREFIX + profile.id, value: stored })
      if (makeActive) await db.settings.put({ key: ACTIVE_KEY, value: profile.id })
      if (dropBlobId && dropBlobId !== stored.logo?.blobId) await db.blobs.delete(dropBlobId)
      return stored
    })
  },

  async remove(id, logoBlobId) {
    await db.transaction('rw', db.brands, db.settings, db.blobs, async () => {
      await db.brands.delete(id)
      await db.settings.delete(KIT_PREFIX + id)
      if (logoBlobId) await db.blobs.delete(logoBlobId)
      const active = await db.settings.get(ACTIVE_KEY)
      if (active?.value === id) await db.settings.put({ key: ACTIVE_KEY, value: null })
    })
  },

  async setActive(id) {
    await db.settings.put({ key: ACTIVE_KEY, value: id })
  },
}
