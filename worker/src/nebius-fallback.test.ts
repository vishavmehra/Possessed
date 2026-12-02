/**
 * Nebius as the last-resort provider of the Spirit Router (.kiro/specs/nebius-provider, requirement 7).
 * Provider traffic is mocked: nothing here proves the live Nebius API accepts the request or that the default model
 * ids exist, only what the router sends, in which order, and what it does when a provider fails.
 */
import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { AskResponse, FuseResponse, HealthResponse, ProductIdentity, ReelScript, SPIRIT_TASKS, SpeakResponse, spiritEnvelope } from '../../shared/schemas'
import type { SpiritTask } from '../../shared/schemas'
import { loadConfig, parseRoute, resolveRoute } from './config'
import type { Env } from './env'
import { ANTHROPIC_KEY, anthropicOk, GEMINI_KEY, harness, MODEL_OK, mockFetch, PNG_B64, providerError, REQ } from './testkit'
import type { Call, RouteName } from './testkit'

const NEBIUS_KEY = 'nebius-test-key-0123456789abcdef'
const SCHEMA = { identify: ProductIdentity, speak: SpeakResponse, ask: AskResponse, fuse: FuseResponse, script: ReelScript } as const
const ROUTES = [...SPIRIT_TASKS] as RouteName[]
const FLASH_MODEL = 'Qwen/Qwen2.5-VL-72B-Instruct'
const LITE_MODEL = 'meta-llama/Llama-3.3-70B-Instruct'
const NEBIUS_MODEL: Record<RouteName, string> = { identify: FLASH_MODEL, fuse: FLASH_MODEL, script: FLASH_MODEL, speak: LITE_MODEL, ask: LITE_MODEL }

const both: Env = { ANTHROPIC_API_KEY: ANTHROPIC_KEY, NEBIUS_API_KEY: NEBIUS_KEY }
const onlyNebius: Env = { NEBIUS_API_KEY: NEBIUS_KEY }

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const nebiusOk = (obj: unknown) =>
  json(200, { choices: [{ message: { content: typeof obj === 'string' ? obj : JSON.stringify(obj) }, finish_reason: 'stop' }], usage: { prompt_tokens: 13, completion_tokens: 5 } })
const nebiusError = (status: number, type = 'api_error') => json(status, { error: { type, message: 'SECRET-PROVIDER-DETAIL' } })

type Handler = (call: Call) => Response | Promise<Response>
/** routes a mocked fetch by provider host; an unexpected host fails the test loudly */
function providerMock(h: { anthropic?: Handler; nebius?: Handler; gemini?: Handler }) {
  return mockFetch((call) => {
    const handler = call.url.includes('api.anthropic.com') ? h.anthropic : call.url.includes('tokenfactory.nebius.com') ? h.nebius : call.url.includes('googleapis.com') ? h.gemini : undefined
    if (!handler) throw new Error(`unexpected provider call: ${new URL(call.url).host}`)
    return handler(call)
  })
}
const host = (c: Call) => new URL(c.url).host

interface NebiusSent {
  model: string
  messages: Array<{ role: string; content: unknown }>
  max_tokens: number
  temperature: number
  response_format: { type: string }
}
const leaks = (text: string) => [NEBIUS_KEY, ANTHROPIC_KEY, GEMINI_KEY, 'SECRET-PROVIDER-DETAIL'].some((s) => text.includes(s))

describe('route order and configuration', () => {
  it('Nebius is the last step of every route and comes after Anthropic', () => {
    const cfg = loadConfig({ GEMINI_API_KEY: GEMINI_KEY, ANTHROPIC_API_KEY: ANTHROPIC_KEY, NEBIUS_API_KEY: NEBIUS_KEY })
    for (const task of SPIRIT_TASKS) {
      const route = resolveRoute(cfg, task)
      const providers = route.map((s) => s.provider)
      expect(providers.at(-1), task).toBe('nebius')
      expect(providers.indexOf('anthropic'), task).toBeGreaterThanOrEqual(0)
      expect(providers.indexOf('anthropic'), task).toBeLessThan(providers.indexOf('nebius'))
      expect(route.at(-1)!.model, task).toBe(NEBIUS_MODEL[task])
    }
  })

  it('with only Nebius configured each task resolves to exactly one Nebius step on the right tier', () => {
    const cfg = loadConfig(onlyNebius)
    for (const task of SPIRIT_TASKS) {
      expect(resolveRoute(cfg, task), task).toEqual([{ provider: 'nebius', tier: task === 'speak' || task === 'ask' ? 'lite' : 'flash', model: NEBIUS_MODEL[task] }])
    }
  })

  it('without a usable NEBIUS_API_KEY no route has a Nebius step and /health says false', () => {
    for (const key of [undefined, '', '   ', 'your-nebius-key-here-please', 'short']) {
      const cfg = loadConfig({ ANTHROPIC_API_KEY: ANTHROPIC_KEY, NEBIUS_API_KEY: key })
      expect(cfg.configured.nebius, String(key)).toBe(false)
      expect(cfg.keys.nebius).toBeUndefined()
      for (const task of SPIRIT_TASKS) expect(resolveRoute(cfg, task).some((s) => s.provider === 'nebius'), `${key}/${task}`).toBe(false)
    }
  })

  it('identify uses Nebius only through a vision-capable flash model', () => {
    const identifyOf = (extra: Env) => resolveRoute(loadConfig({ ...onlyNebius, ...extra }), 'identify')
    expect(identifyOf({})).toHaveLength(1) // default flash model is a vision model
    expect(identifyOf({ NEBIUS_FLASH_VISION: 'false' })).toEqual([]) // explicitly text only
    expect(identifyOf({ NEBIUS_MODEL_FLASH: 'some/text-model' })).toEqual([]) // an overridden model is never assumed to see images
    expect(identifyOf({ NEBIUS_MODEL_FLASH: 'some/vl-model', NEBIUS_FLASH_VISION: 'true' })).toEqual([{ provider: 'nebius', tier: 'flash', model: 'some/vl-model' }])
    expect(identifyOf({ SPIRIT_ROUTE_IDENTIFY: 'nebius:lite' })).toEqual([]) // the lite tier is text only, whatever the flags
  })

  it('text tasks keep Nebius when the flash model is overridden as text only', () => {
    const cfg = loadConfig({ ...onlyNebius, NEBIUS_MODEL_FLASH: 'some/text-model', NEBIUS_MODEL_LITE: 'some/lite-model' })
    expect(resolveRoute(cfg, 'fuse')[0]!.model).toBe('some/text-model')
    expect(resolveRoute(cfg, 'ask')[0]!.model).toBe('some/lite-model')
  })

  it('parseRoute accepts nebius flash|lite and drops other tiers', () => {
    expect(parseRoute('anthropic:sonnet, nebius:lite,nebius:flash,nebius:sonnet,nebius')).toEqual([
      { provider: 'anthropic', tier: 'sonnet' },
      { provider: 'nebius', tier: 'lite' },
      { provider: 'nebius', tier: 'flash' },
    ])
  })

  it('property: whichever keys exist, Nebius steps appear only with its key, only last, and after every Anthropic step', () => {
    fc.assert(
      fc.property(fc.boolean(), fc.boolean(), fc.boolean(), fc.constantFrom(...SPIRIT_TASKS), (g, a, n, task: SpiritTask) => {
        const cfg = loadConfig({ GEMINI_API_KEY: g ? GEMINI_KEY : undefined, ANTHROPIC_API_KEY: a ? ANTHROPIC_KEY : undefined, NEBIUS_API_KEY: n ? NEBIUS_KEY : undefined })
        const route = resolveRoute(cfg, task)
        const ids = route.map((s) => s.provider)
        if (!n) return !ids.includes('nebius')
        const first = ids.indexOf('nebius')
        return first === ids.length - 1 || first === -1 // at most one Nebius step per default route, and it is last
      }),
      { numRuns: 100 },
    )
  })
})

describe.each(ROUTES)('Nebius fallback: POST /%s', (route) => {
  it('Anthropic quota (429): the router moves on to Nebius and answers live, labelled as Nebius', async () => {
    const { fetchImpl, calls } = providerMock({ anthropic: () => providerError(429), nebius: () => nebiusOk(MODEL_OK[route]) })
    const h = harness({ env: both, deps: { fetchImpl } })
    const res = await h.post(`/${route}`, REQ[route])
    const text = await res.text()
    expect(res.status).toBe(200)
    expect(res.headers.get('x-spirit-mode')).toBe('live')
    const env = spiritEnvelope(SCHEMA[route]).parse(JSON.parse(text))
    expect(env.meta.mode).toBe('live')
    expect(env.meta.provider).toBe('nebius')
    expect(env.meta.model).toBe(NEBIUS_MODEL[route])

    const hosts = calls.map(host)
    expect(hosts[0]).toBe('api.anthropic.com')
    expect(hosts.filter((x) => x === 'api.tokenfactory.nebius.com')).toHaveLength(1)
    expect(hosts.at(-1)).toBe('api.tokenfactory.nebius.com')

    const call = calls.at(-1)!
    expect(call.url).toBe('https://api.tokenfactory.nebius.com/v1/chat/completions')
    expect(call.url).not.toContain(NEBIUS_KEY)
    expect(call.headers.authorization).toBe(`Bearer ${NEBIUS_KEY}`)
    expect(call.body).not.toContain(NEBIUS_KEY)
    const sent = JSON.parse(call.body) as NebiusSent
    expect(sent.model).toBe(NEBIUS_MODEL[route])
    expect(sent.response_format).toEqual({ type: 'json_object' })
    expect(sent.messages[0]!.role).toBe('system')
    const user = sent.messages[1]!.content
    if (route === 'identify') {
      expect(user).toEqual([
        { type: 'text', text: expect.any(String) },
        { type: 'image_url', image_url: { url: `data:image/png;base64,${PNG_B64}` } },
      ])
    } else {
      expect(typeof user).toBe('string')
    }
    expect(leaks(text)).toBe(false)
    expect(leaks(JSON.stringify(h.logs))).toBe(false)
  })

  it('Anthropic outage (503, retried once): Nebius still answers', async () => {
    const { fetchImpl, calls } = providerMock({ anthropic: () => providerError(503), nebius: () => nebiusOk(MODEL_OK[route]) })
    const res = await harness({ env: both, deps: { fetchImpl } }).post(`/${route}`, REQ[route])
    expect(res.headers.get('x-spirit-mode')).toBe('live')
    expect(spiritEnvelope(SCHEMA[route]).parse(await res.json()).meta.provider).toBe('nebius')
    expect(calls.filter((c) => host(c) === 'api.anthropic.com')).toHaveLength(2) // the usual single transient retry, then the chain moves on
    expect(calls.filter((c) => host(c) === 'api.tokenfactory.nebius.com')).toHaveLength(1)
  })

  it('Anthropic and Nebius both down: the labelled offline spirit, still a valid body, no leak', async () => {
    const { fetchImpl } = providerMock({ anthropic: () => providerError(429), nebius: () => nebiusError(429) })
    const h = harness({ env: both, deps: { fetchImpl } })
    const res = await h.post(`/${route}`, REQ[route])
    const text = await res.text()
    expect(res.status).toBe(200)
    expect(res.headers.get('x-spirit-mode')).toBe('offline')
    expect(res.headers.get('x-spirit-fallback')).toBe('rate_limited')
    expect(spiritEnvelope(SCHEMA[route]).safeParse(JSON.parse(text)).success).toBe(true)
    expect(leaks(text)).toBe(false)
    expect(leaks(JSON.stringify(h.logs))).toBe(false)
  })

  it('a healthy Anthropic is never followed by a Nebius call', async () => {
    const { fetchImpl, calls } = providerMock({ anthropic: () => anthropicOk(MODEL_OK[route]) })
    const res = await harness({ env: both, deps: { fetchImpl } }).post(`/${route}`, REQ[route])
    expect(spiritEnvelope(SCHEMA[route]).parse(await res.json()).meta.provider).toBe('anthropic')
    expect(calls.map(host)).toEqual(['api.anthropic.com'])
  })
})

describe('Nebius response handling through the pipeline', () => {
  it('invalid JSON from Nebius gets exactly one repair attempt, then answers live', async () => {
    let n = 0 // first reply is prose, the repair reply is valid
    const { fetchImpl, calls } = providerMock({ nebius: () => (++n === 1 ? nebiusOk('I am sorry, here is some prose') : nebiusOk(MODEL_OK.speak)) })
    const h = harness({ env: onlyNebius, deps: { fetchImpl } })
    const body = spiritEnvelope(SpeakResponse).parse(await (await h.post('/speak', REQ.speak)).json())
    expect(body.meta).toMatchObject({ mode: 'live', provider: 'nebius', attempts: 2 })
    expect(calls).toHaveLength(2)
    expect((JSON.parse(calls[1]!.body) as NebiusSent).messages[1]!.content).toContain('rejected by the validator')
  })

  it('output that stays invalid ends in the offline spirit after one repair, never in fabricated success', async () => {
    const { fetchImpl, calls } = providerMock({ nebius: () => nebiusOk('{"nope":true}') })
    const res = await harness({ env: onlyNebius, deps: { fetchImpl } }).post('/speak', REQ.speak)
    expect(res.headers.get('x-spirit-mode')).toBe('offline')
    expect(res.headers.get('x-spirit-fallback')).toBe('invalid_output')
    expect(calls).toHaveLength(2)
  })

  it('reasoning blocks and a json fence from Nebius are cleaned before validation', async () => {
    const wrapped = `<think>let me think about {braces}</think>\n\`\`\`json\n${JSON.stringify(MODEL_OK.ask)}\n\`\`\``
    const { fetchImpl } = providerMock({ nebius: () => nebiusOk(wrapped) })
    const res = await harness({ env: onlyNebius, deps: { fetchImpl } }).post('/ask', REQ.ask)
    expect(spiritEnvelope(AskResponse).parse(await res.json()).meta).toMatchObject({ mode: 'live', provider: 'nebius' })
  })

  it('NEBIUS_MODEL_FLASH / NEBIUS_MODEL_LITE override the model sent', async () => {
    const run = async (route: RouteName, extra: Env) => {
      const { fetchImpl, calls } = providerMock({ nebius: () => nebiusOk(MODEL_OK[route]) })
      const res = await harness({ env: { ...onlyNebius, ...extra }, deps: { fetchImpl } }).post(`/${route}`, REQ[route])
      const meta = spiritEnvelope(SCHEMA[route]).parse(await res.json()).meta
      return { sent: (JSON.parse(calls[0]!.body) as NebiusSent).model, meta: meta.model }
    }
    expect(await run('fuse', { NEBIUS_MODEL_FLASH: 'org/flash-x' })).toEqual({ sent: 'org/flash-x', meta: 'org/flash-x' })
    expect(await run('speak', { NEBIUS_MODEL_LITE: 'org/lite-y' })).toEqual({ sent: 'org/lite-y', meta: 'org/lite-y' })
  })

  it('/identify skips Nebius when its flash model is not configured as vision-capable (no image ever sent)', async () => {
    const { fetchImpl, calls } = providerMock({ anthropic: () => providerError(429), nebius: () => nebiusOk(MODEL_OK.identify) })
    const h = harness({ env: { ...both, NEBIUS_MODEL_FLASH: 'org/text-only' }, deps: { fetchImpl } })
    const res = await h.post('/identify', REQ.identify)
    expect(res.headers.get('x-spirit-mode')).toBe('offline')
    expect(calls.map(host)).toEqual(['api.anthropic.com'])
    // the same setup still serves a text task through Nebius
    const text = await harness({ env: { ...both, NEBIUS_MODEL_FLASH: 'org/text-only' }, deps: { fetchImpl: providerMock({ anthropic: () => providerError(429), nebius: () => nebiusOk(MODEL_OK.fuse) }).fetchImpl } }).post('/fuse', REQ.fuse)
    expect(text.headers.get('x-spirit-mode')).toBe('live')
  })

  it('Nebius calls count against the daily call budget like every other provider', async () => {
    const { fetchImpl, calls } = providerMock({ anthropic: () => providerError(429), nebius: () => nebiusOk(MODEL_OK.speak) })
    const h = harness({ env: { ...both, AI_DAILY_CALL_BUDGET: '1' }, deps: { fetchImpl } })
    const res = await h.post('/speak', REQ.speak)
    expect(res.headers.get('x-spirit-mode')).toBe('offline')
    expect(res.headers.get('x-spirit-fallback')).toBe('budget_exceeded')
    expect(calls.map(host)).toEqual(['api.anthropic.com']) // the one allowed call went to Anthropic; Nebius was refused before any request
  })

  it('an Anthropic call that hangs past the attempt timeout leaves time for Nebius', async () => {
    const calls: string[] = []
    const fetchImpl = (url: string, init: RequestInit): Promise<Response> => {
      calls.push(host({ url, headers: {}, body: '' }))
      if (!url.includes('api.anthropic.com')) return Promise.resolve(nebiusOk(MODEL_OK.speak))
      // never answers: only the router's per-attempt abort ends it (the shared mock only rejects a pre-aborted signal)
      return new Promise<Response>((_, reject) => {
        init.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })))
      })
    }
    const h = harness({ env: { ...both, AI_REQUEST_TIMEOUT_MS: '1000' }, deps: { fetchImpl } })
    const body = spiritEnvelope(SpeakResponse).parse(await (await h.post('/speak', REQ.speak)).json())
    expect(body.meta).toMatchObject({ mode: 'live', provider: 'nebius' })
    expect(calls).toEqual(['api.anthropic.com', 'api.tokenfactory.nebius.com'])
  }, 10_000)

  it('Nebius answers from the cache on the second identical request, labelled as cache', async () => {
    const { fetchImpl, calls } = providerMock({ nebius: () => nebiusOk(MODEL_OK.ask) })
    const h = harness({ env: onlyNebius, deps: { fetchImpl } })
    expect(spiritEnvelope(AskResponse).parse(await (await h.post('/ask', REQ.ask)).json()).meta.mode).toBe('live')
    await h.ctx.settle()
    const again = spiritEnvelope(AskResponse).parse(await (await h.post('/ask', REQ.ask)).json())
    expect(again.meta).toMatchObject({ mode: 'cache', cached: true })
    expect(calls).toHaveLength(1)
  })
})

describe('/health', () => {
  it('reports providers.nebius true only when its key is usable, and never the key', async () => {
    const get = async (env: Env) => {
      const res = await harness({ env }).send('GET', '/health')
      const text = await res.text()
      expect(leaks(text)).toBe(false)
      expect(text).not.toContain(NEBIUS_KEY)
      return JSON.parse(text) as { mode: string; providers: Record<string, boolean> }
    }
    expect(await get({ NEBIUS_API_KEY: NEBIUS_KEY })).toMatchObject({ mode: 'live', providers: { gemini: false, anthropic: false, nebius: true } })
    expect(await get(both)).toMatchObject({ mode: 'live', providers: { gemini: false, anthropic: true, nebius: true } })
    expect(await get({ ANTHROPIC_API_KEY: ANTHROPIC_KEY })).toMatchObject({ mode: 'live', providers: { anthropic: true, nebius: false } })
    expect(await get({})).toMatchObject({ mode: 'offline', providers: { gemini: false, anthropic: false, nebius: false } })
    expect(await get({ NEBIUS_API_KEY: 'your-nebius-key-here-please' })).toMatchObject({ mode: 'offline', providers: { nebius: false } })
  })

  it('still parses with the shared HealthResponse schema', async () => {
    const res = await harness({ env: onlyNebius }).send('GET', '/health')
    expect(HealthResponse.safeParse(await res.json()).success).toBe(true)
  })
})

describe('secrets', () => {
  it('property: whatever Nebius or Anthropic put in an error body, the key never reaches a response, header or log line', async () => {
    const echo = fc.oneof(
      fc.string({ maxLength: 40 }),
      fc.constant(NEBIUS_KEY),
      fc.constant(NEBIUS_KEY.slice(0, 8)),
      fc.constant(`Bearer ${NEBIUS_KEY}`),
      fc.constant(ANTHROPIC_KEY),
    )
    await fc.assert(
      fc.asyncProperty(fc.constantFrom(400, 401, 403, 404, 429, 500, 503), echo, echo, fc.constantFrom(...ROUTES), async (status, type, message, route) => {
        const { fetchImpl } = providerMock({
          anthropic: () => json(status, { error: { type, message } }),
          nebius: () => json(status, { error: { type, code: type, message } }),
        })
        const h = harness({ env: both, deps: { fetchImpl } })
        const res = await h.post(`/${route}`, REQ[route])
        const seen = `${await res.text()} ${[...res.headers.entries()].flat().join(' ')} ${JSON.stringify(h.logs)}`
        return res.status === 200 && !seen.includes(NEBIUS_KEY) && !seen.includes(ANTHROPIC_KEY) && !seen.includes(NEBIUS_KEY.slice(0, 8))
      }),
      { numRuns: 60 },
    )
  })

  it('a thrown fetch error that mentions the key is not echoed either', async () => {
    const fetchImpl = async (url: string) => {
      throw new TypeError(`connect failed ${url} Bearer ${NEBIUS_KEY}`)
    }
    const h = harness({ env: onlyNebius, deps: { fetchImpl } })
    const res = await h.post('/speak', REQ.speak)
    const seen = `${await res.text()} ${JSON.stringify(h.logs)}`
    expect(res.headers.get('x-spirit-mode')).toBe('offline')
    expect(seen).not.toContain(NEBIUS_KEY)
  })
})
