/**
 * Deterministic guardrail pass over generated text (docs/16 §14, CLAUDE §11.2). Applied by the Worker to every
 * live model output AND by the browser client to offline output, so a claim can never reach the UI unchecked.
 *
 * Wraps `checkText` from ../guardrails (GUARD agent). Contract used here:
 *   checkText(text, { facts, brand?, language, mode }) => { ok, blocked, reasons, safeText }
 */
import { checkText } from '../guardrails/index'
import type { AskRequest, AskResponse, BrandProfile, FuseRequest, FuseResponse, Language, ProductFact, ReelScript, ScriptRequest, SpeakRequest, SpeakResponse } from '../schemas'
import { offlineFuse } from './fuse'
import { fit } from './text'

export interface GuardInfo {
  blocked: boolean
  reasons: string[]
}

export interface Guarded<T> {
  data: T
  /** present only when at least one text was rewritten or blocked */
  guardrail?: GuardInfo
}

interface Acc {
  changed: boolean
  blocked: boolean
  reasons: string[]
}
const newAcc = (): Acc => ({ changed: false, blocked: false, reasons: [] })
const info = (a: Acc): GuardInfo | undefined => (a.changed ? { blocked: a.blocked, reasons: a.reasons } : undefined)

function run(text: string, acc: Acc, facts: ProductFact[], brand: BrandProfile | undefined, language: Language, mode: 'reply' | 'marketing'): string {
  if (!text) return text
  const r = checkText(text, { facts, brand, language, mode })
  if (r.ok) return text
  acc.changed = true
  acc.blocked = acc.blocked || r.blocked
  for (const reason of r.reasons) if (!acc.reasons.includes(reason)) acc.reasons.push(reason)
  return r.safeText
}

export function guardSpeak(res: SpeakResponse, req: SpeakRequest): Guarded<SpeakResponse> {
  const acc = newAcc()
  const text = run(res.text, acc, req.identity.productFacts, req.brand, req.creature.language, 'reply')
  return { data: { ...res, text: text || res.text }, guardrail: info(acc) }
}

/** keep only supporting facts that really exist in the supplied facts (key or value substring match) */
export function groundSupportingFacts(supporting: string[] | undefined, facts: ProductFact[]): string[] {
  const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim()
  const hay = facts.map((f) => ({ k: norm(f.key), v: norm(f.value), kv: norm(`${f.key}: ${f.value}`) }))
  return (supporting ?? []).filter((s) => {
    const n = norm(s)
    return n.length > 0 && hay.some((h) => h.kv.includes(n) || n.includes(h.kv) || (n.length >= 3 && (h.v.includes(n) || n.includes(h.v) || h.k === n)))
  })
}

export function guardAsk(res: AskResponse, req: AskRequest): Guarded<AskResponse> {
  const acc = newAcc()
  const facts = [...req.identity.productFacts, ...(req.brand?.facts ?? [])]
  const answer = run(res.answer, acc, req.identity.productFacts, req.brand, req.creature.language, 'reply')
  // the model must not cite facts that were not supplied
  const supporting = groundSupportingFacts(res.supportingFacts, facts)
  const dropped = (res.supportingFacts?.length ?? 0) - supporting.length
  const out: AskResponse = { ...res, answer: answer || res.answer, supportingFacts: supporting }
  if (acc.changed) {
    out.needsHumanReview = true
    out.confidence = Math.min(res.confidence ?? 0.3, 0.3)
    if (acc.blocked) out.supportingFacts = []
    out.guardrail = { blocked: acc.blocked, reasons: acc.reasons }
  } else if (dropped > 0) {
    out.needsHumanReview = true
    out.confidence = Math.min(res.confidence ?? 0.5, 0.5)
  }
  // an answer that cites no supplied fact is ungrounded by definition: never present it as confident
  if ((out.supportingFacts?.length ?? 0) === 0 && (out.confidence ?? 0.2) > 0.2) {
    out.needsHumanReview = true
    out.confidence = 0.2
  }
  return { data: out, guardrail: info(acc) }
}

const PRICE_TIERS: Array<[RegExp, string]> = [
  [/budget|cheap|low|afford|value|economy|entry/i, 'Budget-friendly (concept estimate)'],
  [/premium|luxur|high|expens|top|flagship|elite/i, 'Premium (concept estimate)'],
]

/**
 * The fusion "indicative price band" (CLAUDE §3.3) conflicts with the price-claim ban (CLAUDE §11.2). Decision:
 * only a coarse tier label is ever emitted, never a number or currency.
 */
export function normalizePriceBand(raw: string): string {
  for (const [re, label] of PRICE_TIERS) if (re.test(raw) && !/\d|[$€£₹]/.test(raw)) return label
  return 'Mid-range (concept estimate)'
}

export function guardFuse(res: FuseResponse, req: FuseRequest): Guarded<FuseResponse> {
  const acc = newAcc()
  const facts = [...req.a.identity.productFacts, ...req.b.identity.productFacts]
  const lang: Language = 'en'
  const c = res.concept
  const nameAcc = newAcc()
  const checkedName = run(c.name, nameAcc, facts, req.brand, lang, 'marketing')
  // a flagged name is replaced by the deterministic one rather than by a hedge sentence
  const name = nameAcc.changed ? offlineFuse(req).concept.name : checkedName
  if (nameAcc.changed) {
    acc.changed = true
    acc.reasons.push(...nameAcc.reasons.filter((r) => !acc.reasons.includes(r)))
  }
  const g = (t: string) => fit(run(t, acc, facts, req.brand, lang, 'marketing'), 400)
  const concept = {
    ...c,
    name,
    tagline: fit(g(c.tagline), 120),
    pitch: fit(g(c.pitch), 240),
    features: c.features.map((f) => fit(g(f), 160)) as [string, string, string],
    targetBuyer: fit(g(c.targetBuyer), 200),
    priceBand: normalizePriceBand(c.priceBand),
    collaborationReason: fit(g(c.collaborationReason), 400),
    personalityName: fit(g(c.personalityName), 60),
    personalityDescription: fit(g(c.personalityDescription), 300),
  }
  return { data: { ...res, concept }, guardrail: info(acc) }
}

export function guardScript(res: ReelScript, req: ScriptRequest): Guarded<ReelScript> {
  const acc = newAcc()
  const facts = req.creatures.flatMap((c) => c.identity.productFacts)
  const lang = req.language
  const g = (t: string, max: number) => fit(run(t, acc, facts, req.brand, lang, 'marketing'), max)
  const out: ReelScript = {
    ...res,
    title: g(res.title, 80),
    hook: g(res.hook, 160),
    caption: g(res.caption, 300),
    callToAction: g(res.callToAction, 80),
    scenes: res.scenes.map((s) => ({
      ...s,
      dialogue: g(s.dialogue, 300),
      onScreenText: s.onScreenText ? g(s.onScreenText, 80) : s.onScreenText,
    })),
  }
  return { data: out, guardrail: info(acc) }
}
