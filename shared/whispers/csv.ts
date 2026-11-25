/**
 * Whispers — CSV export (docs/06 §13.1: product id, topic, question count, example anonymised questions,
 * suggested fix, date range).
 *
 *  - RFC 4180: CRLF records, fields containing , " CR or LF are quoted, quotes doubled.
 *  - UTF-8 BOM by default so Excel opens Hindi / Hinglish text correctly.
 *  - Formula-injection guard (OWASP "CSV injection"): a text cell that starts with = + - @ TAB CR — optionally
 *    after whitespace — is prefixed with a single quote so spreadsheets treat it as text. Numbers are not touched.
 *  - Only anonymised data is exported: questions go through the same PII scrub as storage.
 */
import { assignTopics } from './topics'
import { scrubForStorage } from './scrub'
import type { WhisperInsights, WhisperLike } from './types'

export type CsvCell = string | number | boolean | null | undefined

export interface CsvOptions {
  /** prepend U+FEFF (default true) */
  bom?: boolean
  /** record terminator (default CRLF per RFC 4180) */
  eol?: '\r\n' | '\n'
}

/** true when a spreadsheet could interpret this text as a formula */
export function needsFormulaGuard(s: string): boolean {
  return /^(?:[\t\r]|\s*[=+\-@])/.test(s)
}

/** Stringify, guard, and quote one cell. */
export function csvEscape(value: CsvCell): string {
  let s: string
  if (value === null || value === undefined) s = ''
  else if (typeof value === 'number') s = Number.isFinite(value) ? String(value) : ''
  else s = String(value)
  if (typeof value === 'string' && needsFormulaGuard(s)) s = `'${s}`
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/** Rows must have at least one cell. A lone empty cell is written as "" so it survives a round trip. */
export function toCsv(rows: ReadonlyArray<ReadonlyArray<CsvCell>>, opts: CsvOptions = {}): string {
  const eol = opts.eol ?? '\r\n'
  const lines = rows.map((row) => {
    const cells = row.map(csvEscape)
    return cells.length === 0 || (cells.length === 1 && cells[0] === '') ? '""' : cells.join(',')
  })
  return (opts.bom === false ? '' : '﻿') + lines.join(eol) + (lines.length ? eol : '')
}

/** RFC 4180 parser (also accepts LF / CR line ends and a leading BOM). Does NOT undo the formula guard. */
export function parseCsv(input: string): string[][] {
  const s = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let inQuotes = false
  let quoted = false
  let i = 0
  while (i < s.length) {
    const c = s[i]
    if (inQuotes) {
      if (c === '"') {
        if (s[i + 1] === '"') {
          field += '"'
          i += 2
        } else {
          inQuotes = false
          i++
        }
      } else {
        field += c
        i++
      }
      continue
    }
    if (c === '"' && field === '' && !quoted) {
      inQuotes = true
      quoted = true
      i++
    } else if (c === ',') {
      row.push(field)
      field = ''
      quoted = false
      i++
    } else if (c === '\r' || c === '\n') {
      row.push(field)
      rows.push(row)
      row = []
      field = ''
      quoted = false
      i += c === '\r' && s[i + 1] === '\n' ? 2 : 1
    } else {
      field += c
      i++
    }
  }
  if (field !== '' || row.length > 0 || quoted) {
    row.push(field)
    rows.push(row)
  }
  return rows
}

/* ───────────────────────── Whispers exports ───────────────────────── */

export const INSIGHTS_CSV_HEADER = [
  'product_id',
  'topic',
  'topic_id',
  'question_count',
  'share_percent',
  'example_questions',
  'information_gap',
  'suggested_fix',
  'first_seen',
  'last_seen',
  'data',
] as const

/** One row per product x topic: the table behind the dashboard, ready for a spreadsheet. */
export function insightsToCsv(insights: WhisperInsights, opts: CsvOptions = {}): string {
  const rows: CsvCell[][] = [[...INSIGHTS_CSV_HEADER]]
  for (const r of insights.productTopics) {
    rows.push([
      r.productId,
      r.topicLabel,
      r.topicId,
      r.count,
      r.sharePct,
      r.examples.join(' | '),
      r.gap ?? '',
      r.suggestedFix,
      r.firstAt,
      r.lastAt,
      r.isDemo ? 'demo' : 'live',
    ])
  }
  return toCsv(rows, opts)
}

export const WHISPERS_CSV_HEADER = ['product_id', 'created_at', 'language', 'topic', 'question', 'data'] as const

/** One row per anonymised question (no answers, no identifiers — Whisper records carry none). */
export function whispersToCsv(whispers: ReadonlyArray<WhisperLike>, opts: CsvOptions = {}): string {
  const seen = new Set<string>()
  const clean: Array<{ w: WhisperLike; q: string }> = []
  for (const w of whispers) {
    if (seen.has(w.id)) continue
    const q = scrubForStorage(w.question ?? '').text
    if (!q.trim()) continue
    seen.add(w.id)
    clean.push({ w, q })
  }
  clean.sort((a, b) => (a.w.createdAt < b.w.createdAt ? -1 : a.w.createdAt > b.w.createdAt ? 1 : a.w.id < b.w.id ? -1 : 1))
  const asg = assignTopics(clean.map((c) => ({ id: c.w.id, text: c.q })))
  const rows: CsvCell[][] = [[...WHISPERS_CSV_HEADER]]
  for (const { w, q } of clean) {
    rows.push([w.productId, w.createdAt, w.language ?? '', asg.topicOf.get(w.id)?.label ?? '', q, w.isDemo ? 'demo' : 'live'])
  }
  return toCsv(rows, opts)
}
