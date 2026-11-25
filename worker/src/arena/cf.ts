/**
 * Minimal structural subsets of the Cloudflare Durable Object / WebSocket APIs used by the Arena, written by hand so
 * worker/src/arena compiles without @cloudflare/workers-types (same approach as worker/src/env.ts). Swap in the real
 * types later; these are assignable from them.
 */

export interface DurableObjectStorageLike {
  get<T = unknown>(key: string): Promise<T | undefined>
  put(key: string, value: unknown): Promise<void>
  deleteAll(): Promise<void>
  setAlarm(scheduledTime: number): Promise<void>
  deleteAlarm(): Promise<void>
}

/** A server-side hibernatable WebSocket. */
export interface HibernatableWebSocket {
  readonly readyState: number
  send(message: string): void
  close(code?: number, reason?: string): void
  serializeAttachment(value: unknown): void
  deserializeAttachment(): unknown
}

export interface DurableObjectStateLike {
  readonly storage: DurableObjectStorageLike
  blockConcurrencyWhile<T>(fn: () => Promise<T>): Promise<T>
  acceptWebSocket(ws: HibernatableWebSocket, tags?: string[]): void
  getWebSockets(tag?: string): HibernatableWebSocket[]
}

export interface DurableObjectStubLike {
  fetch(input: Request | string, init?: RequestInit): Promise<Response>
}

export interface DurableObjectNamespaceLike {
  idFromName(name: string): unknown
  get(id: unknown): DurableObjectStubLike
}

/** The `WebSocketPair` global of the Workers runtime. */
export interface WebSocketPairCtor {
  new (): { 0: HibernatableWebSocket; 1: HibernatableWebSocket }
}

/** The slice of Env the arena needs. Shares ENVIRONMENT / ALLOWED_ORIGINS with worker/src/env.ts (so Env is assignable). */
export interface ArenaEnv {
  /** Durable Object binding, see docs/_handoff/ARENA.md for the wrangler.toml lines */
  ARENA_ROOM?: DurableObjectNamespaceLike
  ENVIRONMENT?: string
  /** comma separated extra allowed origins (production site) */
  ALLOWED_ORIGINS?: string
  /** salt for the per-address hashes (shared with worker/src/config.ts) */
  RATE_LIMIT_SALT?: string
  /** 'false' turns the router's own fallback rate limits off (same switch as worker/src/config.ts) */
  RATE_LIMIT_ENABLED?: string
}

export const WS_OPEN = 1
