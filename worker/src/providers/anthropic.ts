/**
 * Anthropic Messages API adapter (plain fetch, no SDK). JSON-only output is requested in the prompt and
 * enforced by validation + one repair attempt in the pipeline (no assistant prefill: newer models reject it).
 */
import { classifyStatus, isAbort, ProviderError, safeLabel } from './types'
import type { FetchLike, GenerateInput, GenerateOutput, Provider } from './types'

const URL_MESSAGES = 'https://api.anthropic.com/v1/messages'
const API_VERSION = '2023-06-01'

interface AnthropicResponse {
  content?: Array<{ type?: string; text?: string }>
  stop_reason?: string
  usage?: { input_tokens?: number; output_tokens?: number }
  error?: { type?: string; message?: string }
}

export function createAnthropic(apiKey: string, fetchImpl: FetchLike): Provider {
  async function post(model: string, input: GenerateInput, withTemperature: boolean): Promise<{ res: Response; body?: AnthropicResponse }> {
    const content = input.image
      ? [
          { type: 'image', source: { type: 'base64', media_type: input.image.mimeType, data: input.image.base64 } },
          { type: 'text', text: input.user },
        ]
      : input.user
    const payload: Record<string, unknown> = {
      model,
      max_tokens: input.maxTokens,
      system: input.system,
      messages: [{ role: 'user', content }],
    }
    if (withTemperature) payload.temperature = input.temperature

    let res: Response
    try {
      res = await fetchImpl(URL_MESSAGES, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': API_VERSION },
        body: JSON.stringify(payload),
        signal: input.signal,
      })
    } catch (e) {
      throw new ProviderError(isAbort(e) ? 'timeout' : 'network')
    }
    let body: AnthropicResponse | undefined
    try {
      body = (await res.json()) as AnthropicResponse
    } catch {
      body = undefined
    }
    return { res, body }
  }

  return {
    id: 'anthropic',
    async generate(model: string, input: GenerateInput): Promise<GenerateOutput> {
      let { res, body } = await post(model, input, true)
      // some model families reject a sampling temperature: retry once without it (defensive, unverified for current models)
      if (res.status === 400 && /temperature/i.test(body?.error?.message ?? '')) {
        ;({ res, body } = await post(model, input, false))
      }
      if (!res.ok) throw new ProviderError(classifyStatus(res.status), { status: res.status, label: safeLabel(body?.error?.type) })
      if (body?.stop_reason === 'refusal') throw new ProviderError('rejected', { label: 'refusal' })
      const text = (body?.content ?? [])
        .filter((b) => b.type === 'text' && typeof b.text === 'string')
        .map((b) => b.text)
        .join('')
        .trim()
      if (!text) throw new ProviderError('empty', { label: safeLabel(body?.stop_reason) })
      return { text, inputTokens: body?.usage?.input_tokens, outputTokens: body?.usage?.output_tokens, finishReason: body?.stop_reason }
    },
  }
}
