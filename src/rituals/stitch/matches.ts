/**
 * Collab Matchmaker (F22) on the Operating Table: three suggested pairs from the shelf, with the rule-based
 * reason shown as written by shared/matchmaker (templates over product data, never AI text).
 * Pure: no React, no DOM. The screen decides when to show them and loads a pair with placeInSlot.
 */
import { PERSONALITY_LIST } from '@shared/personalities'
import { SIGNAL_WEIGHTS, suggestPairings, type Pairing, type SignalScores } from '@shared/matchmaker'
import type { SourceStatus, Specimen } from './model'

export const MATCH_COPY = {
  title: 'Suggested pairs',
  label: 'Suggested by Possessed rules',
  note: 'Scored from product data and personality chemistry by fixed rules. Not written by the AI.',
  load: 'Load this pair',
  loaded: 'On the table',
  demo: 'Demo',
} as const

export const SIGNAL_LABEL: Record<keyof SignalScores, string> = {
  useCase: 'Use case',
  buyer: 'Buyers',
  color: 'Colour',
  material: 'Material',
  personality: 'Chemistry',
}

export interface Suggestion {
  /** canonical key `a|b` (sorted creature ids) */
  key: string
  /** the two specimens, in the matchmaker's canonical order (A slot, B slot) */
  a: Specimen
  b: Specimen
  /** 0..1, from the rules */
  score: number
  /** the matchmaker's reason with the "A and B: " prefix removed and personality ids replaced by card names */
  reason: string
  /** the full reason, for the accessible name */
  fullReason: string
  /** the two strongest weighted signals, strongest first (the ones the reason cites) */
  signals: Array<keyof SignalScores>
  /** at least one parent is a Demo Crypt specimen */
  demo: boolean
}

const pairKey = (x: string, y: string) => (x <= y ? `${x}|${y}` : `${y}|${x}`)

/** "dramatic-diva" -> "Dramatic Diva" for every known personality id in a sentence. Longest ids first. */
const PERSONA_NAMES = [...PERSONALITY_LIST].sort((p, q) => q.id.length - p.id.length).map((p) => [p.id, p.name] as const)
export function humanise(text: string): string {
  let out = text
  for (const [id, name] of PERSONA_NAMES) out = out.split(id).join(name)
  return out
}

/** The two signals buildReason cites: highest weighted contribution, ties by key. */
export function topSignals(s: SignalScores): Array<keyof SignalScores> {
  return (Object.keys(SIGNAL_WEIGHTS) as Array<keyof SignalScores>)
    .map((k) => ({ k, v: SIGNAL_WEIGHTS[k] * s[k] }))
    .sort((x, y) => y.v - x.v || (x.k < y.k ? -1 : 1))
    .slice(0, 2)
    .map((x) => x.k)
}

function stripNames(reason: string, a: string, b: string): string {
  const prefix = `${a} and ${b}: `
  const body = reason.startsWith(prefix) ? reason.slice(prefix.length) : reason
  return body.charAt(0).toUpperCase() + body.slice(1)
}

/**
 * Up to three suggestions from the shelf. Left out: creatures whose cutout is missing (they cannot be placed),
 * pairs that share a product (the table refuses them) and pairs the user has already fused. `mustInclude` (the one
 * creature already on the table, e.g. the Judge's Path specimen) keeps it in every pair.
 */
export function suggestFor(list: readonly Specimen[], status: (productId: string) => SourceStatus | undefined, mustInclude?: string): Suggestion[] {
  const usable = list.filter((s) => status(s.product.id) !== 'missing')
  const byId = new Map(usable.map((s) => [s.creature.id, s]))

  const exclude: Array<[string, string]> = []
  const seen = new Set<string>()
  const add = (x: string, y: string) => {
    const k = pairKey(x, y)
    if (seen.has(k)) return
    seen.add(k)
    exclude.push([x, y])
  }
  for (const s of list) {
    const [p, q] = s.creature.parentCreatureIds
    if (s.creature.isFusion && p && q) add(p, q)
  }
  for (let i = 0; i < usable.length; i++)
    for (let j = i + 1; j < usable.length; j++) if (usable[i].product.id === usable[j].product.id) add(usable[i].creature.id, usable[j].creature.id)

  const { pairings } = suggestPairings(
    usable.map((s) => s.creature),
    usable.map((s) => s.product),
    { excludePairs: exclude, mustInclude },
  )
  return pairings.flatMap((p: Pairing) => {
    const a = byId.get(p.creatureIds[0])
    const b = byId.get(p.creatureIds[1])
    if (!a || !b) return []
    return [
      {
        key: pairKey(a.creature.id, b.creature.id),
        a,
        b,
        score: p.score,
        reason: humanise(stripNames(p.reason, a.creature.name, b.creature.name)),
        fullReason: humanise(p.reason),
        signals: topSignals(p.signals),
        demo: a.creature.isDemo || b.creature.isDemo,
      },
    ]
  })
}

/** Split a reason into text and `#rrggbb` runs so the UI can draw a swatch next to each colour. */
export function reasonParts(reason: string): Array<{ text: string; hex?: string }> {
  const out: Array<{ text: string; hex?: string }> = []
  const re = /#[0-9a-fA-F]{6}\b/g
  let last = 0
  for (const m of reason.matchAll(re)) {
    const i = m.index ?? 0
    if (i > last) out.push({ text: reason.slice(last, i) })
    out.push({ text: m[0], hex: m[0] })
    last = i + m[0].length
  }
  if (last < reason.length) out.push({ text: reason.slice(last) })
  return out
}

export const pairKeyOf = pairKey
