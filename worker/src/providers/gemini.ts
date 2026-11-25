/**
 * Gemini REST adapter (generateContent, JSON response mode). The key travels in the x-goog-api-key header
 * (never in the URL, so it cannot end up in logs). Errors carry only a status + a short enum-like label.
 */
import { classifyStatus, isAbort, ProviderError, safeLabel } from './types'
import type { FetchLike, GenerateInput, GenerateOutput, Provider } from './types'

const BASE = 'https://generativelanguage.googleapis.com/v1beta/models'

interface GeminiPart {
  text?: string
  thought?: boolean
}
interface GeminiResponse {
  candidates?: Array<{ content?: { parts?: GeminiPart[] }; finishReason?: string }>
  promptFeedback?: { blockReason?: string }
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number }
  error?: { status?: string }
}

export function createGemini(apiKey: string, fetchImpl: FetchLike, opts: { thinkingLevel?: string } = {}): Provider {
  return {
    id: 'gemini',
    async generate(model: string, input: GenerateInput): Promise<GenerateOutput> {
      const parts: Array<Record<string, unknown>> = [{ text: input.user }]
      if (input.image) parts.push({ inlineData: { mimeType: input.image.mimeType, data: input.image.base64 } })
      const generationConfig: Record<string, unknown> = {
        temperature: input.temperature,
        maxOutputTokens: input.maxTokens,
        responseMimeType: 'application/json',
      }
      if (opts.thinkingLevel) generationConfig.thinkingConfig = { thinkingLevel: opts.thinkingLevel }

      let res: Response
      try {
        res = await fetchImpl(`${BASE}/${encodeURIComponent(model)}:generateContent`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: input.system }] },
            contents: [{ role: 'user', parts }],
            generationConfig,
          }),
          signal: input.signal,
        })
      } catch (e) {
        throw new ProviderError(isAbort(e) ? 'timeout' : 'network')
      }

      let body: GeminiResponse | undefined
      try {
        body = (await res.json()) as GeminiResponse
      } catch {
        body = undefined
      }
      if (!res.ok) {
        throw new ProviderError(classifyStatus(res.status), { status: res.status, label: safeLabel(body?.error?.status) })
      }
      if (body?.promptFeedback?.blockReason) throw new ProviderError('rejected', { label: safeLabel(body.promptFeedback.blockReason) })

      const cand = body?.candidates?.[0]
      const finishReason = cand?.finishReason
      if (finishReason === 'SAFETY' || finishReason === 'PROHIBITED_CONTENT' || finishReason === 'BLOCKLIST') {
        throw new ProviderError('rejected', { label: safeLabel(finishReason) })
      }
      const text = (cand?.content?.parts ?? [])
        .filter((p) => !p.thought && typeof p.text === 'string')
        .map((p) => p.text)
        .join('')
        .trim()
      if (!text) throw new ProviderError('empty', { label: safeLabel(finishReason) })
      return {
        text,
        inputTokens: body?.usageMetadata?.promptTokenCount,
        outputTokens: body?.usageMetadata?.candidatesTokenCount,
        finishReason,
      }
    },
  }
}
