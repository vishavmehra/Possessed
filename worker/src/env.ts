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

/** reserved for a future D1-backed Whispers store (see wrangler.toml); not used yet */
export interface D1Database {
  prepare(query: string): unknown
}

export interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void
}

export interface Env {
  /* secrets (wrangler secret put / .dev.vars) — never exposed to the browser or /health */
  GEMINI_API_KEY?: string
  ANTHROPIC_API_KEY?: string
  /** optional bearer token required by GET /whispers */
  WHISPERS_READ_TOKEN?: string
  /** optional salt for the IP hash used by the rate limiter */
  RATE_LIMIT_SALT?: string

  /* model ids (defaults in config.ts; verify against the provider's live model list before production) */
  GEMINI_MODEL_FLASH?: string
  GEMINI_MODEL_LITE?: string
  ANTHROPIC_MODEL_SONNET?: string
  ANTHROPIC_MODEL_HAIKU?: string
  /** optional: sets generationConfig.thinkingConfig.thinkingLevel for Gemini 3.x (e.g. "low") */
  GEMINI_THINKING_LEVEL?: string
  /** optional: output_config.effort sent to Anthropic, low (default) | medium | high. Higher = slower, more thinking. */
  ANTHROPIC_EFFORT?: string

  /* routing overrides, e.g. SPIRIT_ROUTE_FUSE="anthropic:sonnet,gemini:flash" */
  SPIRIT_ROUTE_IDENTIFY?: string
  SPIRIT_ROUTE_SPEAK?: string
  SPIRIT_ROUTE_FUSE?: string
  SPIRIT_ROUTE_SCRIPT?: string
  SPIRIT_ROUTE_ASK?: string

  /* limits / behaviour */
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
  SPIRIT_DB?: D1Database
  /** Haunted Arena Durable Object namespace (see wrangler.toml); without it /arena/new answers 503 and the browser uses local mode */
  ARENA_ROOM?: DurableObjectNamespaceLike
}
