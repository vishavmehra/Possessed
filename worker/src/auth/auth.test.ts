import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { beforeEach, describe, expect, it } from 'vitest'
import { sha256Hex } from '../../../shared/cacheKey'
import type { D1Database, D1PreparedStatement, Env, R2Bucket } from '../env'
import { createSpiritHandler } from '../index'
import type { LogEntry } from '../log'
import { mockFetch } from '../testkit'
import type { Call } from '../testkit'
import { JUDGE_PACK_KEY, JUDGE_SUB, resolveAppOrigin, safeReturnTo, SESSION_TTL_MS } from './index'

const CLIENT_ID = '1234567890-testclient.apps.googleusercontent.com'
const CLIENT_SECRET = 'GOCSPX-test-client-secret-0123456789'
const ACCESS_TOKEN = 'ya29.test-access-token-0123456789'
const AUTH_CODE = '4/0Atest-authorization-code'
const EMAIL = 'mara@example.com'
const T0 = 1_700_000_000_000
const DAY = 86_400_000

/** real SQLite (node:sqlite) behind the D1 subset the worker uses, with the real migration applied */
function memoryD1(): { d1: D1Database; sql: DatabaseSync } {
  const sql = new DatabaseSync(':memory:')
  sql.exec(readFileSync(new URL('../../migrations/0001_auth.sql', import.meta.url), 'utf8'))
  const stmt = (q: string, vals: unknown[]): D1PreparedStatement => ({
    bind: (...v) => stmt(q, v),
    first: async <T,>() => (sql.prepare(q).get(...(vals as never[])) as T | undefined) ?? null,
    run: async () => sql.prepare(q).run(...(vals as never[])),
  })
  return { d1: { prepare: (q) => stmt(q, []) }, sql }
}

const googleOk = (call: Call) =>
  call.url.startsWith('https://oauth2.googleapis.com/token')
    ? Response.json({ access_token: ACCESS_TOKEN, token_type: 'Bearer', expires_in: 3599, id_token: 'x.y.z' })
    : Response.json({ sub: '1098765432', name: 'Mara Lux', email: EMAIL, picture: 'https://lh3.googleusercontent.com/a/mara' })

let clock = T0
let logs: LogEntry[] = []
let db: ReturnType<typeof memoryD1>
let google: ReturnType<typeof mockFetch>
let env: Env
let handle: ReturnType<typeof createSpiritHandler>
const bodies: string[] = []

function setup(fetchHandler: (c: Call) => Response | Promise<Response> = googleOk) {
  google = mockFetch(fetchHandler)
  handle = createSpiritHandler({ fetchImpl: google.fetchImpl, now: () => clock, log: (e) => void logs.push(e) })
}

beforeEach(() => {
  clock = T0
  logs = []
  bodies.length = 0
  db = memoryD1()
  env = { GOOGLE_CLIENT_ID: CLIENT_ID, GOOGLE_CLIENT_SECRET: CLIENT_SECRET, SPIRIT_DB: db.d1 }
  setup()
})

async function send(method: string, path: string, headers: Record<string, string> = {}, e: Env = env, body?: string): Promise<Response> {
  const res = await handle(new Request(`http://127.0.0.1:8787${path}`, { method, headers, body }), e)
  bodies.push(await res.clone().text(), res.headers.get('location') ?? '')
  return res
}

const cookiesOf = (res: Response) => res.headers.getSetCookie()
const cookieValue = (res: Response, name: string) => cookiesOf(res).find((c) => c.startsWith(`${name}=`))?.split(';')[0]!.slice(name.length + 1)
const b64urlJson = (s: string) => JSON.parse(Buffer.from(s, 'base64url').toString('utf8')) as { s: string; v: string; r: string; u: string; t: number }

/** runs /start and returns what the browser would carry to the callback */
async function begin(returnTo = '/crypt', headers: Record<string, string> = {}) {
  const res = await send('GET', `/auth/google/start?returnTo=${encodeURIComponent(returnTo)}`, headers)
  const sealed = cookieValue(res, 'psd_oauth')!
  return { res, sealed, payload: b64urlJson(sealed.split('.')[0]!), location: new URL(res.headers.get('location')!) }
}

async function signIn() {
  const { sealed, payload } = await begin('/crypt')
  const res = await send('GET', `/auth/google/callback?state=${payload.s}&code=${encodeURIComponent(AUTH_CODE)}`, { cookie: `psd_oauth=${sealed}` })
  return { res, token: cookieValue(res, 'psd_session')! }
}

describe('unconfigured', () => {
  it('/auth/me reports configured:false; /start answers 503 with a clear reason', async () => {
    const bare: Env = {}
    const me = await send('GET', '/auth/me', {}, bare)
    expect(me.status).toBe(200)
    expect(await me.json()).toEqual({ configured: false, signedIn: false, reason: 'missing_google_credentials' })
    const start = await send('GET', '/auth/google/start', {}, bare)
    expect(start.status).toBe(503)
    const body = (await start.json()) as { error: { code: string; message: string; details: Array<{ message: string }> } }
    expect(body.error.code).toBe('PROVIDER_UNAVAILABLE')
    expect(body.error.message).toMatch(/GOOGLE_CLIENT_ID/)
    expect(body.error.details[0]!.message).toBe('missing_google_credentials')
    expect(cookiesOf(start)).toEqual([])
  })

  it('placeholder credentials count as missing; credentials without D1 report missing_database', async () => {
    const me1 = await send('GET', '/auth/me', {}, { GOOGLE_CLIENT_ID: 'your-client-id', GOOGLE_CLIENT_SECRET: '<secret>', SPIRIT_DB: db.d1 })
    expect(((await me1.json()) as { reason: string }).reason).toBe('missing_google_credentials')
    const me2 = await send('GET', '/auth/me', {}, { GOOGLE_CLIENT_ID: CLIENT_ID, GOOGLE_CLIENT_SECRET: CLIENT_SECRET })
    expect(await me2.json()).toEqual({ configured: false, signedIn: false, reason: 'missing_database' })
  })

  it('a callback without configuration goes back to the app with reason=unavailable', async () => {
    const res = await send('GET', '/auth/google/callback?state=a&code=b', {}, {})
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('/?auth=error&reason=unavailable')
  })
})

describe('/auth/google/start', () => {
  it('redirects to Google with PKCE S256 and a signed, HttpOnly, 10-minute state cookie', async () => {
    const { res, sealed, payload, location } = await begin('/crypt?shelf=2#top')
    expect(res.status).toBe(302)
    expect(location.origin + location.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth')
    const q = location.searchParams
    expect(q.get('client_id')).toBe(CLIENT_ID)
    expect(q.get('redirect_uri')).toBe('http://127.0.0.1:5173/api/auth/google/callback')
    expect(q.get('response_type')).toBe('code')
    expect(q.get('scope')).toBe('openid email profile')
    expect(q.get('code_challenge_method')).toBe('S256')
    expect(q.get('state')).toBe(payload.s)
    expect(payload.s).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(payload.v).toMatch(/^[A-Za-z0-9_-]{43}$/)
    const challenge = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(payload.v))).toString('base64url')
    expect(q.get('code_challenge')).toBe(challenge)
    expect(q.has('code_verifier')).toBe(false) // the verifier never leaves the server-side cookie
    expect(payload.r).toBe('/crypt?shelf=2#top')
    expect(sealed.split('.')).toHaveLength(2)
    const c = cookiesOf(res)[0]!
    expect(c).toMatch(/^psd_oauth=/)
    expect(c).toContain('Max-Age=600')
    expect(c).toContain('HttpOnly')
    expect(c).toContain('SameSite=Lax')
    expect(c).toContain('Path=/')
    expect(c).not.toContain('Secure') // localhost dev
    expect(res.headers.get('referrer-policy')).toBe('no-referrer')
  })

  it('uses the app page origin in dev, APP_ORIGIN when set (Secure + __Host- prefix), the request origin in production', async () => {
    const viaLocalhost = await begin('/', { referer: 'http://localhost:5173/crypt' })
    expect(viaLocalhost.location.searchParams.get('redirect_uri')).toBe('http://localhost:5173/api/auth/google/callback')
    const foreignRef = await begin('/', { referer: 'https://evil.example/' })
    expect(foreignRef.location.searchParams.get('redirect_uri')).toBe('http://127.0.0.1:5173/api/auth/google/callback')

    const res = await send('GET', '/auth/google/start', {}, { ...env, APP_ORIGIN: 'https://possessed.example.com/' })
    expect(new URL(res.headers.get('location')!).searchParams.get('redirect_uri')).toBe('https://possessed.example.com/api/auth/google/callback')
    const c = cookiesOf(res)[0]!
    expect(c).toMatch(/^__Host-psd_oauth=/)
    expect(c).toContain('; Secure')

    expect(resolveAppOrigin(undefined, true, new URL('https://site.example/api/auth/google/start'), 'http://localhost:5173/')).toBe('https://site.example')
  })

  it('never redirects off-site: returnTo accepts only same-origin relative paths', async () => {
    const ok = ['/crypt', '/possess/c_1?tab=voice', '/codex#cursed', '/']
    for (const p of ok) expect(safeReturnTo(p)).toBe(p)
    const bad = ['//evil.com', '/\\evil.com', '\\\\evil.com', 'https://evil.com', 'javascript:alert(1)', '/\t/evil.com', '/\n/evil.com', '/.//evil.com', '/api/auth/me', '/api', '', 'crypt', '/' + 'a'.repeat(600)]
    for (const p of bad) expect(safeReturnTo(p), p).toBe('/')
    expect(safeReturnTo(null)).toBe('/')
    const { payload } = await begin('//evil.com/steal')
    expect(payload.r).toBe('/')
  })

  it('is rate limited per IP', async () => {
    let last: Response | undefined
    for (let i = 0; i < 11; i++) last = await send('GET', '/auth/google/start', { 'cf-connecting-ip': '203.0.113.7' })
    expect(last!.status).toBe(429)
    expect(Number(last!.headers.get('retry-after'))).toBeGreaterThan(0)
  })
})

describe('/auth/google/callback', () => {
  it('happy path: exchanges the code with the verifier, upserts the user, opens a hashed session', async () => {
    const { payload, sealed } = await begin('/crypt')
    const res = await send('GET', `/auth/google/callback?state=${payload.s}&code=${encodeURIComponent(AUTH_CODE)}`, { cookie: `psd_oauth=${sealed}` })
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('/crypt?auth=signed-in')

    const [tokenCall, infoCall] = google.calls
    expect(tokenCall!.url).toBe('https://oauth2.googleapis.com/token')
    const form = new URLSearchParams(tokenCall!.body)
    expect(form.get('code')).toBe(AUTH_CODE)
    expect(form.get('code_verifier')).toBe(payload.v)
    expect(form.get('redirect_uri')).toBe('http://127.0.0.1:5173/api/auth/google/callback')
    expect(form.get('grant_type')).toBe('authorization_code')
    expect(infoCall!.url).toBe('https://openidconnect.googleapis.com/v1/userinfo')
    expect(infoCall!.headers.authorization).toBe(`Bearer ${ACCESS_TOKEN}`)

    const set = cookiesOf(res)
    expect(set.find((c) => c.startsWith('psd_oauth='))).toContain('Max-Age=0')
    const session = set.find((c) => c.startsWith('psd_session='))!
    expect(session).toContain(`Max-Age=${SESSION_TTL_MS / 1000}`)
    expect(session).toContain('HttpOnly')
    expect(session).toContain('SameSite=Lax')
    const token = cookieValue(res, 'psd_session')!
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/)

    const users = db.sql.prepare('SELECT * FROM users').all() as Array<Record<string, unknown>>
    expect(users).toHaveLength(1)
    expect(users[0]).toMatchObject({ google_sub: '1098765432', name: 'Mara Lux', email: EMAIL, avatar_url: 'https://lh3.googleusercontent.com/a/mara', created_at: T0, last_seen_at: T0 })
    const sessions = db.sql.prepare('SELECT * FROM sessions').all() as Array<Record<string, unknown>>
    expect(sessions).toHaveLength(1)
    expect(sessions[0]!.token_hash).toBe(await sha256Hex(token))
    expect(sessions[0]!.expires_at).toBe(T0 + SESSION_TTL_MS)
    expect(JSON.stringify(db.sql.prepare('SELECT * FROM sessions').all())).not.toContain(token)
  })

  it('signing in again updates the same user instead of duplicating it', async () => {
    await signIn()
    setup((c) => (c.url.includes('/token') ? Response.json({ access_token: ACCESS_TOKEN }) : Response.json({ sub: '1098765432', name: 'Mara L.' })))
    clock += 5000
    await signIn()
    const users = db.sql.prepare('SELECT name, email, last_seen_at FROM users').all() as Array<Record<string, unknown>>
    expect(users).toEqual([{ name: 'Mara L.', email: null, last_seen_at: T0 + 5000 }])
    expect(db.sql.prepare('SELECT COUNT(*) AS n FROM sessions').get()).toEqual({ n: 2 })
  })

  it('rejects a state mismatch, a missing or tampered cookie and an expired flow, without calling Google', async () => {
    const { payload, sealed } = await begin('/crypt')
    const cases: Array<[string, Record<string, string>, string]> = [
      [`state=${'x'.repeat(43)}&code=c`, { cookie: `psd_oauth=${sealed}` }, '/crypt?auth=error&reason=state'],
      [`state=${payload.s}&code=c`, {}, '/?auth=error&reason=state'],
      [`code=c`, { cookie: `psd_oauth=${sealed}` }, '/crypt?auth=error&reason=state'],
    ]
    const [body, sig] = sealed.split('.')
    const forged = Buffer.from(JSON.stringify({ ...payload, r: '/codex' })).toString('base64url')
    cases.push([`state=${payload.s}&code=c`, { cookie: `psd_oauth=${forged}.${sig}` }, '/?auth=error&reason=state'])
    cases.push([`state=${payload.s}&code=c`, { cookie: `psd_oauth=${body}.${sig}x` }, '/?auth=error&reason=state'])
    for (const [qs, headers, loc] of cases) {
      const res = await send('GET', `/auth/google/callback?${qs}`, headers)
      expect(res.status, qs).toBe(302)
      expect(res.headers.get('location'), qs).toBe(loc)
      expect(cookieValue(res, 'psd_session')).toBeUndefined()
    }
    clock += 11 * 60_000
    const late = await send('GET', `/auth/google/callback?state=${payload.s}&code=c`, { cookie: `psd_oauth=${sealed}` })
    expect(late.headers.get('location')).toBe('/?auth=error&reason=state')
    expect(google.calls).toHaveLength(0)
    expect(logs.some((l) => l.errorCode === 'oauth_state_mismatch')).toBe(true)
  })

  it('missing code and a user who cancels at Google both return to the app', async () => {
    const { payload, sealed } = await begin('/stitch')
    const noCode = await send('GET', `/auth/google/callback?state=${payload.s}`, { cookie: `psd_oauth=${sealed}` })
    expect(noCode.headers.get('location')).toBe('/stitch?auth=error&reason=code')
    const denied = await send('GET', `/auth/google/callback?error=access_denied&state=${payload.s}`, { cookie: `psd_oauth=${sealed}` })
    expect(denied.headers.get('location')).toBe('/stitch?auth=error&reason=denied')
    expect(google.calls).toHaveLength(0)
  })

  it('token endpoint failure, network failure and a bad profile create no user or session', async () => {
    const failures: Array<[(c: Call) => Response | Promise<Response>, string]> = [
      [() => Response.json({ error: 'invalid_grant' }, { status: 400 }), 'oauth_token_http_400'],
      [() => Promise.reject(new TypeError('fetch failed')), 'oauth_token_network'],
      [() => Response.json({ token_type: 'Bearer' }), 'oauth_token_invalid'],
      [(c) => (c.url.includes('/token') ? Response.json({ access_token: ACCESS_TOKEN }) : new Response('nope', { status: 401 })), 'oauth_userinfo_http_401'],
      [(c) => (c.url.includes('/token') ? Response.json({ access_token: ACCESS_TOKEN }) : Response.json({ name: 'no sub' })), 'oauth_userinfo_invalid'],
    ]
    for (const [handler, code] of failures) {
      setup(handler)
      logs = []
      const { res } = await signIn()
      expect(res.headers.get('location'), code).toBe('/crypt?auth=error&reason=google')
      expect(cookieValue(res, 'psd_session'), code).toBeUndefined()
      expect(logs.at(-1)!.errorCode).toBe(code)
    }
    expect(db.sql.prepare('SELECT COUNT(*) AS n FROM users').get()).toEqual({ n: 0 })
    expect(db.sql.prepare('SELECT COUNT(*) AS n FROM sessions').get()).toEqual({ n: 0 })
  })
})

describe('/auth/me and /auth/logout', () => {
  it('reports the signed-in user, signed-out without a cookie, and clears a malformed cookie', async () => {
    const { token } = await signIn()
    const me = await send('GET', '/auth/me', { cookie: `other=1; psd_session=${token}` })
    expect(await me.json()).toEqual({ configured: true, signedIn: true, user: { name: 'Mara Lux', email: EMAIL, avatarUrl: 'https://lh3.googleusercontent.com/a/mara' } })
    expect(cookiesOf(me)).toEqual([]) // fresh session: no rolling write
    expect(await (await send('GET', '/auth/me')).json()).toEqual({ configured: true, signedIn: false })
    const junk = await send('GET', '/auth/me', { cookie: 'psd_session=not-a-token' })
    expect(await junk.json()).toEqual({ configured: true, signedIn: false })
    expect(cookiesOf(junk)[0]).toContain('Max-Age=0')
  })

  it('rolls the 30-day expiry forward (at most daily) and ends an expired session', async () => {
    const { token } = await signIn()
    clock = T0 + 2 * DAY
    const rolled = await send('GET', '/auth/me', { cookie: `psd_session=${token}` })
    expect(cookiesOf(rolled)[0]).toContain(`Max-Age=${SESSION_TTL_MS / 1000}`)
    expect(db.sql.prepare('SELECT expires_at FROM sessions').get()).toEqual({ expires_at: clock + SESSION_TTL_MS })
    expect(db.sql.prepare('SELECT last_seen_at FROM users').get()).toEqual({ last_seen_at: clock })

    clock += 31 * DAY
    const gone = await send('GET', '/auth/me', { cookie: `psd_session=${token}` })
    expect(await gone.json()).toEqual({ configured: true, signedIn: false })
    expect(cookiesOf(gone)[0]).toContain('Max-Age=0')
    expect(db.sql.prepare('SELECT COUNT(*) AS n FROM sessions').get()).toEqual({ n: 0 })
  })

  it('logout deletes the session row and clears the cookie; POST only; cross-site origins are refused', async () => {
    const { token } = await signIn()
    expect((await send('GET', '/auth/logout', { cookie: `psd_session=${token}` })).status).toBe(405)
    const evil = await send('POST', '/auth/logout', { cookie: `psd_session=${token}`, origin: 'https://evil.example' }, { ...env, ENVIRONMENT: 'production' })
    expect(evil.status).toBe(403)
    const out = await send('POST', '/auth/logout', { cookie: `psd_session=${token}`, origin: 'http://127.0.0.1:5173' })
    expect(out.status).toBe(200)
    expect(await out.json()).toEqual({ signedIn: false })
    expect(cookiesOf(out)[0]).toMatch(/^psd_session=; Max-Age=0; Path=\/; HttpOnly; SameSite=Lax$/)
    expect(db.sql.prepare('SELECT COUNT(*) AS n FROM sessions').get()).toEqual({ n: 0 })
    expect(await (await send('GET', '/auth/me', { cookie: `psd_session=${token}` })).json()).toEqual({ configured: true, signedIn: false })
    expect((await send('POST', '/auth/logout')).status).toBe(200) // no cookie is fine
  })

  it('unknown auth routes are 404', async () => {
    expect((await send('GET', '/auth/google/whatever')).status).toBe(404)
  })
})

describe('judge sign-in (/auth/judge) and the Judge\'s Lab pack (/judge/pack)', () => {
  const PASSWORD = 'Kiroween-2026'
  const PACK = JSON.stringify({ v: 1, id: 'judge-lab-v1', tables: {} })
  /** the REELS bucket subset the pack route reads */
  const bucket = (stored: string | null) =>
    ({
      get: async (k: string) => (k === JUDGE_PACK_KEY && stored !== null ? { body: new Response(stored).body } : null),
      put: async () => null,
      head: async () => null,
      delete: async () => undefined,
    }) as unknown as R2Bucket
  const judgeEnv = (extra: Env = {}): Env => ({ SPIRIT_DB: db.d1, JUDGE_PASSWORD: PASSWORD, REELS: bucket(PACK), ...extra })
  const post = (body: unknown, e: Env = judgeEnv(), headers: Record<string, string> = {}) =>
    send('POST', '/auth/judge', { 'content-type': 'application/json', ...headers }, e, JSON.stringify(body))

  it('answers 503 with a clear reason when JUDGE_PASSWORD or D1 is missing', async () => {
    for (const [e, reason, msg] of [
      [{ SPIRIT_DB: db.d1 }, 'missing_judge_password', /JUDGE_PASSWORD/],
      [{ SPIRIT_DB: db.d1, JUDGE_PASSWORD: '   ' }, 'missing_judge_password', /JUDGE_PASSWORD/],
      [{ JUDGE_PASSWORD: PASSWORD }, 'missing_database', /SPIRIT_DB/],
    ] as const) {
      const res = await post({ username: 'judge', password: PASSWORD }, e)
      expect(res.status, reason).toBe(503)
      const body = (await res.json()) as { error: { code: string; message: string; details: Array<{ message: string }> } }
      expect(body.error.code).toBe('PROVIDER_UNAVAILABLE')
      expect(body.error.message).toMatch(msg)
      expect(body.error.details[0]!.message).toBe(reason)
      expect(cookiesOf(res)).toEqual([])
    }
  })

  it('refuses a wrong password or username with 401 and opens no session', async () => {
    for (const creds of [
      { username: 'judge', password: 'kiroween-2026' },
      { username: 'judge', password: PASSWORD + 'x' },
      { username: 'admin', password: PASSWORD },
    ]) {
      const res = await post(creds)
      expect(res.status).toBe(401)
      expect(((await res.json()) as { error: { code: string; message: string } }).error).toMatchObject({ code: 'UNAUTHENTICATED', message: 'That username and password do not match.' })
      expect(cookiesOf(res)).toEqual([])
    }
    expect((await post({ username: '', password: '' })).status).toBe(400)
    expect((await post({ username: 'judge' })).status).toBe(400)
    expect(db.sql.prepare('SELECT COUNT(*) AS n FROM sessions').get()).toEqual({ n: 0 })
    expect(logs.filter((l) => l.errorCode === 'judge_wrong_credentials')).toHaveLength(3)
  })

  it('issues the same hashed session as Google sign-in, for one stable judge user', async () => {
    const res = await post({ username: '  Judge ', password: ` ${PASSWORD}\n` })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ signedIn: true, user: { name: 'Kiroween Judge', email: null, avatarUrl: null, role: 'judge' } })
    const c = cookiesOf(res)[0]!
    expect(c).toMatch(/^psd_session=[A-Za-z0-9_-]{43}; Max-Age=2592000; Path=\/; HttpOnly; SameSite=Lax$/)
    const token = cookieValue(res, 'psd_session')!
    expect(db.sql.prepare('SELECT token_hash FROM sessions').get()).toEqual({ token_hash: await sha256Hex(token) })
    clock += 1000
    await post({ username: 'judge', password: PASSWORD })
    expect(db.sql.prepare('SELECT google_sub, name, email, last_seen_at FROM users').all()).toEqual([{ google_sub: JUDGE_SUB, name: 'Kiroween Judge', email: null, last_seen_at: T0 + 1000 }])
    expect(db.sql.prepare('SELECT COUNT(*) AS n FROM sessions').get()).toEqual({ n: 2 })
  })

  it('is rate limited per address', async () => {
    let last: Response | undefined
    for (let i = 0; i < 6; i++) last = await post({ username: 'judge', password: 'nope' }, judgeEnv(), { 'cf-connecting-ip': '203.0.113.9' })
    expect(last!.status).toBe(429)
    expect(Number(last!.headers.get('retry-after'))).toBeGreaterThan(0)
  })

  it('/auth/me reports role judge, also on a server without Google credentials; a Google user has no role', async () => {
    const token = cookieValue(await post({ username: 'judge', password: PASSWORD }), 'psd_session')!
    const withGoogle = await send('GET', '/auth/me', { cookie: `psd_session=${token}` }, judgeEnv(env))
    expect(await withGoogle.json()).toEqual({ configured: true, signedIn: true, user: { name: 'Kiroween Judge', email: null, avatarUrl: null, role: 'judge' } })
    const noGoogle = await send('GET', '/auth/me', { cookie: `psd_session=${token}` }, judgeEnv())
    expect(await noGoogle.json()).toEqual({ configured: false, signedIn: true, reason: 'missing_google_credentials', user: { name: 'Kiroween Judge', email: null, avatarUrl: null, role: 'judge' } })
    expect(await (await send('GET', '/auth/me', {}, judgeEnv())).json()).toEqual({ configured: false, signedIn: false, reason: 'missing_google_credentials' })
    const { token: google } = await signIn()
    expect(((await (await send('GET', '/auth/me', { cookie: `psd_session=${google}` })).json()) as { user: Record<string, unknown> }).user).not.toHaveProperty('role')
  })

  it('/judge/pack: 401 without a session and for a Google user, 200 with the pack for the judge, 404 before upload', async () => {
    expect((await send('GET', '/judge/pack', {}, judgeEnv())).status).toBe(401)
    expect((await send('GET', '/judge/pack', { cookie: 'psd_session=not-a-token' }, judgeEnv())).status).toBe(401)
    const { token: google } = await signIn()
    const asGoogle = await send('GET', '/judge/pack', { cookie: `psd_session=${google}` }, judgeEnv(env))
    expect(asGoogle.status).toBe(401)
    expect(((await asGoogle.json()) as { error: { code: string } }).error.code).toBe('UNAUTHENTICATED')

    const token = cookieValue(await post({ username: 'judge', password: PASSWORD }), 'psd_session')!
    const ok = await send('GET', '/judge/pack', { cookie: `psd_session=${token}` }, judgeEnv())
    expect(ok.status).toBe(200)
    expect(ok.headers.get('cache-control')).toBe('private, no-store')
    expect(ok.headers.get('content-type')).toMatch(/^application\/json/)
    expect(await ok.text()).toBe(PACK)
    expect((await send('GET', '/judge/pack', { cookie: `psd_session=${token}` }, judgeEnv({ REELS: bucket(null) }))).status).toBe(404)
    expect((await send('GET', '/judge/pack', { cookie: `psd_session=${token}` }, { SPIRIT_DB: db.d1 })).status).toBe(503)
    expect((await send('POST', '/judge/pack', { cookie: `psd_session=${token}` }, judgeEnv())).status).toBe(405)

    clock += SESSION_TTL_MS + 1 // an expired judge session is no longer a judge
    expect((await send('GET', '/judge/pack', { cookie: `psd_session=${token}` }, judgeEnv())).status).toBe(401)
  })

  it('never echoes or logs the password or the session token', async () => {
    const res = await post({ username: 'judge', password: PASSWORD })
    const token = cookieValue(res, 'psd_session')!
    await post({ username: 'judge', password: 'Wrong-Password-2026' })
    await send('GET', '/auth/me', { cookie: `psd_session=${token}` }, judgeEnv())
    for (const s of [PASSWORD, 'Wrong-Password-2026', token]) {
      expect(bodies.join('\n').includes(s), s).toBe(false)
      expect(JSON.stringify(logs).includes(s), s).toBe(false)
    }
  })
})

describe('no secrets', () => {
  it('no client secret, access token, auth code, session token or email in any response body, redirect back or log', async () => {
    const { token } = await signIn()
    await send('GET', '/auth/me', { cookie: `psd_session=${token}` })
    setup(() => Response.json({ error: 'invalid_grant', error_description: CLIENT_SECRET }, { status: 400 }))
    await signIn()
    await send('POST', '/auth/logout', { cookie: `psd_session=${token}` })
    const leaks = [CLIENT_SECRET, ACCESS_TOKEN, AUTH_CODE, encodeURIComponent(AUTH_CODE), token]
    const visible = bodies.filter((b) => !b.startsWith('https://accounts.google.com/')).join('\n') // the Google URL carries only client_id/state/challenge
    for (const s of leaks) expect(visible.includes(s), s).toBe(false)
    const logText = JSON.stringify(logs)
    for (const s of [...leaks, EMAIL, 'Mara']) expect(logText.includes(s), s).toBe(false)
    expect(bodies.filter((b) => b.startsWith('https://accounts.google.com/')).every((u) => !u.includes(CLIENT_SECRET))).toBe(true)
  })
})
