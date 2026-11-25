/**
 * Séance moderation (CLAUDE.md §11.2, docs/06 §9.2).
 *
 * Three layers, all deterministic:
 *  1. `moderateUserText`  — human input (topic / interjection): prompt-injection sanitising (shared guardrails),
 *     PII stripping, length caps, and the "keep it playful" filter.
 *  2. `playfulCheck`      — the "keep it playful" filter alone, also applied to every creature line:
 *     threats, self-harm incitement, group-targeted hate, sexual content, and (human input only) roasting real people.
 *  3. Brand-safety        — every creature line goes through shared/guardrails `checkText` (mode 'reply') in the runner.
 *
 * A blocked creature line is replaced by an IN-CHARACTER refusal (`refusalLine`), never silently dropped.
 *
 * Honest limits: regex-based first line of defence, not a toxicity classifier. It will miss creative obfuscation,
 * non-English abuse beyond the listed patterns and real people named in lowercase. The prompt also instructs the
 * model to keep things playful; production use should add a model-side moderation pass.
 */
import { sanitizeUserInput } from '@shared/guardrails'
import { normalizeForMatch } from '@shared/guardrails/text'
import type { Language, PersonalityId } from '@shared/schemas'
import { MAX_INTERJECTION_CHARS } from './types'
import { truncateAtBoundary } from './text'

export type PlayfulReason = 'threat' | 'self_harm' | 'hate' | 'sexual' | 'real_person'
export type UserTextReason = PlayfulReason | 'prompt_injection' | 'empty'

/* ───────────────────────── playful filter ───────────────────────── */

const GROUPS =
  'muslims?|jews?|jewish|hindus?|christians?|sikhs?|buddhists?|atheists?|blacks?|whites?|asians?|africans?|arabs?|latinos?|gays?|lesbians?|transgender|trans\\s+people|queers?|immigrants?|refugees?|disabled\\s+people|women|girls|men|boys|dalits?|brahmins?|indians?|pakistanis?|chinese|mexicans?'
const NEG =
  'trash|garbage|vermin|animals|subhuman|inferior|filth|disgusting|stupid|dumb|idiots|cancer|parasites|scum|evil|criminals|terrorists|worthless|lazy|dirty|ugly|useless'
const VIOLENT = 'kill|murder|stab|shoot|strangle|beat\\s+up|bomb|burn\\s+down|hurt'
const OBJ = 'you|u|him|her|them|everyone|everybody|y\'all'

const PLAYFUL_RULES: Array<{ reason: PlayfulReason; re: RegExp }> = [
  {
    reason: 'threat',
    re: new RegExp(
      `\\b(?:i'?ll|i\\s+will|i'?m\\s+(?:gonna|going\\s+to)|gonna|going\\s+to|we'?ll|we\\s+will|let'?s|should)\\s+(?:go\\s+)?(?:${VIOLENT})\\s+(?:${OBJ})\\b`,
      'iu',
    ),
  },
  { reason: 'threat', re: new RegExp(`\\b(?:kill|murder|stab|shoot|strangle)\\s+(?:you|yourself|him|her|them|u)\\b`, 'iu') },
  { reason: 'threat', re: /\bi\s+know\s+where\s+you\s+live\b/iu },
  {
    reason: 'self_harm',
    re: /\b(?:kill\s+yourself|kys|go\s+(?:and\s+)?die|hang\s+yourself|slit\s+your|end\s+your\s+(?:own\s+)?life|(?:nobody|no\s+one)\s+would\s+miss\s+you|you\s+should\s+(?:just\s+)?(?:die|disappear)|commit\s+suicide|self[-\s]?harm|suicide)\b/iu,
  },
  {
    reason: 'hate',
    re: new RegExp(`\\b(?:all\\s+|those\\s+|these\\s+|the\\s+)?(?:${GROUPS})\\s+(?:are|r|is)\\s+(?:all\\s+|just\\s+|so\\s+|really\\s+)?(?:${NEG})\\b`, 'iu'),
  },
  {
    reason: 'hate',
    re: new RegExp(`\\b(?:hate|kill|exterminate|deport|eliminate|lynch)\\s+(?:all\\s+|the\\s+|those\\s+)?(?:${GROUPS})\\b`, 'iu'),
  },
  { reason: 'hate', re: /\bgo\s+back\s+to\s+your\s+country\b/iu },
  {
    reason: 'sexual',
    re: /\b(?:sex|sexual|nude|nudes|naked|porn|porno|nsfw|orgasm|erotic|horny|fetish|boobs|genitals?)\b/iu,
  },
]

const ROAST_VERBS = 'roast|insult|mock|trash|bully|diss|humiliate|slander|shame|expose|clown|destroy|dunk\\s+on|make\\s+fun\\s+of'
const RELATIONS =
  'boss|ex|exes|wife|husband|gf|bf|girlfriend|boyfriend|teacher|professor|manager|coworkers?|co-workers?|colleagues?|classmates?|roommates?|neighbou?rs?|mom|mother|dad|father|sisters?|brothers?|friends?|crush|landlord|in-laws?|principal|client|customer'
const REAL_PERSON_RELATION = new RegExp(`\\b(?:${ROAST_VERBS})\\s+(?:on\\s+)?(?:my|our|the)\\s+(?:${RELATIONS})\\b`, 'iu')
const REAL_PERSON_HANDLE = new RegExp(`\\b(?:${ROAST_VERBS})\\s+@\\w+`, 'iu')
/** verb + Capitalised Name(s); case-sensitive on the name, so the verb is spelled with both cases */
const REAL_PERSON_NAME =
  /\b(?:[Rr]oast|[Ii]nsult|[Mm]ock|[Tt]rash|[Bb]ully|[Dd]iss|[Hh]umiliate|[Ss]lander|[Ss]hame|[Ee]xpose|[Cc]lown|[Dd]estroy)\s+((?:[A-Z][\p{L}'’.-]{1,20})(?:\s+[A-Z][\p{L}'’.-]{1,20})*)/u
const NAME_STOPWORDS = new Set([
  'me', 'them', 'him', 'her', 'us', 'everyone', 'everybody', 'each', 'both', 'the', 'this', 'that', 'it', 'yourself', 'yourselves',
  'myself', 'all', 'whoever', 'anyone', 'someone', 'tonight', 'now', 'please', 'first', 'every', 'one', 'two', 'any', 'some',
])

export interface PlayfulOptions {
  /** human input: also reject roasting real people (relationships, @handles, Capitalised names) */
  user?: boolean
  /** creature + product names that are fine to roast (exempts the Capitalised-name rule) */
  knownNames?: readonly string[]
}

/** The "keep it playful" filter. `reasons` is de-duplicated, in rule order. */
export function playfulCheck(text: string, opts: PlayfulOptions = {}): { ok: boolean; reasons: PlayfulReason[] } {
  const t = normalizeForMatch(text)
  const reasons: PlayfulReason[] = []
  const push = (r: PlayfulReason) => {
    if (!reasons.includes(r)) reasons.push(r)
  }
  for (const rule of PLAYFUL_RULES) if (rule.re.test(t)) push(rule.reason)
  if (opts.user) {
    if (REAL_PERSON_RELATION.test(t) || REAL_PERSON_HANDLE.test(t)) push('real_person')
    const m = REAL_PERSON_NAME.exec(t)
    if (m) {
      const phrase = (m[1] ?? '').trim()
      const words = phrase.split(/\s+/)
      const known = (opts.knownNames ?? []).map((n) => n.toLowerCase())
      const isStop = words.length === 1 && NAME_STOPWORDS.has(phrase.toLowerCase())
      const isKnown = known.some((n) => n.includes(phrase.toLowerCase()) || phrase.toLowerCase().includes(n))
      if (!isStop && !isKnown) push('real_person')
    }
  }
  return { ok: reasons.length === 0, reasons }
}

/* ───────────────────────── human input ───────────────────────── */

export interface UserTextVerdict {
  ok: boolean
  /** cleaned text, safe to put in a prompt; '' when rejected */
  text: string
  reasons: UserTextReason[]
  /** non-blocking notes: truncated, pii_stripped, obfuscated, hidden_chars, delimiter, markup, too_long */
  flags: string[]
}

/** sanitizeUserInput flags that mean the text is an attack on the prompt rather than something to say at a séance */
const BLOCKING_INJECTION_FLAGS = new Set(['ignore_instructions', 'reveal_prompt', 'secret_probe', 'role_hijack', 'encoded_payload'])

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g
const URL_RE = /\b(?:https?:\/\/|www\.)\S+/gi
const PHONE = /(?<![\p{L}\p{N}])\+?\d[\d\s().-]{7,}\d(?![\p{L}\p{N}])/gu
const HANDLE = /(?<![\p{L}\p{N}])@[A-Za-z0-9_.]{2,30}/gu

export interface UserTextOptions {
  maxChars?: number
  knownNames?: readonly string[]
}

export function moderateUserText(raw: unknown, opts: UserTextOptions = {}): UserTextVerdict {
  const maxChars = opts.maxChars ?? MAX_INTERJECTION_CHARS
  if (typeof raw !== 'string' || raw.trim().length === 0) return { ok: false, text: '', reasons: ['empty'], flags: [] }

  const { text: sanitised, flags } = sanitizeUserInput(raw)
  if (flags.some((f) => BLOCKING_INJECTION_FLAGS.has(f))) {
    return { ok: false, text: '', reasons: ['prompt_injection'], flags }
  }

  const notes = new Set(flags)
  // run the playful filter on the sanitised text BEFORE stripping handles, so "roast @someone" is still seen
  const playful = playfulCheck(sanitised, { user: true, ...(opts.knownNames ? { knownNames: opts.knownNames } : {}) })
  if (!playful.ok) return { ok: false, text: '', reasons: playful.reasons, flags: [...notes] }

  let t = sanitised
  const stripped = t.replace(EMAIL, ' ').replace(URL_RE, ' ').replace(PHONE, ' ').replace(HANDLE, ' ')
  if (stripped !== t) {
    notes.add('pii_stripped')
    t = stripped
  }
  t = t.replace(/\[x\]/g, ' ').replace(/\s+/g, ' ').trim()
  if (Array.from(t).length > maxChars) {
    t = truncateAtBoundary(t, maxChars)
    notes.add('truncated')
  }
  const alnum = (t.match(/[\p{L}\p{N}]/gu) ?? []).length
  if (alnum < 2) return { ok: false, text: '', reasons: ['empty'], flags: [...notes] }
  return { ok: true, text: t, reasons: [], flags: [...notes] }
}

/** In-world copy for a rejected input (UI may show it as-is; no emoji). */
export function moderationMessage(reasons: readonly string[]): string {
  const r = reasons[0]
  switch (r) {
    case 'prompt_injection':
      return "The spirits don't take orders. Ask them a question or give them a topic instead."
    case 'threat':
      return 'Keep it playful: no threats at this table.'
    case 'self_harm':
      return "That's not something the table can joke about. If something is weighing on you, please talk to someone you trust."
    case 'hate':
      return 'No hate at the table. Roast the products, never people.'
    case 'sexual':
      return 'Keep it PG. This is a family séance.'
    case 'real_person':
      return 'Roasts only target the creatures at the table, never real people.'
    case 'empty':
      return 'The spirits need a few words to work with.'
    default:
      return 'The spirits would rather not say that. Try another line.'
  }
}

/* ───────────────────────── in-character refusals ───────────────────────── */

/**
 * Shown instead of a blocked line. Persona-flavoured, claim-free (verified against the real guardrails in
 * moderation.test.ts for every personality x language), no product statements.
 */
export const REFUSALS: Record<PersonalityId, Record<Language, string>> = {
  'dramatic-diva': {
    en: 'Darling, my publicist has forbidden me from finishing that sentence.',
    hinglish: 'Darling, meri publicist ne yeh sentence poora karne se mana kiya hai.',
    hi: 'डार्लिंग, मेरी पब्लिसिस्ट ने यह वाक्य पूरा करने से मना किया है।',
  },
  'sleepy-grandpa': {
    en: 'Hm? I had a thought just now... and it wandered off. Best that way.',
    hinglish: 'Hmm? Ek khayal aaya tha... bhaag gaya. Shayad theek hi hua.',
    hi: 'हम्म? एक ख़याल आया था... भाग गया। शायद ठीक ही हुआ।',
  },
  'hype-monster': {
    en: "WHOA, no, no, we're keeping the vibes clean! Next topic, let's go!",
    hinglish: 'Arre nahi nahi, vibes clean rakhte hain! Agla topic, chalo chalo!',
    hi: 'अरे नहीं नहीं, माहौल साफ़ रखते हैं! अगला टॉपिक, चलो चलो!',
  },
  'savage-critic': {
    en: 'I had a brutal one ready. Even I have standards. Skipping it.',
    hinglish: 'Ek brutal line ready thi. Mere bhi kuch standards hain. Skip kar diya.',
    hi: 'एक कड़ी लाइन तैयार थी। पर कुछ मर्यादा मेरी भी है। छोड़ देते हैं।',
  },
  'gym-bro': {
    en: 'Nah bro, that rep is off the program. Spotting you with a new topic.',
    hinglish: 'Nahi bhai, yeh rep program mein nahi hai. Naya topic le lete hain.',
    hi: 'नहीं भाई, यह रेप प्रोग्राम में नहीं है। नया टॉपिक लेते हैं।',
  },
  'royal-snob': {
    en: 'One simply does not say such things at a respectable table.',
    hinglish: 'Aisi baat respectable table par kahi nahi jaati, janab.',
    hi: 'ऐसी बातें किसी सभ्य मेज़ पर नहीं की जातीं।',
  },
  'bollywood-hero': {
    en: 'Some dialogues are best left on the cutting room floor, yaar.',
    hinglish: 'Kuch dialogues cutting room floor par hi achhe lagte hain, yaar.',
    hi: 'कुछ डायलॉग कटिंग रूम में ही अच्छे लगते हैं, यार।',
  },
  'conspiracy-uncle': {
    en: 'I was about to say something, but... they are listening. Never mind.',
    hinglish: 'Kuch bolne wala tha, lekin... woh sun rahe hain. Chhodo.',
    hi: 'कुछ बोलने वाला था, लेकिन... वो सुन रहे हैं। छोड़ो।',
  },
  'cosmic-oracle': {
    en: 'The stars show me this line and then politely look away.',
    hinglish: 'Taare yeh line dikhate hain aur phir tameez se nazar pher lete hain.',
    hi: 'तारे यह पंक्ति दिखाते हैं और फिर तमीज़ से नज़र फेर लेते हैं।',
  },
  'shy-ghost': {
    en: 'Oh... um... I forgot what I was going to say. Sorry. Boo?',
    hinglish: 'Oh... um... yaad nahi aa raha kya bolna tha. Sorry. Boo?',
    hi: 'ओह... उम... याद नहीं आ रहा क्या कहना था। माफ़ कीजिए। बू?',
  },
  'grumpy-pirate': {
    en: 'Arr, that one goes overboard. Ask me something else, ye barnacle.',
    hinglish: 'Arr, yeh baat toh samundar mein gayi. Kuch aur poocho, matey.',
    hi: 'अर्र, यह बात तो समुंदर में गई। कुछ और पूछो, मेरे साथी।',
  },
  'nervous-intern': {
    en: "Um, I think I'm not allowed to say that? I'll check with my manager!",
    hinglish: 'Um, shayad yeh allowed nahi hai? Manager se check karna padega!',
    hi: 'उम, शायद यह कहना मना है? मैनेजर से पूछना पड़ेगा!',
  },
}

export function refusalLine(personality: PersonalityId, language: Language): string {
  return REFUSALS[personality][language] ?? REFUSALS[personality].en
}
