/**
 * Optional Google sign-in client (worker/src/auth, docs/_handoff/AUTH.md). Guests never need it.
 *
 * The session is an HttpOnly SameSite=Lax cookie, so sign-in only works when the site and the Worker share ONE origin:
 * this always calls same-origin `/api/auth`, never VITE_SPIRIT_URL. On a split host it simply reports "unavailable".
 */
import { z } from 'zod'

export const AUTH_BASE = '/api/auth'
const TIMEOUT_MS = 8000

const AuthUser = z.object({ name: z.string().nullable(), email: z.string().nullable(), avatarUrl: z.string().nullable() })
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
}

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
