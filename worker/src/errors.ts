import type { SpiritErrorCode } from '../../shared/schemas'

/** HTTP status + retryability for each stable error code (docs/05 §15.2 merged with docs/16 §12) */
export const ERROR_META: Record<SpiritErrorCode, { status: number; retryable: boolean }> = {
  INVALID_INPUT: { status: 400, retryable: false },
  PAYLOAD_TOO_LARGE: { status: 413, retryable: false },
  UNSUPPORTED_MEDIA_TYPE: { status: 415, retryable: false },
  METHOD_NOT_ALLOWED: { status: 405, retryable: false },
  NOT_FOUND: { status: 404, retryable: false },
  UNAUTHENTICATED: { status: 401, retryable: false },
  FORBIDDEN: { status: 403, retryable: false },
  RATE_LIMITED: { status: 429, retryable: true },
  PROVIDER_UNAVAILABLE: { status: 503, retryable: true },
  MODEL_TIMEOUT: { status: 504, retryable: true },
  INVALID_MODEL_OUTPUT: { status: 502, retryable: true },
  BUDGET_EXCEEDED: { status: 503, retryable: true },
  INTERNAL_ERROR: { status: 500, retryable: true },
}

export class SpiritError extends Error {
  readonly code: SpiritErrorCode
  readonly details?: Array<{ path: string; message: string }>
  readonly headers?: Record<string, string>
  constructor(code: SpiritErrorCode, message: string, opts: { details?: Array<{ path: string; message: string }>; headers?: Record<string, string> } = {}) {
    super(message)
    this.name = 'SpiritError'
    this.code = code
    this.details = opts.details
    this.headers = opts.headers
  }
}
