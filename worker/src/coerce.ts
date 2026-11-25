/**
 * Lenient coercion of model JSON before strict Zod validation: clamp numbers, trim strings, default enums.
 * Anything that cannot be coerced into a valid shape is left invalid so validation fails and the pipeline repairs.
 */

export class ModelOutputError extends Error {
  readonly issues: string[]
  constructor(issues: string[]) {
    super(`invalid model output: ${issues[0] ?? 'unknown'}`)
    this.name = 'ModelOutputError'
    this.issues = issues.slice(0, 8)
  }
}

export const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

export function str(v: unknown, max: number): string | undefined {
  if (typeof v !== 'string') return undefined
  const t = v.replace(/\s+/g, ' ').trim()
  if (!t) return undefined
  if (t.length <= max) return t
  const cut = t.slice(0, max - 1)
  const sp = cut.lastIndexOf(' ')
  return `${(sp > max * 0.5 ? cut.slice(0, sp) : cut).replace(/[\s,;:.-]+$/u, '')}…`
}

export function num(v: unknown): number | undefined {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v
  return typeof n === 'number' && Number.isFinite(n) ? n : undefined
}

export const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))

export function oneOf<T extends string>(v: unknown, list: readonly T[]): T | undefined {
  if (typeof v !== 'string') return undefined
  const t = v.trim().toLowerCase()
  return list.find((x) => x.toLowerCase() === t)
}

/** parse model text as JSON: tolerates code fences and prose around one top-level object */
export function extractJson(text: string): unknown {
  let t = text.trim()
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(t)
  if (fenced) t = fenced[1]!.trim()
  try {
    return JSON.parse(t)
  } catch {
    /* fall through to brace extraction */
  }
  const a = t.indexOf('{')
  const b = t.lastIndexOf('}')
  if (a >= 0 && b > a) {
    try {
      return JSON.parse(t.slice(a, b + 1))
    } catch {
      /* fall through */
    }
  }
  throw new ModelOutputError(['response is not valid JSON'])
}

export function zodIssues(issues: ReadonlyArray<{ path: ReadonlyArray<PropertyKey>; message: string }>): string[] {
  return issues.slice(0, 8).map((i) => `${i.path.map(String).join('.') || '(root)'}: ${i.message}`.slice(0, 160))
}
