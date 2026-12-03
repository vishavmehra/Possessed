/**
 * Optional "Sign in with Google", entirely on Cloudflare: OAuth 2.0 authorization code flow with PKCE (S256),
 * profile from Google's OpenID userinfo endpoint, users + sessions in D1 (binding SPIRIT_DB, worker/migrations).
 *
 *   GET  /auth/google/start?returnTo=/crypt  302 to Google; state + PKCE verifier ride in a signed HttpOnly cookie (10 min)
 *   GET  /auth/google/callback               302 back to returnTo with ?auth=signed-in | ?auth=error&reason=..., sets the session
 *   GET  /auth/me                            { configured, signedIn, user?, reason? }
 *   POST /auth/logout                        deletes the session row, clears the cookie
 *   POST /auth/judge {username, password}    signs in the fixed Kiroween judge (password = JUDGE_PASSWORD secret), same session
 *   GET  /judge/pack                         the Judge's Lab pack (R2 judge/v1/pack.json), judge sessions only
 *
 * The session cookie carries 32 random bytes; D1 keeps only their SHA-256. No code, token, secret or email is ever
 * logged or put in a response body. Cookies only work when the site and /api share one origin. See docs/_handoff/AUTH.md.
 */
import { sha256Hex } from '../../../shared/cacheKey'
import { looksLikeKey } from '../config'
import type { RateSpec } from '../config'
import type { D1Database, Env } from '../env'
import { SpiritError } from '../errors'
import { errorResponse, jsonResponse, readJsonBody } from '../http'
import type { FetchLike } from '../providers/types'
import { safeEqual } from '../whispers'

export const AUTH_RATE = {
  auth_start: { capacity: 10, refillPerSec: 10 / 60 },
  auth_callback: { capacity: 10, refillPerSec: 10 / 60 },
  auth_me: { capacity: 60, refillPerSec: 1 },
  auth_logout: { capacity: 10, refillPerSec: 0.2 },
  /** the judge password is public (README): this only keeps scripts off D1. 5 tries, then 1 per 12 s */
  auth_judge: { capacity: 5, refillPerSec: 5 / 60 },
  judge_pack: { capacity: 10, refillPerSec: 10 / 60 },
} satisfies Record<string, RateSpec>
type AuthRateClass = keyof typeof AUTH_RATE

const ROUTES: Record<string, { method: 'GET' | 'POST'; klass: AuthRateClass }> = {
  '/auth/google/start': { method: 'GET', klass: 'auth_start' },
  '/auth/google/callback': { method: 'GET', klass: 'auth_callback' },
  '/auth/me': { method: 'GET', klass: 'auth_me' },
  '/auth/logout': { method: 'POST', klass: 'auth_logout' },
  '/auth/judge': { method: 'POST', klass: 'auth_judge' },
}

/** The one judge account: a fixed identity in the users table (a Google `sub` is all digits, so this never collides). */
export const JUDGE_USERNAME = 'judge'
export const JUDGE_SUB = 'judge:kiroween'
const JUDGE_NAME = 'Kiroween Judge'
/** R2 key (REELS bucket) of the Judge's Lab pack; the owner uploads it with wrangler (docs/_handoff/AUTH.md) */
export const JUDGE_PACK_KEY = 'judge/v1/pack.json'

export const SESSION_TTL_MS = 30 * 86_400_000
/** a rolling session is pushed forward at most once a day (one D1 write per user per day, not per request) */
const ROLL_AFTER_MS = 86_400_000
const STATE_TTL_MS = 10 * 60_000
const GOOGLE_AUTH = 'https://accounts.google.com/o/oauth2/v2/auth'
const GOOGLE_TOKEN = 'https://oauth2.googleapis.com/token'
const GOOGLE_USERINFO = 'https://openidconnect.googleapis.com/v1/userinfo'
/** the browser-facing callback path (the Vite proxy / site route strips /api before the Worker sees it) */
export const CALLBACK_PATH = '/api/auth/google/callback'
/** where `npm run dev` serves the app; override with APP_ORIGIN */
const DEV_APP_ORIGIN = 'http://127.0.0.1:5173'
const LOCAL_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?$/
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/
const enc = new TextEncoder()

export interface AuthUser {
  name: string | null
  email: string | null
  avatarUrl: string | null
  /** only the judge account carries a role; optional so older clients still parse */
  role?: 'judge'
}
export type AuthUnavailableReason = 'missing_google_credentials' | 'missing_database'
export interface AuthMe {
  configured: boolean
  signedIn: boolean
  user?: AuthUser
  reason?: AuthUnavailableReason
}

export interface AuthDeps {
  cors: Record<string, string>
  requestId: string
  now: () => number
  fetchImpl: FetchLike
  /** per-IP token bucket (the Spirit limiter); omitted when RATE_LIMIT_ENABLED=false */
  rateLimit?: (klass: string, spec: RateSpec) => Promise<{ allowed: boolean; retryAfterSec: number }>
}

/** `errorCode` is a short, value-free label for the request log */
export interface AuthResult {
  res: Response
  errorCode?: string
}

/* ───────────────────────── config ───────────────────────── */

interface AuthConfig {
  clientId?: string
  clientSecret?: string
  db?: D1Database
  /** HMAC key for the OAuth state cookie */
  stateKey: string
  appOrigin: string
  secure: boolean
  reason?: AuthUnavailableReason
}

function originOf(v: string | null | undefined): string | undefined {
  if (!v?.trim()) return undefined
  try {
    const o = new URL(v.trim()).origin
    return o === 'null' ? undefined : o
  } catch {
    return undefined
  }
}

/**
 * The origin the BROWSER sees (redirect_uri and cookie scope). APP_ORIGIN wins. Production without it: the request origin
 * (site and Worker share a host). Development: the Vite proxy rewrites Host, so take the app page's Referer when it is a
 * local origin (localhost and 127.0.0.1 are different cookie hosts), else the default dev server.
 */
export function resolveAppOrigin(explicit: string | undefined, production: boolean, url: URL, referer: string | null): string {
  const set = originOf(explicit)
  if (set) return set
  if (production) return url.origin
  const ref = originOf(referer)
  return ref && LOCAL_ORIGIN.test(ref) ? ref : DEV_APP_ORIGIN
}

function loadAuthConfig(env: Env, req: Request, url: URL): AuthConfig {
  const clientId = looksLikeKey(env.GOOGLE_CLIENT_ID) ? env.GOOGLE_CLIENT_ID.trim() : undefined
  const clientSecret = looksLikeKey(env.GOOGLE_CLIENT_SECRET) ? env.GOOGLE_CLIENT_SECRET.trim() : undefined
  const production = (env.ENVIRONMENT ?? 'development').toLowerCase() === 'production'
  const appOrigin = resolveAppOrigin(env.APP_ORIGIN, production, url, req.headers.get('referer'))
  const reason: AuthUnavailableReason | undefined = !clientId || !clientSecret ? 'missing_google_credentials' : !env.SPIRIT_DB ? 'missing_database' : undefined
  return {
    clientId,
    clientSecret,
    db: env.SPIRIT_DB,
    stateKey: `possessed-oauth-state|${env.AUTH_COOKIE_SECRET?.trim() || clientSecret || ''}`,
    appOrigin,
    secure: !LOCAL_ORIGIN.test(appOrigin),
    reason,
  }
}

const UNAVAILABLE_MESSAGE: Record<AuthUnavailableReason, string> = {
  missing_google_credentials: 'Google sign-in is not configured on this server: set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET (see docs/_handoff/AUTH.md).',
  missing_database: 'Google sign-in needs the SPIRIT_DB D1 binding (see docs/_handoff/AUTH.md).',
}

/* ───────────────────────── small helpers ───────────────────────── */

function b64url(bytes: Uint8Array): string {
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromB64url(s: string): Uint8Array<ArrayBuffer> | null {
  try {
    const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'))
    const out = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
    return out
  } catch {
    return null
  }
}

const randomToken = () => b64url(crypto.getRandomValues(new Uint8Array(32)))

/**
 * Only same-origin relative paths survive (no open redirect): must start with one "/", no backslash or control
 * character, must not resolve to another origin or to /api. Anything else becomes "/".
 */
export function safeReturnTo(v: string | null | undefined): string {
  if (!v || v.length > 512 || !v.startsWith('/') || v.startsWith('//') || /[\\\u0000-\u001f\u007f]/.test(v)) return '/'
  try {
    const u = new URL(v, 'https://app.invalid')
    const out = u.pathname + u.search + u.hash
    if (u.origin !== 'https://app.invalid' || out.startsWith('//') || u.pathname === '/api' || u.pathname.startsWith('/api/')) return '/'
    return out
  } catch {
    return '/'
  }
}

function withQuery(path: string, params: Record<string, string>): string {
  const u = new URL(path, 'https://app.invalid')
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v)
  return u.pathname + u.search + u.hash
}

const cookieName = (base: string, secure: boolean) => (secure ? `__Host-${base}` : base)
const SESSION_COOKIE = 'psd_session'
const STATE_COOKIE = 'psd_oauth'

/** HttpOnly; SameSite=Lax (the Google callback is a top-level GET, so Lax still carries the state cookie); Secure off on localhost */
export function serializeCookie(name: string, value: string, maxAgeSec: number, secure: boolean): string {
  return `${cookieName(name, secure)}=${value}; Max-Age=${maxAgeSec}; Path=/; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`
}

function readCookie(req: Request, name: string, secure: boolean): string | undefined {
  const want = cookieName(name, secure)
  for (const part of (req.headers.get('cookie') ?? '').split(';')) {
    const i = part.indexOf('=')
    if (i > 0 && part.slice(0, i).trim() === want) return part.slice(i + 1).trim()
  }
  return undefined
}

function redirect(location: string, cookies: string[]): Response {
  // no-referrer: the callback URL carried the authorization code; never leak it to the next page
  const h = new Headers({ location, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' })
  for (const c of cookies) h.append('set-cookie', c)
  return new Response(null, { status: 302, headers: h })
}

/* ───────────────────────── signed OAuth state cookie ───────────────────────── */

interface StatePayload {
  /** state */
  s: string
  /** PKCE code_verifier */
  v: string
  /** returnTo (already safe) */
  r: string
  /** redirect_uri used at /start (must be repeated verbatim at the token endpoint) */
  u: string
  /** issued at, ms */
  t: number
}

const hmacKey = (secret: string) => crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify'])

async function sealState(p: StatePayload, secret: string): Promise<string> {
  const body = b64url(enc.encode(JSON.stringify(p)))
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', await hmacKey(secret), enc.encode(body)))
  return `${body}.${b64url(sig)}`
}

async function openState(raw: string | undefined, secret: string, now: number): Promise<StatePayload | null> {
  if (!raw || raw.length > 4096) return null
  const [body, sig, extra] = raw.split('.')
  const sigBytes = sig ? fromB64url(sig) : null
  if (!body || !sigBytes || extra !== undefined) return null
  if (!(await crypto.subtle.verify('HMAC', await hmacKey(secret), sigBytes, enc.encode(body)))) return null
  try {
    const bytes = fromB64url(body)
    const p = bytes ? (JSON.parse(new TextDecoder().decode(bytes)) as Partial<StatePayload>) : null
    if (!p || typeof p.s !== 'string' || typeof p.v !== 'string' || typeof p.r !== 'string' || typeof p.u !== 'string' || typeof p.t !== 'number') return null
    if (now - p.t > STATE_TTL_MS || p.t > now + 60_000) return null
    return { s: p.s, v: p.v, r: safeReturnTo(p.r), u: p.u, t: p.t }
  } catch {
    return null
  }
}

/** constant-time string compare (both sides are short, public-length tokens) */
function sameString(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let d = 0
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return d === 0
}

/* ───────────────────────── routes ───────────────────────── */

export async function handleAuth(req: Request, env: Env, path: string, url: URL, deps: AuthDeps): Promise<AuthResult> {
  const route = ROUTES[path]
  if (!route) throw new SpiritError('NOT_FOUND', 'Unknown route')
  if (req.method !== route.method) throw new SpiritError('METHOD_NOT_ALLOWED', `Use ${route.method}`, { headers: { allow: `${route.method}, OPTIONS` } })
  if (deps.rateLimit) {
    const d = await deps.rateLimit(route.klass, AUTH_RATE[route.klass])
    if (!d.allowed) throw new SpiritError('RATE_LIMITED', 'Too many sign-in requests. Please slow down.', { headers: { 'retry-after': String(d.retryAfterSec) } })
  }
  const cfg = loadAuthConfig(env, req, url)
  const json = (body: unknown, cookie?: string) =>
    jsonResponse(body, 200, { ...deps.cors, 'x-request-id': deps.requestId, ...(cookie ? { 'set-cookie': cookie } : {}) })

  switch (path) {
    case '/auth/judge':
      return judge(req, env, cfg, deps, json)
    case '/auth/google/start':
      return { res: await start(url, cfg, deps.now()) }
    case '/auth/google/callback':
      return callback(url, req, cfg, deps)
    case '/auth/me':
      return me(req, cfg, deps.now(), json)
    default:
      return logout(req, cfg, json)
  }
}

async function start(url: URL, cfg: AuthConfig, now: number): Promise<Response> {
  if (cfg.reason) throw new SpiritError('PROVIDER_UNAVAILABLE', UNAVAILABLE_MESSAGE[cfg.reason], { details: [{ path: 'reason', message: cfg.reason }] })
  const state = randomToken()
  const verifier = randomToken()
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(verifier))))
  const redirectUri = cfg.appOrigin + CALLBACK_PATH
  const sealed = await sealState({ s: state, v: verifier, r: safeReturnTo(url.searchParams.get('returnTo')), u: redirectUri, t: now }, cfg.stateKey)
  const google = new URL(GOOGLE_AUTH)
  google.search = new URLSearchParams({
    client_id: cfg.clientId!,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    prompt: 'select_account',
  }).toString()
  return redirect(google.toString(), [serializeCookie(STATE_COOKIE, sealed, STATE_TTL_MS / 1000, cfg.secure)])
}

type CallbackFailure = 'denied' | 'state' | 'code' | 'google' | 'server' | 'unavailable'

async function callback(url: URL, req: Request, cfg: AuthConfig, deps: AuthDeps): Promise<AuthResult> {
  const now = deps.now()
  const clearState = serializeCookie(STATE_COOKIE, '', 0, cfg.secure)
  const st = await openState(readCookie(req, STATE_COOKIE, cfg.secure), cfg.stateKey, now)
  const back = st?.r ?? '/'
  const fail = (reason: CallbackFailure, errorCode: string): AuthResult => ({
    res: redirect(withQuery(back, { auth: 'error', reason }), [clearState]),
    errorCode,
  })

  if (cfg.reason) return fail('unavailable', `auth_${cfg.reason}`)
  if (url.searchParams.has('error')) return fail('denied', 'oauth_denied')
  const state = url.searchParams.get('state') ?? ''
  if (!st || !state || !sameString(state, st.s)) return fail('state', 'oauth_state_mismatch')
  const code = url.searchParams.get('code')
  if (!code || code.length > 2048) return fail('code', 'oauth_missing_code')

  // 1. code -> access token (PKCE verifier proves we started this flow)
  let accessToken: string
  try {
    const r = await deps.fetchImpl(GOOGLE_TOKEN, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body: new URLSearchParams({
        code,
        client_id: cfg.clientId!,
        client_secret: cfg.clientSecret!,
        redirect_uri: st.u,
        grant_type: 'authorization_code',
        code_verifier: st.v,
      }).toString(),
      signal: AbortSignal.timeout(10_000),
    })
    if (!r.ok) return fail('google', `oauth_token_http_${r.status}`)
    const body = (await r.json().catch(() => null)) as { access_token?: unknown } | null
    if (typeof body?.access_token !== 'string' || !body.access_token) return fail('google', 'oauth_token_invalid')
    accessToken = body.access_token
  } catch {
    return fail('google', 'oauth_token_network')
  }

  // 2. profile from the OpenID userinfo endpoint (identity = `sub`; email is display only, never used to link accounts)
  let profile: { sub: string; name: string | null; email: string | null; avatarUrl: string | null }
  try {
    const r = await deps.fetchImpl(GOOGLE_USERINFO, { headers: { authorization: `Bearer ${accessToken}`, accept: 'application/json' }, signal: AbortSignal.timeout(10_000) })
    if (!r.ok) return fail('google', `oauth_userinfo_http_${r.status}`)
    const p = (await r.json().catch(() => null)) as Record<string, unknown> | null
    const str = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)
    const sub = str(p?.sub, 255)
    if (!sub) return fail('google', 'oauth_userinfo_invalid')
    const pic = str(p?.picture, 2048)
    profile = { sub, name: str(p?.name, 200), email: str(p?.email, 320), avatarUrl: pic?.startsWith('https://') ? pic : null }
  } catch {
    return fail('google', 'oauth_userinfo_network')
  }

  // 3. upsert the user, open a session (only the token's hash is stored)
  const token = randomToken()
  try {
    const db = cfg.db!
    const row = await db
      .prepare(
        `INSERT INTO users (google_sub, name, email, avatar_url, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (google_sub) DO UPDATE SET name = excluded.name, email = excluded.email, avatar_url = excluded.avatar_url, last_seen_at = excluded.last_seen_at
         RETURNING id`,
      )
      .bind(profile.sub, profile.name, profile.email, profile.avatarUrl, now, now)
      .first<{ id: number }>()
    if (!row) return fail('server', 'auth_db_upsert_empty')
    await db.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)').bind(await sha256Hex(token), row.id, now, now + SESSION_TTL_MS).run()
    await db.prepare('DELETE FROM sessions WHERE expires_at <= ?').bind(now).run()
  } catch {
    return fail('server', 'auth_db_error')
  }
  return { res: redirect(withQuery(back, { auth: 'signed-in' }), [clearState, serializeCookie(SESSION_COOKIE, token, SESSION_TTL_MS / 1000, cfg.secure)]) }
}

const DB_NOT_READY = 'The account database is not ready (apply the D1 migrations, see docs/_handoff/AUTH.md).'

interface Session {
  hash: string
  token: string
  expiresAt: number
  userId: number
  user: AuthUser
}

/** The live session behind the cookie, or null (an expired row is deleted on the way). Throws when D1 is not migrated. */
async function sessionOf(req: Request, cfg: AuthConfig, now: number): Promise<Session | null> {
  const token = readCookie(req, SESSION_COOKIE, cfg.secure)
  const db = cfg.db
  if (!token || !TOKEN_RE.test(token) || !db) return null
  try {
    const hash = await sha256Hex(token)
    const row = await db
      .prepare(
        `SELECT s.expires_at AS expiresAt, u.id AS userId, u.google_sub AS sub, u.name AS name, u.email AS email, u.avatar_url AS avatarUrl
         FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`,
      )
      .bind(hash)
      .first<{ expiresAt: number; userId: number; sub: string; name: string | null; email: string | null; avatarUrl: string | null }>()
    if (!row || row.expiresAt <= now) {
      if (row) await db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(hash).run()
      return null
    }
    const user: AuthUser = { name: row.name, email: row.email, avatarUrl: row.avatarUrl, ...(row.sub === JUDGE_SUB ? { role: 'judge' as const } : {}) }
    return { hash, token, expiresAt: row.expiresAt, userId: row.userId, user }
  } catch {
    throw new SpiritError('PROVIDER_UNAVAILABLE', DB_NOT_READY)
  }
}

/**
 * `configured` speaks for Google sign-in only. A judge session needs nothing but D1, so it is reported even where Google is
 * not set up (then `configured:false, signedIn:true` plus the reason).
 */
async function me(req: Request, cfg: AuthConfig, now: number, json: (b: AuthMe, cookie?: string) => Response): Promise<AuthResult> {
  const out: AuthMe = cfg.reason ? { configured: false, signedIn: false, reason: cfg.reason } : { configured: true, signedIn: false }
  if (!readCookie(req, SESSION_COOKIE, cfg.secure) || !cfg.db) return { res: json(out) }
  const s = await sessionOf(req, cfg, now)
  if (!s) return { res: json(out, serializeCookie(SESSION_COOKIE, '', 0, cfg.secure)) }
  let cookie: string | undefined
  if (SESSION_TTL_MS - (s.expiresAt - now) >= ROLL_AFTER_MS) {
    try {
      await cfg.db.prepare('UPDATE sessions SET expires_at = ? WHERE token_hash = ?').bind(now + SESSION_TTL_MS, s.hash).run()
      await cfg.db.prepare('UPDATE users SET last_seen_at = ? WHERE id = ?').bind(now, s.userId).run()
    } catch {
      throw new SpiritError('PROVIDER_UNAVAILABLE', DB_NOT_READY)
    }
    cookie = serializeCookie(SESSION_COOKIE, s.token, SESSION_TTL_MS / 1000, cfg.secure)
  }
  return { res: json({ configured: !cfg.reason, signedIn: true, user: s.user, ...(cfg.reason ? { reason: cfg.reason } : {}) }, cookie) }
}

/**
 * Judge sign-in. The README prints these credentials, so the account gets a visitor's rights plus read access to the
 * Judge's Lab pack, nothing more. The password is the JUDGE_PASSWORD secret, compared in constant time.
 */
async function judge(req: Request, env: Env, cfg: AuthConfig, deps: AuthDeps, json: (b: { signedIn: true; user: AuthUser }, cookie?: string) => Response): Promise<AuthResult> {
  const secret = env.JUDGE_PASSWORD?.trim()
  if (!secret) {
    throw new SpiritError('PROVIDER_UNAVAILABLE', 'Judge sign-in is not configured on this server: set the JUDGE_PASSWORD secret (see docs/_handoff/AUTH.md).', {
      details: [{ path: 'reason', message: 'missing_judge_password' }],
    })
  }
  if (!cfg.db) throw new SpiritError('PROVIDER_UNAVAILABLE', UNAVAILABLE_MESSAGE.missing_database, { details: [{ path: 'reason', message: 'missing_database' }] })
  const body = (await readJsonBody(req, 2048)) as { username?: unknown; password?: unknown } | null
  // trimmed (copied from the README), username case-insensitive (phone keyboards capitalise the first letter)
  const username = typeof body?.username === 'string' ? body.username.trim().toLowerCase() : ''
  const password = typeof body?.password === 'string' ? body.password.trim() : ''
  if (!username || !password || username.length > 64 || password.length > 256) throw new SpiritError('INVALID_INPUT', 'Enter the judge username and password.')
  // both compares always run (no short circuit), so the timing does not tell which one failed
  if (!(Number(safeEqual(username, JUDGE_USERNAME)) & Number(safeEqual(password, secret)))) {
    return { res: errorResponse(new SpiritError('UNAUTHENTICATED', 'That username and password do not match.'), deps.requestId, deps.cors), errorCode: 'judge_wrong_credentials' }
  }

  const now = deps.now()
  const token = randomToken()
  try {
    const row = await cfg.db
      .prepare(
        `INSERT INTO users (google_sub, name, email, avatar_url, created_at, last_seen_at) VALUES (?, ?, NULL, NULL, ?, ?)
         ON CONFLICT (google_sub) DO UPDATE SET name = excluded.name, last_seen_at = excluded.last_seen_at
         RETURNING id`,
      )
      .bind(JUDGE_SUB, JUDGE_NAME, now, now)
      .first<{ id: number }>()
    if (!row) throw new Error('empty upsert')
    await cfg.db.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)').bind(await sha256Hex(token), row.id, now, now + SESSION_TTL_MS).run()
    await cfg.db.prepare('DELETE FROM sessions WHERE expires_at <= ?').bind(now).run()
  } catch {
    throw new SpiritError('PROVIDER_UNAVAILABLE', DB_NOT_READY)
  }
  const user: AuthUser = { name: JUDGE_NAME, email: null, avatarUrl: null, role: 'judge' }
  return { res: json({ signedIn: true, user }, serializeCookie(SESSION_COOKIE, token, SESSION_TTL_MS / 1000, cfg.secure)) }
}

/** GET /judge/pack: the Judge's Lab (R2 REELS, JUDGE_PACK_KEY) for a judge session. Anyone else gets 401. */
export async function handleJudgePack(req: Request, env: Env, url: URL, deps: Omit<AuthDeps, 'fetchImpl'>): Promise<Response> {
  if (req.method !== 'GET') throw new SpiritError('METHOD_NOT_ALLOWED', 'Use GET', { headers: { allow: 'GET, OPTIONS' } })
  if (deps.rateLimit) {
    const d = await deps.rateLimit('judge_pack', AUTH_RATE.judge_pack)
    if (!d.allowed) throw new SpiritError('RATE_LIMITED', "Too many requests for the Judge's Lab. Please slow down.", { headers: { 'retry-after': String(d.retryAfterSec) } })
  }
  const cfg = loadAuthConfig(env, req, url)
  if (!cfg.db) throw new SpiritError('PROVIDER_UNAVAILABLE', UNAVAILABLE_MESSAGE.missing_database)
  const s = await sessionOf(req, cfg, deps.now())
  if (s?.user.role !== 'judge') throw new SpiritError('UNAUTHENTICATED', "Sign in as the judge to open the Judge's Lab.")
  if (!env.REELS) throw new SpiritError('PROVIDER_UNAVAILABLE', "The Judge's Lab needs the REELS R2 binding on this server.")
  const obj = await env.REELS.get(JUDGE_PACK_KEY)
  if (!obj) throw new SpiritError('NOT_FOUND', "The Judge's Lab has not been uploaded to this server yet.")
  return new Response(obj.body, {
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'private, no-store',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
      ...deps.cors,
      'x-request-id': deps.requestId,
    },
  })
}

async function logout(req: Request, cfg: AuthConfig, json: (b: { signedIn: false }, cookie?: string) => Response): Promise<AuthResult> {
  const token = readCookie(req, SESSION_COOKIE, cfg.secure)
  let errorCode: string | undefined
  if (token && TOKEN_RE.test(token) && cfg.db) {
    try {
      await cfg.db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256Hex(token)).run()
    } catch {
      errorCode = 'auth_db_error' // the cookie is still cleared; the orphaned row expires on its own
    }
  }
  return { res: json({ signedIn: false }, serializeCookie(SESSION_COOKIE, '', 0, cfg.secure)), errorCode }
}
