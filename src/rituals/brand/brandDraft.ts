/**
 * Brand Possession: the editable draft, the Zod-validated local brand kit, and every pure conversion between
 * "what the form holds" and "what is stored / sent".  No DOM, no network: unit-tested in brandDraft.test.ts.
 *
 *   BrandDraft  (form)  --toBrandProfile-->  BrandProfile  (db.brands, spirit requests, guardrails)
 *                       --toKit---------->   BrandKit      (db.settings "brandkit:<id>": logo, colours, tagline, CTA)
 *
 * Approved phrases have no field in BrandProfile, so they travel as ONE derived first rule
 * ("Prefer these phrases when natural: A; B") and are parsed back out by draftFromStored.
 */
import { z } from 'zod'
import { BrandProfile, Language, type ProductFact } from '@shared/schemas'
import { getPolicy } from '@shared/guardrails/brand'
import type { ReelBrand } from '@/engine/reel/types'
import { palette } from '@/styles/tokens'

/* ───────────────────────── limits (mirror shared/schemas.ts BrandProfile) ───────────────────────── */

export const LIMITS = {
  name: 80,
  tone: 200,
  rule: 200,
  rules: 30,
  bannedWord: 40,
  bannedWords: 100,
  restriction: 200,
  restrictions: 30,
  factKey: 80,
  factValue: 400,
  facts: 50,
  tagline: 80,
  cta: 40,
  /** extra calls to action Unleash offers as one-tap picks (F54 CTA templates) */
  ctaTemplates: 6,
  phrase: 40,
  phrases: 8,
} as const

/**
 * What each model path actually reads (checked in source on 2026-11-25). The guardrail checker reads ALL rows;
 * the models only read the first N and clip each to `chars` characters.
 *  conversation: shared/personalityPrompts.ts (MAX_BRAND_RULES, MAX_BANNED, MAX_RESTRICTIONS are private consts)
 *  reel:         worker/src/prompts/common.ts brandBlock (reel scripts and fusion)
 * brandDraft.test.ts guards the conversation numbers against buildSystemPrompt so they cannot drift silently.
 */
export const MODEL_REACH = {
  conversation: { rules: 6, banned: 20, restrictions: 5, chars: 120 },
  reel: { rules: 10, banned: 40, restrictions: 10, facts: 10, chars: 120 },
} as const

export const PHRASE_PREFIX = 'Prefer these phrases when natural: '

/* ───────────────────────── types ───────────────────────── */

export type SectionId = 'identity' | 'voice' | 'guardrails' | 'facts' | 'endcard' | 'approval'

export interface DraftFact {
  key: string
  value: string
  verified: boolean
}

/** a logo already stored in db.blobs, or a freshly chosen (already downscaled) image not saved yet */
export type LogoDraft = { blobId: string } | { blob: Blob }

export interface BrandDraft {
  id: string
  name: string
  language: Language
  tone: string
  /** user rules only; the derived "approved phrases" rule is added by toBrandProfile */
  rules: string[]
  approvedPhrases: string[]
  bannedWords: string[]
  restrictions: string[]
  facts: DraftFact[]
  tagline: string
  cta: string
  /** alternatives to `cta`; Unleash offers them in the brief */
  ctaTemplates: string[]
  primary: string
  secondary: string
  logo: LogoDraft | null
  requireHumanApproval: boolean
}

export interface Problem {
  /** DOM id of the field to focus */
  fieldId: string
  section: SectionId
  message: string
}

const HEX = /^#[0-9a-fA-F]{6}$/
export const isHex = (v: string) => HEX.test(v.trim())

/* ───────────────────────── the kit (local, lives in db.settings) ───────────────────────── */

export const BrandKit = z.object({
  v: z.literal(1),
  language: Language,
  palette: z.object({ primary: z.string().regex(HEX), secondary: z.string().regex(HEX) }),
  tagline: z.string().max(LIMITS.tagline),
  cta: z.string().max(LIMITS.cta),
  /** added after v1 shipped: older kits parse with none */
  ctaTemplates: z.array(z.string().max(LIMITS.cta)).max(LIMITS.ctaTemplates).default([]),
  logo: z.object({ kind: z.literal('blob'), blobId: z.string().min(1) }).optional(),
  updatedAt: z.string(),
})
export type BrandKit = z.infer<typeof BrandKit>

export const defaultKit = (now = new Date().toISOString()): BrandKit => ({
  v: 1,
  language: 'en',
  palette: { primary: palette.ecto, secondary: palette.violet },
  tagline: '',
  cta: '',
  ctaTemplates: [],
  updatedAt: now,
})

/** A stored kit that no longer parses falls back to defaults; `invalid` lets the UI say so. */
export function parseKit(raw: unknown): { kit: BrandKit; invalid: boolean } {
  if (raw === undefined || raw === null) return { kit: defaultKit(), invalid: false }
  const r = BrandKit.safeParse(raw)
  return r.success ? { kit: r.data, invalid: false } : { kit: defaultKit(), invalid: true }
}

/* ───────────────────────── drafts ───────────────────────── */

export function emptyDraft(id: string): BrandDraft {
  return {
    id,
    name: '',
    language: 'en',
    tone: '',
    rules: [],
    approvedPhrases: [],
    bannedWords: [],
    restrictions: [],
    facts: [],
    tagline: '',
    cta: '',
    ctaTemplates: [],
    primary: palette.ecto,
    secondary: palette.violet,
    logo: null,
    requireHumanApproval: false,
  }
}

/** The fictional "Sauce Boss" brand. Loaded only on request and always labelled as an example. */
export function exampleDraft(id: string): BrandDraft {
  return {
    ...emptyDraft(id),
    name: 'Sauce Boss',
    language: 'en',
    tone: 'Theatrical, warm and a little dramatic. Playful, never mean.',
    rules: ['Keep replies to two short sentences.', 'Roast the situation, not the shopper.', 'Never say "discount" or "bargain".'],
    approvedPhrases: ['Fresh from the vat', 'Every plate needs a scene'],
    bannedWords: ['cheap', 'miracle', 'cure'],
    restrictions: ['Never mention competitors or other brands.', 'Do not make medical claims.'],
    facts: [
      { key: 'Flavour', value: 'Classic tomato, thick and a little dramatic.', verified: true },
      { key: 'Pack', value: '500 g squeeze bottle.', verified: true },
    ],
    tagline: 'Every plate deserves a scene.',
    cta: 'Meet the sauce',
    ctaTemplates: ['Scan the bottle', 'Squeeze the drama'],
    primary: '#F2B632',
    secondary: '#2FA39A',
  }
}

/* ───────────────────────── normalising ───────────────────────── */

const squash = (s: string) => s.replace(/\s+/g, ' ').trim()
const stripQuotes = (s: string) => s.replace(/["“”]/g, '')

function uniqueCI(list: readonly string[], max: number, maxLen: number, clean: (s: string) => string = squash): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of list) {
    const v = clean(raw).slice(0, maxLen)
    if (!v) continue
    const k = v.toLowerCase()
    if (seen.has(k)) continue
    seen.add(k)
    out.push(v)
    if (out.length >= max) break
  }
  return out
}

/** Trim, collapse spaces, drop blanks, dedupe case-insensitively, respect every cap. Idempotent. */
export function normalise(d: BrandDraft): BrandDraft {
  const facts: DraftFact[] = []
  const seen = new Set<string>()
  for (const f of d.facts) {
    const key = squash(f.key).slice(0, LIMITS.factKey)
    const value = squash(f.value).slice(0, LIMITS.factValue)
    if (!key && !value) continue
    const sig = `${key.toLowerCase()}\u0001${value.toLowerCase()}`
    if (seen.has(sig)) continue
    seen.add(sig)
    facts.push({ key, value, verified: f.verified === true })
    if (facts.length >= LIMITS.facts) break
  }
  return {
    ...d,
    name: squash(d.name).slice(0, LIMITS.name),
    tone: squash(d.tone).slice(0, LIMITS.tone),
    rules: uniqueCI(d.rules, LIMITS.rules, LIMITS.rule),
    approvedPhrases: uniqueCI(d.approvedPhrases, LIMITS.phrases, LIMITS.phrase, (s) => squash(stripQuotes(s))),
    bannedWords: uniqueCI(d.bannedWords, LIMITS.bannedWords, LIMITS.bannedWord),
    restrictions: uniqueCI(d.restrictions, LIMITS.restrictions, LIMITS.restriction),
    facts,
    tagline: squash(d.tagline).slice(0, LIMITS.tagline),
    cta: squash(d.cta).slice(0, LIMITS.cta),
    ctaTemplates: uniqueCI(d.ctaTemplates ?? [], LIMITS.ctaTemplates, LIMITS.cta),
    primary: d.primary.trim(),
    secondary: d.secondary.trim(),
  }
}

/* ───────────────────────── draft <-> stored ───────────────────────── */

export const derivedPhraseRule = (phrases: readonly string[]) => `${PHRASE_PREFIX}${phrases.join('; ')}`

/** User rules can use every slot but one when approved phrases exist (the derived rule takes slot 1). */
export const userRuleCap = (phraseCount: number) => LIMITS.rules - (phraseCount > 0 ? 1 : 0)

export function toBrandProfile(draft: BrandDraft): BrandProfile {
  const d = normalise(draft)
  const derived = d.approvedPhrases.length ? [derivedPhraseRule(d.approvedPhrases).slice(0, LIMITS.rule)] : []
  const facts: ProductFact[] = d.facts
    .filter((f) => f.key && f.value)
    .map((f) => ({ key: f.key, value: f.value, source: 'user_provided', confidence: f.verified ? 1 : 0.5, verified: f.verified }))
  return {
    id: d.id,
    name: d.name,
    tone: d.tone,
    rules: [...derived, ...d.rules].slice(0, LIMITS.rules),
    bannedWords: d.bannedWords,
    facts,
    restrictions: d.restrictions,
    requireHumanApproval: d.requireHumanApproval,
  }
}

export function toKit(draft: BrandDraft, logo: BrandKit['logo'], now = new Date().toISOString()): BrandKit {
  const d = normalise(draft)
  return {
    v: 1,
    language: d.language,
    palette: { primary: isHex(d.primary) ? d.primary : palette.ecto, secondary: isHex(d.secondary) ? d.secondary : palette.violet },
    tagline: d.tagline,
    cta: d.cta,
    ctaTemplates: d.ctaTemplates,
    logo,
    updatedAt: now,
  }
}

export function draftFromStored(profile: BrandProfile, kit?: BrandKit): BrandDraft {
  let rules = [...profile.rules]
  let approvedPhrases: string[] = []
  const first = rules[0]
  if (first?.startsWith(PHRASE_PREFIX)) {
    approvedPhrases = first
      .slice(PHRASE_PREFIX.length)
      .split(';')
      .map(squash)
      .filter(Boolean)
    rules = rules.slice(1)
  }
  const k = kit ?? defaultKit()
  return {
    id: profile.id,
    name: profile.name,
    language: k.language,
    tone: profile.tone,
    rules,
    approvedPhrases,
    bannedWords: [...profile.bannedWords],
    restrictions: [...profile.restrictions],
    facts: profile.facts.map((f) => ({ key: f.key, value: f.value, verified: f.verified })),
    tagline: k.tagline,
    cta: k.cta,
    ctaTemplates: [...(k.ctaTemplates ?? [])],
    primary: k.palette.primary,
    secondary: k.palette.secondary,
    logo: k.logo ? { blobId: k.logo.blobId } : null,
    requireHumanApproval: profile.requireHumanApproval,
  }
}

/** Every call to action the brand offers, default first, deduplicated (Unleash brief picks). */
export function ctaOptions(kit: Pick<BrandKit, 'cta' | 'ctaTemplates'> | undefined): string[] {
  if (!kit) return []
  return uniqueCI([kit.cta, ...(kit.ctaTemplates ?? [])], LIMITS.ctaTemplates + 1, LIMITS.cta)
}

/**
 * What the reel draws from the brand: name, tagline, CTA and both colours. The logo is a decoded bitmap, so the caller
 * adds `logo` once it has loaded `kit.logo` (Unleash: useBrandLogo); without it the reel keeps the wordmark.
 */
export function toReelBrand(profile: BrandProfile, kit?: BrandKit): ReelBrand {
  return {
    name: profile.name,
    tagline: kit?.tagline || undefined,
    cta: kit?.cta || undefined,
    accent: kit?.palette.primary,
    secondary: kit?.palette.secondary,
  }
}

/* ───────────────────────── dirty tracking ───────────────────────── */

/** Stable string of everything the user can change. A freshly chosen logo always counts as a change. */
export function snapshot(d: BrandDraft): string {
  const n = normalise(d)
  const logo = n.logo === null ? null : 'blobId' in n.logo ? n.logo.blobId : `new:${n.logo.blob.size}:${n.logo.blob.type}`
  return JSON.stringify({ ...n, logo })
}

export const isDirty = (draft: BrandDraft, base: BrandDraft) => snapshot(draft) !== snapshot(base)

/* ───────────────────────── rule probes ───────────────────────── */

const probeProfile = (patch: Partial<BrandProfile>): BrandProfile => ({
  id: 'probe',
  name: 'probe',
  tone: '',
  rules: [],
  bannedWords: [],
  facts: [],
  restrictions: [],
  requireHumanApproval: false,
  ...patch,
})

/**
 * Does the guardrail checker actually parse something enforceable out of this free-text line?
 * (quoted phrases, "never say X, Y" lists, and for restrictions also topic keywords). Otherwise the line is only
 * sent to the creature as an instruction. Over-blocking is GUARD's chosen failure mode, so this stays honest.
 */
export function isEnforced(text: string, kind: 'rules' | 'restrictions'): boolean {
  if (!squash(text)) return false
  const p = getPolicy(probeProfile({ [kind]: [text] }))
  return p.restricted !== null || p.strict.size > 0
}

/** A phrase that GUARD would parse as a ban ("No added nonsense") cannot be an approved phrase. */
export function approvedPhraseProblem(phrase: string, others: readonly string[] = []): string | null {
  const p = squash(stripQuotes(phrase))
  if (!p) return 'Type a phrase first.'
  if (p.length > LIMITS.phrase) return `Keep a phrase to ${LIMITS.phrase} characters or fewer.`
  if (p.includes(';')) return 'A phrase cannot contain a semicolon.'
  if (others.some((o) => squash(o).toLowerCase() === p.toLowerCase())) return 'Already on the list.'
  const probe = getPolicy(probeProfile({ rules: [derivedPhraseRule([p])] }))
  if (probe.restricted !== null) return 'That phrase reads like a ban ("No..." or "Never..."). Put it under Claims and topics to avoid instead.'
  return null
}

/* ───────────────────────── validation ───────────────────────── */

export function validateDraft(draft: BrandDraft): Problem[] {
  const out: Problem[] = []
  const add = (fieldId: string, section: SectionId, message: string) => out.push({ fieldId, section, message })
  const name = squash(draft.name)
  if (!name) add('brand-name', 'identity', 'Brand name is required.')
  else if (name.length > LIMITS.name) add('brand-name', 'identity', `Brand name must be ${LIMITS.name} characters or fewer.`)
  if (!isHex(draft.primary)) add('brand-primary-hex', 'identity', 'Primary colour must be a hex value such as #B6FF3B.')
  if (!isHex(draft.secondary)) add('brand-secondary-hex', 'identity', 'Secondary colour must be a hex value such as #8B5CF6.')
  if (squash(draft.tone).length > LIMITS.tone) add('brand-tone', 'voice', `Tone must be ${LIMITS.tone} characters or fewer.`)
  if (squash(draft.tagline).length > LIMITS.tagline) add('brand-tagline', 'endcard', `Tagline must be ${LIMITS.tagline} characters or fewer.`)
  if (squash(draft.cta).length > LIMITS.cta) add('brand-cta', 'endcard', `Button text must be ${LIMITS.cta} characters or fewer.`)

  const phrases = uniqueCI(draft.approvedPhrases, LIMITS.phrases, LIMITS.phrase, (s) => squash(stripQuotes(s)))
  phrases.forEach((p, i) => {
    const problem = approvedPhraseProblem(p, phrases.slice(0, i))
    if (problem && problem !== 'Already on the list.') add('brand-phrase-input', 'voice', `Approved phrase "${p}": ${problem}`)
  })
  if (phrases.length && derivedPhraseRule(phrases).length > LIMITS.rule) {
    add('brand-phrase-input', 'voice', `Approved phrases are too long together. Keep them under ${LIMITS.rule - PHRASE_PREFIX.length} characters in total.`)
  }
  if (draft.rules.map(squash).filter(Boolean).length > userRuleCap(phrases.length)) {
    add('brand-rule-add', 'voice', `Voice rules are limited to ${userRuleCap(phrases.length)} while approved phrases are in use.`)
  }

  draft.facts.forEach((f, i) => {
    const key = squash(f.key)
    const value = squash(f.value)
    if (!key && !value) return
    if (!key) add(`fact-key-${i}`, 'facts', `Fact ${i + 1} needs a name, for example "Allergens".`)
    else if (key.length > LIMITS.factKey) add(`fact-key-${i}`, 'facts', `Fact ${i + 1} name must be ${LIMITS.factKey} characters or fewer.`)
    if (!value) add(`fact-value-${i}`, 'facts', `Fact ${i + 1} needs a value.`)
    else if (value.length > LIMITS.factValue) add(`fact-value-${i}`, 'facts', `Fact ${i + 1} value must be ${LIMITS.factValue} characters or fewer.`)
  })

  if (out.length === 0) {
    const r = BrandProfile.safeParse(toBrandProfile(draft))
    if (!r.success) {
      const issue = r.error.issues[0]
      add('brand-name', 'identity', `The brand could not be saved: ${issue?.path.join('.') || 'profile'} ${issue?.message ?? 'is invalid'}.`)
    }
  }
  return out
}
