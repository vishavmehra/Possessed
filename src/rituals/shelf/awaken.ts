/**
 * Awakening a confirmed shelf: products wake one at a time, left to right, and one failure never stops the rest.
 * Pure: the browser work (identify, encode, Dexie) is injected as `wake`, so the isolation is tested in node.
 */
import { PERSONALITY_IDS, type Creature, type ImageRef, type PersonalityId, type Product, type ProductIdentity } from '@shared/schemas'
import type { ShelfProductReady } from '@/engine/shelf'
import { applyIdentity, buildCreature, buildProduct, createDraft, type SpiritMode } from '@/rituals/summon/lib/draft'

export interface Named {
  data: ProductIdentity
  mode: SpiritMode
  fallbackReason?: string
}

export interface Awoken {
  product: Product
  creature: Creature
  mode: SpiritMode
}

export type WakeState =
  | { status: 'waiting' }
  | { status: 'naming' }
  | { status: 'binding' }
  | { status: 'awake'; value: Awoken }
  | { status: 'failed'; message: string }

/** Who already sits at this table (earlier products of the same shelf). */
export interface Seated {
  names: readonly string[]
  personalities: readonly PersonalityId[]
}

const ROMAN = ['II', 'III', 'IV', 'V', 'VI']

/** "Everyday object" twice becomes "Everyday object" and "Everyday object II". */
export function uniqueName(name: string, taken: readonly string[]): string {
  const used = new Set(taken.map((n) => n.trim().toLowerCase()))
  if (!used.has(name.trim().toLowerCase())) return name
  for (const r of ROMAN) {
    const next = `${name.slice(0, 60 - r.length - 1)} ${r}`
    if (!used.has(next.toLowerCase())) return next
  }
  return name
}

/**
 * Same recipe as Summon (draft -> buildProduct/buildCreature), so shelf creatures behave like summoned ones.
 * Product decision: four clones are no séance. A repeated name gets a numeral; when the OFFLINE spirit (a colour
 * guess, not a reading of the product) repeats a personality already seated, the next free archetype is used.
 * A live spirit's choice is never overridden.
 */
export function shelfRecords(
  p: ShelfProductReady,
  named: Named,
  refs: { productId: string; creatureId: string; now: string; cutout: ImageRef; mask: ImageRef; isDemo: boolean },
  seated: Seated = { names: [], personalities: [] },
): { product: Product; creature: Creature } {
  let draft = applyIdentity(createDraft({ colors: p.colors, faceAnchor: p.faceAnchor }), named.data, named.mode, named.fallbackReason)
  if (named.mode === 'offline' && seated.personalities.includes(draft.personalityId)) {
    const at = PERSONALITY_IDS.indexOf(draft.personalityId)
    const free = [...PERSONALITY_IDS.slice(at + 1), ...PERSONALITY_IDS.slice(0, at)].find((id) => !seated.personalities.includes(id))
    if (free) draft = { ...draft, personalityId: free }
  }
  draft = { ...draft, name: uniqueName(draft.name, seated.names) }
  const product = buildProduct(draft, {
    id: refs.productId,
    now: refs.now,
    cutout: refs.cutout,
    mask: refs.mask,
    size: { w: p.cutout.width, h: p.cutout.height },
    isDemo: refs.isDemo,
  })
  const creature = buildCreature(draft, { id: refs.creatureId, productId: product.id, now: refs.now, accent: p.accent, isDemo: refs.isDemo })
  return { product, creature }
}

const message = (e: unknown) => (e instanceof Error && e.message ? e.message : 'Something went wrong while it woke.')

/**
 * Wakes `ids` in order. `wake` reports its own sub-steps through `set`; this records `awake` or `failed` per id.
 * An abort stops before the next product; products not reached stay `waiting`.
 */
export async function awakenInTurn(
  ids: readonly string[],
  wake: (id: string, set: (s: WakeState) => void) => Promise<Awoken>,
  onChange: (id: string, s: WakeState) => void,
  signal?: AbortSignal,
): Promise<Record<string, WakeState>> {
  const out: Record<string, WakeState> = Object.fromEntries(ids.map((id) => [id, { status: 'waiting' } as WakeState]))
  for (const id of ids) {
    if (signal?.aborted) break
    const set = (s: WakeState) => {
      out[id] = s
      onChange(id, s)
    }
    try {
      set({ status: 'awake', value: await wake(id, set) })
    } catch (e) {
      if (signal?.aborted) {
        set({ status: 'waiting' })
        break
      }
      set({ status: 'failed', message: message(e) })
    }
  }
  return out
}
