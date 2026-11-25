/**
 * Text normalisation, sentence splitting and obfuscation-tolerant "views".
 * Pure functions, no DOM. Everything here is deterministic.
 */

/* ───────────────────────── normalisation ───────────────────────── */

/** zero-width, bidi and other invisible characters used to hide words */
const INVISIBLE =
  /[­͏؜ᅟᅠ឴឵᠋-᠏​-‏‪-‮⁠-⁯ㅤ︀-️﻿ﾠ]/g

/** combining marks that follow a Latin letter (accents). Devanagari matras are NOT touched. */
const COMBINING_AFTER_LATIN = /(?<=[A-Za-z])\p{M}+/gu

/** Cyrillic / Greek look-alikes and a few Latin specials. Values may be longer than 1 char. */
const CONFUSABLES: Record<string, string> = {
  а: 'a', е: 'e', о: 'o', р: 'p', с: 'c', у: 'y', х: 'x', і: 'i', ј: 'j', ѕ: 's', һ: 'h', ԁ: 'd', ӏ: 'l', к: 'k', м: 'm',
  А: 'A', В: 'B', Е: 'E', К: 'K', М: 'M', Н: 'H', О: 'O', Р: 'P', С: 'C', Т: 'T', Х: 'X', У: 'Y', І: 'I', Ѕ: 'S', Ј: 'J',
  α: 'a', ο: 'o', ν: 'v', ρ: 'p', ι: 'i', κ: 'k', υ: 'u', ε: 'e', τ: 't',
  Α: 'A', Β: 'B', Ε: 'E', Ζ: 'Z', Η: 'H', Ι: 'I', Κ: 'K', Μ: 'M', Ν: 'N', Ο: 'O', Ρ: 'P', Τ: 'T', Υ: 'Y', Χ: 'X',
  ß: 'ss', ø: 'o', Ø: 'O', đ: 'd', Đ: 'D', ł: 'l', Ł: 'L', æ: 'ae', Æ: 'AE', œ: 'oe', Œ: 'OE', ı: 'i', ð: 'd', þ: 'th',
}
const CONF_RE = new RegExp(`[${Object.keys(CONFUSABLES).join('')}]`, 'g')

/** one-to-one subset (value length 1) used where text length must be preserved */
const CONFUSABLES_1TO1: Record<string, string> = Object.fromEntries(
  Object.entries(CONFUSABLES).filter(([, v]) => v.length === 1),
)
const CONF1_RE = new RegExp(`[${Object.keys(CONFUSABLES_1TO1).join('')}]`, 'g')

/**
 * Canonical form used for matching: NFKD, accents/nukta/invisibles stripped, confusables folded,
 * Devanagari/Arabic-Indic digits to ASCII, typographic quotes/dashes to ASCII, whitespace collapsed.
 * Original letter case is preserved.
 */
export function normalizeForMatch(s: string): string {
  let t = s.normalize('NFKD')
  t = t.replace(INVISIBLE, '')
  // fold look-alikes BEFORE stripping accents, so a mark on a Cyrillic/Greek look-alike ("с́ure") is
  // stripped like a Latin accent once the letter has become Latin
  t = t.replace(CONF_RE, (c) => CONFUSABLES[c] ?? c)
  t = t.replace(COMBINING_AFTER_LATIN, '').replace(/़/g, '')
  t = t.replace(/[‘’‛ʼ`´]/g, "'").replace(/[–—−]/g, '-')
  t = t.replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x966))
  t = t.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660))
  return t.replace(/\s+/g, ' ').trim()
}

/**
 * Length-preserving fold (UTF-16 unit for unit) used for detection views over text we must later
 * edit by index: fullwidth Latin, precomposed accents and look-alike letters become plain ASCII.
 */
export function foldOneToOne(s: string): string {
  return s
    .replace(/[！-～]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(CONF1_RE, (c) => CONFUSABLES_1TO1[c] ?? c)
    .replace(/[À-ɏḀ-ỿ]/g, (c) => {
      const base = c.normalize('NFD')[0] ?? c
      return /[A-Za-z]/.test(base) ? base : c
    })
}

/* ───────────────────────── tokens ───────────────────────── */

/** non letter/mark/number -> space, collapsed */
export function tokenize(s: string): string {
  return s.replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim()
}

const INTRA_WORD_SEP = /(?<=\p{L})[.\-_*·•|/\\~^'](?=\p{L})/gu
const LETTER_RUN = /(?<![\p{L}\p{N}])\p{L}(?:[\s.\-_*·•|/\\~^]+\p{L}){2,}(?![\p{L}\p{N}])/gu

/** "e-mail" / "c.h.e.a.p" / "ch*eap" -> "email" / "chea p"... only separators BETWEEN letters are removed */
export function stripIntraWordSeparators(s: string): string {
  return s.replace(INTRA_WORD_SEP, '')
}

/** "c h e a p" / "c.h.e.a.p" -> "cheap" (runs of >= 3 single letters) */
export function collapseLetterRuns(s: string): string {
  return s.replace(LETTER_RUN, (run) => run.replace(/[\s.\-_*·•|/\\~^]+/g, ''))
}

const LEET: Record<string, string> = { '0': 'o', '3': 'e', '4': 'a', '5': 's', '7': 't', '8': 'b', '9': 'g', '@': 'a', $: 's', '€': 'e', '!': 'i' }

/**
 * Leet-speak views of a string ("ch3ap", "$ale"). Only tokens that mix letters with leet characters
 * are touched, so plain numbers and "100ml" / "3d" style tokens are left alone. '1' and '|' are
 * ambiguous (i or l) so two views are produced. Returns [] when nothing would change.
 */
export function leetViews(s: string): string[] {
  if (!/[0-9@$€!|]/.test(s)) return []
  const one = (oneAs: 'i' | 'l'): string =>
    s.replace(/[\p{L}\p{N}@$€!|]+/gu, (tok) => {
      const core = tok.replace(/^[!|]+|[!|]+$/g, '')
      if (!/\p{L}/u.test(core)) return tok
      const letters = (core.match(/\p{L}/gu) ?? []).length
      if (/^\d/.test(core) && letters <= 3) return tok
      if (!/[0-9@$€!|]/.test(core)) return tok
      return core.replace(/[0-9@$€!|]/g, (c) => (c === '1' || c === '|' ? oneAs : (LEET[c] ?? c)))
    })
  const a = one('i')
  const b = one('l')
  const out: string[] = []
  if (a !== s) out.push(a)
  if (b !== s && b !== a) out.push(b)
  return out
}

/** collapse runs of >= 3 identical letters to 1 or 2 ("cheeeap" -> "cheap" / "cheeap") */
export function collapseRepeats(s: string, keep: 1 | 2): string {
  return s.replace(/(\p{L})\1{2,}/gu, keep === 1 ? '$1' : '$1$1')
}

export interface MatchViews {
  /** normalised, original case, punctuation kept */
  base: string
  /** lowercased `base` */
  lower: string
  /** distinct tokenised word-views (separators -> single spaces) for boundary-aware matching */
  views: string[]
}

/** Build every obfuscation-tolerant view of a sentence. Cheap for clean text (deduplicated). */
export function makeViews(sentence: string): MatchViews {
  const base = normalizeForMatch(sentence)
  const lower = base.toLowerCase()
  const set = new Set<string>()
  const add = (s: string): void => {
    const t = tokenize(s)
    if (t) set.add(t)
  }
  const stripped = stripIntraWordSeparators(lower)
  const collapsed = collapseLetterRuns(lower)
  for (const b of [lower, stripped, collapsed]) {
    add(b)
    for (const l of leetViews(b)) add(l)
  }
  const v1 = tokenize(lower)
  if (/(\p{L})\1\1/u.test(v1)) {
    add(collapseRepeats(v1, 1))
    add(collapseRepeats(v1, 2))
  }
  return { base, lower, views: [...set] }
}

/* ───────────────────────── sentences ───────────────────────── */

const ABBREVIATIONS = new Set([
  'dr', 'mr', 'mrs', 'ms', 'prof', 'st', 'vs', 'e.g', 'i.e', 'etc', 'no', 'approx', 'rs', 'inc', 'ltd', 'co', 'jr', 'sr', 'mt', 'fig', 'u.s', 'u.k', 'a.m', 'p.m',
])

export interface SentencePart {
  /** sentence text including its terminal punctuation, trimmed */
  text: string
  /** the original whitespace that followed it (kept so rebuilt text preserves layout) */
  gap: string
}

const TERMINATOR = /[.!?…।॥]+["')\]”’]*(?=\s|$)|[ \t]*\n+[ \t]*/gu

/** Split into sentences without splitting after common abbreviations or initials. */
export function splitSentences(text: string): SentencePart[] {
  const parts: SentencePart[] = []
  let start = 0
  TERMINATOR.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = TERMINATOR.exec(text)) !== null) {
    const isNewline = m[0].includes('\n')
    if (!isNewline && m[0] === '.') {
      const before = text.slice(start, m.index)
      const word = /([A-Za-z][A-Za-z.]*)$/.exec(before)?.[1]?.toLowerCase().replace(/\.$/, '')
      if (word && (ABBREVIATIONS.has(word) || word.length === 1)) continue
    }
    const end = isNewline ? m.index : m.index + m[0].length
    const body = text.slice(start, end)
    let gapEnd = m.index + m[0].length
    // swallow the rest of the whitespace run so `gap` is the full separator
    while (gapEnd < text.length && /\s/.test(text[gapEnd] ?? '')) gapEnd++
    const gap = text.slice(end, gapEnd)
    if (body.trim()) parts.push({ text: body.trim(), gap })
    else if (parts.length) parts[parts.length - 1]!.gap += gap
    start = gapEnd
    TERMINATOR.lastIndex = gapEnd
  }
  const tail = text.slice(start)
  if (tail.trim()) parts.push({ text: tail.trim(), gap: '' })
  return parts
}

export function hasAlnum(s: string): boolean {
  return /[\p{L}\p{N}]/u.test(s)
}

export function endsWithTerminator(s: string): boolean {
  return /[.!?…।॥]["')\]”’]*$/u.test(s)
}
