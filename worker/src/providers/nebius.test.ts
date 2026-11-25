/**
 * Nebius adapter tests. All traffic is mocked: nothing here proves the live Nebius API accepts the request,
 * only what the adapter sends and how it maps responses.
 */
import { describe, expect, it } from 'vitest'
import { cleanJsonText, createNebius, NEBIUS_CHAT_URL } from './nebius'
import { ProviderError } from './types'
import type { FetchLike, GenerateInput } from './types'

const KEY = 'nebius-test-key-0123456789abcdef'
const MODEL = 'test/model-1'

interface Call {
  url: string
  headers: Record<string, string>
  body: string
}

function mock(handler: (init: RequestInit) => Response | Promise<Response>): { fetchImpl: FetchLike; calls: Call[] } {
  const calls: Call[] = []
  const fetchImpl: FetchLike = async (url, init) => {
    calls.push({ url, headers: init.headers as Record<string, string>, body: String(init.body) })
    return handler(init)
  }
  return { fetchImpl, calls }
}

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const completion = (content: unknown, extra: Record<string, unknown> = {}): Response =>
  json(200, { choices: [{ message: { content }, finish_reason: 'stop', ...extra }], usage: { prompt_tokens: 11, completion_tokens: 7 } })

function input(over: Partial<GenerateInput> = {}): GenerateInput {
  return { system: 'SYS', user: 'USER', maxTokens: 256, temperature: 0.4, signal: new AbortController().signal, ...over }
}

async function failure(p: Promise<unknown>): Promise<ProviderError> {
  try {
    await p
  } catch (e) {
    expect(e).toBeInstanceOf(ProviderError)
    return e as ProviderError
  }
  throw new Error('expected a ProviderError')
}

describe('nebius provider', () => {
  it('succeeds: request shape, auth header, parsed text and usage', async () => {
    const { fetchImpl, calls } = mock(() => completion('{"ok":true}'))
    const p = createNebius(KEY, fetchImpl)
    expect(p.id).toBe('nebius')
    const out = await p.generate(MODEL, input())
    expect(out).toEqual({ text: '{"ok":true}', inputTokens: 11, outputTokens: 7, finishReason: 'stop' })

    expect(calls).toHaveLength(1)
    expect(calls[0]!.url).toBe(NEBIUS_CHAT_URL)
    expect(calls[0]!.url).toBe('https://api.tokenfactory.nebius.com/v1/chat/completions')
    expect(calls[0]!.url).not.toContain(KEY)
    expect(calls[0]!.headers.authorization).toBe(`Bearer ${KEY}`)
    const sent = JSON.parse(calls[0]!.body)
    expect(sent.model).toBe(MODEL)
    expect(sent.max_tokens).toBe(256)
    expect(sent.temperature).toBe(0.4)
    expect(sent.response_format).toEqual({ type: 'json_object' })
    expect(sent.messages).toEqual([
      { role: 'system', content: 'SYS' },
      { role: 'user', content: 'USER' },
    ])
    expect(calls[0]!.body).not.toContain(KEY)
  })

  it('sends an image as an image_url data URL next to the text', async () => {
    const { fetchImpl, calls } = mock(() => completion('{}'))
    await createNebius(KEY, fetchImpl).generate(MODEL, input({ image: { mimeType: 'image/png', base64: 'QUJD' } }))
    const sent = JSON.parse(calls[0]!.body)
    expect(sent.messages[1]).toEqual({
      role: 'user',
      content: [
        { type: 'text', text: 'USER' },
        { type: 'image_url', image_url: { url: 'data:image/png;base64,QUJD' } },
      ],
    })
  })

  it('maps HTTP errors to typed ProviderErrors with a status and a safe label', async () => {
    const cases: Array<[number, string]> = [
      [401, 'auth'],
      [403, 'auth'],
      [429, 'rate_limited'],
      [400, 'bad_request'],
      [404, 'unavailable'],
      [503, 'unavailable'],
    ]
    for (const [status, kind] of cases) {
      const { fetchImpl } = mock(() => json(status, { error: { type: 'some_error', message: `echo ${KEY} and a private prompt` } }))
      const e = await failure(createNebius(KEY, fetchImpl).generate(MODEL, input()))
      expect(e.kind).toBe(kind)
      expect(e.status).toBe(status)
      expect(e.label).toBe('some_error')
      expect(e.message).not.toContain('private prompt')
    }
    const { fetchImpl } = mock(() => json(502, {}))
    expect((await failure(createNebius(KEY, fetchImpl).generate(MODEL, input()))).transient).toBe(true)
  })

  it('handles invalid JSON: a non-JSON HTTP body is "empty", model text that is not JSON passes through for the pipeline to repair', async () => {
    const html = mock(() => new Response('<html>oops</html>', { status: 200 }))
    expect((await failure(createNebius(KEY, html.fetchImpl).generate(MODEL, input()))).kind).toBe('empty')

    const noChoices = mock(() => json(200, { choices: [] }))
    expect((await failure(createNebius(KEY, noChoices.fetchImpl).generate(MODEL, input()))).kind).toBe('empty')

    const prose = mock(() => completion('not json at all'))
    expect((await createNebius(KEY, prose.fetchImpl).generate(MODEL, input())).text).toBe('not json at all')
  })

  it('strips reasoning blocks and a json code fence, and accepts content-part arrays', async () => {
    expect(cleanJsonText('<think>hmm {"x":1}</think>\n{"a":1}')).toBe('{"a":1}')
    expect(cleanJsonText('```json\n{"a":1}\n```')).toBe('{"a":1}')
    expect(cleanJsonText('{"a":"```"}')).toBe('{"a":"```"}')
    const parts = mock(() => completion([{ type: 'text', text: '{"a":' }, { type: 'text', text: '1}' }]))
    expect((await createNebius(KEY, parts.fetchImpl).generate(MODEL, input())).text).toBe('{"a":1}')
  })

  it('maps content filter and refusal to "rejected"', async () => {
    const filtered = mock(() => completion('', { finish_reason: 'content_filter' }))
    expect((await failure(createNebius(KEY, filtered.fetchImpl).generate(MODEL, input()))).kind).toBe('rejected')
    const refused = mock(() => json(200, { choices: [{ message: { content: null, refusal: 'no' }, finish_reason: 'stop' }] }))
    expect((await failure(createNebius(KEY, refused.fetchImpl).generate(MODEL, input()))).kind).toBe('rejected')
  })

  it('maps an abort (timeout) to "timeout" and a thrown fetch to "network"', async () => {
    const ac = new AbortController()
    const hang = mock(
      (init) =>
        new Promise<Response>((_, reject) => {
          init.signal!.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })))
        }),
    )
    const pending = createNebius(KEY, hang.fetchImpl).generate(MODEL, input({ signal: ac.signal }))
    setTimeout(() => ac.abort(), 5)
    const e = await failure(pending)
    expect(e.kind).toBe('timeout')

    const preAborted = new AbortController()
    preAborted.abort()
    const abortAware = mock((init) => {
      if (init.signal?.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' })
      return completion('{}')
    })
    expect((await failure(createNebius(KEY, abortAware.fetchImpl).generate(MODEL, input({ signal: preAborted.signal })))).kind).toBe('timeout')

    const down: FetchLike = async () => {
      throw new TypeError(`connect failed for Bearer ${KEY}`)
    }
    const net = await failure(createNebius(KEY, down).generate(MODEL, input()))
    expect(net.kind).toBe('network')
    expect(net.transient).toBe(true)
  })

  it('never leaks the key in errors, messages, labels or returned text', async () => {
    const leaky = [
      mock(() => json(401, { error: { type: KEY, message: KEY } })),
      mock(() => json(500, { error: { code: KEY } })),
      mock(() => json(200, { choices: [] })),
    ]
    for (const m of leaky) {
      const e = await failure(createNebius(KEY, m.fetchImpl).generate(MODEL, input()))
      expect(JSON.stringify({ n: e.name, m: e.message, k: e.kind, l: e.label, s: e.status })).not.toContain(KEY)
      expect(e.stack ?? '').not.toContain(KEY)
    }
    const down: FetchLike = async () => {
      throw new Error(KEY)
    }
    const e = await failure(createNebius(KEY, down).generate(MODEL, input()))
    expect(`${e.message} ${e.stack ?? ''} ${String(e.label)}`).not.toContain(KEY)

    const ok = mock(() => completion('{"fine":true}'))
    const out = await createNebius(KEY, ok.fetchImpl).generate(MODEL, input())
    expect(JSON.stringify(out)).not.toContain(KEY)
  })
})
