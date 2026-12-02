/**
 * Brand store + the public API other screens use (Possess, Séance, Unleash, Whispers, Haunt).
 * Nobody reads db.brands directly:
 *
 *   useActiveBrand() / getActiveBrand()   the brand marked "Rules every creature" (or undefined)
 *   ensureBrandsLoaded()                  await before the first synchronous read (non-React callers)
 *   resolveBrandFor(product)              product.brandId first, then the active brand
 *   getBrandKit(id)                       logo, palette, tagline, CTA, language (local; never sent to the router)
 *   ctaOptions(kit)                       the default CTA plus the brand's CTA templates, for one-tap picks
 *   toReelBrand(profile, kit)             name, tagline, CTA and both colours for the reel (the logo is loaded by Unleash)
 *
 * Storage is injected so the logic is unit-tested without IndexedDB (brandStore.test.ts).
 */
import { createStore } from 'zustand/vanilla'
import { useStore } from 'zustand'
import type { BrandProfile } from '@shared/schemas'
import { normalise, toBrandProfile, toKit, validateDraft, type BrandDraft, type BrandKit, type Problem } from './brandDraft'
import { dexieStorage } from './brandStorage'

export { ctaOptions, toReelBrand } from './brandDraft'
export type { BrandKit } from './brandDraft'

/* ───────────────────────── storage contract ───────────────────────── */

export interface StoredBrands {
  brands: BrandProfile[]
  kits: Record<string, BrandKit>
  activeId: string | null
  /** ids whose stored kit no longer parsed and was replaced by defaults */
  invalidKits: string[]
}

export interface SaveInput {
  profile: BrandProfile
  /** kit without a freshly chosen logo; the adapter stores `newLogo` and fills `kit.logo` */
  kit: BrandKit
  newLogo?: Blob
  /** logo blob that this save replaces or removes: deleted in the same transaction */
  dropBlobId?: string
  makeActive: boolean
}

export interface BrandStorage {
  loadAll(): Promise<StoredBrands>
  /** ONE transaction: profile + kit + (logo blob) + (active pointer). Resolves with the kit as stored. */
  save(input: SaveInput): Promise<BrandKit>
  /** removes profile, kit and logo blob, and clears the active pointer when it pointed here */
  remove(id: string, logoBlobId?: string): Promise<void>
  setActive(id: string | null): Promise<void>
}

/* ───────────────────────── store ───────────────────────── */

export type SaveResult =
  | { ok: true; profile: BrandProfile; kit: BrandKit }
  | { ok: false; problems: Problem[]; error?: string }

export interface BrandsState {
  status: 'idle' | 'loading' | 'ready' | 'error'
  error: string | null
  brands: BrandProfile[]
  kits: Record<string, BrandKit>
  activeId: string | null
  invalidKits: string[]
  /** set when the delayed delete failed and the brand was put back */
  removeError: string | null
  load(): Promise<void>
  save(draft: BrandDraft): Promise<SaveResult>
  setActive(id: string | null): Promise<void>
  /** hides the brand now and deletes it after `windowMs`, unless undoRemove(id) is called first */
  remove(id: string, windowMs?: number): boolean
  undoRemove(id: string): void
}

const msg = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback)

export function createBrandStore(storage: BrandStorage) {
  let loading: Promise<void> | null = null
  const pending = new Map<string, { profile: BrandProfile; kit: BrandKit | undefined; index: number; wasActive: boolean; timer: ReturnType<typeof setTimeout> }>()

  return createStore<BrandsState>()((set, get) => {
    const putBack = (id: string) => {
      const p = pending.get(id)
      if (!p) return
      pending.delete(id)
      set((s) => {
        const brands = [...s.brands]
        brands.splice(Math.min(p.index, brands.length), 0, p.profile)
        return {
          brands,
          kits: p.kit ? { ...s.kits, [id]: p.kit } : s.kits,
          activeId: p.wasActive ? id : s.activeId,
        }
      })
    }

    return {
      status: 'idle',
      error: null,
      brands: [],
      kits: {},
      activeId: null,
      invalidKits: [],
      removeError: null,

      load: () => {
        if (get().status === 'ready') return Promise.resolve()
        if (loading) return loading
        set({ status: 'loading', error: null })
        loading = storage
          .loadAll()
          .then((all) => set({ status: 'ready', error: null, ...all }))
          .catch((e: unknown) => set({ status: 'error', error: msg(e, 'The brand vault would not open.') }))
          .finally(() => {
            loading = null
          })
        return loading
      },

      save: async (draft) => {
        const problems = validateDraft(draft)
        if (problems.length) return { ok: false, problems }
        const d = normalise(draft)
        const s = get()
        const oldBlob = s.kits[d.id]?.logo?.blobId
        const profile = toBrandProfile(d)
        let newLogo: Blob | undefined
        let dropBlobId: string | undefined
        let keep: BrandKit['logo']
        if (d.logo === null) dropBlobId = oldBlob
        else if ('blobId' in d.logo) keep = { kind: 'blob', blobId: d.logo.blobId }
        else {
          newLogo = d.logo.blob
          dropBlobId = oldBlob
        }
        const kit = toKit(d, keep)
        const makeActive = s.activeId === null && s.brands.every((b) => b.id === d.id)
        try {
          const stored = await storage.save({ profile, kit, newLogo, dropBlobId, makeActive })
          set((cur) => {
            const i = cur.brands.findIndex((b) => b.id === profile.id)
            const brands = i === -1 ? [...cur.brands, profile] : cur.brands.map((b) => (b.id === profile.id ? profile : b))
            return { brands, kits: { ...cur.kits, [profile.id]: stored }, activeId: makeActive ? profile.id : cur.activeId, invalidKits: cur.invalidKits.filter((x) => x !== profile.id) }
          })
          return { ok: true, profile, kit: stored }
        } catch (e) {
          return { ok: false, problems: [], error: msg(e, 'This browser refused the write.') }
        }
      },

      setActive: async (id) => {
        await storage.setActive(id)
        set({ activeId: id })
      },

      remove: (id, windowMs = 5000) => {
        const s = get()
        const index = s.brands.findIndex((b) => b.id === id)
        if (index === -1 || pending.has(id)) return false
        const profile = s.brands[index]
        const kit = s.kits[id]
        const wasActive = s.activeId === id
        const timer = setTimeout(() => {
          const p = pending.get(id)
          if (!p) return
          storage
            .remove(id, p.kit?.logo?.blobId)
            .then(() => {
              pending.delete(id)
            })
            .catch((e: unknown) => {
              putBack(id)
              set({ removeError: msg(e, 'This browser refused to delete the brand.') })
            })
        }, windowMs)
        pending.set(id, { profile, kit, index, wasActive, timer })
        set((cur) => {
          const kits = { ...cur.kits }
          delete kits[id]
          return { brands: cur.brands.filter((b) => b.id !== id), kits, activeId: wasActive ? null : cur.activeId, removeError: null }
        })
        return true
      },

      undoRemove: (id) => {
        const p = pending.get(id)
        if (!p) return
        clearTimeout(p.timer)
        putBack(id)
      },
    }
  })
}

/* ───────────────────────── the app's store + public API ───────────────────────── */

export const brandStore = createBrandStore(dexieStorage)

export const useBrands = <T,>(selector: (s: BrandsState) => T): T => useStore(brandStore, selector)

const activeOf = (s: BrandsState) => s.brands.find((b) => b.id === s.activeId)

export const useActiveBrand = (): BrandProfile | undefined => useBrands(activeOf)
export const getActiveBrand = (): BrandProfile | undefined => activeOf(brandStore.getState())
export const ensureBrandsLoaded = (): Promise<void> => brandStore.getState().load()

export function resolveBrandFor(product?: { brandId?: string } | null): BrandProfile | undefined {
  const s = brandStore.getState()
  const own = product?.brandId ? s.brands.find((b) => b.id === product.brandId) : undefined
  return own ?? activeOf(s)
}

export const getBrandKit = (id: string): BrandKit | undefined => brandStore.getState().kits[id]
