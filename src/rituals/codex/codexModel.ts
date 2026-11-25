/**
 * Codex model: pure filter / sort / count logic for the specimen shelf (F36). No React, no IndexedDB.
 * Archived creatures live ONLY under "Archived": every other filter (and its count) excludes them.
 */
import type { Creature, Fusion, Product } from '@shared/schemas'

export interface CodexRow {
  creature: Creature
  /** null when the product record is missing (renders a flat "Product missing" card) */
  product: Product | null
  archived: boolean
}

export const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'original', label: 'Original' },
  { id: 'fused', label: 'Fused' },
  { id: 'brand', label: 'Brand' },
  { id: 'cursed', label: 'Cursed' },
  { id: 'recent', label: 'Recent' },
  { id: 'archived', label: 'Archived' },
] as const
export type FilterId = (typeof FILTERS)[number]['id']

export const SORTS = [
  { id: 'newest', label: 'Newest first' },
  { id: 'oldest', label: 'Oldest first' },
  { id: 'name', label: 'Name A to Z' },
  { id: 'drama', label: 'Most dramatic' },
  { id: 'spookiness', label: 'Spookiest' },
] as const
export type SortId = (typeof SORTS)[number]['id']

/** "Recent" = filed within the last 7 days. */
export const RECENT_MS = 7 * 24 * 60 * 60 * 1000

export function buildRows(creatures: readonly Creature[], products: Readonly<Record<string, Product>>, archived: Readonly<Record<string, unknown>>): CodexRow[] {
  return creatures.map((creature) => ({ creature, product: products[creature.productId] ?? null, archived: creature.id in archived }))
}

export function matchesFilter(row: CodexRow, f: FilterId, now: number): boolean {
  if (f === 'archived') return row.archived
  if (row.archived) return false
  const c = row.creature
  switch (f) {
    case 'all':
      return true
    case 'original':
      return !c.isFusion
    case 'fused':
      return c.isFusion
    case 'brand':
      return Boolean(row.product?.brandId)
    case 'cursed':
      return c.cursedVariant
    case 'recent': {
      const t = Date.parse(c.createdAt)
      return Number.isFinite(t) && now - t <= RECENT_MS && t <= now + 60_000
    }
  }
}

export const applyFilter = (rows: readonly CodexRow[], f: FilterId, now: number) => rows.filter((r) => matchesFilter(r, f, now))

export function countFilters(rows: readonly CodexRow[], now: number): Record<FilterId, number> {
  const out = Object.fromEntries(FILTERS.map((f) => [f.id, 0])) as Record<FilterId, number>
  for (const r of rows) for (const f of FILTERS) if (matchesFilter(r, f.id, now)) out[f.id] += 1
  return out
}

const time = (c: Creature) => {
  const t = Date.parse(c.createdAt)
  return Number.isFinite(t) ? t : 0
}
const byId = (a: CodexRow, b: CodexRow) => (a.creature.id < b.creature.id ? -1 : a.creature.id > b.creature.id ? 1 : 0)

/** Deterministic, total order (ties broken by id) so the same data always renders the same shelf. */
export function applySort(rows: readonly CodexRow[], s: SortId): CodexRow[] {
  const cmp: (a: CodexRow, b: CodexRow) => number =
    s === 'oldest'
      ? (a, b) => time(a.creature) - time(b.creature)
      : s === 'name'
        ? (a, b) => a.creature.name.localeCompare(b.creature.name, 'en', { sensitivity: 'base' })
        : s === 'drama'
          ? (a, b) => b.creature.sliders.drama - a.creature.sliders.drama
          : s === 'spookiness'
            ? (a, b) => b.creature.sliders.spookiness - a.creature.sliders.spookiness
            : (a, b) => time(b.creature) - time(a.creature)
  return [...rows].sort((a, b) => cmp(a, b) || byId(a, b))
}

export interface ParentRef {
  id: string
  /** null when the parent is no longer in the Codex ("Lost specimen") */
  name: string | null
}

/**
 * The parents of a fused creature that has no fusion log row of its own (`resultingCreatureId` = this creature),
 * so History can still say "Born from ...". Null when it is not a fusion, has no recorded parents, or the log
 * already tells the story.
 */
export function bornFromParents(
  creature: Pick<Creature, 'id' | 'isFusion' | 'parentCreatureIds'>,
  fusions: readonly Pick<Fusion, 'resultingCreatureId'>[],
  nameOf: (id: string) => string | null,
): ParentRef[] | null {
  if (!creature.isFusion || creature.parentCreatureIds.length === 0) return null
  if (fusions.some((f) => f.resultingCreatureId === creature.id)) return null
  return creature.parentCreatureIds.map((id) => ({ id, name: nameOf(id) }))
}

export const parseFilter = (v: string | null): FilterId => (FILTERS.some((f) => f.id === v) ? (v as FilterId) : 'all')
export const parseSort = (v: string | null): SortId => (SORTS.some((s) => s.id === v) ? (v as SortId) : 'newest')
