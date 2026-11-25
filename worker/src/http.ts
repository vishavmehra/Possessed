import { SpiritError, ERROR_META } from './errors'
import type { SpiritErrorBody } from '../../shared/schemas'

const SECURITY_HEADERS: Record<string, string> = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
}

export function jsonResponse(body: unknown, status: number, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...SECURITY_HEADERS, ...extra } })
}

export function errorResponse(err: SpiritError, requestId: string, extra: Record<string, string> = {}): Response {
  const meta = ERROR_META[err.code]
  const body: SpiritErrorBody = {
    error: { code: err.code, message: err.message, requestId, retryable: meta.retryable, ...(err.details ? { details: err.details } : {}) },
  }
  return jsonResponse(body, meta.status, { 'x-request-id': requestId, ...(err.headers ?? {}), ...extra })
}

/* ───────────────────────── CORS ───────────────────────── */

const LOCAL_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?$/

export function isOriginAllowed(origin: string, requestUrl: URL, allowed: Set<string>, production: boolean): boolean {
  if (origin === requestUrl.origin) return true // same-origin deployment (e.g. Pages + /api)
  if (allowed.has(origin)) return true
  return !production && LOCAL_ORIGIN.test(origin)
}

/** CORS headers for an allowed origin (never wildcard, never credentials). Empty when there is no Origin header. */
export function corsHeaders(origin: string | null, allowedOrigin: boolean): Record<string, string> {
  if (!origin || !allowedOrigin) return { vary: 'Origin' }
  return {
    'access-control-allow-origin': origin,
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': 'content-type, authorization',
    'access-control-expose-headers': 'x-spirit-mode, x-spirit-fallback, x-request-id, retry-after',
    'access-control-max-age': '86400',
    vary: 'Origin',
  }
}

/* ───────────────────────── body ───────────────────────── */

/** Reads a JSON body with a hard byte cap (streaming; never buffers more than `maxBytes + 1 chunk`). */
export async function readJsonBody(req: Request, maxBytes: number): Promise<unknown> {
  const ct = (req.headers.get('content-type') ?? '').toLowerCase()
  if (!ct.startsWith('application/json')) {
    throw new SpiritError('UNSUPPORTED_MEDIA_TYPE', 'Content-Type must be application/json')
  }
  const declared = Number(req.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new SpiritError('PAYLOAD_TOO_LARGE', `Request body exceeds ${maxBytes} bytes`)
  }
  if (!req.body) throw new SpiritError('INVALID_INPUT', 'Request body is required')

  const reader = req.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined)
      throw new SpiritError('PAYLOAD_TOO_LARGE', `Request body exceeds ${maxBytes} bytes`)
    }
    chunks.push(value)
  }
  if (total === 0) throw new SpiritError('INVALID_INPUT', 'Request body is required')
  const bytes = new Uint8Array(total)
  let off = 0
  for (const c of chunks) {
    bytes.set(c, off)
    off += c.byteLength
  }
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    throw new SpiritError('INVALID_INPUT', 'Body is not valid UTF-8')
  }
  try {
    return JSON.parse(text)
  } catch {
    throw new SpiritError('INVALID_INPUT', 'Body is not valid JSON')
  }
}

/** compact, value-free validation details (paths + zod messages only; never echoes the input) */
export function zodDetails(issues: ReadonlyArray<{ path: ReadonlyArray<PropertyKey>; message: string }>): Array<{ path: string; message: string }> {
  return issues.slice(0, 10).map((i) => ({
    path: i.path.map(String).join('.') || '(root)',
    message: i.message.slice(0, 160),
  }))
}
