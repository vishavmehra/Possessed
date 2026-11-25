/**
 * Turn guardrail findings into character ranges of the ORIGINAL line, so the preview can underline the
 * offending words. GUARD reports the normalised match plus a sentence index; this maps it back:
 *   1. the match itself (case-insensitive)
 *   2. letters-only alignment, which catches "c.h.e.a.p" and "ch*eap"
 *   3. otherwise the whole sentence (honest: we know the sentence, not the word)
 */
import { splitSentences } from '@shared/guardrails/text'
import type { GuardrailFinding } from '@shared/guardrails'

export interface Mark {
  start: number
  end: number
  reasons: string[]
}

export interface Segment {
  text: string
  reasons: string[]
}

const ALNUM = /[\p{L}\p{N}]/u

function locate(sentence: string, match: string): [number, number] | null {
  const m = match.trim()
  if (!m) return null
  const direct = sentence.toLowerCase().indexOf(m.toLowerCase())
  if (direct !== -1) return [direct, direct + m.length]
  const idx: number[] = []
  let flat = ''
  for (let i = 0; i < sentence.length; i++) {
    if (ALNUM.test(sentence[i])) {
      idx.push(i)
      flat += sentence[i].toLowerCase()
    }
  }
  const needle = [...m.toLowerCase()].filter((c) => ALNUM.test(c)).join('')
  if (needle.length < 2) return null
  const at = flat.indexOf(needle)
  if (at === -1) return null
  return [idx[at], idx[at + needle.length - 1] + 1]
}

export function locateFindings(text: string, findings: readonly GuardrailFinding[]): Mark[] {
  const parts = splitSentences(text)
  const spans: Array<[number, number]> = []
  let cursor = 0
  for (const p of parts) {
    const at = text.indexOf(p.text, cursor)
    const start = at === -1 ? cursor : at
    cursor = start + p.text.length
    spans.push([start, cursor])
  }
  const raw: Mark[] = []
  for (const f of findings) {
    const span = spans[f.sentence]
    if (!span) continue
    const hit = locate(text.slice(span[0], span[1]), f.match)
    raw.push(hit ? { start: span[0] + hit[0], end: span[0] + hit[1], reasons: [f.reason] } : { start: span[0], end: span[1], reasons: [f.reason] })
  }
  raw.sort((a, b) => a.start - b.start || b.end - a.end)
  const merged: Mark[] = []
  for (const m of raw) {
    const last = merged[merged.length - 1]
    if (last && m.start < last.end) {
      last.end = Math.max(last.end, m.end)
      for (const r of m.reasons) if (!last.reasons.includes(r)) last.reasons.push(r)
    } else merged.push({ ...m, reasons: [...m.reasons] })
  }
  return merged
}

export function toSegments(text: string, marks: readonly Mark[]): Segment[] {
  const out: Segment[] = []
  let pos = 0
  for (const m of marks) {
    if (m.start > pos) out.push({ text: text.slice(pos, m.start), reasons: [] })
    out.push({ text: text.slice(m.start, m.end), reasons: m.reasons })
    pos = m.end
  }
  if (pos < text.length) out.push({ text: text.slice(pos), reasons: [] })
  return out
}
