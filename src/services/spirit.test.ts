import { describe, expect, it } from 'vitest'
import {
  AskRequest,
  AskResponse,
  HealthResponse,
  IdentifyRequest,
  ProductIdentity,
  SpeakRequest,
  SpeakResponse,
} from '@shared/schemas'
import { createSpiritClient, getSpiritStatus, SpiritError } from './spirit'

const identity = ProductIdentity.parse({
  category: 'ketchup bottle',
  productName: 'Red Squeeze',
  colors: ['#cc2222'],
  likelyUse: 'a condiment for food',
  visualDescription: 'a red squeeze bottle',
  productFacts: [{ key: 'Material', value: 'Recycled plastic bottle', source: 'user_provided', confidence: 1, verified: true }],
  confidence: 0.8,
  faceAnchor: { x: 0.5, y: 0.5, scale: 0.4 },
  defaultPersonality: 'dramatic-diva',
})
const speakReq = SpeakRequest.parse({
  creature: { name: 'Rouge', personality: 'dramatic-diva', sliders: { drama: 80, sass: 50, energy: 50, spookiness: 10 }, language: 'en' },
  identity: { category: identity.category, productName: identity.productName, likelyUse: identity.likelyUse, productFacts: identity.productFacts },
  history: [],
  message: 'hello',
})
const askReq = AskRequest.parse({
  productId: 'p1',
  question: 'What material is it made of?',
  creature: { name: 'Rouge', personality: 'dramatic-diva', language: 'en' },
  identity,
})

const meta = (mode: 'live' | 'cache' | 'offline', extra: object = {}) => ({ requestId: 'r1', mode, latencyMs: 12, cached: mode === 'cache', provider: 'gemini', model: 'm', ...extra })
const ok = (data: unknown, m: object = meta('live')) => new Response(JSON.stringify({ ok: true, data, meta: m }), { status: 200, headers: { 'content-type': 'application/json' } })
const speakData = { text: 'Hello from the router', emotion: 'happy', language: 'en' }

function setup(handler: (url: string, init: RequestInit, n: number) => Response | Promise<Response>, opts: { now?: () => number } = {}) {
  const calls: Array<{ url: string; init: RequestInit }> = []
  const fetchImpl = (async (url: string, init: RequestInit) => {
    calls.push({ url, init })
    return handler(url, init, calls.length)
  }) as unknown as typeof fetch
  return { calls, client: createSpiritClient({ fetchImpl, ...opts }) }
}

describe('spirit client', () => {
  it('live: POSTs JSON to /api/<route>, validates the response, exposes mode/latency, sends no credentials', async () => {
    const { client, calls } = setup(() => ok(speakData))
    const r = await client.speak(speakReq)
    expect(SpeakResponse.safeParse(r.data).success).toBe(true)
    expect(r.mode).toBe('live')
    expect(r.provider).toBe('gemini')
    expect(r.requestId).toBe('r1')
    expect(calls[0]!.url).toBe('/api/speak')
    expect(calls[0]!.init.method).toBe('POST')
    expect(calls[0]!.init.credentials).toBe('omit')
    expect(JSON.stringify(calls[0]!.init.headers).toLowerCase()).not.toMatch(/authorization|api-key/)
    expect(getSpiritStatus().lastMode).toBe('live')
  })

  it('rejects invalid input with a typed error before touching the network', async () => {
    const { client, calls } = setup(() => ok(speakData))
    const err = await client.speak({ ...speakReq, message: '' }).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(SpiritError)
    expect((err as SpiritError).code).toBe('INVALID_INPUT')
    expect((err as SpiritError).details?.length).toBeGreaterThan(0)
    expect(calls.length).toBe(0)
  })

  it('network failure: offline spirit answers (labelled), then the breaker skips the network until reset', async () => {
    let t = 1000
    const { client, calls } = setup(() => Promise.reject(new TypeError('Failed to fetch')), { now: () => t })
    const a = await client.ask(askReq)
    expect(a.mode).toBe('offline')
    expect(a.fallbackReason).toBe('network')
    expect(AskResponse.safeParse(a.data).success).toBe(true)
    expect(a.data.answer).toContain('Recycled plastic bottle') // offline ask is grounded in the supplied facts
    const b = await client.ask({ ...askReq, question: 'is it vegan?' })
    expect(b.mode).toBe('offline')
    expect(b.fallbackReason).toBe('router_unreachable')
    expect(b.data.needsHumanReview).toBe(true)
    expect(calls.length).toBe(1)
    t += 21_000 // breaker window over
    await client.speak(speakReq)
    expect(calls.length).toBe(2)
    expect(getSpiritStatus().lastMode).toBe('offline')
  })

  it('an HTML 200 (proxy missing, SPA fallback) is treated as an invalid response, not as AI', async () => {
    const { client } = setup(() => new Response('<!doctype html><html></html>', { status: 200, headers: { 'content-type': 'text/html' } }))
    const r = await client.speak(speakReq)
    expect(r.mode).toBe('offline')
    expect(r.fallbackReason).toBe('invalid_response')
  })

  it('schema-invalid live data falls back offline', async () => {
    const { client } = setup(() => ok({ text: '', emotion: 'nope', language: 'en' }))
    const r = await client.speak(speakReq)
    expect(r.mode).toBe('offline')
    expect(r.fallbackReason).toBe('invalid_response')
    expect(SpeakResponse.safeParse(r.data).success).toBe(true)
  })

  it('429: offline answer with retryAfterSec, and the router is not marked unreachable', async () => {
    const body = { error: { code: 'RATE_LIMITED', message: 'slow down', requestId: 'r', retryable: true } }
    const { client, calls } = setup(() => new Response(JSON.stringify(body), { status: 429, headers: { 'retry-after': '17', 'content-type': 'application/json' } }))
    const r = await client.speak(speakReq)
    expect(r.mode).toBe('offline')
    expect(r.fallbackReason).toBe('rate_limited')
    expect(r.retryAfterSec).toBe(17)
    await client.speak(speakReq)
    expect(calls.length).toBe(2) // no breaker for 429
  })

  it('5xx trips the breaker; resetBreaker() lets the next call through', async () => {
    const { client, calls } = setup(() => new Response('boom', { status: 502 }))
    expect((await client.speak(speakReq)).fallbackReason).toBe('http_502')
    expect((await client.speak(speakReq)).fallbackReason).toBe('router_unreachable')
    client.resetBreaker()
    await client.speak(speakReq)
    expect(calls.length).toBe(2)
  })

  it('timeout: gives up after timeoutMs and answers offline', async () => {
    const { client } = setup(
      (_u, init) =>
        new Promise<Response>((_res, rej) => init.signal?.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' })))),
    )
    const r = await client.speak(speakReq, { timeoutMs: 40 })
    expect(r.mode).toBe('offline')
    expect(r.fallbackReason).toBe('timeout')
  })

  it('caller abort throws ABORTED (and is not turned into an offline answer)', async () => {
    const { client } = setup(
      (_u, init) =>
        new Promise<Response>((_res, rej) => init.signal?.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' })))),
    )
    const ac = new AbortController()
    const p = client.speak(speakReq, { signal: ac.signal })
    ac.abort()
    await expect(p).rejects.toMatchObject({ code: 'ABORTED' })
    await expect(client.speak(speakReq, { signal: ac.signal })).rejects.toMatchObject({ code: 'ABORTED' })
  })

  it('router-side offline mode is passed through with its reason', async () => {
    const { client } = setup(() => ok(speakData, meta('offline', { provider: 'offline', fallbackReason: 'no_provider' })))
    const r = await client.speak(speakReq)
    expect(r.mode).toBe('offline')
    expect(r.fallbackReason).toBe('no_provider')
  })

  it('memoises live fuse/script/ask answers (mode cache) but not speak', async () => {
    const askData = { answer: 'Here is what I know: Material: Recycled plastic bottle.', supportingFacts: ['Material: Recycled plastic bottle'], confidence: 0.9 }
    const { client, calls } = setup((url) => (url.endsWith('/ask') ? ok(askData) : ok(speakData)))
    expect((await client.ask(askReq)).mode).toBe('live')
    expect((await client.ask(askReq)).mode).toBe('cache')
    await client.speak(speakReq)
    await client.speak(speakReq)
    expect(calls.map((c) => c.url)).toEqual(['/api/ask', '/api/speak', '/api/speak'])
  })

  it('identify without a router: low-confidence offline identity from the hint; identifyManual never fetches', async () => {
    const { client, calls } = setup(() => Promise.reject(new TypeError('down')))
    const req = IdentifyRequest.parse({ imageBase64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB', mimeType: 'image/png', hint: 'my old coffee mug', colors: ['#aa5500'] })
    const r = await client.identify(req)
    expect(r.mode).toBe('offline')
    expect(ProductIdentity.safeParse(r.data).success).toBe(true)
    expect(r.data.confidence).toBeLessThan(0.4)
    expect(r.data.colors).toEqual(['#aa5500'])
    const m = client.identifyManual({ hint: 'a lamp' })
    expect(m.mode).toBe('offline')
    expect(calls.length).toBe(1)
  })

  it('offlineOnly never touches the network', async () => {
    const { client, calls } = setup(() => ok(speakData))
    const r = await client.speak(speakReq, { offlineOnly: true })
    expect(r.mode).toBe('offline')
    expect(r.fallbackReason).toBe('offline_only')
    expect(calls.length).toBe(0)
  })

  it('health: reachable returns booleans; unreachable is ok:false + offline (never faked as live)', async () => {
    const health = { ok: true, service: 'spirit-router', contractVersion: 1, mode: 'live', providers: { gemini: true, anthropic: false }, storage: { cache: 'memory', rateLimit: 'memory', whispers: 'memory' }, whispersReadProtected: false, promptVersions: {} }
    const up = setup(() => new Response(JSON.stringify(health), { status: 200 }))
    const h = await up.client.health()
    expect(h.mode).toBe('live')
    expect(h.data.providers.gemini).toBe(true)
    const down = setup(() => Promise.reject(new TypeError('down')))
    const d = await down.client.health()
    expect(HealthResponse.safeParse(d.data).success).toBe(true)
    expect(d.data.ok).toBe(false)
    expect(d.mode).toBe('offline')
  })

  it('logWhisper: stored when the router answers, honest stored:false when it does not', async () => {
    const up = setup(() => ok({ stored: true, id: 'w_1' }))
    const a = await up.client.logWhisper({ productId: 'p1', question: 'is it vegan?', language: 'en' })
    expect(a.data.stored).toBe(true)
    expect(a.mode).toBe('live')
    const down = setup(() => Promise.reject(new TypeError('down')))
    const b = await down.client.logWhisper({ productId: 'p1', question: 'is it vegan?', language: 'en' })
    expect(b.data.stored).toBe(false)
    expect(b.mode).toBe('offline')
    await expect(down.client.logWhisper({ productId: '', question: '', language: 'en' })).rejects.toMatchObject({ code: 'INVALID_INPUT' })
  })

  it('listWhispers sends the bearer token only when given and returns an empty offline list when unreachable', async () => {
    const list = { productId: 'p1', whispers: [], count: 0, truncated: false }
    const up = setup(() => ok(list))
    await up.client.listWhispers('p1', { token: 'tok-123' })
    expect((up.calls[0]!.init.headers as Record<string, string>).authorization).toBe('Bearer tok-123')
    expect(up.calls[0]!.url).toBe('/api/whispers?productId=p1')
    const down = setup(() => Promise.reject(new TypeError('down')))
    const r = await down.client.listWhispers('p1')
    expect(r.mode).toBe('offline')
    expect(r.data.count).toBe(0)
  })
})
