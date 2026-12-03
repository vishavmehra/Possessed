/**
 * Minimal ambient Cloudflare types + the Worker Env. Written by hand so the worker typechecks without
 * installing @cloudflare/workers-types (swap them in later if wanted; these are structural subsets).
 */

import type { DurableObjectNamespaceLike } from './arena/cf'

export interface KVNamespace {
  get(key: string): Promise<string | null>
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>
  delete(key: string): Promise<void>
  list(options?: { prefix?: string; limit?: number; cursor?: string }): Promise<{
    keys: Array<{ name: string }>
    list_complete: boolean
    cursor?: string
  }>
}

/** structural subset of Cloudflare D1 (only what worker/src/auth uses) */
export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement
  first<T = Record<string, unknown>>(): Promise<T | null>
  run(): Promise<unknown>
}
export interface D1Database {
  prepare(query: string): D1PreparedStatement
}

/** structural subset of Cloudflare R2 (only what worker/src/reels uses) */
export interface R2HTTPMetadata {
  contentType?: string
  cacheControl?: string
}
export interface R2Object {
  key: string
  size: number
  httpEtag: string
  uploaded: Date
  customMetadata?: Record<string, string>
  httpMetadata?: R2HTTPMetadata
}
export interface R2ObjectBody extends R2Object {
  body: ReadableStream<Uint8Array>
}
export interface R2Bucket {
  put(
    key: string,
    value: ArrayBuffer | Uint8Array,
    options?: { httpMetadata?: R2HTTPMetadata; customMetadata?: Record<string, string> },
  ): Promise<R2Object | null>
  get(key: string, options?: { range?: { offset: number; length: number } }): Promise<R2ObjectBody | null>
  head(key: string): Promise<R2Object | null>
  delete(key: string): Promise<void>
}

export interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void
}

export interface Env {
  /* secrets (wrangler secret put / .dev.vars) — never exposed to the browser or /health */
  GEMINI_API_KEY?: string
  ANTHROPIC_API_KEY?: string
  /** optional Nebius Token Factory key: last-resort fallback after Gemini/Anthropic (worker/src/providers/nebius.ts). Unset = Nebius is skipped. */
  NEBIUS_API_KEY?: string
  /** optional bearer token required by GET /whispers */
  WHISPERS_READ_TOKEN?: string
  /** optional salt for the IP hash used by the rate limiter */
  RATE_LIMIT_SALT?: string
  /** optional "Sign in with Google" (worker/src/auth): OAuth Web client from Google Cloud Console. Both unset = sign-in unavailable. */
  GOOGLE_CLIENT_ID?: string
  GOOGLE_CLIENT_SECRET?: string
  /** optional HMAC key for the OAuth state cookie; falls back to GOOGLE_CLIENT_SECRET */
  AUTH_COOKIE_SECRET?: string
  /** public origin of the site that serves /api (OAuth redirect_uri + cookie host), e.g. https://possessed.example.com.
   *  Default: the request origin in production, the app page's local origin (or http://127.0.0.1:5173) in development. */
  APP_ORIGIN?: string
  /** password of the fixed judge account (POST /auth/judge). It is public on purpose (README); unset = judge sign-in answers 503. */
  JUDGE_PASSWORD?: string

  /* model ids (defaults in config.ts; verify against the provider's live model list before production) */
  GEMINI_MODEL_FLASH?: string
  GEMINI_MODEL_LITE?: string
  ANTHROPIC_MODEL_SONNET?: string
  ANTHROPIC_MODEL_HAIKU?: string
  /** Nebius model ids: flash = vision-capable (used by identify, fuse, script), lite = text only (speak, ask). Defaults in config.ts, unverified. */
  NEBIUS_MODEL_FLASH?: string
  NEBIUS_MODEL_LITE?: string
  /** "true" | "false": whether NEBIUS_MODEL_FLASH accepts images, so /identify may use Nebius. Default: true for the default model, false once NEBIUS_MODEL_FLASH is overridden. */
  NEBIUS_FLASH_VISION?: string
  /** optional: sets generationConfig.thinkingConfig.thinkingLevel for Gemini 3.x (e.g. "low") */
  GEMINI_THINKING_LEVEL?: string
  /** optional: output_config.effort sent to Anthropic, low (default) | medium | high. Higher = slower, more thinking. */
  ANTHROPIC_EFFORT?: string

  /* routing overrides, e.g. SPIRIT_ROUTE_FUSE="anthropic:sonnet,gemini:flash,nebius:flash" */
  SPIRIT_ROUTE_IDENTIFY?: string
  SPIRIT_ROUTE_SPEAK?: string
  SPIRIT_ROUTE_FUSE?: string
  SPIRIT_ROUTE_SCRIPT?: string
  SPIRIT_ROUTE_ASK?: string

  /* limits / behaviour */
  /** "development" | "dev" | "local" = development; any other non-blank value = production (fail closed). wrangler.toml commits "production". */
  ENVIRONMENT?: string
  /** comma separated extra allowed CORS origins (production site) */
  ALLOWED_ORIGINS?: string
  AI_CACHE_ENABLED?: string
  /** per-attempt provider timeout override in ms */
  AI_REQUEST_TIMEOUT_MS?: string
  /** max live provider calls per UTC day (blank = unlimited). Best effort, not atomic. */
  AI_DAILY_CALL_BUDGET?: string
  RATE_LIMIT_ENABLED?: string
  WHISPER_RETENTION_DAYS?: string

  /* optional bindings (see wrangler.toml) */
  SPIRIT_KV?: KVNamespace
  /** app database (D1, worker/migrations): Google sign-in users + sessions. Without it sign-in reports unavailable. */
  SPIRIT_DB?: D1Database
  /** Haunted Arena Durable Object namespace (see wrangler.toml); without it /arena/new answers 503 and the browser uses local mode */
  ARENA_ROOM?: DurableObjectNamespaceLike
  /** shared reel MP4s (R2 bucket possessed-reels, worker/src/reels); without it /reels/* answers 503 "sharing unavailable" */
  REELS?: R2Bucket
}
