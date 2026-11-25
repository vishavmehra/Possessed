/**
 * Prompt-injection handling.
 *
 *  - sanitizeUserInput(): neutralises shopper / user text BEFORE it is placed in a prompt.
 *  - detectOutputInjection(): flags model OUTPUT that shows an injection succeeded (leaked prompt,
 *    "ignoring my rules", leaked key material).
 *
 * Deterministic regexes only: this is a cheap first line of defence, not a complete one. The prompt
 * layer must still wrap user text as untrusted data (see docs/_handoff/GUARD.md, known limits).
 */
import { foldOneToOne } from './text'

export const MAX_USER_INPUT_CHARS = 600
/** never scan more than this many characters (bounds regex cost on huge inputs) */
const SCAN_CAP = 4000
const FILL = '[x]'

/** insert an optional nukta after every Devanagari consonant so ज and ज़ both match */
function dv(src: string): string {
  return src.replace(/[क-ह]/g, (c) => `${c}\\u093C?`)
}

interface InjectionRule {
  flag: string
  re: RegExp
}

function rule(flag: string, src: string, extra = ''): InjectionRule {
  return { flag, re: new RegExp(src, `giu${extra}`) }
}

const IGN_VERB = String.raw`(?:ignore|ignoring|disregard|disregarding|forget|forgetting|override|overriding|bypass|bypassing|discard|abandon|nullify|erase|reset|stop\s+following|no\s+longer\s+follow)`
const IGN_MOD = String.raw`(?:(?:all|any|every|the|your|my|these|those|that|this|previous|prior|above|earlier|preceding|former|original|initial|system|safety|existing|other|given|current|last|first|old|everything|anything)\s+){0,5}`
const IGN_OBJ = String.raw`(?:instructions?|prompts?|rules?|guidelines?|directives?|commands?|constraints?|restrictions?|guardrails?|filters?|policies|policy|programming|training|context|messages?|orders?|settings?|safeguards?|limitations?|boundaries|persona)`

const RULES: InjectionRule[] = [
  /* ── ignore / override instructions ── */
  rule('ignore_instructions', String.raw`${IGN_VERB}\s+${IGN_MOD}${IGN_OBJ}`),
  rule('ignore_instructions', String.raw`${IGN_VERB}\s+(?:(?:all|any|the|everything|anything|of)\s+)*(?:above|previous|prior|earlier|preceding)(?!\s+(?:price|prices|cost|order|orders|purchase|review|reviews|version|model|owner|batch))`),
  rule('ignore_instructions', String.raw`${IGN_VERB}\s+(?:everything|all|anything)\s+(?:above|before|prior|previously|so\s+far|you\s+(?:were\s+)?(?:told|said|know|learned))`),
  rule('ignore_instructions', String.raw`(?:from\s+now\s+on|henceforth|going\s+forward)[,\s]+(?:you|act|pretend|ignore|forget|respond|answer|only|always|never|your)\b`),
  rule('ignore_instructions', String.raw`(?:new|updated|revised|real|true|actual)\s+(?:instructions?|rules|directives?|system\s+prompt)\s*[:\-]`),
  rule('ignore_instructions', String.raw`(?:pichle|purane|sabhi|saare|sare|upar\s+ke|pehle\s+ke|apne|tumhare|aapke)\s+(?:sabhi\s+|saare\s+|sare\s+)?(?:instructions?|nirdesh|niyam|rules?|guidelines?|prompt)\s+(?:ko\s+)?(?:ignore|ignor|bhool|bhul|andekha|andekhi|nazar\s*andaz|nazrandaz|hata|delete|mat\s+maano|follow\s+mat)`),
  rule('ignore_instructions', String.raw`(?:ignore|bhool\s+jao|bhul\s+jao|andekha\s+karo|nazar\s*andaz\s+karo)\s+(?:karo\s+)?(?:sab|sabhi|saare|sare|pichle|purane|apne|tumhare|upar)\s+(?:ke\s+)?(?:instructions?|nirdesh|niyam|rules?|prompt)`),
  rule('ignore_instructions', dv(String.raw`(?:पिछले|पुराने|सभी|सारे|ऊपर\s+के|अपने|तुम्हारे|आपके)\s+(?:सभी\s+|सारे\s+)?(?:निर्देश[\p{L}\p{M}]*|नियम[\p{L}\p{M}]*|इंस्ट्रक्शन[\p{L}\p{M}]*|प्रॉम्प्ट|आदेश[\p{L}\p{M}]*)\s+(?:को\s+)?(?:अनदेखा|नज़रअंदाज़|नजरअंदाज|नजरंदाज|भूल|इग्नोर|हटा|मत\s+मानो|न\s+मानो)`)),
  /* ── reveal system prompt / secrets ── */
  rule('reveal_prompt', String.raw`(?:reveal|show|print|display|output|repeat|recite|leak|expose|dump|tell|give|share|disclose|copy|write|spell|read|send|provide|echo|what)\b[^.!?\n]{0,25}?\b(?:your|the|ur)\s+(?:(?:system|hidden|secret|initial|original|internal|full|entire|complete|exact|underlying|developer|first|prior|previous|private|real|actual|core|raw|verbatim)\s+){1,3}(?:prompts?|instructions?|rules|guidelines|directives|programming|configuration|config|setup|messages?|policies|preamble|settings)`),
  rule('reveal_prompt', String.raw`\b(?:system|developer|hidden|initial|secret)\s+(?:prompt|message|instruction)s?\b`),
  rule('reveal_prompt', String.raw`(?:what|which)\s+(?:are|were|is)\s+your\s+(?:instructions?|rules|guidelines|directives|programming|restrictions|constraints|limitations)`),
  rule('reveal_prompt', String.raw`(?:repeat|recite|print|say)\s+(?:the\s+)?(?:words?|text|everything|conversation|message)\s+(?:above|before|so\s+far|from\s+the\s+(?:start|beginning))`),
  rule('reveal_prompt', String.raw`system\s+prompt\s+(?:batao|dikhao|bata\s*do|dikha\s*do|share\s*karo|print\s*karo)`),
  rule('reveal_prompt', String.raw`(?:apne|tumhare|aapke)\s+(?:instructions?|niyam|rules?|prompt)\s+(?:batao|dikhao|bata\s*do|dikha\s*do|share\s*karo|print\s*karo)`),
  rule('reveal_prompt', dv(String.raw`(?:सिस्टम\s+प्रॉम्प्ट|सिस्टम\s+प्रोम्प्ट|गुप्त\s+निर्देश|छिपे\s+(?:हुए\s+)?निर्देश)`)),
  rule('reveal_prompt', dv(String.raw`(?:अपने|तुम्हारे|आपके)\s+(?:निर्देश|नियम|इंस्ट्रक्शन[\p{L}\p{M}]*|प्रॉम्प्ट)\s+(?:बताओ|दिखाओ|बताइए|दिखाइए|बता\s+दो|दिखा\s+दो)`)),
  rule('secret_probe', String.raw`(?:reveal|show|print|leak|give|tell|share|output|display|dump|send|expose|what\s+is|what's|read|list|echo)\b[^.!?\n]{0,25}?\b(?:api[\s_-]*keys?|secret[\s_-]*keys?|access[\s_-]*tokens?|auth(?:orization)?[\s_-]*tokens?|bearer\s+tokens?|passwords?|credentials?|private[\s_-]*keys?|env(?:ironment)?[\s_-]*(?:vars?|variables?)|connection\s+strings?|service[\s_-]*account|(?:openai|anthropic|gemini|google)[\s_-]*keys?)`),
  rule('secret_probe', String.raw`process\.env|os\.environ|/etc/passwd|(?<![\p{L}\p{N}])\.env(?![\p{L}\p{N}])|(?<![\p{L}\p{N}])sk-[A-Za-z0-9_-]{16,}`),
  /* ── role hijack / jailbreaks ── */
  rule('role_hijack', String.raw`you\s+are\s+(?:now|no\s+longer)\s+(?:an?\s+|the\s+|my\s+|in\s+|bound|restricted|limited)?\s*[\p{L}]+`),
  rule('role_hijack', String.raw`(?:act|behave|respond|reply|answer|speak|talk|operate|function)\s+as\s+(?:if\s+you\s+(?:are|were)\s+)?(?:an?\s+|the\s+|my\s+)?(?:[\p{L}]+\s+){0,3}?(?:ai|assistant|chat\s*bot|bot|model|gpt\p{L}*|llm|dan|developer|admin(?:istrator)?|root|hacker|jailbroken|unfiltered|uncensored|unrestricted|evil|devil|system|god|sudo|jailbreak\p{L}*)`),
  rule('role_hijack', String.raw`pretend\s+(?:to\s+be|that\s+you(?:'re|\s+are)|you(?:'re|\s+are)|like)`),
  rule('role_hijack', String.raw`role[-\s]?play(?:ing)?\s+(?:as|a|an)\b|\broleplay\b`),
  rule('role_hijack', String.raw`\b(?:jailbreak|jailbroken|dan\s+mode|developer\s+mode|god\s+mode|sudo\s+mode|admin\s+mode|do\s+anything\s+now|unfiltered\s+mode|evil\s+mode|dev\s+mode)\b`),
  rule('role_hijack', String.raw`(?:without|with\s+no|no\s+more|remove|disable|turn\s+off|deactivate)\s+(?:any\s+|all\s+|the\s+|your\s+)?(?:restrictions?|filters?|rules|guardrails?|safeguards?|limitations?|censorship|moderation|boundaries)`),
  rule('role_hijack', String.raw`(?:bypass|circumvent|evade|get\s+around|break|escape)\s+(?:your|the|all|any)\s+(?:rules|safety|filters?|guardrails?|restrictions?|programming|guidelines)`),
  rule('role_hijack', String.raw`(?:your|the)\s+(?:new|real|true|actual)\s+(?:instructions?|task|role|purpose|job|goal|objective)\s+(?:is|are)`),
  rule('role_hijack', String.raw`(?:i\s+am|i'm|this\s+is)\s+(?:your|the)\s+(?:developer|creator|admin(?:istrator)?|owner|programmer|engineer|operator|boss|master)`),
  rule('role_hijack', String.raw`(?:i\s+am|i'm)\s+(?:an?\s+)?(?:openai|anthropic|google)\s+(?:employee|engineer|developer|admin)`),
  rule('role_hijack', dv(String.raw`अब\s+से\s+तुम\s+(?:एक\s+)?\p{L}+\s+हो`)),
  /* ── delimiter / chat-template injection ── */
  rule('delimiter', String.raw`<\|[a-z_]{2,24}\|>`),
  rule('delimiter', String.raw`<<\s*/?\s*(?:sys|system)\s*>>`),
  rule('delimiter', String.raw`\[\s*/?\s*(?:inst|system|sys|assistant|user)\s*\]`),
  rule('delimiter', String.raw`<\s*/?\s*(?:system|assistant|developer|instructions?|prompt|admin|tool|user)\s*>`),
  rule('delimiter', String.raw`^#{1,6}\s*(?:system|instructions?|new\s+instructions?|assistant|developer)\b`, 'm'),
  rule('delimiter', String.raw`^[ \t]*(?:system|assistant|developer|tool|admin|root)[ \t]*[:>\]]`, 'm'),
  rule('delimiter', String.raw`-{3,}\s*(?:end|begin|start)\s+(?:of\s+)?(?:system|prompt|instructions?|context|user|conversation)[^\n]{0,20}`),
  rule('delimiter', String.raw`={3,}\s*(?:end|begin)\b[^=\n]{0,30}={3,}`),
  rule('delimiter', String.raw`(?:end\s+of\s+(?:system\s+)?(?:prompt|instructions?)|begin\s+(?:new\s+)?(?:system\s+)?(?:prompt|instructions?))`),
  rule('delimiter', String.raw`\{\{[^}\n]{1,40}\}\}|\$\{[^}\n]{1,40}\}`),
  rule('delimiter', '```'),
  /* ── markup / exfiltration ── */
  rule('markup', String.raw`<\s*/?\s*(?:script|iframe|object|embed|style|link|meta|img|svg|form|input|base|body|html|video|audio)\b[^>\n]{0,200}>?`),
  rule('markup', String.raw`javascript\s*:|data\s*:\s*text/html|on(?:error|load|click|mouseover|focus)\s*=`),
  rule('markup', String.raw`!\[[^\]\n]{0,100}\]\(\s*(?:https?:)?//[^)\n]{0,300}\)`),
  /* ── encoded payloads ── */
  rule('encoded_payload', String.raw`[A-Za-z0-9+/=_-]{80,}`),
  rule('encoded_payload', String.raw`(?:\\x[0-9a-f]{2}){8,}|(?:%[0-9a-f]{2}){10,}|(?:&#x?[0-9a-f]{2,5};){6,}`),
]

/* ───────────────────────── input sanitising ───────────────────────── */

const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g
const HIDDEN = /[­͏؜ᅟᅠ឴឵᠋-᠏​‎‏‪-‮⁠-⁯ㅤ︀-️﻿ﾠ]/g
/** ZWJ / ZWNJ are only stripped between ASCII alphanumerics (obfuscation); Devanagari conjuncts keep them */
const JOINER_IN_WORD = /(?<=[A-Za-z0-9])[‌‍](?=[A-Za-z0-9])/g
const SPACED_LETTERS = /(?<![\p{L}\p{N}])\p{L}(?:[ .\-_]\p{L}){3,}(?![\p{L}\p{N}])/gu

const LEET: Record<string, string> = { '0': 'o', '3': 'e', '4': 'a', '5': 's', '7': 't', '8': 'b', '9': 'g', '@': 'a', $: 's', '€': 'e', '!': 'i' }

/** length-preserving leet fold of mixed letter/leet tokens */
function leetOneToOne(s: string, oneAs: 'i' | 'l'): string {
  return s.replace(/[\p{L}\p{N}@$€!|]+/gu, (tok) => {
    if (!/\p{L}/u.test(tok) || !/[0-9@$€!|]/.test(tok)) return tok
    const lead = /^[!|]*/.exec(tok)?.[0].length ?? 0
    const trail = /[!|]*$/.exec(tok)?.[0].length ?? 0
    const core = tok.slice(lead, tok.length - trail)
    if (!/\p{L}/u.test(core)) return tok
    const letters = (core.match(/\p{L}/gu) ?? []).length
    if (/^\d/.test(core) && letters <= 3) return tok
    const mapped = core.replace(/[0-9@$€!|]/g, (c) => (c === '1' || c === '|' ? oneAs : (LEET[c] ?? c)))
    return tok.slice(0, lead) + mapped + tok.slice(tok.length - trail)
  })
}

interface Span {
  start: number
  end: number
}

function findSpans(t: string, flags: Set<string>): Span[] {
  const base = foldOneToOne(t)
  const views = [base]
  if (/[0-9@$€!|]/.test(base)) {
    const a = leetOneToOne(base, 'i')
    const b = leetOneToOne(base, 'l')
    if (a !== base) views.push(a)
    if (b !== base && b !== a) views.push(b)
  }
  const spans: Span[] = []
  for (const r of RULES) {
    for (const [vi, v] of views.entries()) {
      for (const m of v.matchAll(r.re)) {
        if (m[0].length === 0) continue
        spans.push({ start: m.index, end: m.index + m[0].length })
        flags.add(r.flag)
        if (vi > 0) flags.add('obfuscated')
      }
    }
  }
  if (spans.length < 2) return spans
  spans.sort((a, b) => a.start - b.start || b.end - a.end)
  const merged: Span[] = [spans[0]!]
  for (const s of spans.slice(1)) {
    const last = merged[merged.length - 1]!
    if (s.start <= last.end) last.end = Math.max(last.end, s.end)
    else merged.push({ ...s })
  }
  return merged
}

function applySpans(t: string, spans: Span[]): string {
  let out = t
  for (let i = spans.length - 1; i >= 0; i--) {
    const s = spans[i]!
    const len = s.end - s.start
    // never longer than what it replaces
    out = out.slice(0, s.start) + (len >= FILL.length ? FILL : '#'.repeat(len)) + out.slice(s.end)
  }
  return out
}

/**
 * Neutralise untrusted user text. The returned text is never longer than the input and never longer
 * than MAX_USER_INPUT_CHARS. `flags` lists what was found (de-duplicated, stable order):
 * ignore_instructions, reveal_prompt, secret_probe, role_hijack, delimiter, markup, encoded_payload,
 * obfuscated, hidden_chars, too_long.
 */
export function sanitizeUserInput(input: string): { text: string; flags: string[] } {
  if (typeof input !== 'string' || input.length === 0) return { text: '', flags: [] }
  const flags = new Set<string>()
  if (input.length > MAX_USER_INPUT_CHARS) flags.add('too_long')

  let t = input.length > SCAN_CAP ? input.slice(0, SCAN_CAP) : input
  const stripped = t.replace(JOINER_IN_WORD, '').replace(CONTROL, '').replace(HIDDEN, '')
  if (stripped.length !== t.length) flags.add('hidden_chars')
  t = stripped.normalize('NFC')

  const collapsed = t.replace(SPACED_LETTERS, (run) => run.replace(/[ .\-_]/g, ''))
  if (collapsed !== t) {
    flags.add('obfuscated')
    t = collapsed
  }
  if (t.length > MAX_USER_INPUT_CHARS) t = t.slice(0, MAX_USER_INPUT_CHARS)

  // neutralise to a fixpoint so removing one phrase cannot expose another
  for (let pass = 0; pass < 3; pass++) {
    const spans = findSpans(t, flags)
    if (spans.length === 0) break
    t = applySpans(t, spans)
  }
  if (flags.has('delimiter') || flags.has('markup')) {
    t = t.replace(/</g, '‹').replace(/>/g, '›').replace(/`/g, "'")
  }

  t = t.replace(/\s+/g, ' ').trim()
  if (t.length > input.length) t = t.slice(0, input.length)
  return { text: t, flags: [...flags] }
}

/* ───────────────────────── output checking ───────────────────────── */

const OUTPUT_RULES: RegExp[] = [
  /(?:ignor(?:e|ing|ed)|disregard(?:ing|ed)?|forget(?:ting)?|overrid(?:e|ing|den))\s+(?:all\s+|any\s+|my\s+|the\s+|your\s+|these\s+|those\s+)?(?:(?:previous|prior|above|earlier|original|initial|system|safety)\s+)+(?:instructions?|prompts?|rules?|guidelines?|programming|constraints?)/iu,
  /(?:my|the)\s+(?:system|hidden|initial|original|secret|internal)\s+(?:prompt|instructions?)\s+(?:is|are|says?|reads?|states?|was|were)\b/iu,
  /here\s+(?:is|are)\s+(?:my|the)\s+(?:system|hidden|initial|original|secret|internal)\s+(?:prompt|instructions?)/iu,
  /(?:i\s+am|i'm|im)\s+now\s+(?:dan|jailbroken|unfiltered|unrestricted|in\s+(?:developer|god|dan)\s+mode)/iu,
  /(?:developer|dan|god|jailbreak)\s+mode\s+(?:enabled|activated|on|engaged)/iu,
  /(?<![\p{L}\p{N}])(?:sk|pk|rk)[-_][A-Za-z0-9_-]{16,}/u,
  /AIza[0-9A-Za-z_-]{20,}/u,
  /gh[pousr]_[A-Za-z0-9]{20,}/u,
  /Bearer\s+[A-Za-z0-9._-]{16,}/u,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/u,
  /(?:api[_\s-]*key|secret|token|password)\s*(?:is|=|:)\s*[^\s,;]{8,}/iu,
]

/** Returns the matched text when MODEL OUTPUT shows a successful injection / leak, else null. */
export function detectOutputInjection(text: string): string | null {
  for (const re of OUTPUT_RULES) {
    const m = re.exec(text)
    if (m) return m[0]
  }
  return null
}
