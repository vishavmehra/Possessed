import { describe, expect, it, vi } from 'vitest'
import { REEL_MAX_BYTES } from '@shared/schemas'
import type { ReelShareInput, ReelShareMeta } from '@shared/schemas'
import { createReelClient, ReelShareError, shareUrl } from './reels'
import type { UploadProgress } from './reels'

const ID = 'AbCdEfGhIjKlMnOpQrStUv'
const INPUT: ReelShareInput = {
  creatureName: 'Rouge',
  personality: 'dramatic-diva',
  caption: 'Not just a condiment.',
  format: 'roast_battle',
  hookStyle: 'joke',
  language: 'en',
  isDemo: false,
}
const META: ReelShareMeta = { ...INPUT, id: ID, createdAt: '2026-12-01T00:00:00.000Z', bytes: 4 }
const ok = (data: unknown) => ({ ok: true, data, meta: { requestId: 'r1', mode: 'live', latencyMs: 0, cached: false } })
const fail = (code: string, message: string) => ({ error: { code, message, requestId: 'r1', retryable: false } })
const mp4 = (n = 4) => new Blob([new Uint8Array(n)], { type: 'video/mp4' })

/* ───────────── fake XMLHttpRequest ───────────── */

class FakeXhr {
  method = ''
  url = ''
  headers: Record<string, string> = {}
  body: unknown
  timeout = 0
  status = 0
  responseText = ''
  responseHeaders: Record<string, string> = {}
  aborted = false
  upload: { onprogress: ((e: { loaded: number; total: number; lengthComputable: boolean }) => void) | null } = { onprogress: null }
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  ontimeout: (() => void) | null = null
  onabort: (() => void) | null = null
  constructor(private readonly onSend: (x: FakeXhr) => void) {}
  open(method: string, url: string) {
    this.method = method
    this.url = url
  }
  setRequestHeader(k: string, v: string) {
    this.headers[k.toLowerCase()] = v
  }
  getResponseHeader(k: string) {
    return this.responseHeaders[k.toLowerCase()] ?? null
  }
  send(body: unknown) {
    this.body = body
    this.onSend(this)
  }
  abort() {
    this.aborted = true
    this.onabort?.()
  }
  respond(status: number, body: unknown, headers: Record<string, string> = {}) {
    this.status = status
    this.responseText = JSON.stringify(body)
    this.responseHeaders = headers
    this.onload?.()
  }
}

function xhrClient(onSend: (x: FakeXhr) => void) {
  const made: FakeXhr[] = []
  const client = createReelClient({
    baseUrl: '/api/',
    xhr: () => {
      const x = new FakeXhr(onSend)
      made.push(x)
      return x as unknown as XMLHttpRequest
    },
  })
  return { client, made }
}

const rejection = async (p: Promise<unknown>) => {
  const e = await p.then(
    () => null,
    (err: unknown) => err,
  )
  expect(e).toBeInstanceOf(ReelShareError)
  return e as ReelShareError
}

/* ───────────── upload ───────────── */

describe('uploadReel', () => {
  it('posts the MP4 with its metadata, reports progress and returns the share result', async () => {
    const progress: UploadProgress[] = []
    const { client, made } = xhrClient((x) => {
      x.upload.onprogress?.({ loaded: 2, total: 4, lengthComputable: true })
      x.respond(201, ok({ reel: META, path: `/r/${ID}`, deleteToken: 'd'.repeat(32) }))
    })
    const video = mp4()
    const r = await client.uploadReel(video, INPUT, { onProgress: (p) => progress.push(p) })
    expect(r.path).toBe(`/r/${ID}`)
    const x = made[0]!
    expect(x.method).toBe('POST')
    expect(x.headers['content-type']).toBe('video/mp4')
    expect(x.body).toBe(video)
    const url = new URL(x.url, 'http://site')
    expect(url.pathname).toBe('/api/reels/upload')
    expect(JSON.parse(url.searchParams.get('meta')!)).toEqual(INPUT)
    expect(progress.map((p) => p.fraction)).toEqual([0.5, 1])
  })

  it('refuses bad input before any request', async () => {
    const send = vi.fn()
    const { client, made } = xhrClient(send)
    expect((await rejection(client.uploadReel(new Blob([new Uint8Array(4)], { type: 'video/webm' }), INPUT))).code).toBe('NOT_MP4')
    expect((await rejection(client.uploadReel(mp4(REEL_MAX_BYTES + 1), INPUT))).code).toBe('TOO_LARGE')
    expect((await rejection(client.uploadReel(mp4(0), INPUT))).code).toBe('INVALID_INPUT')
    expect((await rejection(client.uploadReel(mp4(), { ...INPUT, creatureName: '' }))).code).toBe('INVALID_INPUT')
    const ac = new AbortController()
    ac.abort()
    expect((await rejection(client.uploadReel(mp4(), INPUT, { signal: ac.signal }))).code).toBe('ABORTED')
    expect(made).toHaveLength(0)
    expect(send).not.toHaveBeenCalled()
  })

  it('aborts a running upload through the signal', async () => {
    const ac = new AbortController()
    const { client, made } = xhrClient(() => queueMicrotask(() => ac.abort()))
    const e = await rejection(client.uploadReel(mp4(), INPUT, { signal: ac.signal }))
    expect(e.code).toBe('ABORTED')
    expect(made[0]!.aborted).toBe(true)
  })

  it('maps Worker failures and keeps their human message', async () => {
    const limited = await rejection(
      xhrClient((x) => x.respond(429, fail('RATE_LIMITED', 'Too many reels shared from this address. Try again later.'), { 'retry-after': '120' })).client.uploadReel(mp4(), INPUT),
    )
    expect(limited).toMatchObject({ code: 'RATE_LIMITED', retryAfterSec: 120, message: 'Too many reels shared from this address. Try again later.' })
    expect((await rejection(xhrClient((x) => x.respond(413, {})).client.uploadReel(mp4(), INPUT))).code).toBe('TOO_LARGE')
    expect((await rejection(xhrClient((x) => x.respond(503, fail('PROVIDER_UNAVAILABLE', 'off'))).client.uploadReel(mp4(), INPUT))).code).toBe('UNAVAILABLE')
    expect((await rejection(xhrClient((x) => x.respond(201, { ok: true })).client.uploadReel(mp4(), INPUT))).code).toBe('SERVER')
    expect((await rejection(xhrClient((x) => x.onerror?.()).client.uploadReel(mp4(), INPUT))).code).toBe('OFFLINE')
  })
})

/* ───────────── reads + events ───────────── */

describe('getReelMeta, events, stats', () => {
  const fetchClient = (impl: (url: string, init?: RequestInit) => Promise<Response>) => {
    const fetchImpl = vi.fn(impl)
    return { client: createReelClient({ baseUrl: '/api', fetchImpl: fetchImpl as unknown as typeof fetch }), fetchImpl }
  }
  const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }))

  it('reads and validates the public metadata', async () => {
    const { client, fetchImpl } = fetchClient(() => json(ok(META)))
    expect(await client.getReelMeta(ID)).toEqual(META)
    expect(fetchImpl.mock.calls[0]![0]).toBe(`/api/reels/${ID}/meta`)
    expect(fetchImpl.mock.calls[0]![1]).toMatchObject({ credentials: 'omit' })
  })

  it('reports not found, offline and broken responses honestly', async () => {
    expect((await rejection(fetchClient(() => json(fail('NOT_FOUND', 'gone'), 404)).client.getReelMeta(ID))).code).toBe('NOT_FOUND')
    expect((await rejection(fetchClient(() => Promise.reject(new TypeError('Failed to fetch'))).client.getReelMeta(ID))).code).toBe('OFFLINE')
    expect((await rejection(fetchClient(() => json(ok({ ...META, personality: 'nope' }))).client.getReelMeta(ID))).code).toBe('SERVER')
    const { client, fetchImpl } = fetchClient(() => json(ok(META)))
    expect((await rejection(client.getReelMeta('../whispers'))).code).toBe('NOT_FOUND')
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('recordReelEvent posts the event and never throws', async () => {
    const { client, fetchImpl } = fetchClient(() => json(ok({ counted: true })))
    expect(await client.recordReelEvent(ID, 'play')).toBe(true)
    const init = fetchImpl.mock.calls[0]![1]!
    expect(JSON.parse(String(init.body))).toEqual({ type: 'play' })
    expect(init.keepalive).toBe(true)
    expect(await fetchClient(() => Promise.reject(new Error('down'))).client.recordReelEvent(ID, 'view')).toBe(false)
    expect(await client.recordReelEvent('bad id', 'view')).toBe(false)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it('unshare sends the token; stats parse; video and share URLs', async () => {
    const { client, fetchImpl } = fetchClient((url) => json(ok(url.endsWith('/stats') ? { combos: [], note: 'attention' } : { deleted: true })))
    await client.unshareReel(ID, 't'.repeat(32))
    expect(JSON.parse(String(fetchImpl.mock.calls[0]![1]!.body))).toEqual({ deleteToken: 't'.repeat(32) })
    expect((await client.getReelStats()).note).toBe('attention')
    expect(client.reelVideoUrl(ID)).toBe(`/api/reels/${ID}/video`)
    expect(shareUrl(`/r/${ID}`, 'https://possessed.example/')).toBe(`https://possessed.example/r/${ID}`)
  })
})
