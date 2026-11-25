/**
 * Whispers — PII scrubbing. Runs BEFORE a shopper question is stored (and again, cheaply, before display/export).
 *
 * Contract (docs/16 §6, §18): shopper questions are anonymous. Anything that can identify a person is replaced
 * by a typed placeholder: [email] [phone] [link] [handle] [number] [name] [address] [ip] [id].
 *
 * Deterministic, regex-only, idempotent (scrub(scrub(x).text).text === scrub(x).text — enforced by a fixed-point loop).
 * This is a best-effort heuristic filter, NOT a guarantee: free text can always contain identifying details a
 * pattern cannot recognise. The Whispers UI/docs must not claim more than that.
 */
import { foldDigits, foldDevanagari } from './normalize'

export type PiiKind = 'email' | 'phone' | 'url' | 'handle' | 'number' | 'name' | 'address' | 'ip' | 'id'

export interface ScrubResult {
  text: string
  /** redaction count per kind (only kinds that fired) */
  redactions: Partial<Record<PiiKind, number>>
  /** total number of redactions */
  count: number
  redacted: boolean
}

/** Inputs longer than this are truncated before scanning (bounded work; Whisper questions are <= 500 chars anyway). */
export const MAX_SCRUB_INPUT = 10_000

const PLACEHOLDER: Record<PiiKind, string> = {
  email: '[email]',
  phone: '[phone]',
  url: '[link]',
  handle: '[handle]',
  number: '[number]',
  name: '[name]',
  address: '[address]',
  ip: '[ip]',
  id: '[id]',
}

/** Callback returns the replacement text for the matched slice, or null to leave it untouched. */
interface Rule {
  kind: PiiKind
  re: RegExp
  fn?: (orig: string, m: RegExpExecArray) => string | null
}

/* ───────────────────────── name helpers ───────────────────────── */

const NAME_STOP: ReadonlySet<string> = new Set(
  `and but i im is am are can could do does did will would should what where when how why who which please pls plz from here
  speaking calling or so the a an my mera meri mere hai hain hoon hu hun aur kya kyun kaise main mujhe se ko ka ki ke mein me par pe
  bhai yaar ji thanks thank hello hi hey on in at for to of with about back later tomorrow now if maybe just also
  है हैं हूँ हूं और मैं क्या में से को का की के मुझे पर यह ये`
    .split(/\s+/)
    .filter(Boolean)
    .flatMap((w) => [w, foldDevanagari(w)]),
)

const trimTrailingPunct = (w: string) => w.replace(/[^\p{L}\p{M}]+$/u, '')
const isCap = (w: string) => /^\p{Lu}/u.test(w)

/**
 * Redact up to `maxWords` name-like words at the start of `tail` (which starts with whitespace).
 * Stops at stopwords; extra words beyond the second must be Capitalised. Returns lead + tail with [name] spliced in.
 */
function redactNameTail(
  orig: string,
  lead: string,
  tail: string,
  opts: { requireCap: boolean; maxWords: number },
): string | null {
  const suffix = orig.slice(lead.length + tail.length)
  const wordRe = /(\s+)(\S+)/g
  let taken = 0
  let firstStart = -1
  let endOffset = 0
  let m: RegExpExecArray | null
  while ((m = wordRe.exec(tail))) {
    const word = m[2]
    const bare = trimTrailingPunct(word)
    if (!bare) break
    const lc = bare.toLowerCase()
    if (NAME_STOP.has(lc) || NAME_STOP.has(foldDevanagari(lc))) break
    if (opts.requireCap && !isCap(bare)) break
    if (taken >= 2 && !isCap(bare)) break
    if (taken >= opts.maxWords) break
    if (firstStart < 0) firstStart = m.index + m[1].length
    taken++
    endOffset = m.index + m[1].length + bare.length
  }
  if (!taken) return null
  return lead + tail.slice(0, firstStart) + PLACEHOLDER.name + tail.slice(endOffset) + suffix
}

const NAME_WORD = String.raw`[\p{L}\p{M}][\p{L}\p{M}'’.\-]*`
const NAME_TAIL = String.raw`((?:\s+${NAME_WORD}){1,3})`

function nameRule(lead: string, opts: { requireCap: boolean; maxWords: number }, after = ''): Rule {
  return {
    kind: 'name',
    re: new RegExp(String.raw`(?<![\p{L}\p{N}])(${lead})${NAME_TAIL}${after}`, 'giu'),
    fn: (orig, m) => redactNameTail(orig, m[1], m[2], opts),
  }
}

/* ───────────────────────── rules (order matters) ───────────────────────── */

const LABEL = String.raw`[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?`
const LOCAL = String.raw`[\p{L}\p{N}_.!#$%&'*+/=?^\x60{|}~-]{1,64}`
const MAIL_DOMAIN = String.raw`(?:[\p{L}\p{N}](?:[\p{L}\p{N}-]{0,61}[\p{L}\p{N}])?\.)+[\p{L}]{2,24}`

const RULES: Rule[] = [
  // 1. URLs (any scheme:// or www.) — whole URL goes, tokens/params included
  { kind: 'url', re: /(?<![\p{L}\p{N}])(?:https?:\/\/|www\.)[^\s<>"]*[^\s<>".,;:!?)\]}'’]/giu },
  // 2. e-mail (plain, then "name (at) host (dot) com")
  { kind: 'email', re: new RegExp(String.raw`(?<![\p{L}\p{N}_.%+-])${LOCAL}@${MAIL_DOMAIN}`, 'giu') },
  {
    kind: 'email',
    re: /(?<![\p{L}\p{N}])[\w.+-]{1,64}\s*[[(]\s*at\s*[\])]\s*[\w-]{1,63}(?:\s*[[(]\s*dot\s*[\])]\s*[\w-]{1,63})+/giu,
  },
  // 3. UPI ids (name@bank)
  {
    kind: 'id',
    re: /(?<![\w@])[\w.-]{2,64}@(?:ok[a-z]{2,8}|ybl|ibl|axl|paytm|apl|upi|axisbank|sbi|icici|hdfcbank|fbl|rbl|yesbank|idfcbank)\b/gi,
  },
  // 4. bare domains with a common TLD (optionally with a path)
  {
    kind: 'url',
    re: new RegExp(
      String.raw`(?<![\p{L}\p{N}@._-])(?:${LABEL}\.)+(?:com|in|org|net|io|co|me|app|shop|store|info|biz|ly|link|xyz|online|site|dev|ai|tv)(?![\p{L}\p{N}-])(?:\/[^\s<>"]*[^\s<>".,;:!?)\]}'’])?`,
      'giu',
    ),
  },
  // 5. @handles
  { kind: 'handle', re: /(?<![\p{L}\p{N}_@.])@[A-Za-z0-9_](?:[A-Za-z0-9_.]{0,28}[A-Za-z0-9_])/gu },
  // 6. IPv4
  { kind: 'ip', re: /(?<![\d.])(?:25[0-5]|2[0-4]\d|1?\d?\d)(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){3}(?!\.?\d)/g },
  // 7. government / bank identifiers
  { kind: 'id', re: /(?<![A-Za-z0-9])[A-Z]{5}\d{4}[A-Z](?![A-Za-z0-9])/g }, // PAN
  { kind: 'id', re: /(?<![A-Za-z0-9])\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z](?![A-Za-z0-9])/g }, // GSTIN
  { kind: 'id', re: /(?<![A-Za-z0-9])[A-Z]{4}0[A-Z0-9]{6}(?![A-Za-z0-9])/g }, // IFSC
  // 8. phone numbers: international, Indian mobile, North-American style, Indian landline
  { kind: 'phone', re: /(?<![\w+])\+\d{1,3}[\s.\-()]*\d(?:[\s.\-()]*\d){6,13}(?!\d)/g },
  { kind: 'phone', re: /(?<![\w+])(?:(?:\+|00)?91[\s.\-]*|0)?[6-9]\d{4}[\s.\-]?\d{5}(?!\d)/g },
  { kind: 'phone', re: /(?<![\w+])(?:\(\d{3}\)\s*|\d{3}[\s.\-])\d{3}[\s.\-]\d{4}(?!\d)/g },
  { kind: 'phone', re: /(?<![\w+])0\d{2,4}[\s\-]\d{3,4}[\s\-]?\d{3,4}(?!\d)/g },
  // 9. grouped digit strings (cards, Aadhaar, toll-free numbers): >= 10 digits split by single separators
  {
    kind: 'number',
    re: /(?<![\w+])\d{1,5}(?:[\s.\-]\d{1,5}){2,5}(?!\d)/g,
    fn: (orig) => {
      const digits = orig.replace(/\D/g, '').length
      if (digits < 10) return null
      return digits <= 12 ? PLACEHOLDER.phone : PLACEHOLDER.number
    },
  },
  // 10. any remaining long digit run (order ids, account numbers, bare card numbers)
  { kind: 'number', re: /(?<!\d)\d{9,}(?!\d)/g },
  // 11. postal / pin codes and "my address is ..." phrases
  {
    kind: 'address',
    re: /(?<![\p{L}\p{N}])((?:pin\s*code|pincode|zip(?:\s*code)?|postal\s*code|pin)\s*(?:is|:|-|=)?\s*)\d{5,6}(?!\d)/giu,
    fn: (_o, m) => m[1] + PLACEHOLDER.address,
  },
  {
    kind: 'address',
    re: /(?<![\p{L}\p{N}])((?:my|our|delivery|shipping|home|office)\s+address\s*(?:is|:|-|=)?\s*)[^.?!\n]{3,}/giu,
    fn: (_o, m) => m[1] + PLACEHOLDER.address,
  },
  {
    kind: 'address',
    re: /(?<![\p{L}\p{N}])((?:mera|meri|hamara|ghar\s+ka)\s+(?:address|pata)\s*(?:hai|:|-|=)?\s*)[^.?!\n]{3,}/giu,
    fn: (_o, m) => m[1] + PLACEHOLDER.address,
  },
  // 12. self-introductions ("my name is X", "mera naam X hai", "मेरा नाम X है", "Hello, I am Priya", "call me Ravi")
  nameRule(String.raw`my\s+name\s*(?:is|'s|’s|:|=)`, { requireCap: false, maxWords: 3 }),
  nameRule(String.raw`mera\s+naa?m(?:\s+hai)?`, { requireCap: false, maxWords: 3 }),
  nameRule(String.raw`मेरा\s+नाम(?:\s+है)?`, { requireCap: false, maxWords: 3 }),
  nameRule(String.raw`(?:people\s+)?call\s+me|i\s*(?:am|'m|’m)\s+called`, { requireCap: true, maxWords: 3 }),
  nameRule(String.raw`(?:hi|hello|hey|namaste|namaskar)\b[\s,!.:-]*(?:i\s+am|i\s*'?m|this\s+is)`, { requireCap: true, maxWords: 3 }),
  nameRule(String.raw`this\s+is`, { requireCap: true, maxWords: 2 }, String.raw`(?=\s+(?:here|speaking|calling)\b)`),
]

/* ───────────────────────── engine ───────────────────────── */

function applyRule(cur: string, rule: Rule, counts: Partial<Record<PiiKind, number>>): string {
  // Detect on a digit-folded copy (same length), splice replacements into the original text.
  const folded = foldDigits(cur)
  rule.re.lastIndex = 0
  let out = ''
  let last = 0
  let m: RegExpExecArray | null
  while ((m = rule.re.exec(folded))) {
    if (m[0].length === 0) {
      rule.re.lastIndex++
      continue
    }
    const orig = cur.slice(m.index, m.index + m[0].length)
    const replacement = rule.fn ? rule.fn(orig, m) : PLACEHOLDER[rule.kind]
    if (replacement === null) continue
    out += cur.slice(last, m.index) + replacement
    last = m.index + m[0].length
    counts[rule.kind] = (counts[rule.kind] ?? 0) + 1
  }
  return last === 0 && out === '' ? cur : out + cur.slice(last)
}

function pass(text: string, counts: Partial<Record<PiiKind, number>>): string {
  let cur = text
  for (const rule of RULES) cur = applyRule(cur, rule, counts)
  return cur
}

/** Replace PII-looking substrings by typed placeholders. Never throws; empty input -> empty result. */
export function scrubPII(input: string): ScrubResult {
  const counts: Partial<Record<PiiKind, number>> = {}
  let cur = input.length > MAX_SCRUB_INPUT ? input.slice(0, MAX_SCRUB_INPUT) : input
  // fixed point: replacing one thing can expose/merge another; 3 passes is plenty and keeps the function idempotent
  for (let i = 0; i < 3; i++) {
    const next = pass(cur, counts)
    if (next === cur) break
    cur = next
  }
  const count = Object.values(counts).reduce((a, b) => a + (b ?? 0), 0)
  return { text: cur, redactions: counts, count, redacted: count > 0 }
}

/**
 * Prepare a raw shopper question for storage/display: collapse whitespace, scrub PII, clamp to `maxLength`
 * (Whisper.question is capped at 500 by the shared schema). Never leaves a half-cut placeholder.
 */
export function scrubForStorage(input: string, maxLength = 500): ScrubResult {
  const collapsed = input.replace(/\s+/g, ' ').trim()
  const res = scrubPII(collapsed)
  if (res.text.length <= maxLength) return res
  const cut = res.text.slice(0, maxLength).replace(/\[[a-z]*$/, '').trimEnd()
  return { ...res, text: cut }
}
