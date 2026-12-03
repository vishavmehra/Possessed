/**
 * Text -> viseme timeline. CLAUDE.md §3.2 / §15.2, docs/06 §5.9, docs/07 §13.
 *
 * HONESTY NOTE (read before claiming "lip-sync"): this is RULE-BASED grapheme -> viseme conversion
 * (English, romanised Hinglish, Devanagari Hindi) with time distributed by syllable weight and
 * punctuation pauses. It is *not* forced alignment. It becomes accurate in time when it is anchored by
 * real data: the exact audio duration (Kokoro), `boundary` word events (Web Speech) or an RMS
 * envelope. Every engine reports which anchors it used (see handle.ts `syncQuality`).
 *
 * Viseme alphabet (contracts.ts VISEME_IDS) as produced for SPEECH:
 *   rest    silence / pause                      closed  lips pressed  p b m
 *   open    wide jaw  (aa, ah, uh)               wide    spread, mid   (eh, ay, ae)
 *   round   rounded lips (oh, oo, w)             narrow  small gap     (t d n l k g r, short ih)
 *   teeth   teeth visible (f v s z sh ch th j)   smile   spread high   (ee, final y)
 *   frown   NEVER emitted for speech - reserved for the emotion layer (sadness / disgust overlay).
 *
 * Everything here is pure, deterministic and DOM-free so it is property-testable.
 */
import { VISEME_IDS, type SpeechSample, type VisemeId, type VisemeKey, type VisemeTimeline } from '../contracts'
import type { Language } from '@shared/schemas'

/* ───────────────────────── constants ───────────────────────── */

/** Mouth transition easing; docs/06 §5.9 ("approximately 40 ms easing"). */
export const MOUTH_EASE_MS = 40
/** Segments shorter than this are merged into a neighbour (a mouth cannot form a shape faster). */
export const MIN_SEGMENT_MS = 30

/** Jaw/lip opening per viseme, 0..1. Used for `SpeechSample.mouthOpen` when no audio envelope exists. */
export const VISEME_OPENNESS: Readonly<Record<VisemeId, number>> = {
  rest: 0,
  closed: 0.02,
  open: 1,
  wide: 0.62,
  round: 0.55,
  narrow: 0.28,
  teeth: 0.3,
  smile: 0.4,
  frown: 0.12,
}

const VISEME_SET: ReadonlySet<string> = new Set(VISEME_IDS)
export const isVisemeId = (v: unknown): v is VisemeId => typeof v === 'string' && VISEME_SET.has(v)

/* ───────────────────────── phoneme-ish units ───────────────────────── */

export interface PlanUnit {
  viseme: VisemeId
  /** nominal duration in ms at 1x speaking rate */
  ms: number
}

/**
 * Compact notation used by the rule tables:
 *   vowels   A open · E wide · I smile (ee) · Y narrow (short ih/uh) · O round
 *   glides   a e i y o  (lower case = short second half of a diphthong)
 *   consonants  m closed (p b m) · f teeth (f v s z sh ch th j) · t narrow (t d n l k g r y) · w round (w)
 */
const CODE: Readonly<Record<string, PlanUnit>> = {
  A: { viseme: 'open', ms: 120 },
  E: { viseme: 'wide', ms: 110 },
  I: { viseme: 'smile', ms: 115 },
  Y: { viseme: 'narrow', ms: 80 },
  O: { viseme: 'round', ms: 120 },
  a: { viseme: 'open', ms: 60 },
  e: { viseme: 'wide', ms: 55 },
  i: { viseme: 'smile', ms: 60 },
  y: { viseme: 'narrow', ms: 45 },
  o: { viseme: 'round', ms: 60 },
  m: { viseme: 'closed', ms: 65 },
  f: { viseme: 'teeth', ms: 70 },
  t: { viseme: 'narrow', ms: 50 },
  w: { viseme: 'round', ms: 55 },
}

const unitsOf = (notation: string): PlanUnit[] => {
  const out: PlanUnit[] = []
  for (const ch of notation) {
    const u = CODE[ch]
    if (u) out.push({ viseme: u.viseme, ms: u.ms })
  }
  return out
}

/** Merge consecutive identical visemes inside a word ("ll", "mm", "tt") - keeps the longer one. */
const collapseRuns = (units: PlanUnit[]): PlanUnit[] => {
  const out: PlanUnit[] = []
  for (const u of units) {
    const last = out[out.length - 1]
    if (last && last.viseme === u.viseme) last.ms = Math.max(last.ms, u.ms)
    else out.push({ ...u })
  }
  return out
}

/* ───────────────────────── Latin rules ───────────────────────── */

interface Rule {
  re: RegExp
  out: string
  when?: (word: string, i: number) => boolean
}
const R = (src: string, out: string, when?: Rule['when']): Rule => ({ re: new RegExp(src, 'y'), out, when })

const atStart = (_w: string, i: number) => i === 0
const afterStart = (_w: string, i: number) => i > 0
/** `e` is silent when an earlier vowel exists (make, time, have) - otherwise it is the vowel (he, she, me). */
const hasEarlierVowel = (w: string, i: number) => /[aeiouy]/.test(w.slice(0, i))

/** English rules, most specific first. First match wins; unmatched characters are skipped. */
const EN_RULES: readonly Rule[] = [
  R('kn', 't', atStart),
  R('wr', 't', atStart),
  R('gn', 't', atStart),
  R('tch', 'f'),
  R('dge', 'f'),
  R('augh(?=t)', 'A'),
  R('ough(?=t)', 'A'),
  R('augh$', 'Af'),
  R('ough$', 'O'),
  R('ough', 'O'),
  R('igh', 'Ai'),
  R('ugh$', 'Yf'),
  R('gh', 't', atStart),
  R('gh', '', afterStart),
  R('ch', 'f'),
  R('sh', 'f'),
  R('th', 'f'),
  R('ph', 'f'),
  R('wh', 'w'),
  R('ck', 't'),
  R('ng', 't'),
  R('qu', 'w'),
  R('ee', 'I'),
  R('ea', 'I'),
  R('ie$', 'Ai'),
  R('ie', 'I'),
  R('ei', 'E'),
  R('ey', 'E'),
  R('oo', 'O'),
  R('ou$', 'O'),
  R('ou', 'Ao'),
  R('ow$', 'O'),
  R('ow(?=[nlds])', 'Ao'),
  R('ow', 'O'),
  R('oi', 'Oi'),
  R('oy', 'Oi'),
  R('au', 'A'),
  R('aw', 'A'),
  R('ai', 'E'),
  R('ay', 'E'),
  R('oa', 'O'),
  R('ew', 'O'),
  R('ue', 'O'),
  R('ui', 'O'),
  R('eu', 'O'),
  // magic-e: a_e, i_e, o_e, u_e, e_e
  R('a(?=[^aeiouy]e$)', 'E'),
  R('i(?=[^aeiouy]e$)', 'Ai'),
  R('o(?=[^aeiouy]e$)', 'O'),
  R('u(?=[^aeiouy]e$)', 'O'),
  R('e(?=[^aeiouy]e$)', 'I'),
  R('le$', 'Y', (w, i) => i > 0 && !/[aeiouy]/.test(w[i - 1] ?? '')),
  R('e$', '', hasEarlierVowel),
  R('e$', 'I'),
  R('a', 'A'),
  R('e', 'E'),
  R('i', 'Y'),
  R('o', 'O'),
  R('u', 'A'),
  R('y(?=[aeiou])', 't'),
  R('y$', 'I', (w, i) => i > 0 && !/[aeiou]/.test(w[i - 1] ?? '')),
  R('y', 'Y'),
  R('c(?=[eiy])', 'f'),
  R('g(?=[eiy])', 'f'),
  R('[ckqgtdnlr]', 't'),
  R('[xszj]', 'f'),
  R('[fv]', 'f'),
  R('[pbm]', 'm'),
  R('w', 'w'),
  R('h', ''),
]

/** Romanised Hindi / Hinglish rules: every vowel is pronounced, aspirates collapse to their base. */
const HINGLISH_RULES: readonly Rule[] = [
  R('chh', 'f'),
  R('ch', 'f'),
  R('sh', 'f'),
  R('jh', 'f'),
  R('kh', 't'),
  R('gh', 't'),
  R('th', 't'),
  R('dh', 't'),
  R('bh', 'm'),
  R('ph', 'f'),
  R('ng', 't'),
  R('ny', 't'),
  R('gy', 't'),
  R('aa', 'A'),
  R('ee', 'I'),
  R('ii', 'I'),
  R('oo', 'O'),
  R('uu', 'O'),
  R('ai', 'E'),
  R('au', 'Ao'),
  R('ou', 'Ao'),
  R('ae', 'E'),
  R('a', 'A'),
  R('e', 'E'),
  R('i$', 'I'),
  R('i', 'Y'),
  R('o', 'O'),
  R('u', 'O'),
  R('y(?=[aeiou])', 't'),
  R('y$', 'I'),
  R('y', 't'),
  R('[ckqgtdnlr]', 't'),
  R('[zsxj]', 'f'),
  R('[fv]', 'f'),
  R('[pbm]', 'm'),
  R('w', 'w'),
  R('h', ''),
]

/** Irregular, very common words whose spelling misleads the rules. */
const EXCEPTIONS: Readonly<Record<string, string>> = {
  the: 'fY', a: 'Y', i: 'Ai', you: 'tO', your: 'tOt', yours: 'tOtf', are: 'At', was: 'wAf', were: 'wYt', of: 'Af', to: 'tO', two: 'tO',
  too: 'tO', do: 'tO', does: 'tAf', done: 'tAt', one: 'wYt', once: 'wYtf', who: 'O', whom: 'Om', whose: 'Of', what: 'wAt', why: 'wAi', where: 'wEt',
  when: 'wEt', which: 'wYf', have: 'Af', has: 'Af', give: 'tYf', gave: 'tEf', love: 'tAf', come: 'tAm', some: 'fAm', said: 'fEt', says: 'fEf',
  again: 'YtEt', friend: 'fEtt', people: 'mIm', could: 'tOt', would: 'wOt', should: 'fOt', she: 'fI', he: 'I', me: 'mI', we: 'wI', be: 'mI', ye: 'tI',
  my: 'mAi', by: 'mAi', no: 'tO', so: 'fO', go: 'tO', ok: 'OtI', okay: 'OtEi', yes: 'tEf', get: 'tEt', girl: 'tAt', gift: 'tYft', beautiful: 'mIfOf',
  though: 'fO', through: 'fOt', thought: 'fAt', enough: 'YtYf', laugh: 'tAf', cough: 'tAf', tough: 'tAf', know: 'tO', knew: 'tO', hour: 'Ao', honest: 'AtYft',
  heart: 'At', ketchup: 'tEfAm', bottle: 'mAtY', ghost: 'tOft', mug: 'mAt', hello: 'EtO', hi: 'Ai', hey: 'E', wow: 'wAo',
}

const SIMPLE_DIGITS: Readonly<Record<string, string>> = {
  '0': 'fItO',
  '1': 'wYt',
  '2': 'tO',
  '3': 'ftI',
  '4': 'fOt',
  '5': 'fAif',
  '6': 'fYtf',
  '7': 'fEfYt',
  '8': 'Et',
  '9': 'tAit',
}

const applyRules = (word: string, rules: readonly Rule[]): PlanUnit[] => {
  const units: PlanUnit[] = []
  let i = 0
  while (i < word.length) {
    let matched = false
    for (const rule of rules) {
      rule.re.lastIndex = i
      const m = rule.re.exec(word)
      if (!m || m.index !== i) continue
      if (rule.when && !rule.when(word, i)) continue
      units.push(...unitsOf(rule.out))
      i += Math.max(1, m[0].length)
      matched = true
      break
    }
    if (!matched) i += 1
  }
  return units
}

export const latinWordToUnits = (word: string, lang: Language): PlanUnit[] => {
  const w = word.toLowerCase().replace(/[^a-z]/g, '')
  if (!w) return []
  const ex = EXCEPTIONS[w]
  if (ex) return collapseRuns(unitsOf(ex))
  return collapseRuns(applyRules(w, lang === 'hinglish' ? HINGLISH_RULES : EN_RULES))
}

/* ───────────────────────── Devanagari ───────────────────────── */

const DEV_VIRAMA = 0x094d
const DEV_NUKTA = 0x093c

/** independent vowels */
const DEV_VOWEL: Readonly<Record<number, string>> = {
  0x0905: 'Y', 0x0906: 'A', 0x0907: 'Y', 0x0908: 'I', 0x0909: 'O', 0x090a: 'O', 0x090b: 'tY', 0x090f: 'E', 0x0910: 'E', 0x0913: 'O', 0x0914: 'Ao',
  0x0911: 'A', 0x090d: 'E', 0x0912: 'O', 0x090e: 'E',
}
/** vowel signs (matras) */
const DEV_MATRA: Readonly<Record<number, string>> = {
  0x093e: 'A', 0x093f: 'Y', 0x0940: 'I', 0x0941: 'O', 0x0942: 'O', 0x0943: 'tY', 0x0947: 'E', 0x0948: 'E', 0x094b: 'O', 0x094c: 'Ao', 0x0949: 'A',
  0x0945: 'E', 0x0946: 'E', 0x094a: 'O', 0x0944: 'tY',
}
/** consonants: group by visible lip shape */
const DEV_CONSONANT: Readonly<Record<number, string>> = (() => {
  const m: Record<number, string> = {}
  const put = (cps: number[], code: string) => cps.forEach((c) => (m[c] = code))
  put([0x0915, 0x0916, 0x0917, 0x0918, 0x0919], 't') // क-ङ
  put([0x091a, 0x091b, 0x091c, 0x091d, 0x091e], 'f') // च-ञ
  put([0x091f, 0x0920, 0x0921, 0x0922, 0x0923], 't') // ट-ण
  put([0x0924, 0x0925, 0x0926, 0x0927, 0x0928], 't') // त-न
  put([0x092a, 0x092b, 0x092c, 0x092d, 0x092e], 'm') // प-म
  put([0x092f, 0x0930, 0x0932, 0x0933, 0x0931], 't') // य र ल ळ ऱ
  put([0x0935], 'f') // व
  put([0x0936, 0x0937, 0x0938], 'f') // श ष स
  // ह (0x0939) is silent for the lips: handled as empty
  m[0x0939] = ''
  // precomposed nukta consonants
  put([0x0958, 0x0959, 0x095a, 0x095c, 0x095d, 0x095f], 't')
  put([0x095b, 0x095e], 'f') // ज़ फ़
  return m
})()
const DEV_DIGIT_BASE = 0x0966

const isDevanagari = (cp: number) => cp >= 0x0900 && cp <= 0x097f

export const devanagariToUnits = (run: string): PlanUnit[] => {
  const cps = Array.from(run, (c) => c.codePointAt(0) ?? 0)
  let out = ''
  const n = cps.length
  for (let i = 0; i < n; i++) {
    const cp = cps[i] as number
    const cons = DEV_CONSONANT[cp]
    if (cons !== undefined) {
      let code = cons
      const next = cps[i + 1]
      // nukta: फ़ -> f
      if (next === DEV_NUKTA) {
        if (cp === 0x092b) code = 'f'
        i += 1
      }
      out += code
      const after = cps[i + 1]
      const hasMatra = after !== undefined && (DEV_MATRA[after] !== undefined || after === DEV_VIRAMA)
      // inherent schwa unless followed by matra/virama or word-final (Hindi schwa deletion)
      if (!hasMatra && after !== undefined && isDevanagari(after) && DEV_MATRA[after] === undefined) out += 'Y'
      continue
    }
    if (DEV_VOWEL[cp] !== undefined) {
      out += DEV_VOWEL[cp]
      continue
    }
    if (DEV_MATRA[cp] !== undefined) {
      out += DEV_MATRA[cp]
      continue
    }
    if (cp === 0x0902 || cp === 0x0901) {
      out += 't' // anusvara / chandrabindu: nasal
      continue
    }
    if (cp >= DEV_DIGIT_BASE && cp <= DEV_DIGIT_BASE + 9) {
      out += 'A'
      continue
    }
    // virama, nukta, visarga, danda: no lip movement of their own
  }
  return collapseRuns(unitsOf(out))
}

/* ───────────────────────── Tokenisation + plan ───────────────────────── */

const WORD_RE = /[\p{L}\p{M}\p{N}‌‍'’]+/gu
const HAS_CONTENT = /[\p{L}\p{N}]/u

export interface PlanWord {
  index: number
  text: string
  /** char offsets into the source text, [start, end) */
  start: number
  end: number
  units: PlanUnit[]
  /** nominal pause (ms) after this word caused by following punctuation */
  pauseMs: number
}

export interface SpeechPlan {
  text: string
  lang: Language
  leadPauseMs: number
  words: PlanWord[]
  /** nominal duration at 1x rate, incl. pauses */
  nominalMs: number
}

/** Nominal pause lengths (ms) for punctuation. The trailing pause of the whole text is capped (TTS trims it). */
export const PAUSE_MS = { comma: 230, colon: 260, dash: 200, sentence: 420, ellipsis: 560, newline: 300, endCap: 120, leadCap: 300 } as const

export const gapPauseMs = (gap: string): number => {
  let ms = 0
  let dots = 0
  for (const ch of gap) {
    if (ch === '.') dots += 1
    if (ch === '!' || ch === '?' || ch === '.' || ch === '।' || ch === '॥') ms = Math.max(ms, PAUSE_MS.sentence)
    else if (ch === '…') ms = Math.max(ms, PAUSE_MS.ellipsis)
    else if (ch === ',' || ch === ';' || ch === '،' || ch === '、') ms = Math.max(ms, PAUSE_MS.comma)
    else if (ch === ':') ms = Math.max(ms, PAUSE_MS.colon)
    else if (ch === '—' || ch === '–') ms = Math.max(ms, PAUSE_MS.dash)
    else if (ch === '\n') ms = Math.max(ms, PAUSE_MS.newline)
  }
  if (dots >= 3) ms = Math.max(ms, PAUSE_MS.ellipsis)
  return ms
}

type Script = 'latin' | 'dev' | 'digit' | 'devdigit'

const scriptOf = (ch: string): Script | null => {
  const cp = ch.codePointAt(0) ?? 0
  if (isDevanagari(cp)) return cp >= DEV_DIGIT_BASE && cp <= DEV_DIGIT_BASE + 9 ? 'devdigit' : 'dev'
  if (ch >= '0' && ch <= '9') return 'digit'
  if (/\p{L}/u.test(ch)) return 'latin'
  return null
}

const runToUnits = (run: string, kind: Script, lang: Language): PlanUnit[] => {
  if (kind === 'dev') return devanagariToUnits(run)
  if (kind === 'latin') return latinWordToUnits(run, lang)
  const out: PlanUnit[] = []
  for (const d of run) out.push(...unitsOf(kind === 'devdigit' ? 'A' : (SIMPLE_DIGITS[d] ?? '')))
  return out
}

/** Splits a token into script runs (Latin / Devanagari / digits) and converts each. */
export const wordToUnits = (word: string, lang: Language): PlanUnit[] => {
  const out: PlanUnit[] = []
  let run = ''
  let kind: Script | null = null
  for (const ch of word) {
    const k = scriptOf(ch)
    if (k === null) continue
    if (kind !== null && k !== kind) {
      out.push(...runToUnits(run, kind, lang))
      run = ''
    }
    kind = k
    run += ch
  }
  if (kind !== null && run) out.push(...runToUnits(run, kind, lang))
  return collapseRuns(out)
}

export const planText = (text: string, lang: Language = 'en'): SpeechPlan => {
  const words: PlanWord[] = []
  let cursor = 0
  let leadPauseMs = 0
  let first = true
  for (const m of text.matchAll(WORD_RE)) {
    const raw = m[0]
    if (!HAS_CONTENT.test(raw)) continue
    const start = m.index ?? 0
    const gap = text.slice(cursor, start)
    if (first) {
      leadPauseMs = Math.min(gapPauseMs(gap), PAUSE_MS.leadCap)
      first = false
    } else {
      const prev = words[words.length - 1]
      if (prev) prev.pauseMs = gapPauseMs(gap)
    }
    const units = wordToUnits(raw, lang)
    words.push({
      index: words.length,
      text: raw,
      start,
      end: start + raw.length,
      // a word of silent letters only ("h", "hh") is still breathed: a short narrow mouth, never zero speaking time
      units: units.length > 0 ? units : unitsOf('Y'),
      pauseMs: 0,
    })
    cursor = start + raw.length
  }
  const last = words[words.length - 1]
  if (last) last.pauseMs = Math.min(gapPauseMs(text.slice(cursor)), PAUSE_MS.endCap)
  let nominalMs = leadPauseMs
  for (const w of words) nominalMs += w.pauseMs + w.units.reduce((s, u) => s + u.ms, 0)
  return { text, lang, leadPauseMs, words, nominalMs }
}

/** Index of the word a char offset falls in (or the next word after it); -1 when past the last word. */
export const wordIndexAtChar = (plan: SpeechPlan, charIndex: number): number => {
  const words = plan.words
  let lo = 0
  let hi = words.length - 1
  let ans = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    const w = words[mid] as PlanWord
    if (w.end > charIndex) {
      ans = mid
      hi = mid - 1
    } else lo = mid + 1
  }
  return ans
}

/** Realistic speaking time for `text` at `rate` (1 = neutral). Used by SilentEngine and Web Speech's estimate. */
export const estimateDurationMs = (text: string, lang: Language = 'en', rate = 1): number => {
  const plan = planText(text, lang)
  return Math.max(0, Math.round(plan.nominalMs / Math.max(0.1, rate)))
}

/* ───────────────────────── Layout ───────────────────────── */

interface FlatUnit {
  viseme: VisemeId
  ms: number
  wordIndex: number
}

/** region 0 = lead pause, region i+1 = word i (+ its trailing pause) */
const regionUnits = (plan: SpeechPlan, r: number): FlatUnit[] => {
  if (r === 0) return plan.leadPauseMs > 0 ? [{ viseme: 'rest', ms: plan.leadPauseMs, wordIndex: -1 }] : []
  const w = plan.words[r - 1]
  if (!w) return []
  const out: FlatUnit[] = w.units.map((u) => ({ viseme: u.viseme, ms: u.ms, wordIndex: w.index }))
  if (w.pauseMs > 0) out.push({ viseme: 'rest', ms: w.pauseMs, wordIndex: -1 })
  return out
}
const regionNominal = (plan: SpeechPlan, r: number): number => regionUnits(plan, r).reduce((s, u) => s + u.ms, 0)

const distribute = (units: FlatUnit[], startMs: number, endMs: number): VisemeKey[] => {
  if (endMs <= startMs) return []
  if (units.length === 0) return [{ viseme: 'rest', startMs, endMs, wordIndex: -1 }]
  const total = units.reduce((s, u) => s + u.ms, 0)
  const span = endMs - startMs
  const keys: VisemeKey[] = []
  let cum = 0
  let prev = startMs
  units.forEach((u, i) => {
    cum += u.ms
    const end = i === units.length - 1 ? endMs : startMs + (cum / total) * span
    keys.push({ viseme: u.viseme, startMs: prev, endMs: end, wordIndex: u.wordIndex })
    prev = end
  })
  return keys
}

/** Merge equal neighbours, then absorb segments shorter than `minMs`. Keeps gap-free + exact end. */
export const finalizeTimeline = (input: VisemeKey[], minMs = MIN_SEGMENT_MS): VisemeTimeline => {
  let keys = input.filter((k) => k.endMs > k.startMs).map((k) => ({ ...k }))
  const mergeEquals = () => {
    const out: VisemeKey[] = []
    for (const k of keys) {
      const last = out[out.length - 1]
      if (last && last.viseme === k.viseme && last.wordIndex === k.wordIndex) last.endMs = k.endMs
      else out.push(k)
    }
    keys = out
  }
  mergeEquals()
  // eslint-disable-next-line no-constant-condition
  while (keys.length > 1) {
    // pick the shortest short segment; bilabial closures are protected until nothing else is short
    let pick = -1
    let bestScore = Infinity
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i] as VisemeKey
      const d = k.endMs - k.startMs
      if (d >= minMs) continue
      const score = d + (k.viseme === 'closed' ? 1000 : 0)
      if (score < bestScore) {
        bestScore = score
        pick = i
      }
    }
    if (pick < 0) break
    const k = keys[pick] as VisemeKey
    const prev = keys[pick - 1]
    const next = keys[pick + 1]
    let into: 'prev' | 'next'
    if (!prev) into = 'next'
    else if (!next) into = 'prev'
    else {
      const pd = prev.endMs - prev.startMs
      const nd = next.endMs - next.startMs
      const kIsPause = k.wordIndex < 0
      if (!kIsPause && prev.wordIndex < 0 && next.wordIndex >= 0) into = 'next'
      else if (!kIsPause && next.wordIndex < 0 && prev.wordIndex >= 0) into = 'prev'
      else into = pd >= nd ? 'prev' : 'next'
    }
    if (into === 'prev' && prev) prev.endMs = k.endMs
    else if (next) next.startMs = k.startMs
    keys.splice(pick, 1)
    mergeEquals()
  }
  return keys
}

export interface LayoutOptions {
  /** observed start (ms) of word i -> strictly increasing in i; out-of-order anchors are ignored */
  anchors?: ReadonlyMap<number, number>
  /** known total duration; null/undefined => estimated from `scale` */
  totalMs?: number | null
  /** ms per nominal ms (1 = nominal speed, 2 = twice as slow). Used past the last anchor when totalMs is unknown. */
  scale?: number
  minSegMs?: number
}

export const layoutTimeline = (plan: SpeechPlan, opts: LayoutOptions = {}): VisemeTimeline => {
  const n = plan.words.length
  const scale = opts.scale && opts.scale > 0 ? opts.scale : 1
  const known = opts.totalMs != null && opts.totalMs > 0 ? opts.totalMs : null
  if (known === null && opts.totalMs != null && opts.totalMs <= 0) return []

  const pts: { r: number; t: number }[] = [{ r: 0, t: 0 }]
  if (opts.anchors) {
    const ids = [...opts.anchors.keys()].filter((i) => i >= 0 && i < n).sort((a, b) => a - b)
    for (const i of ids) {
      const t = opts.anchors.get(i) as number
      const last = pts[pts.length - 1] as { r: number; t: number }
      if (!Number.isFinite(t) || t < last.t || i + 1 <= last.r) continue
      if (known !== null && t >= known) continue
      pts.push({ r: i + 1, t })
    }
  }
  const lastPt = pts[pts.length - 1] as { r: number; t: number }
  let endT: number
  if (known !== null) endT = Math.max(known, lastPt.t)
  else {
    let nominal = 0
    for (let r = lastPt.r; r <= n; r++) nominal += regionNominal(plan, r)
    endT = lastPt.t + nominal * scale
  }
  pts.push({ r: n + 1, t: endT })

  const keys: VisemeKey[] = []
  for (let p = 0; p < pts.length - 1; p++) {
    const a = pts[p] as { r: number; t: number }
    const b = pts[p + 1] as { r: number; t: number }
    const units: FlatUnit[] = []
    for (let r = a.r; r < b.r; r++) units.push(...regionUnits(plan, r))
    keys.push(...distribute(units, a.t, b.t))
  }
  return finalizeTimeline(keys, opts.minSegMs)
}

/** Distribute the text over exactly [0, durationMs]. Ordered, gap-free, last endMs === durationMs. */
export const buildTimeline = (text: string, durationMs: number, lang: Language = 'en'): VisemeTimeline => {
  if (!(durationMs > 0)) return []
  return layoutTimeline(planText(text, lang), { totalMs: durationMs })
}

/**
 * Timeline for audio whose real speech occupies [onsetMs, offsetMs] inside a clip of totalMs
 * (leading/trailing silence measured from the waveform). Rest before/after.
 */
export const buildTimelineWindowed = (
  plan: SpeechPlan,
  totalMs: number,
  onsetMs: number,
  offsetMs: number,
): VisemeTimeline => {
  if (!(totalMs > 0)) return []
  const on = Math.min(Math.max(0, onsetMs), totalMs)
  const off = Math.min(Math.max(on, offsetMs), totalMs)
  if (off - on < MIN_SEGMENT_MS) return layoutTimeline(plan, { totalMs })
  const speech = layoutTimeline(plan, { totalMs: off - on }).map((k) => ({ ...k, startMs: k.startMs + on, endMs: k.endMs + on }))
  const keys: VisemeKey[] = []
  if (on > 0) keys.push({ viseme: 'rest', startMs: 0, endMs: on, wordIndex: -1 })
  keys.push(...speech)
  if (off < totalMs) keys.push({ viseme: 'rest', startMs: off, endMs: totalMs, wordIndex: -1 })
  return finalizeTimeline(keys)
}

/** Fit the scale (ms per nominal ms) from observed word starts: Δobserved / Δnominal. */
export const fitScale = (plan: SpeechPlan, anchors: ReadonlyMap<number, number>, fallback: number): number => {
  const ids = [...anchors.keys()].filter((i) => i >= 0 && i < plan.words.length).sort((a, b) => a - b)
  if (ids.length < 2) return fallback
  const first = ids[0] as number
  const last = ids[ids.length - 1] as number
  let nominal = 0
  for (let r = first + 1; r <= last; r++) nominal += regionNominal(plan, r)
  const observed = (anchors.get(last) as number) - (anchors.get(first) as number)
  if (nominal <= 0 || observed <= 0) return fallback
  return observed / nominal
}

/* ───────────────────────── Sampling ───────────────────────── */

const smoothstep = (x: number) => {
  const c = Math.min(1, Math.max(0, x))
  return c * c * (3 - 2 * c)
}

const REST_SAMPLE: SpeechSample = { viseme: 'rest', mouthOpen: 0, wordIndex: -1 }

/** Index of the segment containing tMs (start <= t < end) or -1. */
export const segmentAt = (timeline: VisemeTimeline, tMs: number): number => {
  if (timeline.length === 0 || tMs < 0) return -1
  const lastKey = timeline[timeline.length - 1] as VisemeKey
  if (tMs >= lastKey.endMs) return -1
  let lo = 0
  let hi = timeline.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if ((timeline[mid] as VisemeKey).startMs <= tMs) lo = mid
    else hi = mid - 1
  }
  return lo
}

/**
 * Pure function of (timeline, t). Opening is eased from the previous shape over MOUTH_EASE_MS so the
 * mouth never snaps. Outside the timeline: rest, mouthOpen 0 (the creature stops speaking with the audio).
 */
export const sampleTimeline = (timeline: VisemeTimeline, tMs: number, easeMs = MOUTH_EASE_MS): SpeechSample => {
  const i = segmentAt(timeline, tMs)
  if (i < 0) return REST_SAMPLE
  const cur = timeline[i] as VisemeKey
  const prev = timeline[i - 1]
  const target = VISEME_OPENNESS[cur.viseme]
  const from = prev ? VISEME_OPENNESS[prev.viseme] : 0
  const open = from + (target - from) * smoothstep((tMs - cur.startMs) / Math.max(1, easeMs))
  return { viseme: cur.viseme, mouthOpen: Math.min(1, Math.max(0, open)), wordIndex: cur.wordIndex }
}

/** Invariants in one place - used by tests and by dev-time assertions. Returns a list of violations. */
export const validateTimeline = (timeline: VisemeTimeline, durationMs?: number, tolMs = 0.001): string[] => {
  const errs: string[] = []
  if (timeline.length === 0) return durationMs && durationMs > 0 ? ['empty timeline for positive duration'] : errs
  const first = timeline[0] as VisemeKey
  if (Math.abs(first.startMs) > tolMs) errs.push(`does not start at 0 (${first.startMs})`)
  let lastWord = -1
  timeline.forEach((k, i) => {
    if (!isVisemeId(k.viseme)) errs.push(`bad viseme id ${String(k.viseme)}`)
    if (!(k.endMs > k.startMs)) errs.push(`non-positive segment #${i}`)
    const p = timeline[i - 1]
    if (p && Math.abs(p.endMs - k.startMs) > tolMs) errs.push(`gap/overlap before #${i}`)
    if (k.wordIndex >= 0) {
      if (k.wordIndex < lastWord) errs.push(`wordIndex went backwards at #${i}`)
      lastWord = k.wordIndex
    }
  })
  const end = (timeline[timeline.length - 1] as VisemeKey).endMs
  if (durationMs !== undefined && Math.abs(end - durationMs) > tolMs) errs.push(`ends at ${end}, expected ${durationMs}`)
  return errs
}
