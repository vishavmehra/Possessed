/**
 * Line banks: templates with {tokens}. A line is usable only when every token it mentions has a value, so a line about
 * "your {th}" is simply skipped when nothing is known about the other product. Deterministic: the caller's rng picks.
 */
import { checkText } from '../guardrails/index'
import { renderLine } from '../personalities'
import type { PersonalityPreset } from '../personalities'
import type { BrandProfile, Language, ProductFact } from '../schemas'
import type { Rng } from './rng'

export type Vars = Readonly<Record<string, string | undefined>>

const TOKEN = /\{(\w+)\}/g
const RICH = /\{(?:th|antp|tp|ts|q|topic|mh)\}/

export const usable = (line: string, vars: Vars): boolean => [...line.matchAll(TOKEN)].every((m) => !!vars[m[1]!])

export const render = (line: string, vars: Vars): string => line.replace(TOKEN, (_m, k: string) => vars[k] ?? '')

/** lower-case the first letter unless the first word is "I", an all-caps word or not a letter (quote mark) */
export function lowerFirst(s: string): string {
  if (!s || /^(?:I\b|I'|\p{Lu}{2,})/u.test(s)) return s
  return /^\p{Lu}/u.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s
}

export interface GuardCtx {
  facts: readonly ProductFact[]
  brand?: BrandProfile
  language: Language
}

/** true when the deterministic guardrail pass would leave the text untouched */
export const passes = (text: string, g: GuardCtx, mode: 'reply' | 'marketing' = 'reply'): boolean =>
  checkText(text, { facts: [...g.facts], brand: g.brand, language: g.language, mode }).ok

/**
 * Pick the first usable, not-yet-said line (rotating from a seeded start) whose rendering passes the guardrails.
 * Falls back to an already-said line before giving up, so a long conversation never runs dry.
 */
export function chooseLine(lines: readonly string[], vars: Vars, rng: Rng, avoid: readonly string[], g: GuardCtx): string | undefined {
  const all = lines.filter((l) => usable(l, vars))
  if (all.length === 0) return undefined
  // lines that pick up the other product or a word it said are the funny ones: try them first, most of the time
  const rich = all.filter((l) => RICH.test(l))
  const plain = all.filter((l) => !RICH.test(l))
  const rotate = (xs: string[]): string[] => {
    const n = rng.int(xs.length)
    return xs.map((_, i) => xs[(n + i) % xs.length]!)
  }
  const ordered = rich.length > 0 && rng.chance(0.7) ? [...rotate(rich), ...rotate(plain)] : rotate(all)
  let repeat: string | undefined
  for (const line of ordered) {
    const text = render(line, vars).replace(/\s+/g, ' ').trim()
    if (!text || !passes(text, g)) continue
    if (avoid.some((a) => a.includes(text))) {
      repeat ??= text
      continue
    }
    return text
  }
  return repeat
}

/** a preset's own line that states a verified fact (every preset has at least one per language), rendered with {fact} */
export function presetFactLine(p: PersonalityPreset, lang: Language, vars: { name: string; product: string; fact: string }, rng: Rng): string {
  const pool = p.sampleLines[lang].filter((x) => x.includes('{fact}'))
  return renderLine(pool.length ? pool[rng.int(pool.length)]! : '{fact}.', vars)
}
