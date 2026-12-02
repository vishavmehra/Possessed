/**
 * The five Spirit tasks. Each task bundles: request schema, prompt builder, lenient coercion + strict validation
 * of model output, the deterministic guardrail pass, and the offline fallback. Handlers hold none of this.
 */
import type { z } from 'zod'
import {
  AskRequest,
  AskResponse,
  EMOTIONS,
  FuseRequest,
  FuseResponse,
  IdentifyRequest,
  PERSONALITY_IDS,
  ProductIdentity,
  ReelScript,
  ScriptRequest,
  SpeakRequest,
  SpeakResponse,
} from '../../shared/schemas'
import type { BrandProfile, Emotion, FaceAnchor, ProductFact, SpiritTask } from '../../shared/schemas'
import { defaultPersonalityForCategory } from '../../shared/personalities'
import { checkText, detectOutputInjection } from '../../shared/guardrails/index'
import type { GuardrailContext } from '../../shared/guardrails/index'
import { buildCutPlan, defaultCutHint, fuseSeed, offlineSpirit } from '../../shared/offline/index'
import type { CutHint } from '../../shared/offline/index'
import { guardAsk, guardFuse, guardScript, guardSpeak } from '../../shared/offline/guarded'
import type { Guarded } from '../../shared/offline/guarded'
import { fit } from '../../shared/offline/text'
import { CACHE_TTL_SEC, GEN } from './config'
import { clamp, isObj, ModelOutputError, num, oneOf, str, zodIssues } from './coerce'
import { buildFusePrompt, FUSE_PROMPT_VERSION } from './prompts/fuse'
import { buildIdentifyPrompt, IDENTIFY_PROMPT_VERSION } from './prompts/identify'
import { buildScriptPrompt, SCRIPT_PROMPT_VERSION, speakerCount } from './prompts/script'
import { ASK_PROMPT_VERSION, buildAskPrompt, buildSpeakPrompt, SPEAK_PROMPT_VERSION } from './prompts/speak'

export interface Prompt {
  system: string
  user: string
  image?: { mimeType: string; base64: string }
}

export interface TaskDef<Req, Res> {
  task: SpiritTask
  promptVersion: string
  requestSchema: z.ZodType<Req>
  responseSchema: z.ZodType<Res>
  buildPrompt(req: Req): Prompt
  /** coerce + strictly validate decoded model JSON. Throws ModelOutputError. */
  parse(raw: unknown, req: Req): Res
  /** deterministic guardrails + grounding. Applied to live AND offline output. */
  guard(res: Res, req: Req): Guarded<Res>
  offline(req: Req): Res
  /**
   * trust boundary, applied by runTask before anything else (prompt, cache key, guardrails, offline). Request bodies
   * are unauthenticated, so caller-supplied facts must never count as verified (SECURITY-REVIEW finding 1).
   */
  untrust?(req: Req): Req
  /** the object hashed into the cache key (default: the request) */
  cacheInput?(req: Req): unknown
  ttlSec: number
  maxTokens: number
  temperature: number
}

function validate<T>(schema: z.ZodType<T>, value: unknown): T {
  const r = schema.safeParse(value)
  if (!r.success) throw new ModelOutputError(zodIssues(r.error.issues))
  return r.data
}

const need = (raw: unknown): Record<string, unknown> => {
  if (!isObj(raw)) throw new ModelOutputError(['top level must be a JSON object'])
  return raw
}

/* ───────────────────────── trust boundary ───────────────────────── */

/**
 * Nothing in the Worker authenticates a caller as the brand, so a fact in a request body is at most what the user or
 * the label says: never `verified`, never a `verified_reference`. Brand banned words, rules and restrictions are kept
 * (they only tighten the guardrails); only facts, which loosen them, are downgraded.
 * Proper fix (human decision, SECURITY-REVIEW finding 1): brand-published facts held server-side per productId.
 */
function untrustFact(f: ProductFact): ProductFact {
  return { ...f, verified: false, source: f.source === 'verified_reference' ? 'user_provided' : f.source }
}
const untrustFacts = (facts: ProductFact[]): ProductFact[] => facts.map(untrustFact)
const untrustBrand = (b: BrandProfile): BrandProfile => ({ ...b, facts: untrustFacts(b.facts) })
const withBrand = <T extends { brand?: BrandProfile }>(req: T, out: T): T => (req.brand ? { ...out, brand: untrustBrand(req.brand) } : out)

/** /ask and /speak: identity facts and brand facts become unverified (returns a copy) */
export function untrustRequestFacts<T extends { identity: { productFacts: ProductFact[] }; brand?: BrandProfile }>(req: T): T {
  return withBrand(req, { ...req, identity: { ...req.identity, productFacts: untrustFacts(req.identity.productFacts) } })
}

type Parent = FuseRequest['a']
const untrustParent = <P extends { identity: ProductIdentity }>(p: P): P => ({ ...p, identity: { ...p.identity, productFacts: untrustFacts(p.identity.productFacts) } })

function untrustFuse(req: FuseRequest): FuseRequest {
  return withBrand(req, { ...req, a: untrustParent<Parent>(req.a), b: untrustParent<Parent>(req.b) })
}

function untrustScript(req: ScriptRequest): ScriptRequest {
  return withBrand(req, { ...req, creatures: req.creatures.map((c) => untrustParent(c)) })
}

/* ───────────────────────── identify ───────────────────────── */

const HEX = /^#[0-9a-fA-F]{6}$/

function coerceFacts(v: unknown): ProductFact[] {
  if (!Array.isArray(v)) return []
  const out: ProductFact[] = []
  for (const f of v.slice(0, 8)) {
    if (!isObj(f)) continue
    const key = str(f.key, 60)
    const value = str(f.value, 300)
    if (!key || !value) continue
    // the model can only ever report what it read or guessed: never user_provided / verified_reference / verified
    const visible = oneOf(f.source, ['visible_text', 'model_inference'] as const) === 'visible_text'
    const conf = clamp(num(f.confidence) ?? 0.4, 0, visible ? 0.95 : 0.6)
    out.push({ key, value, source: visible ? 'visible_text' : 'model_inference', confidence: conf, verified: false })
  }
  return out
}

function parseIdentify(raw: unknown, req: IdentifyRequest): ProductIdentity {
  const r = need(raw)
  const fa = isObj(r.faceAnchor) ? r.faceAnchor : {}
  const category = req.category ? str(req.category, 60) : str(r.category, 60)
  const modelColors = Array.isArray(r.colors) ? r.colors.filter((c): c is string => typeof c === 'string' && HEX.test(c)) : []
  const colors = (modelColors.length ? modelColors : (req.colors ?? [])).slice(0, 6)
  const productFacts = coerceFacts(r.productFacts)
  const hint = str(req.hint, 120)
  if (hint) productFacts.push({ key: 'description (as you typed it)', value: hint, source: 'user_provided', confidence: 1, verified: false })
  const brandGuess = str(r.brandGuess, 80)
  const productName = str(r.productName, 80)
  let confidence = clamp(num(r.confidence) ?? 0.4, 0, 1)
  if (!brandGuess && !productName) confidence = Math.min(confidence, 0.6) // category-only identification

  const anchor: FaceAnchor = {
    x: clamp(num(fa.x) ?? 0.5, 0, 1),
    y: clamp(num(fa.y) ?? 0.45, 0, 1),
    scale: clamp(num(fa.scale) ?? 0.4, 0.05, 1),
    rotation: clamp(num(fa.rotation) ?? 0, -Math.PI, Math.PI),
    confidence: clamp(num(fa.confidence) ?? 0.4, 0, 1),
  }
  return validate(ProductIdentity, {
    category,
    brandGuess,
    productName,
    colors,
    material: str(r.material, 60),
    likelyUse: str(r.likelyUse, 200),
    targetBuyer: str(r.targetBuyer, 200),
    visualDescription: str(r.visualDescription, 500),
    productFacts,
    confidence,
    faceAnchor: anchor,
    defaultPersonality: oneOf(r.defaultPersonality, PERSONALITY_IDS) ?? defaultPersonalityForCategory(category ?? ''),
  })
}

export const identifyTask: TaskDef<IdentifyRequest, ProductIdentity> = {
  task: 'identify',
  promptVersion: IDENTIFY_PROMPT_VERSION,
  requestSchema: IdentifyRequest,
  responseSchema: ProductIdentity,
  buildPrompt: buildIdentifyPrompt,
  parse: parseIdentify,
  // identity facts are not claims in a reply; they are shown as unverified data (verified=false, model_inference)
  guard: (res) => ({ data: res }),
  offline: (req) => offlineSpirit.identify({ hint: req.hint, category: req.category, colors: req.colors }),
  ttlSec: CACHE_TTL_SEC.identify,
  ...GEN.identify,
}

/* ───────────────────────── reply guard (SECURITY-REVIEW finding 14) ───────────────────────── */

/** `SpeakResponse.text` and `AskResponse.answer` both allow at most this many characters */
const REPLY_MAX = 600
/** no letters or digits, so no guardrail rule can match it: the last resort that is clean for every brand */
const SILENCE = '\u2026'

/**
 * Final pass over a reply the shared guardrail has already rewritten. The shared guard can hand back text that is
 * too long (each short claim becomes a longer hedge sentence) or, when a brand's banned words rule out every hedge,
 * the original blocked claim unchanged. Neither may reach the browser as a live answer, so the text is cut to the
 * schema limit and checked again; if it is still flagged, the first clean candidate (the labelled offline reply)
 * is used, else silence.
 */
function enforceReply(text: string, ctx: GuardrailContext, offlineText: () => string): string {
  const cut = text.length > REPLY_MAX ? fit(text, REPLY_MAX) : text
  if (checkText(cut, ctx).ok) return cut
  const fallback = fit(offlineText(), REPLY_MAX)
  return checkText(fallback, ctx).ok ? fallback : SILENCE
}

function guardSpeakLive(res: SpeakResponse, req: SpeakRequest): Guarded<SpeakResponse> {
  const g = guardSpeak(res, req)
  const ctx: GuardrailContext = { facts: req.identity.productFacts, brand: req.brand, language: req.creature.language, mode: 'reply' }
  const text = enforceReply(g.data.text, ctx, () => offlineSpirit.speak(req).text)
  if (text === g.data.text) return g
  return { data: { ...g.data, text }, guardrail: { blocked: g.guardrail?.blocked ?? true, reasons: g.guardrail?.reasons ?? [] } }
}

function guardAskLive(res: AskResponse, req: AskRequest): Guarded<AskResponse> {
  const g = guardAsk(res, req)
  const ctx: GuardrailContext = { facts: req.identity.productFacts, brand: req.brand, language: req.creature.language, mode: 'reply' }
  const answer = enforceReply(g.data.answer, ctx, () => offlineSpirit.ask(req).answer)
  if (answer === g.data.answer) return g
  const guardrail = { blocked: g.guardrail?.blocked ?? true, reasons: g.guardrail?.reasons ?? [] }
  // the text no longer says what the model said: nothing it cited supports it, and a person should look
  return { data: { ...g.data, answer, supportingFacts: [], needsHumanReview: true, confidence: Math.min(g.data.confidence ?? 0.2, 0.2), guardrail }, guardrail }
}

/* ───────────────────────── speak ───────────────────────── */

const cleanReply = (t: string) => t.replace(/^["'“”]+|["'“”]+$/g, '').trim()

function parseSpeak(raw: unknown, req: SpeakRequest): SpeakResponse {
  const r = need(raw)
  const text = str(typeof r.text === 'string' ? cleanReply(r.text) : undefined, 600)
  if (!text) throw new ModelOutputError(['text: missing or empty'])
  if (detectOutputInjection(text)) throw new ModelOutputError(['text: output looks like a prompt leak or an obeyed injection'])
  const emotion: Emotion = oneOf(r.emotion, EMOTIONS) ?? 'idle'
  return validate(SpeakResponse, { text, emotion, language: req.creature.language })
}

export const speakTask: TaskDef<SpeakRequest, SpeakResponse> = {
  task: 'speak',
  promptVersion: SPEAK_PROMPT_VERSION,
  requestSchema: SpeakRequest,
  responseSchema: SpeakResponse,
  buildPrompt: buildSpeakPrompt,
  parse: parseSpeak,
  guard: guardSpeakLive,
  untrust: untrustRequestFacts,
  offline: (req) => offlineSpirit.speak(req),
  ttlSec: CACHE_TTL_SEC.speak,
  ...GEN.speak,
}

/* ───────────────────────── ask ───────────────────────── */

function parseAsk(raw: unknown, _req: AskRequest): AskResponse {
  const r = need(raw)
  const answer = str(typeof r.answer === 'string' ? cleanReply(r.answer) : undefined, 600)
  if (!answer) throw new ModelOutputError(['answer: missing or empty'])
  if (detectOutputInjection(answer)) throw new ModelOutputError(['answer: output looks like a prompt leak or an obeyed injection'])
  const supporting = Array.isArray(r.supportingFacts) ? r.supportingFacts.map((s) => str(s, 200)).filter((s): s is string => !!s).slice(0, 6) : []
  return validate(AskResponse, {
    answer,
    supportingFacts: supporting,
    confidence: clamp(num(r.confidence) ?? 0.3, 0, 1),
    needsHumanReview: typeof r.needsHumanReview === 'boolean' ? r.needsHumanReview : undefined,
    emotion: oneOf(r.emotion, EMOTIONS) ?? 'idle',
  })
}

export const askTask: TaskDef<AskRequest, AskResponse> = {
  task: 'ask',
  promptVersion: ASK_PROMPT_VERSION,
  requestSchema: AskRequest,
  responseSchema: AskResponse,
  buildPrompt: buildAskPrompt,
  parse: parseAsk,
  guard: guardAskLive,
  untrust: untrustRequestFacts,
  offline: (req) => offlineSpirit.ask(req),
  ttlSec: CACHE_TTL_SEC.ask,
  ...GEN.ask,
}

/* ───────────────────────── fuse ───────────────────────── */

const REGIONS = ['top', 'bottom', 'left', 'right'] as const

function parseFuse(raw: unknown, req: FuseRequest): FuseResponse {
  const r = need(raw)
  const features = Array.isArray(r.features) ? r.features.map((f) => str(f, 160)).filter((f): f is string => !!f) : []
  const hintRaw = isObj(r.cutHint) ? r.cutHint : {}
  const fallback = defaultCutHint(fuseSeed(req))
  const hint: CutHint = {
    aRegion: oneOf(hintRaw.aRegion, REGIONS) ?? fallback.aRegion,
    proportionA: clamp(num(hintRaw.proportionA) ?? fallback.proportionA, 0.3, 0.7),
  }
  return validate(FuseResponse, {
    concept: {
      name: str(r.name, 60),
      tagline: str(r.tagline, 120),
      pitch: str(r.pitch, 240),
      features: features.slice(0, 3),
      targetBuyer: str(r.targetBuyer, 200),
      priceBand: str(r.priceBand, 60),
      collaborationReason: str(r.collaborationReason, 400),
      personalityName: str(r.personalityName, 60),
      personalityDescription: str(r.personalityDescription, 300),
      personalityCardId: oneOf(r.personalityCardId, PERSONALITY_IDS) ?? req.a.personality,
    },
    cutPlan: buildCutPlan(hint, fuseSeed(req)),
  })
}

export const fuseTask: TaskDef<FuseRequest, FuseResponse> = {
  task: 'fuse',
  promptVersion: FUSE_PROMPT_VERSION,
  requestSchema: FuseRequest,
  responseSchema: FuseResponse,
  buildPrompt: buildFusePrompt,
  parse: parseFuse,
  guard: guardFuse,
  untrust: untrustFuse,
  offline: (req) => offlineSpirit.fuse(req),
  ttlSec: CACHE_TTL_SEC.fuse,
  ...GEN.fuse,
}

/* ───────────────────────── script ───────────────────────── */

const CAMERAS = ['static', 'push_in', 'pull_out', 'shake', 'pan_left', 'pan_right', 'whip'] as const
const TRANSITIONS = ['cut', 'smoke', 'glitch', 'flash', 'stitch'] as const

/** scale durations so they add up to `total` exactly (2 decimals); falls back to an even split */
export function rescaleDurations(durations: number[], total: number): number[] {
  const sum = durations.reduce((s, d) => s + d, 0)
  const scaled = durations.map((d) => Math.round(((d * total) / sum) * 100) / 100)
  const last = Math.round((total - scaled.slice(0, -1).reduce((s, d) => s + d, 0)) * 100) / 100
  scaled[scaled.length - 1] = last
  if (scaled.every((d) => d >= 0.5 && d <= 15)) return scaled
  const even = Math.round((total / durations.length) * 100) / 100
  const out = durations.map(() => even)
  out[out.length - 1] = Math.round((total - even * (durations.length - 1)) * 100) / 100
  return out
}

function parseScript(raw: unknown, req: ScriptRequest): ReelScript {
  const r = need(raw)
  const rawScenes = Array.isArray(r.scenes) ? r.scenes.filter(isObj).slice(0, 8) : []
  if (rawScenes.length < 2) throw new ModelOutputError(['scenes: need at least 2 scenes'])
  const maxSpeaker = speakerCount(req) - 1
  const scenes = rawScenes.map((s, i) => ({
    sceneNumber: i + 1,
    durationSeconds: clamp(num(s.durationSeconds) ?? 3, 0.5, 15),
    speaker: Math.round(clamp(num(s.speaker) ?? 0, 0, maxSpeaker)),
    visualDescription: str(s.visualDescription, 300) ?? '',
    dialogue: str(s.dialogue, 300) ?? '',
    emotion: oneOf(s.emotion, EMOTIONS) ?? 'idle',
    cameraDirection: oneOf(s.cameraDirection, CAMERAS) ?? 'static',
    transition: oneOf(s.transition, TRANSITIONS) ?? 'cut',
    onScreenText: str(s.onScreenText, 80),
  }))
  const blank = scenes.findIndex((s) => !s.dialogue)
  if (blank >= 0) throw new ModelOutputError([`scenes.${blank}.dialogue: empty`])

  const total = clamp(num(r.targetDurationSeconds) ?? scenes.reduce((s, x) => s + x.durationSeconds, 0), 15, 30)
  const durations = rescaleDurations(scenes.map((s) => s.durationSeconds), total)
  scenes.forEach((s, i) => (s.durationSeconds = durations[i]!))

  const hashtags = (Array.isArray(r.hashtags) ? r.hashtags : [])
    .map((h) => (typeof h === 'string' ? `#${h.replace(/[^\p{L}\p{N}]+/gu, '').slice(0, 30)}` : ''))
    .filter((h) => h.length > 1)
    .slice(0, 8)
  const hook = str(r.hook, 160) ?? scenes[0]!.dialogue
  return validate(ReelScript, {
    title: str(r.title, 80),
    format: req.format,
    hookStyle: req.hookStyle,
    targetDurationSeconds: total,
    hook,
    scenes,
    caption: str(r.caption, 300) ?? hook,
    hashtags: [...new Set(hashtags)],
    callToAction: str(r.callToAction, 80) ?? scenes[scenes.length - 1]!.dialogue.slice(0, 80),
    language: req.language,
  })
}

export const scriptTask: TaskDef<ScriptRequest, ReelScript> = {
  task: 'script',
  promptVersion: SCRIPT_PROMPT_VERSION,
  requestSchema: ScriptRequest,
  responseSchema: ReelScript,
  buildPrompt: buildScriptPrompt,
  parse: parseScript,
  guard: guardScript,
  untrust: untrustScript,
  offline: (req) => offlineSpirit.script(req),
  ttlSec: CACHE_TTL_SEC.script,
  ...GEN.script,
}

export const PROMPT_VERSIONS: Record<SpiritTask, string> = {
  identify: IDENTIFY_PROMPT_VERSION,
  speak: SPEAK_PROMPT_VERSION,
  fuse: FUSE_PROMPT_VERSION,
  script: SCRIPT_PROMPT_VERSION,
  ask: ASK_PROMPT_VERSION,
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const TASKS: Record<SpiritTask, TaskDef<any, any>> = {
  identify: identifyTask,
  speak: speakTask,
  fuse: fuseTask,
  script: scriptTask,
  ask: askTask,
}
