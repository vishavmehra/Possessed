import { afterEach, describe, expect, it, vi } from 'vitest'
import { create } from 'zustand'
import { AuthCallError, authApi, readAuthReturn, startUrl, stripAuthParams } from '@/services/auth'
import type { AuthApi, AuthMe } from '@/services/auth'
import { authStore, selectIsJudge } from './auth'
import type { AuthState } from './auth'

const MARA = { name: 'Mara Lux', email: 'mara@example.com', avatarUrl: null }
const JUDGE = { name: 'Kiroween Judge', email: null, avatarUrl: null, role: 'judge' }

function fake(me: () => Promise<AuthMe>, signOut: () => Promise<void> = async () => undefined, signInJudge: AuthApi['signInJudge'] = async () => JUDGE) {
  const api = { me: vi.fn(me), signInWithGoogle: vi.fn(), signOut: vi.fn(signOut), signInJudge: vi.fn(signInJudge), judgePack: vi.fn(async () => ({})) } satisfies AuthApi
  return { api, store: create<AuthState>()(authStore(api)) }
}

describe('auth store', () => {
  it('starts idle (guests are never blocked) and resolves to signed-in with the user', async () => {
    const { store } = fake(async () => ({ configured: true, signedIn: true, user: MARA }))
    expect(store.getState().status).toBe('idle')
    const p = store.getState().refresh()
    expect(store.getState().status).toBe('checking')
    await p
    expect(store.getState()).toMatchObject({ status: 'signed-in', user: MARA, unavailable: null })
  })

  it('signed-out, unconfigured and offline are distinct states', async () => {
    const out = fake(async () => ({ configured: true, signedIn: false }))
    await out.store.getState().refresh()
    expect(out.store.getState()).toMatchObject({ status: 'signed-out', user: null })

    const unconf = fake(async () => ({ configured: false, signedIn: false, reason: 'missing_google_credentials' }))
    await unconf.store.getState().refresh()
    expect(unconf.store.getState()).toMatchObject({ status: 'unavailable', unavailable: 'unconfigured' })

    const offline = fake(async () => Promise.reject(new Error('auth /me: HTTP 502')))
    await offline.store.getState().refresh()
    expect(offline.store.getState()).toMatchObject({ status: 'unavailable', unavailable: 'offline' })
  })

  it('concurrent refreshes share one request; a later failure keeps a known user signed in', async () => {
    let fail = false
    const { api, store } = fake(async () => (fail ? Promise.reject(new Error('down')) : { configured: true, signedIn: true, user: MARA }))
    await Promise.all([store.getState().refresh(), store.getState().refresh(), store.getState().refresh()])
    expect(api.me).toHaveBeenCalledTimes(1)
    fail = true
    await store.getState().refresh()
    expect(store.getState()).toMatchObject({ status: 'signed-in', user: MARA })
  })

  it('signIn redirects only when signed out', async () => {
    const { api, store } = fake(async () => ({ configured: false, signedIn: false }))
    await store.getState().refresh()
    store.getState().signIn('/crypt')
    expect(api.signInWithGoogle).not.toHaveBeenCalled()
    store.setState({ status: 'signed-out' })
    store.getState().signIn('/crypt')
    expect(api.signInWithGoogle).toHaveBeenCalledWith('/crypt')
  })

  it('signOut clears the user on success and keeps the session when the Worker fails', async () => {
    let ok = false
    const { store } = fake(
      async () => ({ configured: true, signedIn: true, user: MARA }),
      async () => (ok ? undefined : Promise.reject(new Error('502'))),
    )
    await store.getState().refresh()
    expect(await store.getState().signOut()).toBe(false)
    expect(store.getState()).toMatchObject({ status: 'signed-in', user: MARA, busy: false })
    ok = true
    expect(await store.getState().signOut()).toBe(true)
    expect(store.getState()).toMatchObject({ status: 'signed-out', user: null, busy: false })
  })
})

describe('judge account', () => {
  it('signInJudge signs the store in as the judge; a refused sign-in changes nothing', async () => {
    const { store } = fake(async () => ({ configured: true, signedIn: false }))
    await store.getState().refresh()
    await expect(store.getState().signInJudge('judge', 'Kiroween-2026')).resolves.toEqual(JUDGE)
    expect(store.getState()).toMatchObject({ status: 'signed-in', user: JUDGE })
    expect(selectIsJudge(store.getState())).toBe(true)

    const refused = fake(
      async () => ({ configured: true, signedIn: false }),
      undefined,
      async () => Promise.reject(new AuthCallError('unauthenticated', 'That username and password do not match.')),
    )
    await refused.store.getState().refresh()
    await expect(refused.store.getState().signInJudge('judge', 'nope')).rejects.toMatchObject({ kind: 'unauthenticated' })
    expect(refused.store.getState()).toMatchObject({ status: 'signed-out', user: null })
    expect(selectIsJudge(refused.store.getState())).toBe(false)
  })

  it('a judge session counts as signed in even where Google sign-in is not configured; a Google user is not the judge', async () => {
    const j = fake(async () => ({ configured: false, signedIn: true, user: JUDGE, reason: 'missing_google_credentials' }))
    await j.store.getState().refresh()
    expect(j.store.getState()).toMatchObject({ status: 'signed-in', user: JUDGE, unavailable: null })
    const g = fake(async () => ({ configured: true, signedIn: true, user: MARA }))
    await g.store.getState().refresh()
    expect(selectIsJudge(g.store.getState())).toBe(false)
  })
})

describe('auth service', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('me() validates the contract and rejects HTTP errors and HTML (the offline case)', async () => {
    const reply = vi.fn<() => Response>()
    vi.stubGlobal('fetch', vi.fn(async () => reply()))
    reply.mockReturnValueOnce(Response.json({ configured: true, signedIn: true, user: MARA }))
    await expect(authApi.me()).resolves.toEqual({ configured: true, signedIn: true, user: MARA })
    reply.mockReturnValueOnce(new Response('Bad gateway', { status: 502 }))
    await expect(authApi.me()).rejects.toThrow()
    reply.mockReturnValueOnce(new Response('<!doctype html>', { status: 200, headers: { 'content-type': 'text/html' } }))
    await expect(authApi.me()).rejects.toThrow()
    reply.mockReturnValueOnce(Response.json({ signedIn: 'yes' }))
    await expect(authApi.me()).rejects.toThrow()
  })

  it('signInJudge posts JSON and maps every failure to an AuthCallError kind with the Worker message', async () => {
    const reply = vi.fn<() => Response>()
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => reply())
    vi.stubGlobal('fetch', fetchMock)
    reply.mockReturnValueOnce(Response.json({ signedIn: true, user: JUDGE }))
    await expect(authApi.signInJudge('judge', 'Kiroween-2026')).resolves.toEqual(JUDGE)
    const [url, init] = fetchMock.mock.calls[0]!
    expect(url).toBe('/api/auth/judge')
    expect(init).toMatchObject({ method: 'POST', credentials: 'same-origin', body: JSON.stringify({ username: 'judge', password: 'Kiroween-2026' }) })

    const err = (status: number, message: string, headers: Record<string, string> = {}) => Response.json({ error: { code: 'X', message, requestId: 'r', retryable: false } }, { status, headers })
    const cases: Array<[Response, string, number | undefined]> = [
      [err(401, 'That username and password do not match.'), 'unauthenticated', undefined],
      [err(400, 'Enter the judge username and password.'), 'invalid', undefined],
      [err(429, 'Too many sign-in requests.', { 'retry-after': '12' }), 'rate-limited', 12],
      [err(503, 'Judge sign-in is not configured on this server.'), 'unconfigured', undefined],
      [err(502, 'upstream html'), 'offline', undefined],
      [new Response('<!doctype html>', { status: 200, headers: { 'content-type': 'text/html' } }), 'offline', undefined],
    ]
    for (const [res, kind, retry] of cases) {
      reply.mockReturnValueOnce(res)
      const e = (await authApi.signInJudge('judge', 'x').catch((x: unknown) => x)) as AuthCallError
      expect(e, kind).toBeInstanceOf(AuthCallError)
      expect(e.kind).toBe(kind)
      expect(e.retryAfterSec).toBe(retry)
      if (kind !== 'offline') expect(e.message).not.toMatch(/HTTP/)
    }
    fetchMock.mockImplementationOnce(async () => Promise.reject(new TypeError('Failed to fetch')))
    await expect(authApi.signInJudge('judge', 'x')).rejects.toMatchObject({ kind: 'offline' })

    reply.mockReturnValueOnce(err(404, "The Judge's Lab has not been uploaded to this server yet."))
    await expect(authApi.judgePack()).rejects.toMatchObject({ kind: 'missing' })
    expect(fetchMock.mock.calls.at(-1)![0]).toBe('/api/judge/pack')
  })

  it('reads and strips the ?auth flag the callback appends', () => {
    expect(readAuthReturn('?auth=signed-in')).toEqual({ kind: 'signed-in' })
    expect(readAuthReturn('?x=1&auth=error&reason=state')).toEqual({ kind: 'error', reason: 'state' })
    expect(readAuthReturn('?auth=error')).toEqual({ kind: 'error', reason: 'unknown' })
    expect(readAuthReturn('?auth=bogus')).toBeNull()
    expect(readAuthReturn('')).toBeNull()
    expect(stripAuthParams('?x=1&auth=error&reason=state')).toBe('?x=1')
    expect(stripAuthParams('?auth=signed-in')).toBe('')
    expect(startUrl('/crypt?x=1#y')).toBe('/api/auth/google/start?returnTo=%2Fcrypt%3Fx%3D1%23y')
  })
})
