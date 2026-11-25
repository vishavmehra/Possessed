/**
 * Deterministic cache keys (docs/16 §22, CLAUDE §10.1).
 *
 *   key = `${namespace}:${sha256(canonicalJson({ns, v, input, extra}))}`
 *
 * canonicalJson is independent of object key order and of insignificant whitespace in string values
 * (NFC + trim + collapse for strings up to NORMALISE_MAX_LEN chars; larger opaque payloads such as
 * base64 images are hashed verbatim). Pure + DOM-free; `sha256Hex` needs Web Crypto (browsers on a
 * secure context, Cloudflare Workers, Node >= 19).
 */

/** bump to invalidate every cache entry written by an older key scheme */
export const CACHE_KEY_VERSION = 1
const NORMALISE_MAX_LEN = 4096

export interface CanonicalOptions {
  /** NFC + trim + collapse whitespace in short strings (default true) */
  normalizeStrings?: boolean
}

function canonString(s: string, normalize: boolean): string {
  if (!normalize || s.length > NORMALISE_MAX_LEN) return JSON.stringify(s)
  return JSON.stringify(s.normalize('NFC').replace(/\s+/g, ' ').trim())
}

function canon(value: unknown, normalize: boolean, depth: number): string {
  if (depth > 64) throw new TypeError('canonicalJson: nesting too deep')
  if (value === null) return 'null'
  switch (typeof value) {
    case 'string':
      return canonString(value, normalize)
    case 'boolean':
      return value ? 'true' : 'false'
    case 'number':
      if (!Number.isFinite(value)) throw new TypeError('canonicalJson: non-finite number')
      return JSON.stringify(value) // -0 -> "0"
    case 'undefined':
    case 'function':
    case 'symbol':
      return 'null' // only reachable inside arrays (JSON.stringify semantics)
    case 'bigint':
      throw new TypeError('canonicalJson: bigint not supported')
    default:
      break
  }
  const obj = value as { toJSON?: () => unknown }
  if (typeof obj.toJSON === 'function') return canon(obj.toJSON(), normalize, depth + 1)
  if (Array.isArray(value)) {
    return `[${value.map((v) => canon(v, normalize, depth + 1)).join(',')}]`
  }
  const rec = value as Record<string, unknown>
  const parts: string[] = []
  for (const k of Object.keys(rec).sort()) {
    const v = rec[k]
    if (v === undefined || typeof v === 'function' || typeof v === 'symbol') continue // omitted, like JSON.stringify
    parts.push(`${JSON.stringify(k)}:${canon(v, normalize, depth + 1)}`)
  }
  return `{${parts.join(',')}}`
}

/** Canonical JSON text: sorted keys, no whitespace, normalised strings. Throws on NaN/Infinity/bigint/cycles-by-depth. */
export function canonicalJson(value: unknown, opts: CanonicalOptions = {}): string {
  return canon(value, opts.normalizeStrings ?? true, 0)
}

/** lowercase hex SHA-256 of the UTF-8 encoding of `text` */
export async function sha256Hex(text: string): Promise<string> {
  const subtle = globalThis.crypto?.subtle
  if (!subtle) throw new Error('sha256Hex: Web Crypto (crypto.subtle) is unavailable in this context')
  const digest = await subtle.digest('SHA-256', new TextEncoder().encode(text))
  const bytes = new Uint8Array(digest)
  let out = ''
  for (let i = 0; i < bytes.length; i++) out += bytes[i]!.toString(16).padStart(2, '0')
  return out
}

/**
 * Cache key for one Spirit task. `input` must contain EVERY value that can change the output
 * (request body incl. personality, language, facts, brand). `extra` carries non-body inputs:
 * prompt version, route/model signature, etc. Keys are opaque hashes, so user text never appears in KV keys.
 */
export async function cacheKey(namespace: string, input: unknown, extra: Record<string, string | number | boolean> = {}): Promise<string> {
  const text = canonicalJson({ ns: namespace, v: CACHE_KEY_VERSION, extra, input })
  return `${namespace}:${await sha256Hex(text)}`
}
