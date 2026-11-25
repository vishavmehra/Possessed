/**
 * Nebius Token Factory adapter (OpenAI-compatible chat completions, plain fetch, no SDK).
 * POST https://api.tokenfactory.nebius.com/v1/chat/completions with `Authorization: Bearer <key>`.
 *
 * - JSON-only output is requested with `response_format: { type: 'json_object' }` and in the prompt; the adapter
 *   strips reasoning (<think>) blocks and a surrounding code fence, and the pipeline still validates against the
 *   Zod schema and makes one repair attempt. This adapter never judges whether the JSON is correct.
 * - An image is sent as an `image_url` content part holding a `data:` URL. Only vision-capable models accept it.
 * - The key travels only in the Authorization header. It is never put in the URL, in an error, or in a log.
 * - Errors carry a status and a short enum-like label, never a response body.
 *
 * `Provider.id` is currently the union 'gemini' | 'anthropic' in types.ts. That file is owned by someone else, so this
 * adapter returns `NebiusProvider` (a Provider with id 'nebius'). See design.md "Integration" for the one-line widening.
 */
import { classifyStatus, isAbort, ProviderError, safeLabel } from './types'
import type { FetchLike, GenerateInput, GenerateOutput, Provider } from './types'

export const NEBIUS_CHAT_URL = 'https://api.tokenfactory.nebius.com/v1/chat/completions'

export type NebiusProvider = Omit<Provider, 'id'> & { readonly id: 'nebius' }

interface NebiusPart {
  type?: string
  text?: string
}
interface NebiusResponse {
  choices?: Array<{
    message?: { content?: string | NebiusPart[] | null; refusal?: string | null }
    finish_reason?: string | null
  }>
  usage?: { prompt_tokens?: number; completion_tokens?: number }
  error?: { type?: unknown; code?: unknown }
}

/** drop <think>...</think> reasoning and unwrap one ```json fence; leaves other text untouched */
export function cleanJsonText(raw: string): string {
  let t = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim()
  const fence = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(t)
  if (fence?.[1] !== undefined) t = fence[1].trim()
  return t
}

function contentToText(c: string | NebiusPart[] | null | undefined): string {
  if (typeof c === 'string') return c
  if (Array.isArray(c)) return c.filter((p) => typeof p.text === 'string' && (p.type === undefined || p.type === 'text')).map((p) => p.text).join('')
  return ''
}

export function createNebius(apiKey: string, fetchImpl: FetchLike): NebiusProvider {
  /** safe label, dropped entirely if the provider echoed any part of the key (safeLabel alone would keep it) */
  const label = (v: unknown): string | undefined => {
    if (typeof v === 'string' && apiKey && v.includes(apiKey.slice(0, 8))) return undefined
    return safeLabel(v)
  }
  return {
    id: 'nebius',
    async generate(model: string, input: GenerateInput): Promise<GenerateOutput> {
      const userContent = input.image
        ? [
            { type: 'text', text: input.user },
            { type: 'image_url', image_url: { url: `data:${input.image.mimeType};base64,${input.image.base64}` } },
          ]
        : input.user

      let res: Response
      try {
        res = await fetchImpl(NEBIUS_CHAT_URL, {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
          body: JSON.stringify({
            model,
            messages: [
              { role: 'system', content: input.system },
              { role: 'user', content: userContent },
            ],
            max_tokens: input.maxTokens,
            temperature: input.temperature,
            response_format: { type: 'json_object' },
          }),
          signal: input.signal,
        })
      } catch (e) {
        throw new ProviderError(isAbort(e) ? 'timeout' : 'network')
      }

      let body: NebiusResponse | undefined
      try {
        body = (await res.json()) as NebiusResponse
      } catch (e) {
        if (isAbort(e)) throw new ProviderError('timeout')
        body = undefined
      }
      if (!res.ok) {
        throw new ProviderError(classifyStatus(res.status), { status: res.status, label: label(body?.error?.type) ?? label(body?.error?.code) })
      }

      const choice = body?.choices?.[0]
      const finishReason = choice?.finish_reason ?? undefined
      if (finishReason === 'content_filter' || choice?.message?.refusal) {
        throw new ProviderError('rejected', { label: finishReason === 'content_filter' ? 'content_filter' : 'refusal' })
      }
      const text = cleanJsonText(contentToText(choice?.message?.content))
      if (!text) throw new ProviderError('empty', { label: label(finishReason) })
      return { text, inputTokens: body?.usage?.prompt_tokens, outputTokens: body?.usage?.completion_tokens, finishReason }
    },
  }
}
