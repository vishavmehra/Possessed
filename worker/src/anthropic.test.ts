/**
 * "Anthropic-only" setup: only ANTHROPIC_API_KEY is configured. Every route, /identify with an image included, must go
 * to Anthropic and nowhere else, with a request shape the Claude 5.5 models accept (no sampling parameters).
 * Provider traffic is mocked: nothing here proves the live API accepts the request, only what the worker sends.
 */
import { describe, expect, it } from 'vitest'
import { AskResponse, FuseResponse, HealthResponse, ProductIdentity, ReelScript, SPIRIT_TASKS, SpeakResponse, spiritEnvelope } from '../../shared/schemas'
import { GEN } from './config'
import type { Env } from './env'
import { ANTHROPIC_KEY, anthropicOk, harness, MODEL_OK, mockFetch, noSecrets, PNG_B64, providerError, REQ } from './testkit'
import type { RouteName } from './testkit'

const RESPONSE_SCHEMA = { identify: ProductIdentity, speak: SpeakResponse, ask: AskResponse, fuse: FuseResponse, script: ReelScript } as const
const onlyAnthropic: Env = { ANTHROPIC_API_KEY: ANTHROPIC_KEY }
const ROUTES = [...SPIRIT_TASKS] as RouteName[]
const EXPECTED_MODEL: Record<RouteName, string> = {
  identify: 'claude-sonnet-5-5',
  fuse: 'claude-sonnet-5-5',
  script: 'claude-sonnet-5-5',
  speak: 'claude-haiku-5-5',
  ask: 'claude-haiku-5-5',
}

interface Sent {
  model: string
  max_tokens: number
  system: string
  messages: Array<{ role: string; content: unknown }>
  output_config?: { effort?: string }
  temperature?: number
  top_p?: number
  top_k?: number
}

describe.each(ROUTES)('Anthropic only: POST /%s', (route) => {
  it('goes to api.anthropic.com only, with the right model and a 5.5-compatible request', async () => {
    const { fetchImpl, calls } = mockFetch(() => anthropicOk(MODEL_OK[route]))
    const h = harness({ env: onlyAnthropic, deps: { fetchImpl } })
    const res = await h.post(`/${route}`, REQ[route])
    const text = await res.text()
    expect(res.status).toBe(200)
    expect(res.headers.get('x-spirit-mode')).toBe('live')
    const env = spiritEnvelope(RESPONSE_SCHEMA[route]).parse(JSON.parse(text))
    expect(env.meta.provider).toBe('anthropic')
    expect(env.meta.model).toBe(EXPECTED_MODEL[route])

    expect(calls.length).toBe(1)
    const call = calls[0]!
    expect(call.url).toBe('https://api.anthropic.com/v1/messages')
    expect(call.headers['x-api-key']).toBe(ANTHROPIC_KEY)
    expect(call.headers['anthropic-version']).toBe('2023-06-01')
    expect(call.url).not.toContain(ANTHROPIC_KEY)

    const sent = JSON.parse(call.body) as Sent
    expect(sent.model).toBe(EXPECTED_MODEL[route])
    expect(sent.temperature).toBeUndefined() // 5.5 models reject non-default sampling parameters
    expect(sent.top_p).toBeUndefined()
    expect(sent.top_k).toBeUndefined()
    expect(sent.output_config).toEqual({ effort: 'low' })
    expect(sent.max_tokens).toBeGreaterThan(GEN[route].maxTokens) // headroom for adaptive thinking
    expect(sent.messages.at(-1)!.role).toBe('user') // no assistant prefill
    expect(sent.system.length).toBeGreaterThan(20)

    const content = sent.messages[0]!.content
    if (route === 'identify') {
      expect(content).toEqual([
        { type: 'image', source: { type: 'base64', media_type: 'image/png', data: PNG_B64 } },
        { type: 'text', text: expect.any(String) },
      ])
    } else {
      expect(typeof content).toBe('string')
    }
    expect(noSecrets(text)).toBe(true)
  })

  it('provider 429: one call per route step, labelled offline fallback, still a valid body', async () => {
    const { fetchImpl, calls } = mockFetch(() => providerError(429))
    const h = harness({ env: onlyAnthropic, deps: { fetchImpl } })
    const res = await h.post(`/${route}`, REQ[route])
    expect(res.status).toBe(200)
    expect(res.headers.get('x-spirit-mode')).toBe('offline')
    expect(res.headers.get('x-spirit-fallback')).toBe('rate_limited')
    expect(spiritEnvelope(RESPONSE_SCHEMA[route]).safeParse(await res.json()).success).toBe(true)
    expect(calls.every((c) => c.url.includes('api.anthropic.com'))).toBe(true)
  })
})

describe('Anthropic response handling', () => {
  it('reads the answer from the text block when thinking blocks come first', async () => {
    const withThinking = () =>
      new Response(
        JSON.stringify({
          content: [
            { type: 'thinking', thinking: '', signature: 'sig' },
            { type: 'text', text: JSON.stringify(MODEL_OK.speak) },
          ],
          stop_reason: 'end_turn',
          usage: { input_tokens: 5, output_tokens: 9 },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )
    const h = harness({ env: onlyAnthropic, deps: { fetchImpl: mockFetch(withThinking).fetchImpl } })
    const res = await h.post('/speak', REQ.speak)
    expect(res.headers.get('x-spirit-mode')).toBe('live')
  })

  it('a refusal stop_reason degrades to the offline spirit (rejected), never to fabricated text', async () => {
    const refusal = () => new Response(JSON.stringify({ content: [], stop_reason: 'refusal', stop_details: { type: 'refusal', category: null } }), { status: 200 })
    const h = harness({ env: onlyAnthropic, deps: { fetchImpl: mockFetch(refusal).fetchImpl } })
    const res = await h.post('/speak', REQ.speak)
    expect(res.headers.get('x-spirit-mode')).toBe('offline')
    expect(res.headers.get('x-spirit-fallback')).toBe('rejected')
  })

  it('ANTHROPIC_EFFORT is honoured; an unknown value falls back to low', async () => {
    const run = async (effort: string) => {
      const { fetchImpl, calls } = mockFetch(() => anthropicOk(MODEL_OK.speak))
      await harness({ env: { ...onlyAnthropic, ANTHROPIC_EFFORT: effort }, deps: { fetchImpl } }).post('/speak', REQ.speak)
      return (JSON.parse(calls[0]!.body) as Sent).output_config?.effort
    }
    expect(await run('medium')).toBe('medium')
    expect(await run('MAX')).toBe('low')
  })

  it('model ids can be overridden per tier', async () => {
    const { fetchImpl, calls } = mockFetch(() => anthropicOk(MODEL_OK.fuse))
    const h = harness({ env: { ...onlyAnthropic, ANTHROPIC_MODEL_SONNET: 'my-sonnet' }, deps: { fetchImpl } })
    await h.post('/fuse', REQ.fuse)
    expect((JSON.parse(calls[0]!.body) as Sent).model).toBe('my-sonnet')
  })

  it('/health reports only Anthropic as configured and never a key', async () => {
    const res = await harness({ env: onlyAnthropic }).send('GET', '/health')
    const text = await res.text()
    const body = HealthResponse.parse(JSON.parse(text))
    expect(body.providers).toMatchObject({ gemini: false, anthropic: true }) // matches also once HealthResponse names nebius
    expect(body.mode).toBe('live')
    expect(noSecrets(text)).toBe(true)
  })
})
