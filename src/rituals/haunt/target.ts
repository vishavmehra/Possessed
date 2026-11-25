/**
 * Haunt tracking target: where the compiled .mind lives and how a missing one gets made (docs/06 §8.2).
 * Order: product.trackingTarget > db.settings `haunt.target.<productId>` > compile on this device.
 * Demo products are re-seeded by useCrypt.load() (which drops trackingTarget), so their target lives in settings only.
 */
import type { ImageRef, Product } from '@shared/schemas'
import { z } from 'zod'
import { db, nowIso, putBlob } from '@/services/db'
import { compileTrackingTarget, saveTrackingTarget, type CompileProgress, type CompiledTarget } from '@/engine/ar/target'
import { fitWithin, type QualityReport } from '@/engine/ar/quality'
import { LABEL_SIZE_IDS, type LabelSizeId } from '@/engine/ar/labelKit'
import { SETTINGS, prebakedLabel } from './lib'

export interface TargetInfo {
  featureCount: number
  quality: QualityReport
  sourceKind: 'original' | 'cutout' | 'upload'
  width: number
  height: number
  byteLength: number
  compiledAt: string
}

export interface StoredTarget {
  ref: ImageRef
  info?: TargetInfo
}

async function blobAlive(ref: ImageRef): Promise<boolean> {
  return ref.kind === 'url' || Boolean(await db.blobs.get(ref.blobId))
}

/** The target this device already has for the product, or null. Never compiles. */
export async function readStoredTarget(product: Product): Promise<StoredTarget | null> {
  const rec = (await db.settings.get(SETTINGS.target(product.id)))?.value as StoredTarget | undefined
  if (product.trackingTarget && (await blobAlive(product.trackingTarget))) {
    const sameRef = rec && JSON.stringify(rec.ref) === JSON.stringify(product.trackingTarget)
    return { ref: product.trackingTarget, info: sameRef ? rec.info : undefined }
  }
  if (rec?.ref && (await blobAlive(rec.ref))) return rec
  return null
}

/** Compiles from the original photo (or the cutout), stores the .mind, and remembers it. Rejects on abort / failure. */
export async function prepareTarget(
  product: Product,
  opts: { onProgress?: (p: CompileProgress) => void; signal?: AbortSignal; persistProduct?: (p: Product) => Promise<void> },
): Promise<StoredTarget> {
  const sourceKind = product.original ? 'original' : 'cutout'
  const compiled = await compileTrackingTarget(product.original ?? product.cutout, { sourceKind, onProgress: opts.onProgress, signal: opts.signal })
  if (opts.signal?.aborted) throw new DOMException('Compile cancelled.', 'AbortError')
  const ref = await saveTrackingTarget(compiled)
  const info: TargetInfo = {
    featureCount: compiled.featureCount,
    quality: compiled.quality,
    sourceKind,
    width: compiled.width,
    height: compiled.height,
    byteLength: compiled.byteLength,
    compiledAt: nowIso(),
  }
  const prev = (await db.settings.get(SETTINGS.target(product.id)))?.value as StoredTarget | undefined
  await db.settings.put({ key: SETTINGS.target(product.id), value: { ref, info } satisfies StoredTarget })
  if (prev?.ref.kind === 'blob' && !(ref.kind === 'blob' && prev.ref.blobId === ref.blobId)) await db.blobs.delete(prev.ref.blobId)
  if (!product.isDemo && opts.persistProduct) await opts.persistProduct({ ...product, trackingTarget: ref })
  return { ref, info }
}

/** The exact picture the tracker learned (photo flattened on neutral grey, long edge 800), as a printable PNG. */
export async function printableTarget(product: Product): Promise<Blob> {
  const { loadImage } = await import('@/services/images')
  const img = await loadImage(product.original ?? product.cutout)
  const { w, h } = fitWithin(img.naturalWidth, img.naturalHeight, 800)
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas is not available in this browser.')
  ctx.fillStyle = '#808080' // same neutral grey the compiler fills transparent pixels with
  ctx.fillRect(0, 0, w, h)
  ctx.drawImage(img, 0, 0, w, h)
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG export failed.'))), 'image/png'))
}

/* ───────────── Haunted Label Kit (feature 92) ───────────── */

/** Tracking facts for a label target. From the real compile (baked here) or from the bake manifest (pre-baked). */
export interface LabelTargetInfo {
  featureCount: number
  level: QualityReport['level']
  score: number
  width: number
  height: number
}

export interface LabelKit {
  size: LabelSizeId
  png: ImageRef
  mind: ImageRef
  /** what the printed QR opens; unknown when the manifest could not be read */
  qrUrl?: string
  info?: LabelTargetInfo
  /** shipped in public/assets/labels (not baked on this device) */
  prebaked: boolean
  bakedAt?: string
}

type StoredKits = Partial<Record<LabelSizeId, LabelKit>>

const ManifestEntry = z.object({
  slug: z.string(),
  size: z.enum(['a6', 'us-4x6']),
  url: z.string().optional(),
  target: z
    .object({ ok: z.literal(true), featureCount: z.number(), width: z.number(), height: z.number(), level: z.enum(['good', 'fair', 'poor']), score: z.number() })
    .or(z.object({ ok: z.literal(false) }))
    .optional(),
  files: z.object({ png: z.string(), mind: z.string().nullable() }).optional(),
})
const Manifest = z.object({ labels: z.array(z.unknown()) })

let manifestCache: Promise<z.infer<typeof ManifestEntry>[]> | null = null
function readManifest(): Promise<z.infer<typeof ManifestEntry>[]> {
  manifestCache ??= fetch('/assets/labels/manifest.json')
    .then((r) => (r.ok ? r.json() : { labels: [] }))
    .then((j) => Manifest.parse(j).labels.flatMap((l) => (ManifestEntry.safeParse(l).success ? [ManifestEntry.parse(l)] : [])))
    .catch(() => {
      manifestCache = null // retry next time (offline now, maybe online later)
      return []
    })
  return manifestCache
}

/** Label kits this device can use for the creature, one per size: a kit baked here wins over the shipped one. */
export async function readLabelKits(product: Product, creatureId: string): Promise<LabelKit[]> {
  const stored = ((await db.settings.get(SETTINGS.label(product.id)))?.value ?? {}) as StoredKits
  const out: LabelKit[] = []
  const manifest = LABEL_SIZE_IDS.some((s) => !stored[s] && prebakedLabel(creatureId, s)) ? await readManifest() : []
  for (const size of LABEL_SIZE_IDS) {
    const own = stored[size]
    if (own && (await blobAlive(own.mind)) && (await blobAlive(own.png))) {
      out.push(own)
      continue
    }
    const pre = prebakedLabel(creatureId, size)
    if (!pre) continue
    const m = manifest.find((e) => e.slug === pre.slug && e.size === size)
    if (m && m.files?.mind === null) continue // the bake shipped no tracking target for this size
    const t = m?.target?.ok ? m.target : undefined
    out.push({
      size,
      png: { kind: 'url', url: pre.png },
      mind: { kind: 'url', url: pre.mind },
      ...(m?.url ? { qrUrl: m.url } : {}),
      ...(t ? { info: { featureCount: t.featureCount, level: t.level, score: t.score, width: t.width, height: t.height } } : {}),
      prebaked: true,
    })
  }
  return out
}

/** Stores a freshly baked label (PNG + compiled .mind) on this device so Hold It Up can track it. */
export async function saveLabelKit(product: Product, size: LabelSizeId, baked: { png: Blob; mind: CompiledTarget; qrUrl: string }): Promise<LabelKit> {
  const key = SETTINGS.label(product.id)
  const prev = ((await db.settings.get(key))?.value ?? {}) as StoredKits
  const png: ImageRef = { kind: 'blob', blobId: await putBlob(baked.png) }
  const mind = await saveTrackingTarget(baked.mind)
  const kit: LabelKit = {
    size,
    png,
    mind,
    qrUrl: baked.qrUrl,
    info: { featureCount: baked.mind.featureCount, level: baked.mind.quality.level, score: baked.mind.quality.score, width: baked.mind.width, height: baked.mind.height },
    prebaked: false,
    bakedAt: nowIso(),
  }
  await db.settings.put({ key, value: { ...prev, [size]: kit } satisfies StoredKits })
  const old = prev[size]
  if (old) for (const r of [old.png, old.mind]) if (r.kind === 'blob') await db.blobs.delete(r.blobId).catch(() => {})
  return kit
}
