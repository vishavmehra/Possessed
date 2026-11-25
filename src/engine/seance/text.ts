/** Small, pure text helpers for the Séance engine. */
import type { TranscriptEntry } from './types'

export const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const SENTENCE_END = /[.!?।…]/u

/** Truncate by code point at a sentence end, else a word boundary, else hard (+ ellipsis). Never longer than `max`. */
export function truncateAtBoundary(text: string, max: number): string {
  const chars = Array.from(text)
  if (chars.length <= max) return text
  const head = chars.slice(0, Math.max(1, max))
  const floor = Math.floor(max * 0.5)
  for (let i = head.length - 1; i >= floor; i--) {
    if (SENTENCE_END.test(head[i]!)) return head.slice(0, i + 1).join('').trimEnd()
  }
  for (let i = head.length - 1; i >= floor; i--) {
    if (/\s/u.test(head[i]!)) return head.slice(0, i).join('').trimEnd() + '…'
  }
  return head.slice(0, Math.max(1, max - 1)).join('').trimEnd() + '…'
}

/**
 * Normalise a model line for a speech bubble: control chars out, whitespace collapsed, a leading "Name:" prefix
 * and wrapping quotes stripped, length-capped at a sentence boundary.
 */
export function cleanLine(raw: string, speakerName: string, maxChars: number): string {
  let t = String(raw ?? '')
    .replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (speakerName) {
    t = t.replace(new RegExp(`^(?:\\*{0,2}${escapeRegExp(speakerName)}\\*{0,2}\\s*[:\\-–—]\\s*)`, 'iu'), '')
  }
  const wrapped = /^(?:"([^"]*)"|“([^“”]*)”|«([^«»]*)»)$/u.exec(t)
  if (wrapped) t = (wrapped[1] ?? wrapped[2] ?? wrapped[3] ?? t).trim()
  return truncateAtBoundary(t, maxChars)
}

/** Case-insensitive "does `text` mention `name`" (names shorter than 3 chars never match — too noisy). */
export function mentionsName(text: string, name: string): boolean {
  const n = name.trim().toLowerCase()
  if (n.length < 3) return false
  return text.toLowerCase().includes(n)
}

/** Strip quote-forging / prompt-fence characters from text that will be quoted inside a request message. */
export function quoteSafe(text: string, max: number): string {
  const t = text
    .replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ')
    .replace(/[<>{}]/g, '')
    .replace(/["“”]/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
  return truncateAtBoundary(t, max)
}

/**
 * What the audience actually hears/sees of an entry: the full text, or — for a line a livelier creature cut in on —
 * the text up to `cutAt` followed by an em dash. Use this for captions, TTS and history.
 */
export function visibleText(entry: Pick<TranscriptEntry, 'text' | 'cutAt'>): string {
  if (entry.cutAt === undefined || entry.cutAt >= entry.text.length) return entry.text
  const head = entry.text.slice(0, Math.max(1, entry.cutAt)).trimEnd().replace(/[,;:.!?…।-]+$/u, '')
  return `${head}—`
}

/** A word-boundary char index within [35%, 75%] of the text, chosen by `unit` in [0,1). Undefined when the text is too short to cut. */
export function pickCutIndex(text: string, unit: number): number | undefined {
  if (text.length < 70) return undefined
  const target = Math.floor(text.length * (0.35 + 0.4 * unit))
  let i = target
  while (i > 12 && text[i] !== ' ') i--
  if (i <= 12) return undefined
  return i
}
