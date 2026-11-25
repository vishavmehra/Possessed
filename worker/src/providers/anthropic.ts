/**
 * Anthropic Messages API adapter (plain fetch, no SDK). JSON-only output is requested in the prompt and
 * enforced by validation + one repair attempt in the pipeline (no assistant prefill: newer models reject it).
 *
 * Request shape follows the current Claude 5.5 models (claude-sonnet-5-5 / claude-haiku-5-5):
 *  - NO sampling parameters: those models answer 400 to any non-default `temperature` / `top_p` / `top_k`.
 *  - adaptive thinking is on by default and counts toward `max_tokens`, so effort is set low (these are short JSON
 *    jobs on a latency budget) and `max_tokens` gets headroom for a short think.
 *  - `thinking` blocks may precede the answer: only `text` blocks are read.
 * ANTHROPIC_MODEL_* overrides must be models that accept `output_config.effort` (Sonnet/Opus 4.6+, Haiku 5.5).
 */
import { classifyStatus, isAbort, ProviderError, safeLabel } from './types'
import type { FetchLike, GenerateInput, GenerateOutput, Provider } from './types'

const URL_MESSAGES = 'https://api.anthropic.com/v1/messages'
const API_VERSION = '2023-06-01'
/** tokens added on top of the task's output cap so a short think never truncates the JSON */
const THINKING_HEADROOM = 1024

export type Effort = 'low' | 'medium' | 'high'

interface AnthropicResponse {
  content?: Array<{ type?: string; text?: string }>
  stop_reason?: string
  usage?: { input_tokens?: number; output_tokens?: number }
  error?: { type?: string; message?: string }
}

export function createAnthropic(apiKey: string, fetchImpl: FetchLike, opts: { effort?: Effort } = {}): Provider {
  return {
    id: 'anthropic',
    async generate(model: string, input: GenerateInput): Promise<GenerateOutput> {
      const content = input.image
        ? [
            { type: 'image', source: { type: 'base64', media_type: input.image.mimeType, data: input.image.base64 } },
            { type: 'text', text: input.user },
          ]
        : input.user

      let res: Response
      try {
        res = await fetchImpl(URL_MESSAGES, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': API_VERSION },
          body: JSON.stringify({
            model,
            max_tokens: input.maxTokens + THINKING_HEADROOM,
            system: input.system,
            messages: [{ role: 'user', content }],
            output_config: { effort: opts.effort ?? 'low' },
          }),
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
