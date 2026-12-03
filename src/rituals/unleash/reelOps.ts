/**
 * Pure reel-script operations for the Unleash screen (DOM-free, unit-tested in reelOps.test.ts).
 *  - composeBrief: Ouija message + optional brief fields -> one sanitised brief string for spirit.script
 *  - graftHook: swap the opening (hook, hook style, scene 1 line, caption prefix) and keep the body identical
 *  - guardScript / setLine: every user-visible string goes through the marketing guardrail before it can render
 */
import { z } from 'zod'
import { checkText, sanitizeUserInput } from '@shared/guardrails'
import { offlineScript } from '@shared/offline'
import { newbornBrief, parseNewborn, type Newborn } from '@shared/offline/script'
import {
  HOOK_STYLES,
  HookStyle as HookStyleSchema,
  Language as LanguageSchema,
  ReelFormat as ReelFormatSchema,
  ReelScript,
  type BrandProfile,
  type Creature,
  type HookStyle,
  type Language,
  type Product,
  type ProductFact,
  type ReelFormat,
  type ReelScene,
  type ScriptRequest,
} from '@shared/schemas'

export const BRIEF_MAX = 280
export const LINE_MAX = 300

/* ───────────────────────── brief ───────────────────────── */

export interface BriefFields {
  message: string
  audience: string
  tone: string
  cta: string
}

export const EMPTY_BRIEF: BriefFields = { message: '', audience: '', tone: '', cta: '' }

/**
 * Folds the brief into the only free-text field ScriptRequest has. Empty fields are omitted; result <= 600 chars.
 * `extra` is a brief that arrived from another screen (Whispers); it follows the user's own words.
 */
export function composeBrief(b: BriefFields, extra?: string): { text: string | undefined; flags: string[] } {
  const parts = [
    b.message.trim(),
    b.audience.trim() && `Audience: ${b.audience.trim()}`,
    b.tone.trim() && `Tone: ${b.tone.trim()}`,
    b.cta.trim() && `Call to action: ${b.cta.trim()}`,
    extra?.trim(),
  ].filter(Boolean)
  if (parts.length === 0) return { text: undefined, flags: [] }
  const s = sanitizeUserInput(parts.join('; ').slice(0, 600))
  return { text: s.text.slice(0, 600) || undefined, flags: s.flags }
}

/* ───────────────────────── hooks ───────────────────────── */

/**
 * The three hook calls return three whole scripts; only the opening of the chosen one is used, so the body
 * (scenes 2..n, hashtags, CTA, title) never changes when the user compares hooks.
 */
export function graftHook(base: ReelScript, variant: ReelScript): ReelScript {
  const [first, ...rest] = base.scenes
  const opening = variant.scenes[0]?.dialogue ?? variant.hook
  const caption = base.caption.startsWith(base.hook) ? (variant.hook + base.caption.slice(base.hook.length)).slice(0, LINE_MAX) : base.caption
  return {
    ...base,
    hook: variant.hook,
    hookStyle: variant.hookStyle,
    caption,
    scenes: first ? [{ ...first, dialogue: opening }, ...rest] : base.scenes,
  }
}

/* ───────────────────────── request + sample ───────────────────────── */

/**
 * One ScriptRequest. Most formats: the first two entries. Fusion Birth (`newborn` given): `entries` is the cast
 * [parent A, parent B, newborn] or just [newborn] when the parents are gone from the Crypt. The request carries the
 * parents as its two creatures and the newborn as a marker line in the brief (shared/offline/script.ts newbornBrief).
 * A fusion is a concept, not a product: no creature in its request carries any product fact.
 */
export function scriptRequestFor(
  entries: { creature: Creature; product: Product }[],
  o: { format: ReelFormat; hookStyle: HookStyle; language: Language; brief?: string; brand?: BrandProfile; newborn?: Newborn },
): ScriptRequest {
  const fusion = o.format === 'fusion_birth' && !!o.newborn
  const cast = fusion ? (entries.length >= 3 ? entries.slice(0, 2) : entries.slice(-1)) : entries.slice(0, 2)
  return {
    format: o.format,
    hookStyle: o.hookStyle,
    language: o.language,
    creatures: cast.map((e) => ({
      name: e.creature.name,
      personality: e.creature.personalityCardId,
      identity: { ...e.product.identity, productFacts: fusion ? [] : factsOf(e.product).slice(0, 30) },
    })),
    brief: fusion ? withNewbornBrief(o.brief, o.newborn!) : o.brief,
    brand: o.brand,
  }
}

/** The newborn marker line first, then as much of the owner's own brief as the 600-character field has room for. */
export function withNewbornBrief(brief: string | undefined, n: Newborn): string {
  const marker = newbornBrief(n)
  const rest = (brief ?? '').trim().slice(0, Math.max(0, BRIEF_FIELD_MAX - marker.length - 1))
  return rest ? `${marker}\n${rest}` : marker
}
const BRIEF_FIELD_MAX = 600

/** The two parents of a fused creature when both are still in the Crypt (else null: the newborn tells it alone). */
export function parentsOfFusion<E extends { creature: Creature }>(main: E, all: readonly E[]): [E, E] | null {
  if (!main.creature.isFusion) return null
  const [x, y] = main.creature.parentCreatureIds
  if (!x || !y || x === y) return null
  const a = all.find((e) => e.creature.id === x)
  const b = all.find((e) => e.creature.id === y)
  return a && b && a.creature.id !== main.creature.id && b.creature.id !== main.creature.id ? [a, b] : null
}

/**
 * Keeps a Fusion Birth script on its stage whoever wrote it (a model may mislabel speakers): with both parents the
 * speakers before the reveal are the parents (0 or 1), the reveal is the first scene the newborn (2) speaks and it is
 * entered by the stitch, and everything after belongs to the newborn. Alone, the newborn speaks every line.
 */
export function shapeFusionScript(script: ReelScript, withParents: boolean): ReelScript {
  if (script.format !== 'fusion_birth') return script
  const n = script.scenes.length
  if (!withParents) return { ...script, scenes: script.scenes.map((s) => ({ ...s, speaker: 0 })) }
  const firstNewborn = script.scenes.findIndex((s) => s.speaker === 2)
  // never the opening scene: the hook belongs to the parents
  const reveal = Math.min(Math.max(1, firstNewborn < 0 ? n - 2 : firstNewborn), n - 1)
  return {
    ...script,
    scenes: script.scenes.map((s, i) => ({
      ...s,
      speaker: i >= reveal ? 2 : s.speaker === 1 ? 1 : s.speaker === 0 ? 0 : i % 2,
      transition: i === reveal ? 'stitch' : s.transition === 'stitch' ? 'flash' : s.transition,
    })),
  }
}

/**
 * The stage before a script exists: the deterministic offline template for this creature and format, guarded like any
 * script. The UI labels it "Sample"; it is never exported (export needs a written script).
 */
export function sampleScript(req: ScriptRequest, ctx: GuardCtx): ReelScript | null {
  try {
    // the owner's brief is for the Spirit; the sample keeps only the newborn marker, which names the star of a Fusion Birth
    const { newborn } = parseNewborn(req.brief)
    const parsed = ReelScript.safeParse(offlineScript({ ...req, brief: newborn ? newbornBrief(newborn) : undefined }))
    return parsed.success ? guardScript(parsed.data, ctx).script : null
  } catch {
    return null
  }
}

/* ───────────────────────── guardrails ───────────────────────── */

export interface GuardCtx {
  facts: ProductFact[]
  brand?: BrandProfile
  language: Language
}

export const factsOf = (...products: (Product | null | undefined)[]): ProductFact[] => {
  const seen = new Set<string>()
  const out: ProductFact[] = []
  for (const p of products) {
    for (const f of [...(p?.facts ?? []), ...(p?.identity.productFacts ?? [])]) {
      const k = `${f.key}|${f.value}`
      if (!seen.has(k)) {
        seen.add(k)
        out.push(f)
      }
    }
  }
  return out
}

const guard = (text: string, ctx: GuardCtx) => {
  const r = checkText(text, { ...ctx, mode: 'marketing' })
  return { text: r.ok ? text : r.safeText, rewritten: !r.ok }
}

export type LineKey = 'hook' | 'caption' | 'cta' | `scene:${number}`

/** Guards every string of a script. Returns the safe script and which lines were rewritten. */
export function guardScript(script: ReelScript, ctx: GuardCtx): { script: ReelScript; rewritten: LineKey[] } {
  const rewritten: LineKey[] = []
  const g = (key: LineKey, text: string) => {
    const r = guard(text, ctx)
    if (r.rewritten) rewritten.push(key)
    return r.text
  }
  const hook = g('hook', script.hook) || script.title
  const scenes = script.scenes.map((s, i) => ({
    ...s,
    dialogue: g(`scene:${i}`, s.dialogue),
    onScreenText: s.onScreenText ? guard(s.onScreenText, ctx).text.slice(0, 80) || undefined : undefined,
  }))
  return {
    script: { ...script, hook: hook.slice(0, 160), scenes, caption: g('caption', script.caption), callToAction: g('cta', script.callToAction).slice(0, 80) },
    rewritten,
  }
}

/** One edited line, guarded. Editing scene 1 while it still matches the hook moves the hook card with it. */
export function setLine(script: ReelScript, key: LineKey, raw: string, ctx: GuardCtx): { script: ReelScript; rewritten: boolean } {
  const { text, rewritten } = guard(raw.slice(0, LINE_MAX), ctx)
  if (key === 'caption') return { script: { ...script, caption: text }, rewritten }
  if (key === 'cta') return { script: { ...script, callToAction: text.slice(0, 80) }, rewritten }
  if (key === 'hook') return { script: { ...script, hook: (text || script.title).slice(0, 160) }, rewritten }
  const i = Number(key.slice(6))
  const scene = script.scenes[i]
  if (!scene) return { script, rewritten: false }
  const scenes = script.scenes.map((s, j) => (j === i ? { ...s, dialogue: text } : s))
  const hook = i === 0 && scene.dialogue === script.hook && text ? text.slice(0, 160) : script.hook
  return { script: { ...script, scenes, hook }, rewritten }
}

/* ───────────────────────── reel deck (fan-out of the hook variants) ───────────────────────── */

/** Structural view of a hook variant (matches useUnleash VariantState without importing it). */
export type VariantLike = { status: 'pending' } | { status: 'ready' } | { status: 'error'; message: string } | null | undefined

export type DeckSlot = { hook: HookStyle; status: 'ready' } | { hook: HookStyle; status: 'pending' } | { hook: HookStyle; status: 'failed'; reason: string }

export interface DeckView {
  /** one slot per hook that was asked for, in HOOK_STYLES order (stable across re-renders) */
  slots: DeckSlot[]
  ready: HookStyle[]
  failed: { hook: HookStyle; reason: string }[]
  pending: HookStyle[]
  /** the chosen hook when it is ready, else the first ready hook, else null. A failed hook is never selected. */
  selected: HookStyle | null
  /** every requested hook has landed or failed */
  settled: boolean
}

export function deckOrder(variants: Partial<Record<HookStyle, VariantLike>>, chosen: HookStyle | null | undefined): DeckView {
  const slots: DeckSlot[] = []
  for (const hook of HOOK_STYLES) {
    const v = variants[hook]
    if (!v) continue
    if (v.status === 'ready') slots.push({ hook, status: 'ready' })
    else if (v.status === 'pending') slots.push({ hook, status: 'pending' })
    else slots.push({ hook, status: 'failed', reason: v.message || 'Could not write this hook.' })
  }
  const ready = slots.filter((s) => s.status === 'ready').map((s) => s.hook)
  const failed = slots.flatMap((s) => (s.status === 'failed' ? [{ hook: s.hook, reason: s.reason }] : []))
  const pending = slots.filter((s) => s.status === 'pending').map((s) => s.hook)
  const selected = chosen && ready.includes(chosen) ? chosen : (ready[0] ?? null)
  return { slots, ready, failed, pending, selected, settled: slots.length > 0 && pending.length === 0 }
}

/* ───────────────────────── briefs that arrive from Whispers (router state) ───────────────────────── */

const FixBeat = z.enum(['hook', 'answer', 'cta'])
/** Whisper-to-Fix `ReelBrief` (shared/whispers/fix.ts). Parsed, never trusted: router state is user-controllable. */
const ReelBriefState = z.object({
  format: z.literal('customer_qa'),
  hookStyle: HookStyleSchema.catch('question'),
  language: LanguageSchema.catch('en'),
  question: z.string().min(1).max(160),
  lines: z
    .array(z.object({ beat: FixBeat, text: z.string().min(1).max(LINE_MAX), needsVerifiedFact: z.boolean().optional() }).passthrough())
    .max(12),
  onScreenText: z.string().max(80).optional(),
  callToAction: z.string().max(80).optional(),
  brief: z.string().max(600),
  requiresApproval: z.boolean().optional(),
  isDemo: z.boolean().optional(),
})
const FixState = z.object({
  reelBrief: ReelBriefState,
  creatureId: z.string().max(120).nullish(),
  productId: z.string().max(120).nullish(),
})
/** SuggestionBoard "Open in Unleash" (src/rituals/whispers/SuggestionBoard.tsx). */
const SuggestionState = z.object({
  whispersBrief: z.object({
    format: ReelFormatSchema.optional().catch(undefined),
    text: z.string().max(600),
    productId: z.string().max(120).nullish(),
    creatureId: z.string().max(120).nullish(),
  }),
})

export interface FixLines {
  hook: string
  answer: string
  cta?: string
  onScreenText?: string
  callToAction?: string
}

export interface IncomingBrief {
  source: 'whisper-fix' | 'whispers'
  format: ReelFormat | null
  language: Language | null
  /** instruction text for ScriptRequest.brief (already sanitised) */
  text: string
  creatureId: string | null
  productId: string | null
  /** the shopper question the reel answers (Whisper-to-Fix only) */
  question: string | null
  /** vetted lines the creature must say (Whisper-to-Fix only). null = the spirit writes every line. */
  lines: FixLines | null
  requiresApproval: boolean
  isDemo: boolean
}

const clean = (s: string, max: number) => sanitizeUserInput(s.slice(0, max)).text.trim().slice(0, max)

/** Router state -> a typed, sanitised brief, or null when the state is absent or malformed. */
export function parseIncomingBrief(state: unknown): IncomingBrief | null {
  const fix = FixState.safeParse(state)
  if (fix.success) {
    const r = fix.data.reelBrief
    // a line that still needs a verified fact is never spoken
    const line = (beat: 'hook' | 'answer' | 'cta') => {
      const l = r.lines.find((x) => x.beat === beat && !x.needsVerifiedFact)
      return l ? clean(l.text, LINE_MAX) : ''
    }
    const hook = line('hook').slice(0, 160)
    const answer = line('answer')
    const cta = line('cta')
    return {
      source: 'whisper-fix',
      format: 'customer_qa',
      language: r.language,
      text: clean(r.brief, 600),
      creatureId: fix.data.creatureId ?? null,
      productId: fix.data.productId ?? null,
      question: clean(r.question, 160) || null,
      lines:
        hook && answer
          ? {
              hook,
              answer,
              ...(cta ? { cta } : {}),
              ...(r.onScreenText ? { onScreenText: clean(r.onScreenText, 80) } : {}),
              ...(r.callToAction ? { callToAction: clean(r.callToAction, 80) } : {}),
            }
          : null,
      requiresApproval: r.requiresApproval === true,
      isDemo: r.isDemo !== false,
    }
  }
  const sug = SuggestionState.safeParse(state)
  if (sug.success) {
    const w = sug.data.whispersBrief
    const text = clean(w.text, 600)
    if (!text) return null
    return {
      source: 'whispers',
      format: w.format ?? null,
      language: null,
      text,
      creatureId: w.creatureId ?? null,
      productId: w.productId ?? null,
      question: null,
      lines: null,
      requiresApproval: false,
      isDemo: true,
    }
  }
  return null
}

/** Customer Q&A needs a real shopper question: it opens only with a Whisper-to-Fix brief that carries vetted lines. */
export const qaUnlocked = (b: IncomingBrief | null | undefined): boolean => !!b?.lines

const FIX_WEIGHTS = [0.3, 0.45, 0.25] as const

/**
 * A Whisper-to-Fix reel says ONLY the vetted lines: hook (the shopper question), the honest answer, the call to
 * action. The spirit's script supplies the staging (emotion, camera, transition, visuals), title and hashtags; its
 * other lines are dropped so nothing can assert the missing fact. Total scene time is kept (rounded to 0.5 s).
 * `ownHook` keeps the variant's own opening (shock/joke variants); otherwise the brief's question opens the reel.
 */
export function applyFixLines(base: ReelScript, fix: FixLines, o: { ownHook?: boolean } = {}): ReelScript {
  const n = base.scenes.length
  const first = base.scenes[0]!
  const last = base.scenes[n - 1]!
  const middle = base.scenes[n > 3 ? 2 : Math.min(1, n - 1)]!
  const total = Math.min(45, Math.max(1.5, base.scenes.reduce((s, x) => s + x.durationSeconds, 0)))
  const half = (x: number) => Math.min(15, Math.max(0.5, Math.round(x * 2) / 2))
  const d0 = half(total * FIX_WEIGHTS[0])
  const d1 = half(total * FIX_WEIGHTS[1])
  const d2 = half(total - d0 - d1)
  const hook = o.ownHook ? (first.dialogue.trim() || base.hook).slice(0, 160) : fix.hook
  const beat = (from: ReelScene, i: number, dialogue: string, durationSeconds: number, onScreenText?: string): ReelScene => ({
    ...from,
    sceneNumber: i + 1,
    speaker: 0,
    durationSeconds,
    dialogue: dialogue.slice(0, LINE_MAX),
    onScreenText: onScreenText?.slice(0, 80) || undefined,
  })
  const ctaLine = fix.cta ?? fix.callToAction ?? ''
  return {
    ...base,
    format: 'customer_qa',
    hook: (o.ownHook ? base.hook : fix.hook).slice(0, 160),
    hookStyle: o.ownHook ? base.hookStyle : 'question',
    scenes: [beat(first, 0, hook, d0), beat(middle, 1, fix.answer, d1, fix.onScreenText), beat(last, 2, ctaLine, d2)],
    caption: `${o.ownHook ? base.hook : fix.hook} ${fix.answer}`.slice(0, LINE_MAX),
    callToAction: (fix.callToAction || base.callToAction).slice(0, 80),
  }
}

/* ───────────────────────── voiced reels ───────────────────────── */

/** What is audible in a mixed track: a part whose slider is at 0% (or that has nothing to play) is not in the file. */
export interface AudioParts {
  voice: boolean
  music: boolean
  sfx: boolean
}
/** The exported file's Audio row, from what was actually mixed (never from the plan's intent). */
export const audioRowLabel = (hasAudio: boolean, p: AudioParts | null): string => {
  if (!hasAudio || !p) return hasAudio ? 'Mixed track' : 'None'
  const parts = [p.voice && 'Voice', p.music && 'Music', p.sfx && 'Effects'].filter(Boolean)
  return parts.length ? parts.join(' + ') : 'Silent'
}

/** One speaker's tuned voice (Possess sliders, rate, pitch, engine voice, cursed variant): part of voiceKey so an edit re-records. */
export const voiceIdentity = (c: Pick<Creature, 'personalityCardId' | 'sliders' | 'voiceConfig' | 'cursedVariant'>): string =>
  JSON.stringify([c.personalityCardId, c.sliders, c.voiceConfig.rate, c.voiceConfig.pitch, c.voiceConfig.engineVoice ?? '', c.cursedVariant])

/** Identity of what gets recorded: any change to a spoken line, its speaker voice, language or Midnight re-records. */
export function voiceKey(script: ReelScript, voices: readonly string[], midnight: boolean): string {
  return JSON.stringify([script.language, midnight, voices, script.scenes.map((s) => [s.speaker, s.dialogue.trim()])])
}

/* ───────────────────────── files + formatting ───────────────────────── */

const slug = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'creature'

export const reelFileName = (o: { creature: string; format: ReelFormat; hook: HookStyle; ext: 'mp4' | 'webm' }) =>
  `possessed-${slug(o.creature)}-${o.format.replace(/_/g, '-')}-${o.hook}.${o.ext}`

export const fmtSec = (ms: number) => `${(Math.max(0, ms) / 1000).toFixed(1)} S`
export const fmtClock = (ms: number) => {
  const s = Math.max(0, ms) / 1000
  return `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`
}
export const fmtBytes = (b: number) => (b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`)

export const HOOK_LABEL: Record<HookStyle, string> = { question: 'Question', shock: 'Shock', joke: 'Joke' }
export const LANGUAGE_LABEL: Record<Language, string> = { en: 'EN', hinglish: 'Hinglish', hi: 'Hindi' }

/* --------- export progress throttle --------- */

/** Minimum gap between two progress repaints of the page while frames encode. */
export const PROGRESS_REPORT_MS = 150

/**
 * Whether an export progress event should repaint the page. Always reports the first event, every stage change and
 * the last frame, so the step list and the final count are never stale; otherwise at most one per PROGRESS_REPORT_MS.
 */
export function shouldReport(
  p: { stage: string; frame: number; frames: number },
  last: { at: number; stage: string } | null,
  now: number,
): boolean {
  if (!last || last.stage !== p.stage) return true
  if (p.frames > 0 && p.frame >= p.frames) return true
  return now - last.at >= PROGRESS_REPORT_MS
}

/* --------- export gate --------- */

export interface ExportGateInput {
  script: boolean
  stale: boolean
  plan: boolean
  logoPending: boolean
  voice: 'idle' | 'checking' | 'recording' | 'ready' | 'unavailable' | 'cancelled' | 'error'
  mix: 'idle' | 'mixing' | 'ready' | 'error'
  support: { supported: boolean } | null
  running: boolean
}

/**
 * Why Export cannot start now (null = it can), and whether that is a wait that ends by itself (the creature waking, the
 * logo, the HD voice recording, the soundtrack mix). A press during such a wait queues the export instead of being
 * dropped: on a CPU-only device the voice records for minutes, and a dropped press looked like an export that never ended.
 */
export function exportGate(s: ExportGateInput): { reason: string | null; waiting: boolean } {
  const wait = (reason: string) => ({ reason, waiting: true })
  const block = (reason: string) => ({ reason, waiting: false })
  if (!s.script) return block('Write the reel first.')
  if (s.stale) return block('Your settings changed. Write the reel again first.')
  if (!s.plan) return wait('Waking the creature…')
  if (s.logoPending) return wait('Loading the brand logo…')
  if (s.voice === 'checking') return wait('Checking the HD voice…')
  if (s.voice === 'recording') return wait('Recording the creature’s lines. Stop it to export with captions only.')
  if (s.mix === 'mixing' || s.mix === 'idle') return wait('Wait for the soundtrack.')
  if (!s.support) return block('Checking the video encoder…')
  if (!s.support.supported) return block('This browser cannot encode video. Try current Chrome, Edge or Safari.')
  if (s.running) return block('Export in progress.')
  return { reason: null, waiting: false }
}

/* --------- poster frame --------- */

interface PosterGroup {
  startMs: number
  endMs: number
  words: { text: string; endMs: number }[]
}

const SENTENCE_END = /[.?!\u2026]["'\u2019\u201D)]*$/u

/**
 * The caption page a poster frame should rest on: among the pages of the first spoken scene that start while the hook
 * card is still up, the last one that ends a sentence (the line reads as finished, not "WHO IS THE"); otherwise the
 * fullest page; otherwise the first. Returns null when nothing is spoken.
 */
export function pickPosterGroup<G extends PosterGroup>(groups: readonly G[], hookEndMs: number): G | null {
  const spoken = groups.filter((g) => g.words.length > 0)
  if (spoken.length === 0) return null
  const early = spoken.filter((g) => g.startMs < hookEndMs)
  const pool = early.length > 0 ? early : spoken.slice(0, 1)
  const ended = pool.filter((g) => SENTENCE_END.test(g.words.at(-1)!.text.trim()))
  if (ended.length > 0) return ended.at(-1)!
  return pool.reduce((best, g) => (g.words.length > best.words.length ? g : best), pool[0]!)
}

/** Poster time inside a page: after its last word lands (+400 ms), but before the page is replaced. */
export function posterMsFor(group: PosterGroup | null, fallbackMs: number): number {
  if (!group) return fallbackMs
  const last = group.words.at(-1)
  return Math.max(group.startMs, Math.min(group.endMs - 34, (last?.endMs ?? group.startMs) + 400))
}
