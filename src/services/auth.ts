/**
 * Optional Google sign-in client (worker/src/auth, docs/_handoff/AUTH.md). Guests never need it.
 *
 * The session is an HttpOnly SameSite=Lax cookie, so sign-in only works when the site and the Worker share ONE origin:
 * this always calls same-origin `/api/auth`, never VITE_SPIRIT_URL. On a split host it simply reports "unavailable".
 */
import { z } from 'zod'

export const AUTH_BASE = '/api/auth'
export const JUDGE_PACK_URL = '/api/judge/pack'
const TIMEOUT_MS = 8000

const AuthUser = z.object({
  name: z.string().nullable(),
  email: z.string().nullable(),
  avatarUrl: z.string().nullable(),
  /** 'judge' for the Kiroween judge account; a string so a future role never breaks this client */
  role: z.string().optional(),
})
export const AuthMeResponse = z.object({
  configured: z.boolean(),
  signedIn: z.boolean(),
  user: AuthUser.optional(),
  reason: z.string().optional(),
})
export type AuthUser = z.infer<typeof AuthUser>
export type AuthMe = z.infer<typeof AuthMeResponse>

export interface AuthApi {
  /** rejects when the Worker is unreachable or answers something that is not the auth contract */
  me(signal?: AbortSignal): Promise<AuthMe>
  /** full-page redirect into Google's consent screen; comes back to `returnTo` (same-origin path) */
  signInWithGoogle(returnTo?: string): void
  signOut(): Promise<void>
  /** the README's judge credentials; resolves with the judge user or rejects with an AuthCallError */
  signInJudge(username: string, password: string): Promise<AuthUser>
  /** the Judge's Lab pack (unvalidated JSON); judge sessions only */
  judgePack(signal?: AbortSignal): Promise<unknown>
}

/**
 * Why a judge call failed, in the words the form shows. `unauthenticated` = wrong credentials (sign-in) or not a judge
 * session (pack); `unconfigured` = the server has no JUDGE_PASSWORD / D1 / R2; `missing` = the pack was never uploaded.
 */
export type AuthCallKind = 'unauthenticated' | 'invalid' | 'rate-limited' | 'unconfigured' | 'missing' | 'offline'
export class AuthCallError extends Error {
  readonly kind: AuthCallKind
  readonly retryAfterSec?: number
  constructor(kind: AuthCallKind, message: string, retryAfterSec?: number) {
    super(message)
    this.name = 'AuthCallError'
    this.kind = kind
    this.retryAfterSec = retryAfterSec
  }
}

const KIND_BY_STATUS: Record<number, AuthCallKind> = { 400: 'invalid', 401: 'unauthenticated', 404: 'missing', 429: 'rate-limited', 503: 'unconfigured' }

/** like `call`, but every failure is an AuthCallError carrying the Worker's own message when it sent one */
async function judgeCall(url: string, init: RequestInit): Promise<unknown> {
  let res: Response
  try {
    res = await fetch(url, { credentials: 'same-origin', ...init, signal: init.signal ?? AbortSignal.timeout(TIMEOUT_MS) })
  } catch {
    throw new AuthCallError('offline', 'The lab did not answer. Check the connection and try again.')
  }
  const body = (await res.json().catch(() => null)) as { error?: { message?: unknown } } | null
  if (res.ok && body) return body
  const kind = KIND_BY_STATUS[res.status] ?? 'offline'
  const message = typeof body?.error?.message === 'string' && kind !== 'offline' ? body.error.message : 'The lab did not answer. Check the connection and try again.'
  const ra = Number(res.headers.get('retry-after'))
  throw new AuthCallError(kind, message, Number.isFinite(ra) && ra > 0 ? ra : undefined)
}

const JudgeSignedIn = z.object({ signedIn: z.literal(true), user: AuthUser })

async function call(path: string, init: RequestInit = {}): Promise<unknown> {
  const res = await fetch(`${AUTH_BASE}${path}`, {
    ...init,
    credentials: 'same-origin',
    headers: { accept: 'application/json' },
    signal: init.signal ?? AbortSignal.timeout(TIMEOUT_MS),
  })
  if (!res.ok) throw new Error(`auth ${path}: HTTP ${res.status}`)
  return res.json()
}

export const startUrl = (returnTo: string) => `${AUTH_BASE}/google/start?returnTo=${encodeURIComponent(returnTo)}`

export const authApi: AuthApi = {
  async me(signal) {
    return AuthMeResponse.parse(await call('/me', { signal }))
  },
  signInWithGoogle(returnTo) {
    const here = window.location.pathname + stripAuthParams(window.location.search) + window.location.hash
    window.location.assign(startUrl(returnTo ?? here))
  },
  async signOut() {
    await call('/logout', { method: 'POST' })
  },
  async signInJudge(username, password) {
    const body = await judgeCall(`${AUTH_BASE}/judge`, {
      method: 'POST',
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: JSON.stringify({ username, password }),
    })
    const p = JudgeSignedIn.safeParse(body)
    if (!p.success) throw new AuthCallError('offline', 'The lab answered something unexpected. Try again.')
    return p.data.user
  },
  judgePack(signal) {
    return judgeCall(JUDGE_PACK_URL, { headers: { accept: 'application/json' }, signal: signal ?? AbortSignal.timeout(30_000) })
  },
}

/* ───────── the ?auth=… flag the Worker appends to returnTo after the Google round trip ───────── */

export type AuthReturn = { kind: 'signed-in' } | { kind: 'error'; reason: string }

export function readAuthReturn(search: string): AuthReturn | null {
  const p = new URLSearchParams(search)
  const v = p.get('auth')
  if (v === 'signed-in') return { kind: 'signed-in' }
  if (v === 'error') return { kind: 'error', reason: p.get('reason') ?? 'unknown' }
  return null
}

/** `search` without the auth flag (keeps every other param), '' when nothing is left */
export function stripAuthParams(search: string): string {
  const p = new URLSearchParams(search)
  p.delete('auth')
  p.delete('reason')
  const s = p.toString()
  return s ? `?${s}` : ''
}

export const AUTH_ERROR_COPY: Record<string, string> = {
  denied: 'Sign-in was cancelled at Google. Nothing changed.',
  state: 'That sign-in attempt expired or started in another tab. Try again.',
  code: 'Google sent no sign-in code back. Try again.',
  google: 'Google did not confirm the sign-in. Try again in a moment.',
  server: 'The lab could not open your account record. Try again later.',
  unavailable: 'Google sign-in is not set up on this server.',
}
