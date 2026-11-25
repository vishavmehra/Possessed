/**
 * possessed-mcp: gives an MCP client (Kiro, Claude Code) read access to the REAL Possessed engines.
 *
 * Every tool calls the same deterministic code the app and the Spirit Router worker use (shared/offline,
 * shared/guardrails, shared/whispers, shared/personalities, src/engine/voice/visemes). Nothing is mocked and
 * no network or AI provider is touched. Results say what they are: offline-spirit output is never presented as
 * live AI, and Whispers data is the seeded demo set, never real shopper analytics.
 *
 * Browser-backed tools (render_creature, inspect_scene, get_golden_frame compare) drive headless Chromium against the
 * shared dev server under the shared .shot.lock; they never start a server and say so when none is running.
 */
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'
import { offlineFuse, offlineIdentify, offlineScript, OFFLINE_SPIRIT_VERSION } from '../../shared/offline/index.ts'
import { guardFuse, guardScript } from '../../shared/offline/guarded.ts'
import { checkText } from '../../shared/guardrails/index.ts'
import { applySliders, buildVoiceConfig, getPersonality, PERSONALITY_LIST } from '../../shared/personalities.ts'
import {
  EMOTIONS,
  EYE_STYLES,
  FuseResponse,
  HOOK_STYLES,
  LANGUAGES,
  MOUTH_STYLES,
  PERSONALITY_IDS,
  REEL_FORMATS,
  ReelScript,
  VoiceConfig,
} from '../../shared/schemas.ts'
import type { BrandProfile, Creature, FuseRequest, Language, PersonalityId, Product, ProductFact, ProductIdentity, ScriptRequest, Whisper } from '../../shared/schemas.ts'
import { scrubForStorage, summarizeWhispers } from '../../shared/whispers/index.ts'
import { VISEME_IDS } from '../../src/engine/contracts.ts'
import { buildTimeline, estimateDurationMs, validateTimeline } from '../../src/engine/voice/visemes.ts'

/* ───────────────────────── helpers ───────────────────────── */

const OFFLINE = {
  engine: 'offline-spirit',
  version: OFFLINE_SPIRIT_VERSION,
  note: 'Deterministic local output (shared/offline). Not live AI; no provider was called.',
} as const

const ok = (data: Record<string, unknown>, extra: CallToolResult['content'] = []): CallToolResult => ({
  content: [{ type: 'text', text: JSON.stringify(data, null, 2) }, ...extra],
  structuredContent: data,
})
const png = (file: string): CallToolResult['content'][number] => ({ type: 'image', data: readFileSync(file).toString('base64'), mimeType: 'image/png' })

/* ───────────────────────── browser-backed tools: reuse the shared scripts (and their screenshot lock) ───────────────────────── */

const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url))
const DEV_BASE = process.env.SHOT_BASE ?? 'http://127.0.0.1:5173'
const execFileP = promisify(execFile)

async function devServerUp(): Promise<boolean> {
  try {
    return (await fetch(DEV_BASE, { signal: AbortSignal.timeout(3000) })).ok
  } catch {
    return false
  }
}
const NO_DEV = `dev server not reachable at ${DEV_BASE}. The orchestrator runs the shared Vite server; this tool never starts one.`

/** run scripts/<script> with cwd = repo root (the scripts resolve .shot.lock / tests/golden relative to it) */
async function runScript(script: string, args: string[], timeoutMs = 280_000) {
  try {
    const { stdout, stderr } = await execFileP(process.execPath, [join(REPO_ROOT, 'scripts', script), ...args], { cwd: REPO_ROOT, timeout: timeoutMs, maxBuffer: 4 << 20, windowsHide: true })
    return { code: 0, stdout, stderr }
  } catch (e) {
    const x = e as { code?: unknown; stdout?: string; stderr?: string; message?: string; killed?: boolean }
    return { code: typeof x.code === 'number' ? x.code : -1, stdout: x.stdout ?? '', stderr: x.killed ? `timed out after ${timeoutMs} ms` : (x.stderr || x.message || ''), }
  }
}

const GOLDEN_DIR = join(REPO_ROOT, 'tests', 'golden')
/** name -> route, read from the golden harness source (it cannot be imported: it runs on import) */
function goldenRoutes(): Record<string, string> {
  const src = readFileSync(join(REPO_ROOT, 'scripts', 'golden-frames.mjs'), 'utf8')
  return Object.fromEntries([...src.matchAll(/\{\s*name:\s*'([^']+)',\s*route:\s*'([^']+)'/g)].map((m) => [m[1]!, m[2]!]))
}
const fail = (message: string): CallToolResult => ({ isError: true, content: [{ type: 'text', text: message }] })

/** wrap a handler so a thrown error becomes an MCP tool error instead of crashing the server */
const safe =
  <A>(fn: (args: A) => CallToolResult | Promise<CallToolResult>) =>
  async (args: A): Promise<CallToolResult> => {
    try {
      return await fn(args)
    } catch (e) {
      return fail(e instanceof Error ? e.message : String(e))
    }
  }

/** import a repo data module; a missing/broken file degrades to a note instead of killing the server */
async function loadModule<T>(rel: string): Promise<{ mod?: T; error?: string }> {
  try {
    return { mod: (await import(new URL(rel, import.meta.url).href)) as T }
  } catch (e) {
    return { error: `${rel} could not be loaded: ${e instanceof Error ? e.message.split('\n')[0] : String(e)}` }
  }
}

async function loadCrypt(): Promise<{ products: Product[]; creatures: Creature[]; error?: string }> {
  const { mod, error } = await loadModule<{ DEMO_PRODUCTS: Product[]; DEMO_CREATURES: Creature[] }>('../../src/data/demoCrypt.ts')
  return { products: mod?.DEMO_PRODUCTS ?? [], creatures: mod?.DEMO_CREATURES ?? [], error }
}

const titleCase = (s: string) => s.trim().replace(/\s+/g, ' ').replace(/(^|\s)\S/g, (c) => c.toUpperCase()).slice(0, 60)

/* ───────────────────────── creature references ───────────────────────── */

const CreatureRef = z.union([
  z.string().min(1).max(120).describe('A Demo Crypt creature id or name, or a free-text product ("ketchup bottle")'),
  z.object({
    name: z.string().min(1).max(60),
    personality: z.enum(PERSONALITY_IDS).optional().describe('defaults to the personality offlineIdentify picks for the category'),
    category: z.string().min(1).max(60).optional(),
    productName: z.string().min(1).max(80).optional(),
    hint: z.string().max(120).optional(),
  }),
])
type CreatureRef = z.infer<typeof CreatureRef>

interface Resolved {
  name: string
  personality: PersonalityId
  identity: ProductIdentity
  /** how the identity was obtained; 'offline-guess' means NOT verified product data */
  source: 'demo-crypt' | 'offline-guess'
}

async function resolveRef(ref: CreatureRef): Promise<Resolved> {
  if (typeof ref === 'string') {
    const { products, creatures } = await loadCrypt()
    const key = ref.trim().toLowerCase()
    const c = creatures.find((x) => x.id.toLowerCase() === key || x.name.toLowerCase() === key)
    const p = c && products.find((x) => x.id === c.productId)
    if (c && p) return { name: c.name, personality: c.personalityCardId, identity: p.identity, source: 'demo-crypt' }
    const identity = offlineIdentify({ hint: ref.slice(0, 120), name: ref.slice(0, 80) })
    return { name: titleCase(ref), personality: identity.defaultPersonality, identity, source: 'offline-guess' }
  }
  const identity = offlineIdentify({ category: ref.category, name: ref.productName ?? ref.name, hint: ref.hint })
  return { name: ref.name, personality: ref.personality ?? identity.defaultPersonality, identity, source: 'offline-guess' }
}

const describe = (r: Resolved) => ({ name: r.name, personality: r.personality, category: r.identity.category, identitySource: r.source })

/* ───────────────────────── server ───────────────────────── */

export function createPossessedServer(): McpServer {
  const server = new McpServer(
    { name: 'possessed-mcp', version: '0.1.0' },
    {
      instructions:
        'Possessed engines, run locally and deterministically. Offline-spirit results are not live AI; whispers are seeded DEMO data. ' +
        'render_creature, inspect_scene and get_golden_frame(compare) drive a headless browser against the shared dev server (slow, serialised by .shot.lock). ' +
        'render_creature only renders Demo Crypt creatures (the Creature Lab deep link takes no custom card or sliders).',
    },
  )
  const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const

  server.registerTool(
    'list_creatures',
    {
      title: 'List Demo Crypt creatures',
      description: 'Creatures and products of the Demo Crypt (src/data/demoCrypt.ts). Returns an empty list with a note while that file is still empty.',
      inputSchema: {},
      annotations: readOnly,
    },
    safe(async () => {
      const { products, creatures, error } = await loadCrypt()
      const rows = creatures.map((c) => {
        const p = products.find((x) => x.id === c.productId)
        return {
          id: c.id,
          name: c.name,
          productId: c.productId,
          productName: p?.name,
          category: p?.category,
          personality: c.personalityCardId,
          catchphrase: c.catchphrase,
          sliders: c.sliders,
          isFusion: c.isFusion,
          cursedVariant: c.cursedVariant,
          isDemo: c.isDemo,
        }
      })
      return ok({
        source: 'src/data/demoCrypt.ts',
        isDemo: true,
        count: rows.length,
        creatures: rows,
        productCount: products.length,
        ...(error ? { note: error } : rows.length === 0 ? { note: 'The Demo Crypt has no entries yet (src/data/demoCrypt.ts still exports empty arrays).' } : {}),
      })
    }),
  )

  server.registerTool(
    'creature_config',
    {
      title: 'Personality card + slider configuration',
      description:
        'Configuration the app would use for a personality card: preset, slider effects (rate / pitch / blink / energy) and the resulting VoiceConfig (validated). ' +
        'This is configuration only, not a render. Omit `card` to list all twelve.',
      inputSchema: {
        card: z.enum(PERSONALITY_IDS).optional(),
        sliders: z.object({ drama: z.number().min(0).max(100), sass: z.number().min(0).max(100), energy: z.number().min(0).max(100), spookiness: z.number().min(0).max(100) }).optional().describe('defaults to the preset sliders'),
        language: z.enum(LANGUAGES).default('en'),
      },
      annotations: readOnly,
    },
    safe(({ card, sliders, language }) => {
      if (!card) return ok({ cards: PERSONALITY_LIST.map((p) => ({ id: p.id, name: p.name, tagline: p.tagline, rarity: p.rarity })) })
      const p = getPersonality(card)
      const applied = sliders ?? p.sliders
      const voice = buildVoiceConfig(p, applied, language)
      const parsed = VoiceConfig.safeParse(voice)
      return ok({
        card: { id: p.id, name: p.name, tagline: p.tagline, description: p.description, rarity: p.rarity, writingStyle: p.writingStyle, catchphrases: p.catchphrases[language] },
        sliders: { preset: p.sliders, applied },
        effects: applySliders(p, applied),
        voice,
        animation: p.animation,
        cursedVariant: { name: p.cursed.name, tagline: p.cursed.tagline, voiceShift: p.cursed.voiceShift },
        validation: { voiceConfigValid: parsed.success, ...(parsed.success ? {} : { issues: parsed.error.issues.map((i) => i.message) }) },
      })
    }),
  )

  server.registerTool(
    'run_fusion',
    {
      title: 'Run a fusion (offline spirit)',
      description:
        'Deterministic fusion concept + cut plan for two products, produced by the same offline code path the Spirit Router falls back to (offlineFuse + guardFuse), then validated. ' +
        'Each side is a Demo Crypt creature id/name, free text, or {name, category, ...}. Free text yields an UNVERIFIED offline identity guess (reported as identitySource).',
      inputSchema: { a: CreatureRef, b: CreatureRef },
      annotations: readOnly,
    },
    safe(async ({ a, b }) => {
      const [ra, rb] = await Promise.all([resolveRef(a), resolveRef(b)])
      const req: FuseRequest = {
        a: { name: ra.name, personality: ra.personality, identity: ra.identity },
        b: { name: rb.name, personality: rb.personality, identity: rb.identity },
      }
      const guarded = guardFuse(offlineFuse(req), req)
      const parsed = FuseResponse.safeParse(guarded.data)
      const seam = guarded.data.cutPlan.seamPath
      const { sourceA, sourceB } = guarded.data.cutPlan
      const checks = [
        { name: 'FuseResponse schema', ok: parsed.success, detail: parsed.success ? 'valid' : parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') },
        { name: 'seam points inside 0..1', ok: seam.every((p) => p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1), detail: `${seam.length} points` },
        { name: 'seam is not degenerate', ok: new Set(seam.map((p) => `${p.x.toFixed(4)},${p.y.toFixed(4)}`)).size >= 2, detail: 'at least two distinct points' },
        { name: 'cut proportions sum to ~1', ok: Math.abs(sourceA.proportion + sourceB.proportion - 1) < 1e-6, detail: `${sourceA.proportion} + ${sourceB.proportion}` },
      ]
      return ok({
        provenance: OFFLINE,
        parents: [describe(ra), describe(rb)],
        concept: guarded.data.concept,
        cutPlan: guarded.data.cutPlan,
        guardrail: guarded.guardrail ?? { blocked: false, reasons: [] },
        validation: { valid: checks.every((c) => c.ok), checks, note: 'Checks the cut plan data only; mesh closure is verified by the fusion engine tests, not here.' },
      })
    }),
  )

  server.registerTool(
    'write_script',
    {
      title: 'Write a reel script (offline spirit)',
      description: 'Deterministic ReelScript for one or two creatures via offlineScript + guardScript, validated against the ReelScript schema.',
      inputSchema: {
        format: z.enum(REEL_FORMATS),
        hookStyle: z.enum(HOOK_STYLES),
        creatures: z.array(CreatureRef).min(1).max(2),
        language: z.enum(LANGUAGES).default('en'),
        brief: z.string().max(600).optional(),
      },
      annotations: readOnly,
    },
    safe(async ({ format, hookStyle, creatures, language, brief }) => {
      const resolved = await Promise.all(creatures.map(resolveRef))
      const req: ScriptRequest = {
        format,
        hookStyle,
        language,
        creatures: resolved.map((r) => ({ name: r.name, personality: r.personality, identity: r.identity })),
        ...(brief ? { brief } : {}),
      }
      const guarded = guardScript(offlineScript(req), req)
      const parsed = ReelScript.safeParse(guarded.data)
      const total = guarded.data.scenes.reduce((s, x) => s + x.durationSeconds, 0)
      return ok({
        provenance: OFFLINE,
        creatures: resolved.map(describe),
        script: guarded.data,
        guardrail: guarded.guardrail ?? { blocked: false, reasons: [] },
        validation: { schemaValid: parsed.success, sceneSecondsTotal: total, targetDurationSeconds: guarded.data.targetDurationSeconds, ...(parsed.success ? {} : { issues: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`) }) },
      })
    }),
  )

  server.registerTool(
    'check_claims',
    {
      title: 'Guardrail check',
      description:
        'Runs the deterministic brand-safety guardrails (shared/guardrails checkText) on a text. `facts` are treated as VERIFIED ground truth for this check only. ' +
        'Returns ok / blocked / reasons and the safe rewrite.',
      inputSchema: {
        text: z.string().min(1).max(4000),
        facts: z.array(z.union([z.string().min(1).max(400), z.object({ key: z.string().min(1).max(80), value: z.string().min(1).max(400) })])).max(30).default([]),
        language: z.enum(LANGUAGES).default('en'),
        mode: z.enum(['reply', 'marketing']).default('reply'),
        brand: z
          .object({ name: z.string().max(80).default('brand'), bannedWords: z.array(z.string().max(40)).max(100).default([]), restrictions: z.array(z.string().max(200)).max(30).default([]), rules: z.array(z.string().max(200)).max(30).default([]) })
          .optional(),
      },
      annotations: readOnly,
    },
    safe(({ text, facts, language, mode, brand }) => {
      const productFacts: ProductFact[] = facts.map((f) => ({
        key: typeof f === 'string' ? 'fact' : f.key,
        value: typeof f === 'string' ? f : f.value,
        source: 'user_provided',
        confidence: 1,
        verified: true,
      }))
      const brandProfile: BrandProfile | undefined = brand
        ? { id: 'mcp-brand', name: brand.name, tone: '', rules: brand.rules, bannedWords: brand.bannedWords, facts: [], restrictions: brand.restrictions, requireHumanApproval: false }
        : undefined
      const r = checkText(text, { facts: productFacts, brand: brandProfile, language: language satisfies Language, mode })
      return ok({ provenance: { engine: 'shared/guardrails', note: 'Deterministic rules, no AI. See docs/_handoff/GUARD.md for honest limits.' }, ...r, needsHumanReview: !r.ok })
    }),
  )

  /* ── whispers (seeded demo data only) ── */

  const loadWhispers = async (productId?: string) => {
    const { mod, error } = await loadModule<{ DEMO_WHISPERS: Whisper[] }>('../../src/data/demoWhispers.ts')
    const all = mod?.DEMO_WHISPERS ?? []
    const known = [...new Set(all.map((w) => w.productId))]
    const unknownProduct = productId && !known.includes(productId) ? `no demo whispers for productId "${productId}"; known ids: ${known.join(', ')}` : undefined
    return { all: productId ? all.filter((w) => w.productId === productId) : all, error: error ?? unknownProduct }
  }
  const DEMO_LABEL = 'DEMO DATA: hand-written sample questions from src/data/demoWhispers.ts, not real shoppers. The MCP cannot read live Whispers.'

  server.registerTool(
    'list_whispers',
    {
      title: 'List demo Whispers',
      description: 'Anonymous shopper questions from the seeded demo set (PII-scrubbed again before returning). Never live shopper data.',
      inputSchema: { productId: z.string().max(80).optional(), limit: z.number().int().min(1).max(200).default(50) },
      annotations: readOnly,
    },
    safe(async ({ productId, limit }) => {
      const { all, error } = await loadWhispers(productId)
      const rows = all.slice(0, limit).map((w) => ({
        id: w.id,
        productId: w.productId,
        question: scrubForStorage(w.question).text,
        ...(w.answer ? { answer: scrubForStorage(w.answer).text } : {}),
        language: w.language,
        createdAt: w.createdAt,
        isDemo: w.isDemo,
      }))
      return ok({ label: DEMO_LABEL, isDemo: true, total: all.length, returned: rows.length, whispers: rows, ...(error ? { note: error } : {}) })
    }),
  )

  server.registerTool(
    'whisper_insights',
    {
      title: 'Whispers insights (demo data)',
      description: 'Runs shared/whispers summarizeWhispers over the seeded demo questions: topics, repeated questions, information gaps, suggestions. Facts come from the Demo Crypt products when present.',
      inputSchema: { productId: z.string().max(80).optional() },
      annotations: readOnly,
    },
    safe(async ({ productId }) => {
      const { all, error } = await loadWhispers(productId)
      const { products } = await loadCrypt()
      const facts = products.length ? Object.fromEntries(products.map((p) => [p.id, p.facts])) : null
      const i = summarizeWhispers(all, facts, { maxTopics: 8, maxFaqs: 5, maxGaps: 8, maxSuggestions: 8, maxExamples: 2, maxRecent: 0 })
      const { productTopics: _pt, timeline: _tl, recent: _rc, ...compact } = i
      return ok({
        label: DEMO_LABEL,
        isDemo: true,
        factsSource: facts ? 'Demo Crypt product facts' : 'none (Demo Crypt empty, so gap analysis sees no facts)',
        insights: compact,
        ...(error ? { note: error } : {}),
      })
    }),
  )

  server.registerTool(
    'viseme_timeline',
    {
      title: 'Viseme timeline',
      description:
        'Text -> mouth-shape timeline from src/engine/voice/visemes.ts with its invariants checked (ordered, gap-free, ends at durationMs). ' +
        'Rule-based, not forced alignment. durationMs defaults to the engine estimate.',
      inputSchema: { text: z.string().min(1).max(600), language: z.enum(LANGUAGES).default('en'), durationMs: z.number().positive().max(120_000).optional() },
      annotations: readOnly,
    },
    safe(({ text, language, durationMs }) => {
      const duration = durationMs ?? Math.round(estimateDurationMs(text, language))
      const timeline = buildTimeline(text, duration, language)
      const histogram: Record<string, number> = {}
      for (const k of timeline) histogram[k.viseme] = (histogram[k.viseme] ?? 0) + 1
      const violations = validateTimeline(timeline, duration)
      return ok({
        method: 'rule-based grapheme to viseme, time distributed by syllable weight (not forced alignment)',
        durationMs: duration,
        durationSource: durationMs ? 'caller' : 'estimateDurationMs',
        segments: timeline.length,
        histogram,
        validation: { valid: violations.length === 0, violations },
        timeline,
      })
    }),
  )

  /* ── browser-backed (need the shared dev server) ── */

  server.registerTool(
    'render_creature',
    {
      title: 'Render a Demo Crypt creature (live rig screenshot)',
      description:
        `Opens the Creature Lab deep link (${DEV_BASE}/lab/creature?a=<slug>&emotion=...) in headless Chromium under the shared screenshot lock and returns a PNG of ONLY the live React Three Fiber stage ` +
        'for that creature, plus the page\'s own fps / pose readout and console errors. Demo Crypt creatures only (id, name, product id or cutout slug); the lab link takes no custom card or sliders, ' +
        'use creature_config for those. Reports `renderer: "static-fallback"` if WebGL was unavailable and the flat cutout was shown instead of the rig. Slow, and waits for any other agent\'s screenshot.',
      inputSchema: {
        creature: z.string().min(1).max(120).describe('Demo Crypt creature id ("demo_creature_zap-can"), name ("Zap"), product id or slug ("zap-can"); see list_creatures'),
        emotion: z.enum(EMOTIONS).default('idle'),
        viseme: z.enum(VISEME_IDS).optional().describe('hold one of the 9 mouth shapes instead of the idle mouth'),
        mouthOpen: z.number().min(0).max(1).default(0.7).describe('only used together with `viseme`'),
        eyeStyle: z.enum(EYE_STYLES).optional(),
        mouthStyle: z.enum(MOUTH_STYLES).optional(),
        sleeping: z.boolean().default(false),
        midnight: z.boolean().default(false),
        mobile: z.boolean().default(false).describe('390x844 @2x touch viewport instead of 1440x900'),
        reducedMotion: z.boolean().default(false),
        settleMs: z.number().int().min(0).max(10_000).default(1500).describe('extra time for the rig to settle before the screenshot'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    safe(async (a) => {
      const { products, creatures, error } = await loadCrypt()
      const slugOf = (p: Product) => (p.cutout.kind === 'url' ? /\/([^/]+)\.[a-z]+$/i.exec(p.cutout.url)?.[1] : undefined)
      const rows = creatures.flatMap((c) => {
        const p = products.find((x) => x.id === c.productId)
        const slug = p && slugOf(p)
        return p && slug ? [{ c, p, slug }] : []
      })
      const key = a.creature.trim().toLowerCase()
      const hit = rows.find((r) => [r.c.id, r.c.name, r.p.id, r.p.name, r.slug].some((v) => v.toLowerCase() === key))
      if (!hit) return fail(`no Demo Crypt creature matches "${a.creature}". ${error ?? `Known: ${rows.map((r) => `${r.c.id} ("${r.c.name}")`).join(', ') || 'none (Demo Crypt empty)'}`}`)
      if (!(await devServerUp())) return fail(NO_DEV)
      const other = rows.find((r) => r.c.id !== hit.c.id) // slot B is not captured, but the lab wants two
      const q = new URLSearchParams({ a: hit.slug, ...(other ? { b: other.slug } : {}), emotion: a.emotion })
      if (a.viseme) {
        q.set('viseme', a.viseme)
        q.set('open', String(a.mouthOpen))
      }
      if (a.eyeStyle) q.set('eye', a.eyeStyle)
      if (a.mouthStyle) q.set('mouth', a.mouthStyle)
      if (a.sleeping) q.set('sleep', '1')
      if (a.midnight) q.set('midnight', '1')
      const rel = `scratch/shots/mcp/render_${hit.slug}_${a.emotion}${a.viseme ? `_${a.viseme}` : ''}${a.sleeping ? '_asleep' : ''}${a.midnight ? '_midnight' : ''}${a.mobile ? '_m' : ''}.png`
      const file = join(REPO_ROOT, rel)
      const { withShotLock, captureCreatureStage } = await import('./browser.ts')
      const cap = await withShotLock(REPO_ROOT, () =>
        captureCreatureStage({ url: `${DEV_BASE}/lab/creature?${q}`, stageId: hit.c.id, outFile: file, mobile: a.mobile, reducedMotion: a.reducedMotion, settleMs: a.settleMs }),
      )
      const errors = cap.logs.filter((l) => /^\[(error|pageerror)\]/.test(l))
      return ok(
        {
          creature: { id: hit.c.id, name: hit.c.name, productName: hit.p.name, personality: hit.c.personalityCardId, isDemo: hit.c.isDemo },
          applied: { emotion: a.emotion, viseme: a.viseme ?? null, mouthOpen: a.viseme ? a.mouthOpen : null, eyeStyle: a.eyeStyle ?? hit.c.appearance.eyeStyle, mouthStyle: a.mouthStyle ?? hit.c.appearance.mouthStyle, sleeping: a.sleeping, midnight: a.midnight },
          source: 'live Creature Lab stage, slot A (/lab/creature), element screenshot',
          viewport: a.mobile ? '390x844@2x touch' : '1440x900',
          file: rel,
          bytes: statSync(file).size,
          stage: cap.box,
          renderer: cap.renderer,
          fps: cap.fps,
          readout: cap.readout,
          consoleErrors: errors.length,
          browserLog: cap.logs,
          note: [
            cap.renderer === 'static-fallback' ? 'WebGL canvas did not mount: this is the flat fallback cutout, NOT the rig.' : undefined,
            'fps is measured by the page in headless Chromium and is not a device benchmark.',
          ]
            .filter(Boolean)
            .join(' '),
        },
        [png(file)],
      )
    }),
  )

  server.registerTool(
    'inspect_scene',
    {
      title: 'Screenshot + console errors of a route',
      description:
        `Loads a route of the running dev server (${DEV_BASE}) in headless Chromium via scripts/shot.mjs (shared screenshot lock) and returns the PNG plus browser console errors/warnings and page errors. ` +
        'This is a screenshot and a console log, not a scene-graph dump. Slow (seconds to minutes if another agent holds the lock).',
      inputSchema: {
        route: z.string().regex(/^\/[A-Za-z0-9/_\-.?=&%]*$/, 'a local route like /lab/creature').refine((r) => !r.includes('..'), 'no ..').default('/lab/creature'),
        mobile: z.boolean().default(false).describe('390x844 @2x touch viewport instead of 1440x900'),
        waitMs: z.number().int().min(0).max(15_000).default(2000),
        reducedMotion: z.boolean().default(false),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    safe(async ({ route, mobile, waitMs, reducedMotion }) => {
      if (!(await devServerUp())) return fail(NO_DEV)
      const slug = route.replace(/[^a-z0-9]+/gi, '_').replace(/^_|_$/g, '') || 'root'
      const rel = `scratch/shots/mcp/inspect_${slug}${mobile ? '_m' : ''}.png`
      mkdirSync(join(REPO_ROOT, 'scratch', 'shots', 'mcp'), { recursive: true })
      const r = await runScript('shot.mjs', [route, rel, ...(mobile ? ['--mobile'] : []), '--wait', String(waitMs), ...(reducedMotion ? ['--reduced-motion'] : [])])
      const file = join(REPO_ROOT, rel)
      if (r.code !== 0 || !existsSync(file)) return fail(`shot.mjs failed (exit ${r.code}): ${(r.stderr || r.stdout).slice(0, 600)}`)
      const browserLog = r.stdout.split('\n').filter((l) => /^\[(error|warning|pageerror|goto|click)\]/.test(l))
      const viteBroken = browserLog.some((l) => /Failed to resolve import|\[plugin:vite|Internal server error|\[vite\] .*error/i.test(l))
      return ok(
        {
          route,
          viewport: mobile ? '390x844@2x touch' : '1440x900',
          file: rel,
          bytes: statSync(file).size,
          consoleErrors: browserLog.filter((l) => /^\[(error|pageerror|goto)\]/.test(l)).length,
          browserLog,
          note: viteBroken
            ? 'The PNG shows a Vite build/import error overlay, NOT the route: some file in the app is broken or half-written. See browserLog.'
            : browserLog.length === 0
              ? 'no console errors or warnings captured'
              : undefined,
        },
        [png(file)],
      )
    }),
  )

  server.registerTool(
    'get_golden_frame',
    {
      title: 'Golden frame baseline',
      description:
        'Approved baseline screenshot from tests/golden/<name>.png (read from disk, no browser) with metadata. Omit `name` to list baselines and known routes. ' +
        'With compare=true it also runs scripts/golden-frames.mjs --only <name> (headless browser, shared lock) and returns the verdict + diff image. ' +
        'Never updates baselines: approving one is a human decision.',
      inputSchema: { name: z.string().regex(/^[a-z0-9][a-z0-9-]*$/).max(60).optional(), compare: z.boolean().default(false) },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    safe(async ({ name, compare }) => {
      const routes = goldenRoutes()
      const baselines = existsSync(GOLDEN_DIR) ? readdirSync(GOLDEN_DIR).filter((f) => f.endsWith('.png')).map((f) => f.slice(0, -4)) : []
      if (!name) return ok({ baselines, routes, note: baselines.length === 0 ? 'No baselines recorded yet. A human approves them with: node scripts/golden-frames.mjs --update' : undefined })
      const file = join(GOLDEN_DIR, `${name}.png`)
      if (!existsSync(file)) {
        return ok({ found: false, name, route: routes[name], baselines, knownRoutes: Object.keys(routes), hint: `No baseline yet. A human records it with: node scripts/golden-frames.mjs --update --only ${name}` })
      }
      const buf = readFileSync(file)
      const meta = { found: true, name, route: routes[name], bytes: buf.length, width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), sha256: createHash('sha256').update(buf).digest('hex').slice(0, 16), modified: statSync(file).mtime.toISOString() }
      if (!compare) return ok(meta, [png(file)])
      if (!(await devServerUp())) return fail(NO_DEV)
      const started = Date.now()
      const r = await runScript('golden-frames.mjs', ['--only', name])
      if (r.code === 2 || r.code === -1) return fail(`golden-frames.mjs could not run (exit ${r.code}): ${(r.stderr || r.stdout).slice(0, 600)}`)
      let verdict: unknown
      try {
        const rep = JSON.parse(readFileSync(join(REPO_ROOT, 'scratch', 'golden', 'report.json'), 'utf8')) as { at: string; results: Array<{ name: string }> }
        verdict = Date.parse(rep.at) >= started - 1000 ? rep.results.find((x) => x.name === name) : undefined
      } catch {
        verdict = undefined
      }
      const diff = join(REPO_ROOT, 'scratch', 'golden', `${name}.diff.png`)
      const extra = [png(file), ...(r.code === 1 && existsSync(diff) && statSync(diff).mtimeMs >= started - 1000 ? [png(diff)] : [])]
      return ok({ ...meta, compare: { exitCode: r.code, verdict, output: r.stdout.trim().split('\n').slice(0, 6) } }, extra)
    }),
  )

  return server
}
