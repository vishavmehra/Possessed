/** String helpers for the offline spirit. Pure, DOM-free. */

/** Trim, collapse whitespace and hard-limit to `max` UTF-16 units, preferring a word boundary and adding an ellipsis. */
export function fit(s: string, max: number): string {
  const t = s.replace(/\s+/g, ' ').trim()
  if (t.length <= max) return t
  if (max <= 1) return t.slice(0, max)
  const cut = t.slice(0, max - 1)
  const sp = cut.lastIndexOf(' ')
  const base = sp > max * 0.5 ? cut.slice(0, sp) : cut
  return `${base.replace(/[\s,;:.\-–—]+$/u, '')}…`
}

export function capitalize(s: string): string {
  return s.length === 0 ? s : s.charAt(0).toUpperCase() + s.slice(1)
}

export function titleCase(s: string): string {
  return s.replace(/\b([a-z])([a-z']*)/gi, (_m, a: string, b: string) => a.toUpperCase() + b.toLowerCase())
}

/** replace {placeholders}; unknown placeholders become empty strings */
export function fill(template: string, vars: Record<string, string | undefined>): string {
  return template.replace(/\{(\w+)\}/g, (_m, k: string) => vars[k] ?? '')
}

/** lowercase word tokens (Latin, digits, Devanagari) */
export function tokenize(s: string): string[] {
  return (s.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? []).filter(Boolean)
}

/** safe hashtag body: letters/digits only */
export function hashtagSlug(s: string): string {
  const slug = s.replace(/[^\p{L}\p{N}]+/gu, '')
  return slug.slice(0, 30)
}

export const HEX_RE = /^#[0-9a-fA-F]{6}$/
