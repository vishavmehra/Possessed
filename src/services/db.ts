/**
 * Local-first storage (IndexedDB via Dexie). docs/05 (storage), docs/16 (privacy: frames stay on device).
 * Additive schema changes only: bump the version and add a new this.version(n).stores(...) block.
 */
import Dexie, { type EntityTable } from 'dexie'
import type { BrandProfile, Creature, Fusion, Product, ReelScript, Whisper } from '@shared/schemas'

export interface BlobRecord {
  id: string
  blob: Blob
  mime: string
  createdAt: string
}

export interface ReelRecord {
  id: string
  creatureIds: string[]
  format: ReelScript['format']
  hookStyle: ReelScript['hookStyle']
  script: ReelScript
  videoBlobId?: string
  thumbnailBlobId?: string
  status: 'draft' | 'generating' | 'ready' | 'failed'
  createdAt: string
}

export interface SettingRecord {
  key: string
  value: unknown
}

class PossessedDB extends Dexie {
  products!: EntityTable<Product, 'id'>
  creatures!: EntityTable<Creature, 'id'>
  fusions!: EntityTable<Fusion, 'id'>
  reels!: EntityTable<ReelRecord, 'id'>
  whispers!: EntityTable<Whisper, 'id'>
  brands!: EntityTable<BrandProfile, 'id'>
  blobs!: EntityTable<BlobRecord, 'id'>
  settings!: EntityTable<SettingRecord, 'key'>

  constructor() {
    super('possessed')
    this.version(1).stores({
      products: 'id, createdAt',
      creatures: 'id, productId, createdAt',
      fusions: 'id, createdAt',
      reels: 'id, createdAt, status',
      whispers: 'id, productId, createdAt, topicId',
      brands: 'id',
      blobs: 'id',
      settings: 'key',
    })
  }
}

export const db = new PossessedDB()

export const newId = (prefix: string) => `${prefix}_${crypto.randomUUID().slice(0, 12)}`
export const nowIso = () => new Date().toISOString()

export async function putBlob(blob: Blob): Promise<string> {
  const id = newId('blob')
  await db.blobs.put({ id, blob, mime: blob.type || 'application/octet-stream', createdAt: nowIso() })
  return id
}
