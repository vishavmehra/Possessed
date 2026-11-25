/**
 * The Crypt, pure model (no DOM, no React). Sorting, filtering, paging, deterministic wake sound
 * parameters and the per-session "already bumped the meter" set. Tested in cryptModel.test.ts.
 */
import type { Creature, Product } from '@shared/schemas'
import { hashString } from '@shared/personalities'

export type CryptFilter = 'all' | 'yours' | 'demo'
export interface Specimen {
  creature: Creature
  product: Product
}
export interface Counts {
  all: number
  yours: number
  demo: number
}

export const SHELF_ROWS = 2
const MIN_COL_PX = 128

export function parseFilter(raw: string | null): CryptFilter {
  return raw === 'yours' || raw === 'demo' ? raw : 'all'
}

/** Own creatures first (newest first), then demo creatures in seed order. Creatures without a product are hidden and counted. */
export function buildSpecimens(creatures: readonly Creature[], products: Readonly<Record<string, Product>>): { list: Specimen[]; hidden: number } {
  const list: Specimen[] = []
  let hidden = 0
  for (const creature of creatures) {
    const product = products[creature.productId]
    if (product) list.push({ creature, product })
    else hidden++
  }
  list.sort((a, b) => {
    const ad = a.creature.isDemo ? 1 : 0
    const bd = b.creature.isDemo ? 1 : 0
    if (ad !== bd) return ad - bd
    const t = a.creature.createdAt.localeCompare(b.creature.createdAt)
    return ad ? t : -t
  })
  return { list, hidden }
}

export function filterSpecimens(list: readonly Specimen[], filter: CryptFilter): Specimen[] {
  if (filter === 'all') return [...list]
  return list.filter((s) => (filter === 'demo') === s.creature.isDemo)
}

export function countsOf(list: readonly Specimen[]): Counts {
  const demo = list.filter((s) => s.creature.isDemo).length
  return { all: list.length, yours: list.length - demo, demo }
}

/** Columns that fit a shelf of `width` px: 2..6, monotone in width. */
export function shelfCols(width: number): number {
  return Math.max(2, Math.min(6, Math.floor((Number.isFinite(width) ? width : 0) / MIN_COL_PX)))
}

export function pageCount(total: number, size: number): number {
  return Math.max(1, Math.ceil(total / Math.max(1, size)))
}

export function clampPage(page: number, total: number, size: number): number {
  return Math.max(0, Math.min(pageCount(total, size) - 1, Math.floor(page) || 0))
}

export function pageSlice<T>(list: readonly T[], page: number, size: number): T[] {
  const p = clampPage(page, list.length, size)
  return list.slice(p * size, p * size + size)
}

/** Each creature wakes on its own note: -4..+4 semitones, from its id (never random). */
export function wakePitchSemitones(id: string): number {
  return (hashString(id) % 9) - 4
}

/** Stereo position from the column: left shelf end -0.6, right end +0.6. */
export function wakePan(index: number, cols: number): number {
  if (cols <= 1) return 0
  const col = ((index % cols) + cols) % cols
  return Math.round(((col / (cols - 1)) * 1.2 - 0.6) * 100) / 100
}

/** Each hanging specimen tag hangs a little crooked: -3..+3 degrees, from its id (never random, so no shelf looks stamped out). */
export function tagTilt(id: string): number {
  return (hashString(`tag:${id}`) % 7) - 3
}

/** Strength (percent) of the violet breath behind a sleeping creature: 12..24, from its id, so no two pools match. */
export function auraStrength(id: string): number {
  return 12 + (hashString(`aura:${id}`) % 13)
}

/**
 * Wake order bookkeeping: `order` is oldest first. Returns the new order with `id` moved to the end
 * (a creature that is woken again becomes the newest).
 */
export function pushWake(order: readonly string[], id: string): string[] {
  return [...order.filter((x) => x !== id), id]
}

/** The newest `keep` wakes stay fully lit above the darkness; older ones fade back (a trail, not a lit grid). */
export function recentWakes(order: readonly string[], keep = 2): Set<string> {
  return new Set(keep > 0 ? order.slice(-keep) : [])
}

/**
 * Does a pointer report count as the user actually moving? Browsers send a synthetic move when the page
 * appears under a resting cursor; that one must not light the crypt. `start` is the first position seen.
 */
export function isRealMove(start: { x: number; y: number } | null, x: number, y: number, threshold = 3): boolean {
  if (!start) return false
  return Math.hypot(x - start.x, y - start.y) >= threshold
}

/** How many of the shown specimens are awake (ids outside the list do not count). */
export function awakeCount(list: readonly Specimen[], awake: ReadonlySet<string>): number {
  let n = 0
  for (const s of list) if (awake.has(s.creature.id)) n++
  return n
}

export function summaryLine(c: Counts): string {
  return `${c.all} ${c.all === 1 ? 'specimen' : 'specimens'}, ${c.yours} yours, ${c.demo} demo`
}

// --- meter dedupe: a creature bumps the Possession Meter once per session -----------------------------
const BUMPED_KEY = 'possessed.crypt.bumped'
type MaybeStorage = Pick<Storage, 'getItem' | 'setItem'> | undefined | null

export function readBumped(storage: MaybeStorage): Set<string> {
  try {
    const parsed: unknown = JSON.parse(storage?.getItem(BUMPED_KEY) ?? '[]')
    return new Set(Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [])
  } catch {
    return new Set()
  }
}

/** Adds `id`; returns true only the first time this session (the caller bumps the meter then). */
export function markBumped(storage: MaybeStorage, id: string): boolean {
  const set = readBumped(storage)
  if (set.has(id)) return false
  set.add(id)
  try {
    storage?.setItem(BUMPED_KEY, JSON.stringify([...set]))
  } catch {
    /* storage blocked: dedupe still holds for this page load via the caller's own set */
  }
  return true
}
