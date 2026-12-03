/**
 * The Judge's Lab: creatures made with the real pipeline on the live site (live identify, Possess, a Stitch fusion, a
 * written reel, a brand and one creature on the shelf), exported from that browser's IndexedDB into one pack. The
 * Spirit Worker serves it to judge sessions only (GET /api/judge/pack, worker/src/auth).
 *
 * Import adds the pack's records to THIS browser with their own stable ids: records already here are left alone, so a
 * second sign-in never duplicates a creature or undoes an edit. Every id the pack may add is listed first in the
 * `judge.lab` setting, and "Remove the Judge's Lab" deletes exactly those ids: never a creature the judge made.
 */
import { z } from 'zod'
import { BrandProfile, Creature, Fusion, HookStyle, Product, ReelFormat, ReelScript } from '@shared/schemas'
import { authApi } from '@/services/auth'
import type { AuthApi } from '@/services/auth'
import { useCrypt } from './crypt'

export const MANIFEST_KEY = 'judge.lab'
const ACTIVE_BRAND_KEY = 'brand:active'

const Id = z.string().min(1).max(80)
const ReelRow = z.object({
  id: Id,
  creatureIds: z.array(Id).min(1).max(4),
  format: ReelFormat,
  hookStyle: HookStyle,
  script: ReelScript,
  status: z.enum(['draft', 'generating', 'ready', 'failed']),
  createdAt: z.string(),
  videoBlobId: Id.optional(),
  thumbnailBlobId: Id.optional(),
})
const BlobRow = z.object({ id: Id, mime: z.enum(['image/png', 'image/jpeg', 'image/webp']), createdAt: z.string(), base64: z.string().max(4_000_000) })
const SettingRow = z.object({ key: z.string().min(1).max(200), value: z.unknown() })

const Tables = z.object({
  products: z.array(Product).max(12),
  creatures: z.array(Creature).min(1).max(12),
  fusions: z.array(Fusion).max(6),
  reels: z.array(ReelRow).max(6),
  brands: z.array(BrandProfile).max(2),
  blobs: z.array(BlobRow).max(48),
  settings: z.array(SettingRow).max(48),
})
type TableName = keyof z.infer<typeof Tables>

const Highlights = z.object({ talk: Id, fusion: Id, reelCreature: Id, published: Id, brand: Id }).partial()
export type JudgeLabHighlights = z.infer<typeof Highlights>

export const JudgePack = z
  .object({ v: z.literal(1), id: z.string().min(1).max(40), builtAt: z.string(), highlights: Highlights, tables: Tables })
  .superRefine((p, ctx) => {
    const t = p.tables
    // real creations only: the Demo Crypt seeds itself and must never be shadowed by a pack
    if ([...t.products, ...t.creatures].some((r) => r.isDemo || r.id.startsWith('demo_'))) ctx.addIssue({ code: 'custom', message: 'demo records are not allowed in a pack' })
    // a setting may only describe a pack record (brandkit:<brand>, haunt.publish.<creature>, unleash:reel:<reel>, ...)
    const own = [...t.products, ...t.creatures, ...t.fusions, ...t.reels, ...t.brands].map((r) => r.id)
    for (const s of t.settings) if (s.key === MANIFEST_KEY || !own.some((id) => s.key.includes(id))) ctx.addIssue({ code: 'custom', message: `setting ${s.key} names no pack record` })
  })
export type JudgePack = z.infer<typeof JudgePack>

export interface JudgeLabManifest {
  id: string
  importedAt: string
  highlights: JudgeLabHighlights
  counts: { summoned: number; fused: number; reels: number; brands: number; published: number }
  ids: Record<TableName, string[]>
}

/** the manifest, built from the pack alone (pure; tested) */
export function manifestOf(p: JudgePack, importedAt: string): JudgeLabManifest {
  const t = p.tables
  return {
    id: p.id,
    importedAt,
    highlights: p.highlights,
    counts: {
      summoned: t.creatures.filter((c) => !c.isFusion).length,
      fused: t.creatures.filter((c) => c.isFusion).length,
      reels: t.reels.length,
      brands: t.brands.length,
      published: t.settings.filter((s) => s.key.startsWith('haunt.publish.')).length,
    },
    ids: {
      products: t.products.map((r) => r.id),
      creatures: t.creatures.map((r) => r.id),
      fusions: t.fusions.map((r) => r.id),
      reels: t.reels.map((r) => r.id),
      brands: t.brands.map((r) => r.id),
      blobs: t.blobs.map((r) => r.id),
      settings: t.settings.map((r) => r.key),
    },
  }
}

const getDb = async () => (await import('@/services/db')).db

/** Brand screens cache the brand list: make the next visit read it again */
async function refreshBrands(): Promise<void> {
  const { brandStore } = await import('@/rituals/brand/brandStore')
  if (brandStore.getState().status !== 'loading') brandStore.setState({ status: 'idle' })
}

function bytesOf(base64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(base64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

export async function readJudgeLab(): Promise<JudgeLabManifest | null> {
  const v = (await (await getDb()).settings.get(MANIFEST_KEY))?.value as JudgeLabManifest | undefined
  return v && typeof v === 'object' && v.ids && Array.isArray(v.ids.creatures) ? v : null
}

/** Validates and imports a pack. Throws a ZodError for a damaged pack (nothing is written then). */
export async function importJudgeLab(raw: unknown, now = new Date()): Promise<JudgeLabManifest> {
  const pack = JudgePack.parse(raw)
  const t = pack.tables
  const manifest = manifestOf(pack, now.toISOString())
  const blobs = t.blobs.map((b) => ({ id: b.id, mime: b.mime, createdAt: b.createdAt, blob: new Blob([bytesOf(b.base64)], { type: b.mime }) }))
  const db = await getDb()
  await db.transaction('rw', [db.fusions, db.reels, db.brands, db.blobs, db.settings], async () => {
    // the manifest goes first: whatever lands below can always be found again by "Remove the Judge's Lab"
    await db.settings.put({ key: MANIFEST_KEY, value: manifest })
    const missing = async <T,>(rows: T[], key: (r: T) => string, have: (keys: string[]) => Promise<unknown[]>) => {
      const found = await have(rows.map(key))
      return rows.filter((_, i) => found[i] === undefined)
    }
    await db.blobs.bulkPut(await missing(blobs, (r) => r.id, (k) => db.blobs.bulkGet(k)))
    await db.fusions.bulkPut(await missing(t.fusions, (r) => r.id, (k) => db.fusions.bulkGet(k)))
    await db.reels.bulkPut(await missing(t.reels, (r) => r.id, (k) => db.reels.bulkGet(k)))
    await db.brands.bulkPut(await missing(t.brands, (r) => r.id, (k) => db.brands.bulkGet(k)))
    await db.settings.bulkPut(await missing(t.settings, (r) => r.key, (k) => db.settings.bulkGet(k)))
    // the pack's brand becomes the active one only when the judge has none of their own
    const active = (await db.settings.get(ACTIVE_BRAND_KEY))?.value
    if (t.brands[0] && (typeof active !== 'string' || !active)) await db.settings.put({ key: ACTIVE_BRAND_KEY, value: t.brands[0].id })
  })
  await useCrypt.getState().importRecords(t.products, t.creatures)
  await refreshBrands()
  return manifest
}

/** Fetches the pack for the signed-in judge and imports it. Rejects with AuthCallError (network, 401, 404) or ZodError. */
export async function loadJudgeLab(api: Pick<AuthApi, 'judgePack'> = authApi): Promise<JudgeLabManifest> {
  return importJudgeLab(await api.judgePack())
}

/**
 * Deletes exactly what the pack added. The shelf copy of the published creature is shared by every judge, so this
 * device's (keyless) publish record is dropped first and removing the creature never tries to unpublish it.
 * A pack product that a creature of the judge's own still uses is kept, with its pictures.
 */
export async function removeJudgeLab(): Promise<number> {
  const m = await readJudgeLab()
  if (!m) return 0
  const db = await getDb()
  await db.settings.bulkDelete(m.ids.settings)
  const crypt = useCrypt.getState()
  const present = m.ids.creatures.filter((id) => crypt.creatures.some((c) => c.id === id))
  for (const id of m.ids.creatures) await crypt.removeCreature(id)
  const keepBlobs = new Set<string>()
  for (const id of m.ids.products) {
    const r = await crypt.removeProduct(id)
    const p = useCrypt.getState().products[id]
    if (!r.ok && p) for (const ref of [p.cutout, p.mask, p.original, p.trackingTarget]) if (ref?.kind === 'blob') keepBlobs.add(ref.blobId)
  }
  await db.transaction('rw', [db.fusions, db.reels, db.brands, db.blobs, db.settings], async () => {
    await db.fusions.bulkDelete(m.ids.fusions)
    await db.reels.bulkDelete(m.ids.reels)
    await db.brands.bulkDelete(m.ids.brands)
    await db.blobs.bulkDelete(m.ids.blobs.filter((id) => !keepBlobs.has(id)))
    const active = (await db.settings.get(ACTIVE_BRAND_KEY))?.value
    if (typeof active === 'string' && m.ids.brands.includes(active)) await db.settings.put({ key: ACTIVE_BRAND_KEY, value: null })
    await db.settings.delete(MANIFEST_KEY)
  })
  await refreshBrands()
  return present.length
}
