/**
 * Spirit Router configuration. Every number here is a DECISION (docs define none — see docs/_handoff/SPIRIT.md).
 * Model ids come from env vars with defaults; verify them against the provider's live model list before production.
 */
import { SPIRIT_TASK_BUDGET_MS } from '../../shared/schemas'
import type { SpiritTask } from '../../shared/schemas'
import type { Env } from './env'
import type { Effort } from './providers/anthropic'

export type ProviderId = 'gemini' | 'anthropic' | 'nebius'
export type Tier = 'flash' | 'lite' | 'sonnet' | 'haiku'
export interface RouteStep {
  provider: ProviderId
  tier: Tier
}

/**
 * provider preference per job (CLAUDE §10.3 / docs/07 §5.2). Steps whose provider has no key are skipped.
 * Nebius (.kiro/specs/nebius-provider) is the last step of every route: it only answers when the providers before it
 * are unconfigured, out of quota or down, so a quota or outage on Anthropic does not end in the offline spirit.
 * nebius:flash is a vision-capable model (identify needs one, see resolveRoute); nebius:lite is text only.
 */
export const DEFAULT_ROUTES: Record<SpiritTask, RouteStep[]> = {
  identify: [
    { provider: 'gemini', tier: 'flash' },
    { provider: 'anthropic', tier: 'sonnet' },
    { provider: 'nebius', tier: 'flash' },
  ],
  speak: [
    { provider: 'gemini', tier: 'lite' },
    { provider: 'gemini', tier: 'flash' },
    { provider: 'anthropic', tier: 'haiku' },
    { provider: 'nebius', tier: 'lite' },
  ],
  fuse: [
    { provider: 'anthropic', tier: 'sonnet' },
    { provider: 'gemini', tier: 'flash' },
    { provider: 'nebius', tier: 'flash' },
  ],
  script: [
    { provider: 'anthropic', tier: 'sonnet' },
    { provider: 'gemini', tier: 'flash' },
    { provider: 'nebius', tier: 'flash' },
  ],
  ask: [
    { provider: 'gemini', tier: 'lite' },
    { provider: 'anthropic', tier: 'haiku' },
    { provider: 'nebius', tier: 'lite' },
  ],
}

const TIERS_BY_PROVIDER: Record<ProviderId, Tier[]> = { gemini: ['flash', 'lite'], anthropic: ['sonnet', 'haiku'], nebius: ['flash', 'lite'] }

/** "gemini:flash,anthropic:sonnet,nebius:lite" -> steps; invalid entries are ignored */
export function parseRoute(spec: string | undefined): RouteStep[] | undefined {
  if (!spec || !spec.trim()) return undefined
  const steps: RouteStep[] = []
  for (const part of spec.split(',')) {
    const [p, t] = part.trim().toLowerCase().split(':')
    if ((p === 'gemini' || p === 'anthropic' || p === 'nebius') && t && (TIERS_BY_PROVIDER[p] as string[]).includes(t)) {
      steps.push({ provider: p, tier: t as Tier })
    }
  }
  return steps.length > 0 ? steps : undefined
}

export interface RateSpec {
  /** burst size (tokens) */
  capacity: number
  /** tokens added per second */
  refillPerSec: number
}
export type RateClass = SpiritTask | 'whisper_post' | 'whisper_get' | 'whisper_product' | 'ai_call'

/** per-IP token buckets. Public Haunt /ask is stricter than brand workflows (docs/16 §21). */
export const RATE_LIMITS: Record<RateClass, RateSpec> = {
  identify: { capacity: 5, refillPerSec: 5 / 60 },
  speak: { capacity: 20, refillPerSec: 0.5 },
  ask: { capacity: 12, refillPerSec: 0.2 },
  fuse: { capacity: 6, refillPerSec: 0.1 },
  script: { capacity: 6, refillPerSec: 0.1 },
  whisper_post: { capacity: 20, refillPerSec: 0.5 },
  whisper_get: { capacity: 30, refillPerSec: 1 },
  /** writes per productId across ALL addresses (security review finding 5): bounds how fast anyone can flood one
   *  product's Whispers. Keyed by a salted hash of the productId, not by IP. */
  whisper_product: { capacity: 60, refillPerSec: 60 / 3600 },
  /** live provider calls per address per day, every retry and repair counted (finding 6). Past it the address gets
   *  the labelled offline spirit, never a 429. A busy shared NAT can reach it; raise it if that happens. */
  ai_call: { capacity: 100, refillPerSec: 100 / 86_400 },
}

/** live provider calls per UTC day when production leaves AI_DAILY_CALL_BUDGET unset (finding 6). A DECISION:
 *  bounds a bad day's spend; set AI_DAILY_CALL_BUDGET to override (dev stays unlimited). */
export const DEFAULT_PRODUCTION_DAILY_CALL_BUDGET = 2000

/** request body caps in bytes. /identify carries a base64 image crop (schema allows 2.8M chars). */
export const BODY_LIMITS = { default: 131_072, identify: 3_145_728, whisper: 8_192 } as const

/** cache TTLs in seconds (KV minimum is 60) */
export const CACHE_TTL_SEC: Record<SpiritTask, number> = {
  identify: 7 * 24 * 3600,
  speak: 600,
  fuse: 24 * 3600,
  script: 24 * 3600,
  ask: 3600,
}

/** generation limits per task */
export const GEN: Record<SpiritTask, { maxTokens: number; temperature: number }> = {
  identify: { maxTokens: 2048, temperature: 0.2 },
  speak: { maxTokens: 1024, temperature: 0.9 },
  fuse: { maxTokens: 3072, temperature: 0.9 },
  script: { maxTokens: 4096, temperature: 0.85 },
  ask: { maxTokens: 1024, temperature: 0.4 },
}

const DEFAULT_MODELS = {
  geminiFlash: 'gemini-3.5-flash',
  geminiLite: 'gemini-3.5-flash-lite',
  anthropicSonnet: 'claude-sonnet-5-5',
  anthropicHaiku: 'claude-haiku-5-5',
  // Nebius ids are the ones named in .kiro/specs/nebius-provider/design.md. UNVERIFIED against GET /v1/models
  // (no key has been used yet): override with NEBIUS_MODEL_FLASH / NEBIUS_MODEL_LITE once the live list is known.
  nebiusFlash: 'google/gemma-3-27b-it', // vision-capable: identify sends an image (checked against GET /v1/models, 2026-12-02)
  nebiusLite: 'Qwen/Qwen3-30B-A3B-Instruct-2507', // text only
} as const

const PLACEHOLDER = /^(your|change|xxx|todo|placeholder|test_?key$|sk-\.\.\.|<)/i
/** true for something that looks like a real secret (not empty, not a template placeholder) */
export function looksLikeKey(v: string | undefined): v is string {
  return typeof v === 'string' && v.trim().length >= 16 && !PLACEHOLDER.test(v.trim())
}

function intEnv(v: string | undefined, min: number, max: number): number | undefined {
  if (v === undefined || v.trim() === '') return undefined
  const n = Number(v)
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.trunc(n))) : undefined
}

export interface Config {
  production: boolean
  keys: { gemini?: string; anthropic?: string; nebius?: string }
  configured: { gemini: boolean; anthropic: boolean; nebius: boolean }
  models: Record<Tier, { gemini?: string; anthropic?: string; nebius?: string }>
  /** true when the nebius:flash model accepts images, so /identify may use it. Default model: yes. An overridden
   *  NEBIUS_MODEL_FLASH counts as text only unless NEBIUS_FLASH_VISION=true (never guess a model's abilities). */
  nebiusVision: boolean
  geminiThinkingLevel?: string
  anthropicEffort: Effort
  routes: Record<SpiritTask, RouteStep[]>
  budgets: Record<SpiritTask, { attempt: number; total: number }>
  cacheEnabled: boolean
  rateLimitEnabled: boolean
  dailyCallBudget?: number
  allowedOrigins: Set<string>
  whisperRetentionDays: number
  whispersReadToken?: string
  rateSalt: string
}

const DEV_ENVIRONMENTS = new Set(['development', 'dev', 'local'])

/**
 * Fail closed (security review finding 2): only an explicit development value turns production off. Unset stays
 * development so the test harness and a bare local run keep working; the committed wrangler.toml sets "production",
 * so `wrangler deploy` is safe by default and local dev opts out (worker/.dev.vars or `wrangler dev --var`).
 */
function isProduction(value: string | undefined): boolean {
  const v = (value ?? '').trim().toLowerCase()
  return v !== '' && !DEV_ENVIRONMENTS.has(v)
}

/** public salt for local development only (finding 11) */
const DEV_RATE_SALT = 'possessed-spirit'
/** last resort for a production isolate with no secret at all: random, stable for this isolate only.
 *  Created on first use: Workers forbid generating random values in global scope (deploy fails with error 10021). */
let isolateRateSalt: string | undefined
const ISOLATE_RATE_SALT = (): string => (isolateRateSalt ??= `isolate|${crypto.randomUUID()}`)

/**
 * Salt for the IP hash behind every rate-limit bucket (finding 11). RATE_LIMIT_SALT wins. Production never uses the
 * public development salt: without RATE_LIMIT_SALT it derives one from the Worker's secrets (stable across
 * isolates, so KV buckets keep working, and unknown to anyone without those secrets), and with no secret at all it
 * uses a random per-isolate salt. Only ever used as SHA-256 input; never log or return it.
 */
export function resolveRateSalt(env: Env): string {
  const explicit = env.RATE_LIMIT_SALT?.trim()
  if (explicit) return explicit
  if (!isProduction(env.ENVIRONMENT)) return DEV_RATE_SALT
  const secrets = [env.ANTHROPIC_API_KEY, env.GEMINI_API_KEY, env.WHISPERS_READ_TOKEN, env.AUTH_COOKIE_SECRET, env.GOOGLE_CLIENT_SECRET]
    .map((s) => s?.trim() ?? '')
  return secrets.some(Boolean) ? `derived|${secrets.join('|')}` : ISOLATE_RATE_SALT()
}

export function loadConfig(env: Env): Config {
  const production = isProduction(env.ENVIRONMENT)
  const gemini = looksLikeKey(env.GEMINI_API_KEY) ? env.GEMINI_API_KEY.trim() : undefined
  const anthropic = looksLikeKey(env.ANTHROPIC_API_KEY) ? env.ANTHROPIC_API_KEY.trim() : undefined
  const nebius = looksLikeKey(env.NEBIUS_API_KEY) ? env.NEBIUS_API_KEY.trim() : undefined
  const nebiusFlash = env.NEBIUS_MODEL_FLASH?.trim() || undefined
  const visionFlag = env.NEBIUS_FLASH_VISION?.trim().toLowerCase()
  const attemptCap = intEnv(env.AI_REQUEST_TIMEOUT_MS, 1000, 60_000)

  const routes = {} as Record<SpiritTask, RouteStep[]>
  const budgets = {} as Record<SpiritTask, { attempt: number; total: number }>
  const overrides: Record<SpiritTask, string | undefined> = {
    identify: env.SPIRIT_ROUTE_IDENTIFY,
    speak: env.SPIRIT_ROUTE_SPEAK,
    fuse: env.SPIRIT_ROUTE_FUSE,
    script: env.SPIRIT_ROUTE_SCRIPT,
    ask: env.SPIRIT_ROUTE_ASK,
  }
  for (const task of Object.keys(DEFAULT_ROUTES) as SpiritTask[]) {
    routes[task] = parseRoute(overrides[task]) ?? DEFAULT_ROUTES[task]
    const b = SPIRIT_TASK_BUDGET_MS[task]
    budgets[task] = { attempt: attemptCap ? Math.min(attemptCap, b.attempt) : b.attempt, total: b.total }
  }

  const origins = new Set<string>()
  for (const o of (env.ALLOWED_ORIGINS ?? '').split(',')) {
    const t = o.trim().replace(/\/+$/, '')
    if (t) origins.add(t)
  }

  return {
    production,
    keys: { gemini, anthropic, nebius },
    configured: { gemini: !!gemini, anthropic: !!anthropic, nebius: !!nebius },
    models: {
      flash: { gemini: env.GEMINI_MODEL_FLASH?.trim() || DEFAULT_MODELS.geminiFlash, nebius: nebiusFlash ?? DEFAULT_MODELS.nebiusFlash },
      lite: { gemini: env.GEMINI_MODEL_LITE?.trim() || DEFAULT_MODELS.geminiLite, nebius: env.NEBIUS_MODEL_LITE?.trim() || DEFAULT_MODELS.nebiusLite },
      sonnet: { anthropic: env.ANTHROPIC_MODEL_SONNET?.trim() || DEFAULT_MODELS.anthropicSonnet },
      haiku: { anthropic: env.ANTHROPIC_MODEL_HAIKU?.trim() || DEFAULT_MODELS.anthropicHaiku },
    },
    nebiusVision: visionFlag === 'true' ? true : visionFlag === 'false' ? false : !nebiusFlash,
    geminiThinkingLevel: env.GEMINI_THINKING_LEVEL?.trim() || undefined,
    anthropicEffort: (['low', 'medium', 'high'] as const).find((e) => e === env.ANTHROPIC_EFFORT?.trim().toLowerCase()) ?? 'low',
    routes,
    budgets,
    cacheEnabled: (env.AI_CACHE_ENABLED ?? 'true').toLowerCase() !== 'false',
    rateLimitEnabled: (env.RATE_LIMIT_ENABLED ?? 'true').toLowerCase() !== 'false',
    dailyCallBudget: intEnv(env.AI_DAILY_CALL_BUDGET, 0, 10_000_000) ?? (production ? DEFAULT_PRODUCTION_DAILY_CALL_BUDGET : undefined),
    allowedOrigins: origins,
    whisperRetentionDays: intEnv(env.WHISPER_RETENTION_DAYS, 1, 3650) ?? 90,
    whispersReadToken: env.WHISPERS_READ_TOKEN?.trim() || undefined,
    rateSalt: resolveRateSalt(env),
  }
}

/** effective steps for a task: only providers with a key, each with its resolved model id */
export interface ResolvedStep extends RouteStep {
  model: string
}
export function resolveRoute(cfg: Config, task: SpiritTask): ResolvedStep[] {
  const out: ResolvedStep[] = []
  for (const step of cfg.routes[task]) {
    if (!cfg.configured[step.provider]) continue
    // /identify sends an image: Nebius takes part only through its vision-capable tier (flash) and only when configured so
    if (task === 'identify' && step.provider === 'nebius' && !(step.tier === 'flash' && cfg.nebiusVision)) continue
    const model = cfg.models[step.tier][step.provider]
    if (model) out.push({ ...step, model })
  }
  return out
}
