/**
 * Collab Matchmaker (F22): suggest three fusion pairings from a user's creatures.
 *
 * Pure and deterministic: no randomness, no clock, no I/O, no mutation of inputs.
 * Shared code: relative imports only, no DOM APIs (the Worker may import this).
 * The reasons are rule-based templates built from product data, not AI output.
 */
import type { Creature, PersonalityId, Product } from '../schemas'

/* ───────────────────────── Types ───────────────────────── */

export interface MatchmakerOptions {
  /** Include creatures that are already fusions. Default false. */
  includeFusions?: boolean
  /** Creature id pairs to leave out (for example fusions the user already made). Order inside a pair is irrelevant. */
  excludePairs?: ReadonlyArray<readonly [string, string]>
  /** Only pairs with this creature (for example the one already on the table). Ignored when it is not a candidate. */
  mustInclude?: string
}

export interface SignalScores {
  useCase: number
  buyer: number
  color: number
  material: number
  personality: number
}

export interface Pairing {
  /** Sorted ascending, so the unordered pair has one canonical form. */
  creatureIds: [string, string]
  productIds: [string, string]
  /** 0..1, rounded to 4 decimals. */
  score: number
  signals: SignalScores
  reason: string
}

export interface MatchmakerResult {
  pairings: Pairing[]
  candidateCount: number
  /** True when fewer than PAIRING_COUNT pairings could be produced. */
  insufficient: boolean
}

export interface PairContext {
  a: Creature
  b: Creature
  productA: Product
  productB: Product
}

/* ───────────────────────── Tunables ───────────────────────── */

export const PAIRING_COUNT = 3
export const MAX_PAIRINGS_PER_CREATURE = 2
export const MAX_REASON_LENGTH = 280
export const SAME_CATEGORY_FACTOR = 0.6

export const SIGNAL_WEIGHTS: Readonly<SignalScores> = {
  useCase: 0.3,
  buyer: 0.15,
  color: 0.15,
  material: 0.1,
  personality: 0.3,
}

export type UseDomain =
  | 'food'
  | 'drink'
  | 'fitness'
  | 'comfort'
  | 'beauty'
  | 'tech'
  | 'travel'
  | 'home'
  | 'play'
  | 'fashion'

/** Keyword stems per domain, matched against lower-cased `likelyUse + category + name`. */
export const DOMAIN_KEYWORDS: Readonly<Record<UseDomain, readonly string[]>> = {
  food: ['fries', 'sandwich', 'snack', 'condiment', 'meal', 'cook', 'eat', 'sauce', 'noodle', 'bread', 'chip', 'spice', 'biscuit', 'chocolate'],
  drink: ['drink', 'coffee', 'tea ', 'tea,', 'tea.', 'sip', 'beverage', 'juice', 'soda', 'energy', 'water', 'mug', 'cup', 'can '],
  fitness: ['gym', 'workout', 'sport', 'run', 'training', 'exercise', 'fitness', 'sneaker', 'protein'],
  comfort: ['nap', 'rest', 'sleep', 'cozy', 'cosy', 'relax', 'gift', 'calm', 'blanket', 'pillow'],
  beauty: ['skin', 'hair', 'lip', 'face cream', 'hand cream', 'soap', 'perfume', 'cosmetic', 'shampoo', 'makeup', 'lotion'],
  tech: ['phone', 'charge', 'laptop', 'headphone', 'speaker', 'cable', 'gadget', 'battery', 'power bank', 'earbud'],
  travel: ['travel', 'trip', 'bag', 'commute', 'outdoor', 'camp', 'hike', 'luggage', 'backpack'],
  home: ['clean', 'kitchen', 'home', 'detergent', 'laundry', 'dish', 'household', 'tidy'],
  play: ['toy', 'game', 'play', 'kids', 'puzzle', 'collect'],
  fashion: ['wear', 'style', 'fashion', 'streetwear', 'outfit', 'shoe', 'jacket', 'watch', 'wallet'],
}

/** Symmetric domain complement scores, written once per unordered domain pair. */
export const DOMAIN_COMPLEMENTS: Readonly<Record<string, number>> = {
  'drink|food': 1,
  'drink|fitness': 1,
  'comfort|drink': 0.9,
  'comfort|food': 0.8,
  'beauty|comfort': 0.8,
  'beauty|fashion': 0.8,
  'fashion|fitness': 0.8,
  'drink|travel': 0.8,
  'fitness|food': 0.7,
  'comfort|fitness': 0.7,
  'fitness|tech': 0.7,
  'fashion|travel': 0.7,
  'tech|travel': 0.7,
  'food|home': 0.7,
  'comfort|tech': 0.6,
  'food|play': 0.6,
  'home|play': 0.5,
}

const SAME_DOMAIN_SCORE = 0.2
const NO_DOMAIN_SCORE = 0.3
const UNLISTED_DOMAIN_SCORE = 0.4
const NEUTRAL = 0.5

/** Hand-picked personality chemistry, key = the two ids sorted and joined with "|". */
export const PERSONALITY_CHEMISTRY: Readonly<Record<string, { score: number; note: string }>> = {
  'dramatic-diva|savage-critic': { score: 1, note: 'a diva and a critic will trade barbs' },
  'hype-monster|sleepy-grandpa': { score: 1, note: 'a hype monster tries to wake a sleepy grandpa' },
  'gym-bro|royal-snob': { score: 0.9, note: 'a gym bro and a royal snob clash over standards' },
  'bollywood-hero|dramatic-diva': { score: 0.9, note: 'two big stage egos share one scene' },
  'conspiracy-uncle|nervous-intern': { score: 0.9, note: 'a nervous intern believes every conspiracy' },
  'grumpy-pirate|royal-snob': { score: 0.9, note: 'a grumpy pirate refuses to bow to a royal snob' },
  'nervous-intern|savage-critic': { score: 0.9, note: 'a savage critic roasts a nervous intern' },
  'conspiracy-uncle|cosmic-oracle': { score: 0.8, note: 'a conspiracy uncle and a cosmic oracle compete for secrets' },
  'hype-monster|shy-ghost': { score: 0.8, note: 'a hype monster drags a shy ghost on stage' },
  'gym-bro|nervous-intern': { score: 0.8, note: 'a gym bro coaches a nervous intern' },
  'cosmic-oracle|shy-ghost': { score: 0.8, note: 'a cosmic oracle and a shy ghost whisper in the same room' },
  'bollywood-hero|gym-bro': { score: 0.8, note: 'a bollywood hero and a gym bro compete for the hero shot' },
  'nervous-intern|sleepy-grandpa': { score: 0.7, note: 'a sleepy grandpa calms a nervous intern' },
  'cosmic-oracle|grumpy-pirate': { score: 0.7, note: 'a grumpy pirate doubts a cosmic oracle' },
}

const SLIDER_CHEMISTRY_CAP = 0.6

/* ───────────────────────── Small helpers ───────────────────────── */

const clamp01 = (n: number): number => (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0)
const round4 = (n: number): number => Math.round(n * 10000) / 10000
const norm = (s: string | undefined): string => (s ?? '').trim().toLowerCase()
const pairKey = (x: string, y: string): string => (x <= y ? `${x}|${y}` : `${y}|${x}`)
const byId = (a: { id: string }, b: { id: string }): number => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

const STOP_WORDS = new Set([
  'a', 'an', 'and', 'or', 'the', 'of', 'for', 'to', 'who', 'that', 'with', 'in', 'on', 'at', 'are', 'is', 'anyone', 'people', 'like', 'who', 'want', 'wants', 'not', 'by', 'from', 'their', 'your', 'its',
])

function contentWords(s: string | undefined): Set<string> {
  const out = new Set<string>()
  for (const w of norm(s).split(/[^a-z0-9]+/)) {
    if (w.length > 2 && !STOP_WORDS.has(w)) out.add(w)
  }
  return out
}

/* ───────────────────────── Scoring helpers ───────────────────────── */

/**
 * A keyword matches at the START of a word ("run" finds "running", never "crunchy"; "eat" never "great"). A keyword
 * written with a trailing space or punctuation ("tea ", "can ") must be the whole word ("tea" but not "team").
 */
const keywordPattern = (k: string): RegExp => {
  const stem = k.trim().replace(/[.,]+$/, '')
  const whole = stem !== k
  const escaped = stem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`\\b${escaped}${whole ? '\\b' : ''}`)
}
const DOMAIN_PATTERNS = Object.fromEntries(
  (Object.keys(DOMAIN_KEYWORDS) as UseDomain[]).map((d) => [d, DOMAIN_KEYWORDS[d].map(keywordPattern)]),
) as Record<UseDomain, RegExp[]>

/** Use-case domains detected in a product, in a fixed order. */
export function useCaseDomains(product: Product): UseDomain[] {
  const id = product.identity
  const text = ` ${norm(id?.likelyUse)} ${norm(id?.category ?? product.category)} ${norm(product.name)} `
  const found: UseDomain[] = []
  for (const domain of Object.keys(DOMAIN_KEYWORDS) as UseDomain[]) {
    if (DOMAIN_PATTERNS[domain].some((re) => re.test(text))) found.push(domain)
  }
  return found
}

/** Best complement between any two different domains; low when both are in the same domain only. */
export function scoreUseCase(a: Product, b: Product): number {
  const da = useCaseDomains(a)
  const db = useCaseDomains(b)
  if (da.length === 0 || db.length === 0) return NO_DOMAIN_SCORE
  let best = -1
  for (const x of da) {
    for (const y of db) {
      if (x === y) continue
      const s = DOMAIN_COMPLEMENTS[pairKey(x, y)] ?? UNLISTED_DOMAIN_SCORE
      if (s > best) best = s
    }
  }
  return best < 0 ? SAME_DOMAIN_SCORE : best
}

/** Jaccard overlap of buyer descriptions; neutral low value when either is missing. */
export function scoreBuyer(a: Product, b: Product): number {
  const wa = contentWords(a.identity?.targetBuyer)
  const wb = contentWords(b.identity?.targetBuyer)
  if (wa.size === 0 || wb.size === 0) return NO_DOMAIN_SCORE
  let shared = 0
  for (const w of wa) if (wb.has(w)) shared++
  const union = wa.size + wb.size - shared
  // overlap is rare for free text, so lift it: any shared word is a real audience link
  return clamp01(shared === 0 ? 0.1 : 0.4 + (0.6 * shared) / union)
}

/** Shared content words of two buyer descriptions, sorted. */
export function sharedBuyerWords(a: Product, b: Product): string[] {
  const wb = contentWords(b.identity?.targetBuyer)
  return [...contentWords(a.identity?.targetBuyer)].filter((w) => wb.has(w)).sort()
}

interface Hsl {
  h: number
  s: number
  l: number
}

/** Parse `#rrggbb`; returns undefined for anything else. */
export function hexToHsl(hex: string): Hsl | undefined {
  const m = /^#([0-9a-fA-F]{6})$/.exec(hex)
  if (!m) return undefined
  const n = parseInt(m[1], 16)
  const r = ((n >> 16) & 255) / 255
  const g = ((n >> 8) & 255) / 255
  const b = (n & 255) / 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  const d = max - min
  if (d === 0) return { h: 0, s: 0, l }
  const s = d / (1 - Math.abs(2 * l - 1))
  let h: number
  if (max === r) h = ((g - b) / d) % 6
  else if (max === g) h = (b - r) / d + 2
  else h = (r - g) / d + 4
  return { h: (h * 60 + 360) % 360, s, l }
}

function saturated(colors: readonly string[] | undefined): Array<{ hex: string; hsl: Hsl }> {
  const out: Array<{ hex: string; hsl: Hsl }> = []
  for (const hex of colors ?? []) {
    const hsl = hexToHsl(hex)
    if (hsl && hsl.s >= 0.2 && hsl.l >= 0.1 && hsl.l <= 0.95) out.push({ hex, hsl })
  }
  return out
}

/** Best analogous or complementary harmony across the two palettes; neutral palettes score 0.5. */
export function colorHarmony(a: Product, b: Product): { score: number; hexA?: string; hexB?: string; kind?: 'analogous' | 'complementary' } {
  const ca = saturated(a.identity?.colors)
  const cb = saturated(b.identity?.colors)
  if (ca.length === 0 || cb.length === 0) return { score: NEUTRAL }
  let best: { score: number; hexA?: string; hexB?: string; kind?: 'analogous' | 'complementary' } = { score: 0.1 }
  for (const x of ca) {
    for (const y of cb) {
      const raw = Math.abs(x.hsl.h - y.hsl.h)
      const d = Math.min(raw, 360 - raw)
      const analogous = clamp01(1 - d / 40)
      const complementary = clamp01(1 - Math.abs(d - 180) / 40)
      const score = Math.max(analogous, complementary, 0.1)
      if (score > best.score) {
        best = { score, hexA: x.hex, hexB: y.hex, kind: analogous >= complementary ? 'analogous' : 'complementary' }
      }
    }
  }
  return best
}

export function scoreColor(a: Product, b: Product): number {
  return clamp01(colorHarmony(a, b).score)
}

/** Different materials give tactile contrast (1), the same material 0.4, unknown 0.5. */
export function scoreMaterial(a: Product, b: Product): number {
  const ma = norm(a.identity?.material)
  const mb = norm(b.identity?.material)
  if (!ma || !mb) return NEUTRAL
  return ma === mb ? 0.4 : 1
}

/** Chemistry table first; otherwise reward an energy gap and penalise a drama gap, capped. */
export function scorePersonality(a: Creature, b: Creature): number {
  const hit = PERSONALITY_CHEMISTRY[pairKey(a.personalityCardId, b.personalityCardId)]
  if (hit) return hit.score
  const dEnergy = Math.abs((a.sliders?.energy ?? 50) - (b.sliders?.energy ?? 50)) / 100
  const dDrama = Math.abs((a.sliders?.drama ?? 50) - (b.sliders?.drama ?? 50)) / 100
  return clamp01((0.5 * dEnergy + 0.5 * (1 - dDrama)) * SLIDER_CHEMISTRY_CAP)
}

function sameCategory(a: Product, b: Product): boolean {
  const ca = norm(a.identity?.category ?? a.category)
  const cb = norm(b.identity?.category ?? b.category)
  return ca !== '' && ca === cb
}

/** All five signals for a pair. */
export function scoreSignals(ctx: PairContext): SignalScores {
  return {
    useCase: clamp01(scoreUseCase(ctx.productA, ctx.productB)),
    buyer: clamp01(scoreBuyer(ctx.productA, ctx.productB)),
    color: scoreColor(ctx.productA, ctx.productB),
    material: clamp01(scoreMaterial(ctx.productA, ctx.productB)),
    personality: clamp01(scorePersonality(ctx.a, ctx.b)),
  }
}

/** Weighted total, reduced when both products share a category. */
export function scorePair(ctx: PairContext, signals: SignalScores = scoreSignals(ctx)): number {
  let total = 0
  for (const k of Object.keys(SIGNAL_WEIGHTS) as Array<keyof SignalScores>) total += SIGNAL_WEIGHTS[k] * signals[k]
  if (sameCategory(ctx.productA, ctx.productB)) total *= SAME_CATEGORY_FACTOR
  return round4(clamp01(total))
}

/* ───────────────────────── Reasons ───────────────────────── */

function phrase(key: keyof SignalScores, ctx: PairContext): string {
  const { a, b, productA, productB } = ctx
  switch (key) {
    case 'useCase': {
      const da = useCaseDomains(productA)
      const db = useCaseDomains(productB)
      if (da.length && db.length) {
        const x = da.find((d) => !db.includes(d)) ?? da[0]
        const y = db.find((d) => d !== x) ?? db[0]
        return x === y ? `both serve ${x} moments` : `${x} and ${y} uses complete each other`
      }
      return `${productA.identity.category} and ${productB.identity.category} are used in different moments`
    }
    case 'buyer': {
      const words = sharedBuyerWords(productA, productB)
      return words.length ? `both aim at buyers described as ${words.slice(0, 3).join(', ')}` : 'their buyer groups differ, which widens the audience'
    }
    case 'color': {
      const h = colorHarmony(productA, productB)
      return h.hexA && h.hexB ? `${h.hexA} and ${h.hexB} form ${h.kind === 'complementary' ? 'a complementary' : 'an analogous'} palette` : 'their neutral palettes match anything'
    }
    case 'material': {
      const ma = productA.identity.material
      const mb = productB.identity.material
      return ma && mb ? (norm(ma) === norm(mb) ? `both are ${ma.toLowerCase()}` : `${ma.toLowerCase()} against ${mb.toLowerCase()} gives tactile contrast`) : 'materials are unknown, so none is assumed'
    }
    case 'personality': {
      const hit = PERSONALITY_CHEMISTRY[pairKey(a.personalityCardId, b.personalityCardId)]
      return hit ? hit.note : `${a.personalityCardId} meets ${b.personalityCardId} with different energy levels`
    }
  }
}

/** Reason from the two strongest weighted signals; names both creatures; capped at MAX_REASON_LENGTH. */
export function buildReason(ctx: PairContext, signals: SignalScores = scoreSignals(ctx)): string {
  const keys = (Object.keys(SIGNAL_WEIGHTS) as Array<keyof SignalScores>)
    .map((k) => ({ k, v: SIGNAL_WEIGHTS[k] * signals[k] }))
    .sort((x, y) => y.v - x.v || (x.k < y.k ? -1 : 1))
    .slice(0, 2)
    .map((x) => x.k)
  const text = `${ctx.a.name} and ${ctx.b.name}: ${keys.map((k) => phrase(k, ctx)).join('; ')}.`
  return text.length <= MAX_REASON_LENGTH ? text : `${text.slice(0, MAX_REASON_LENGTH - 1)}…`
}

/* ───────────────────────── Main entry ───────────────────────── */

export function suggestPairings(
  creatures: readonly Creature[],
  products: readonly Product[],
  options: MatchmakerOptions = {},
): MatchmakerResult {
  const productById = new Map<string, Product>()
  for (const p of [...products].sort(byId)) if (!productById.has(p.id)) productById.set(p.id, p)

  const excluded = new Set((options.excludePairs ?? []).map(([x, y]) => pairKey(x, y)))

  const seen = new Set<string>()
  const candidates: Array<{ creature: Creature; product: Product }> = []
  for (const c of [...creatures].sort(byId)) {
    if (seen.has(c.id)) continue
    if (c.isFusion && !options.includeFusions) continue
    const product = productById.get(c.productId)
    if (!product) continue
    seen.add(c.id)
    candidates.push({ creature: c, product })
  }

  const must = options.mustInclude && candidates.some((c) => c.creature.id === options.mustInclude) ? options.mustInclude : undefined
  const scored: Pairing[] = []
  for (let i = 0; i < candidates.length; i++) {
    for (let j = i + 1; j < candidates.length; j++) {
      const x = candidates[i]
      const y = candidates[j]
      if (must && x.creature.id !== must && y.creature.id !== must) continue
      if (excluded.has(pairKey(x.creature.id, y.creature.id))) continue
      const ctx: PairContext = { a: x.creature, b: y.creature, productA: x.product, productB: y.product }
      const signals = scoreSignals(ctx)
      scored.push({
        creatureIds: [x.creature.id, y.creature.id],
        productIds: [x.product.id, y.product.id],
        score: scorePair(ctx, signals),
        signals,
        reason: buildReason(ctx, signals),
      })
    }
  }

  scored.sort(
    (p, q) =>
      q.score - p.score ||
      (p.creatureIds[0] < q.creatureIds[0] ? -1 : p.creatureIds[0] > q.creatureIds[0] ? 1 : 0) ||
      (p.creatureIds[1] < q.creatureIds[1] ? -1 : p.creatureIds[1] > q.creatureIds[1] ? 1 : 0),
  )

  const picked: Pairing[] = []
  const uses = new Map<string, number>()
  const take = (p: Pairing): void => {
    picked.push(p)
    for (const id of p.creatureIds) uses.set(id, (uses.get(id) ?? 0) + 1)
  }
  for (const p of scored) {
    if (picked.length >= PAIRING_COUNT) break
    if (p.creatureIds.every((id) => (uses.get(id) ?? 0) < MAX_PAIRINGS_PER_CREATURE)) take(p)
  }
  if (picked.length < PAIRING_COUNT) {
    for (const p of scored) {
      if (picked.length >= PAIRING_COUNT) break
      if (!picked.includes(p)) take(p)
    }
  }

  return {
    pairings: picked,
    candidateCount: candidates.length,
    insufficient: picked.length < PAIRING_COUNT,
  }
}

export type { PersonalityId }
