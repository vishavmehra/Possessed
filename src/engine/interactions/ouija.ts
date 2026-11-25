/**
 * Ouija Prompt - board layout and character mapping (pure). CLAUDE.md §4.9, docs/06 §10.5.
 *
 * Board space is normalised: x, y in 0..1, origin top-left, y down, on a BOARD_ASPECT:1 board.
 * The planchette's lens is centred on the returned point. The real <textarea> is the source of truth;
 * this module only decides where a decorative planchette should point for the text that was typed.
 */

export interface BoardPoint {
  x: number
  y: number
}

export type BoardTargetKind = 'letter' | 'digit' | 'special' | 'rest'

export interface BoardTarget extends BoardPoint {
  /** 'A'..'Z', '0'..'9', 'YES' | 'NO' | 'GOODBYE', or 'REST'. */
  key: string
  kind: BoardTargetKind
}

/** SVG viewBox the board is drawn in. Normalised board coords multiply by these. */
export const BOARD_VIEWBOX = { width: 160, height: 100 } as const
export const BOARD_ASPECT = BOARD_VIEWBOX.width / BOARD_VIEWBOX.height

export const ROW_ONE = 'ABCDEFGHIJKLM'
export const ROW_TWO = 'NOPQRSTUVWXYZ'
export const DIGITS = '1234567890'
export const SPECIALS = ['YES', 'NO', 'GOODBYE'] as const
export type SpecialKey = (typeof SPECIALS)[number]

const ROW_X0 = 0.1
const ROW_X1 = 0.9
const ROW_ONE_Y = 0.37
const ROW_TWO_Y = 0.58
const ROW_ARC = 0.07 // letters rise toward the middle of each row, like a classic board
const DIGIT_Y = 0.78

export const REST: BoardTarget = Object.freeze({ key: 'REST', kind: 'rest', x: 0.5, y: 0.405 }) // mid-gap: the lens must not sit on a letter (T is at 0.51)

function buildBoard(): ReadonlyMap<string, BoardTarget> {
  const m = new Map<string, BoardTarget>()
  const row = (chars: string, baseY: number) => {
    const last = chars.length - 1
    for (let i = 0; i <= last; i++) {
      const u = i / last
      m.set(chars[i], {
        key: chars[i],
        kind: 'letter',
        x: ROW_X0 + (ROW_X1 - ROW_X0) * u,
        y: baseY - ROW_ARC * Math.sin(Math.PI * u),
      })
    }
  }
  row(ROW_ONE, ROW_ONE_Y)
  row(ROW_TWO, ROW_TWO_Y)
  for (let i = 0; i < DIGITS.length; i++) {
    m.set(DIGITS[i], { key: DIGITS[i], kind: 'digit', x: 0.2 + 0.6 * (i / (DIGITS.length - 1)), y: DIGIT_Y })
  }
  m.set('YES', { key: 'YES', kind: 'special', x: 0.13, y: 0.13 })
  m.set('NO', { key: 'NO', kind: 'special', x: 0.87, y: 0.13 })
  m.set('GOODBYE', { key: 'GOODBYE', kind: 'special', x: 0.5, y: 0.92 })
  return m
}

/** Every key on the board with its position. */
export const BOARD: ReadonlyMap<string, BoardTarget> = buildBoard()

/** Board key for a single typed character, or null when the character has no place on the board. */
export function normalizeKeyChar(ch: string): string | null {
  if (!ch) return null
  const c = ch.normalize('NFD').replace(/\p{M}/gu, '').toUpperCase()
  return /^[A-Z0-9]$/.test(c) ? c : null
}

/** Where the planchette points for one character (letters / digits only). Case-, accent-insensitive. */
export function targetForChar(ch: string): BoardTarget | null {
  const key = normalizeKeyChar(ch)
  return key ? (BOARD.get(key) ?? null) : null
}

const WORD_SPECIALS: Readonly<Record<string, SpecialKey>> = {
  yes: 'YES',
  yeah: 'YES',
  yep: 'YES',
  no: 'NO',
  nope: 'NO',
  nah: 'NO',
  goodbye: 'GOODBYE',
  bye: 'GOODBYE',
  farewell: 'GOODBYE',
}

/** A finished word that the spirits answer with a board corner. */
export function specialForWord(word: string): SpecialKey | null {
  return WORD_SPECIALS[word.trim().toLowerCase()] ?? null
}

const DELIMITER = /[\s.,;:!?()"'`-]/u
export const isDelimiter = (ch: string) => ch.length > 0 && DELIMITER.test(ch)

/** The run of non-delimiter characters that ends right before `end` (exclusive) in `text`. */
export function wordBefore(text: string, end: number): string {
  let i = end
  while (i > 0 && !isDelimiter(text[i - 1])) i--
  return text.slice(i, end)
}

export interface InputDiff {
  /** Index in `next` where the change starts. */
  start: number
  /** Text present in `next` but not in `prev` at `start`. */
  inserted: string
  /** Number of characters of `prev` that were replaced / removed at `start`. */
  removed: number
}

/** Smallest single edit that turns prev into next (common prefix + common suffix). */
export function diffInput(prev: string, next: string): InputDiff {
  const max = Math.min(prev.length, next.length)
  let p = 0
  while (p < max && prev[p] === next[p]) p++
  let s = 0
  while (s < max - p && prev[prev.length - 1 - s] === next[next.length - 1 - s]) s++
  return { start: p, inserted: next.slice(p, next.length - s), removed: prev.length - p - s }
}

/** A paste of hundreds of characters must not queue hundreds of hops: only the tail is visited. */
export const MAX_TARGETS_PER_EDIT = 6

/**
 * The ordered board targets the planchette should visit when the text changes from `prev` to `next`.
 *  - typing / pasting: one target per mappable inserted character; a delimiter that completes
 *    "yes" / "no" / "goodbye" (and a few synonyms) adds the matching corner;
 *  - deleting: the nearest mappable character before the caret, or REST when nothing is left;
 *  - no change, spaces and unmappable characters (emoji, Devanagari): nothing.
 */
export function targetsForInput(prev: string, next: string, max = MAX_TARGETS_PER_EDIT): BoardTarget[] {
  if (prev === next) return []
  const { start, inserted } = diffInput(prev, next)

  if (inserted.length === 0) {
    if (next.trim().length === 0) return [REST]
    for (let i = start - 1; i >= Math.max(0, start - 3); i--) {
      const t = targetForChar(next[i])
      if (t) return [t]
    }
    return [REST]
  }

  const out: BoardTarget[] = []
  let abs = start
  for (const ch of inserted) {
    const t = targetForChar(ch)
    if (t) out.push(t)
    else if (isDelimiter(ch)) {
      const special = specialForWord(wordBefore(next, abs))
      if (special) out.push(BOARD.get(special)!)
    }
    abs += ch.length
  }
  return out.length > max ? out.slice(out.length - max) : out
}

/** The corner a finished message points at on submit ("goodbye" typed last, then sent). */
export function targetForSubmit(text: string): BoardTarget | null {
  let end = text.length
  while (end > 0 && isDelimiter(text[end - 1])) end--
  const special = specialForWord(wordBefore(text, end))
  return special ? (BOARD.get(special) ?? null) : null
}
