/**
 * Brand Pitch Pack (N7) inputs for the Codex detail: picks the fusion, the newest reel still and the Whispers
 * insights that belong to ONE creature. Pure selectors plus `gatherPitchSources`, which reads through an injected
 * store so it is testable in node (the dialog passes Dexie and the demo seed). Nothing here invents data.
 */
import type { Creature, Fusion, Product, Whisper } from '@shared/schemas'
import { summarizeWhispers, whisperFacts, type WhisperInsights } from '@shared/whispers'

export interface PitchReelRow {
  id: string
  creatureIds: readonly string[]
  createdAt: string
  thumbnailBlobId?: string
}

/** What the pitch pack reads. The dialog backs it with Dexie; tests back it with arrays. */
export interface PitchStore {
  fusions(): Promise<readonly Fusion[]>
  reels(): Promise<readonly PitchReelRow[]>
  blob(id: string): Promise<Blob | null>
  whispers(): Promise<readonly Whisper[]>
  /** the seeded demo questions; only read when the product or creature is demo */
  demoWhispers(): Promise<readonly Whisper[]>
}

export interface GatheredPitch {
  fusion: Fusion | null
  reelStill: Blob | null
  insights: WhisperInsights
}

/** First fusion row (stored order) where the creature is parent A, parent B or the result. */
export function pickFusion(fusions: readonly Fusion[], creatureId: string): Fusion | null {
  return fusions.find((f) => f.creatureAId === creatureId || f.creatureBId === creatureId || f.resultingCreatureId === creatureId) ?? null
}

/** Blob id of the newest reel that contains the creature and has a thumbnail. Ties break on id so the pick is stable. */
export function pickReelThumbId(reels: readonly PitchReelRow[], creatureId: string): string | null {
  const rows = reels.filter((r) => r.thumbnailBlobId && r.creatureIds.includes(creatureId))
  rows.sort((a, b) => (a.createdAt === b.createdAt ? a.id.localeCompare(b.id) : b.createdAt.localeCompare(a.createdAt)))
  return rows[0]?.thumbnailBlobId ?? null
}

/** Questions asked about this product: stored rows, plus the demo seed only for demo products and creatures. De-duplicated by id. */
export function whispersForProduct(own: readonly Whisper[], demo: readonly Whisper[], product: Product, includeDemo: boolean): Whisper[] {
  const seen = new Set<string>()
  const out: Whisper[] = []
  for (const w of [...own, ...(includeDemo ? demo : [])]) {
    if (w.productId !== product.id || seen.has(w.id)) continue
    seen.add(w.id)
    out.push(w)
  }
  return out
}

export async function gatherPitchSources(creature: Creature, product: Product, store: PitchStore): Promise<GatheredPitch> {
  const includeDemo = creature.isDemo || product.isDemo
  const [fusions, reels, own, demo] = await Promise.all([
    store.fusions().catch(() => [] as readonly Fusion[]),
    store.reels().catch(() => [] as readonly PitchReelRow[]),
    store.whispers().catch(() => [] as readonly Whisper[]),
    includeDemo ? store.demoWhispers().catch(() => [] as readonly Whisper[]) : Promise.resolve([] as readonly Whisper[]),
  ])
  const thumb = pickReelThumbId(reels, creature.id)
  const reelStill = thumb ? await store.blob(thumb).catch(() => null) : null
  const insights = summarizeWhispers(whispersForProduct(own, demo, product, includeDemo), whisperFacts([product]))
  return { fusion: pickFusion(fusions, creature.id), reelStill, insights }
}
