export type ProviderErrorKind =
  | 'timeout' //      attempt/total deadline hit
  | 'network' //      fetch threw (DNS, reset, ...)
  | 'rate_limited' // 429
  | 'unavailable' //  5xx / overloaded / 404 model
  | 'auth' //         401 / 403: key missing/invalid/not allowed
  | 'bad_request' //  other 4xx (our request was rejected)
  | 'rejected' //     safety block / refusal
  | 'empty' //        200 with no usable text

export class ProviderError extends Error {
  readonly kind: ProviderErrorKind
  readonly status?: number
  /** short enum-like provider error label, safe to log (never a message body) */
  readonly label?: string
  constructor(kind: ProviderErrorKind, opts: { status?: number; label?: string } = {}) {
    super(`provider ${kind}${opts.status ? ` (${opts.status})` : ''}`)
    this.name = 'ProviderError'
    this.kind = kind
    this.status = opts.status
    this.label = opts.label
  }
  /** worth one more try on the same provider */
  get transient(): boolean {
    return this.kind === 'network' || (this.kind === 'unavailable' && (this.status === undefined || this.status >= 500))
  }
}

export interface GenerateInput {
  system: string
  user: string
  image?: { mimeType: string; base64: string }
  maxTokens: number
  temperature: number
  signal: AbortSignal
}

export interface GenerateOutput {
  text: string
  inputTokens?: number
  outputTokens?: number
  finishReason?: string
}

export interface Provider {
  readonly id: 'gemini' | 'anthropic' | 'nebius'
  generate(model: string, input: GenerateInput): Promise<GenerateOutput>
}

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>

/** provider error label: a short [A-Za-z0-9_ -] token from an error body, or undefined */
export function safeLabel(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined
  const t = v.replace(/[^A-Za-z0-9_ -]/g, '').slice(0, 40)
  return t || undefined
}

export function classifyStatus(status: number): ProviderErrorKind {
  if (status === 429) return 'rate_limited'
  if (status === 401 || status === 403) return 'auth'
  if (status === 404 || status === 408 || status === 409 || status >= 500) return 'unavailable'
  return 'bad_request'
}

export function isAbort(e: unknown): boolean {
  return typeof e === 'object' && e !== null && (e as { name?: string }).name === 'AbortError'
}
