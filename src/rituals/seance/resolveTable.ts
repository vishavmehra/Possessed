/**
 * Who sits at the table when /seance opens. Pure: query params + the Crypt + the remembered table in, a resolved table out.
 * Order of precedence: ?with= ids, the remembered table, the demo trio, the first three Crypt creatures.
 */
import { z } from 'zod'
import type { Creature, Product } from '@shared/schemas'
import { MAX_SEANCE_CREATURES, MAX_TOPIC_CHARS, type OrderMode, type SeanceMode } from '@/engine/seance'
import { COPY } from './copy'

/** Madame Squeez, Crispin Cruel and Raj Seeti: their personalities trigger the engine's pair boosts (docs/_handoff/DEMO-CRYPT.md). */
export const DEMO_TRIO = ['demo_creature_sauce-boss', 'demo_creature_gloomies-snack', 'demo_creature_dhamaka-cooker'] as const

export interface TableParams {
  with?: string | null
  topic?: string | null
  seed?: string | null
  turns?: string | null
}

export interface CryptLike {
  creatures: readonly Creature[]
  products: Readonly<Record<string, Product>>
}

const Remembered = z.object({
  ids: z.array(z.string().max(120)).max(8),
  topic: z.string().max(MAX_TOPIC_CHARS).optional(),
  mode: z.enum(['free', 'roast']).optional(),
  orderMode: z.enum(['dynamic', 'round-robin']).optional(),
})
export type RememberedTable = z.infer<typeof Remembered>

/** Defensive parse of whatever IndexedDB hands back (null when it is not a remembered table). */
export function parseRemembered(raw: unknown): RememberedTable | null {
  const r = Remembered.safeParse(raw)
  return r.success ? r.data : null
}

export type TableSource = 'query' | 'remembered' | 'demo' | 'crypt'

export interface ResolvedTable {
  ids: string[]
  notices: string[]
  topic: string
  mode: SeanceMode
  orderMode: OrderMode
  /** test determinism (?seed=) */
  seed?: string
  /** rounds of 1..8 lines (?turns=) */
  turns?: number
  source: TableSource
}

const usable = (crypt: CryptLike, id: string): boolean => crypt.creatures.some((c) => c.id === id) && !!crypt.products[crypt.creatures.find((c) => c.id === id)!.productId]

const clampTurns = (raw: string | null | undefined): number | undefined => {
  if (!raw) return undefined
  const n = Number.parseInt(raw, 10)
  return Number.isFinite(n) ? Math.min(8, Math.max(1, n)) : undefined
}

const splitIds = (raw: string | null | undefined): string[] =>
  Array.from(new Set((raw ?? '').split(',').map((s) => s.trim()).filter((s) => s.length > 0 && s.length <= 120)))

export function resolveTable(params: TableParams, crypt: CryptLike, remembered: RememberedTable | null): ResolvedTable {
  const notices: string[] = []
  const queryIds = splitIds(params.with)
  const topic = (params.topic ?? '').trim().slice(0, MAX_TOPIC_CHARS)
  const base = {
    topic: topic || remembered?.topic || '',
    mode: remembered?.mode ?? ('free' as SeanceMode),
    orderMode: remembered?.orderMode ?? ('dynamic' as OrderMode),
    ...(params.seed ? { seed: params.seed.slice(0, 64) } : {}),
    ...(clampTurns(params.turns) !== undefined ? { turns: clampTurns(params.turns) } : {}),
  }

  const take = (candidates: readonly string[]): string[] => {
    const good = candidates.filter((id) => usable(crypt, id))
    return good.slice(0, MAX_SEANCE_CREATURES)
  }

  if (queryIds.length > 0) {
    const good = queryIds.filter((id) => usable(crypt, id))
    if (good.length === 0) {
      // every id in the link is unknown: say so once, and seat the demo table (not the remembered one, the notice promises the demo)
      const unknown = [COPY.notes.unknownLink(queryIds.length)]
      const trio = take(DEMO_TRIO)
      if (trio.length >= 2) return { ...base, ids: trio, notices: unknown, source: 'demo' }
      return { ...base, ids: take(crypt.creatures.map((c) => c.id).slice(0, 3)), notices: unknown, source: 'crypt' }
    }
    const missing = queryIds.filter((id) => !usable(crypt, id))
    if (missing.length) notices.push(COPY.notes.skipped(missing))
    if (good.length > MAX_SEANCE_CREATURES) notices.push(COPY.notes.extra)
    return { ...base, ids: good.slice(0, MAX_SEANCE_CREATURES), notices, source: 'query' }
  }

  if (remembered) {
    const ids = take(remembered.ids)
    if (ids.length >= 2) return { ...base, ids, notices, source: 'remembered' }
  }

  const trio = take(DEMO_TRIO)
  if (trio.length >= 2) return { ...base, ids: trio, notices, source: 'demo' }

  return { ...base, ids: take(crypt.creatures.map((c) => c.id).slice(0, 3)), notices, source: 'crypt' }
}
