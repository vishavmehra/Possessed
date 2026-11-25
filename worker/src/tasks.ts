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
import type { Emotion, FaceAnchor, ProductFact, SpiritTask } from '../../shared/schemas'
import { defaultPersonalityForCategory } from '../../shared/personalities'
import { detectOutputInjection } from '../../shared/guardrails/index'
import { buildCutPlan, defaultCutHint, fuseSeed, offlineSpirit } from '../../shared/offline/index'
import type { CutHint } from '../../shared/offline/index'
import { guardAsk, guardFuse, guardScript, guardSpeak } from '../../shared/offline/guarded'
import type { Guarded } from '../../shared/offline/guarded'
import { CACHE_TTL_SEC, GEN } from './config'
import { clamp, isObj, ModelOutputError, num, oneOf, str, zodIssues } from './coerce'
import { buildFusePrompt, FUSE_PROMPT_VERSION } from './prompts/fuse'
import { buildIdentifyPrompt, IDENTIFY_PROMPT_VERSION } from './prompts/identify'
import { buildScriptPrompt, SCRIPT_PROMPT_VERSION } from './prompts/script'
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
  guard: guardSpeak,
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
  guard: guardAsk,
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
  const maxSpeaker = req.creatures.length - 1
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
