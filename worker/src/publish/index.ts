/**
 * Published creatures, the Haunt shelf (docs/16 privacy): a creature made on one device opens on another phone only
 * after its owner presses "Publish to the shelf". Stored in the existing R2 bucket (REELS) under `c/v1/`; no KV is
 * written except the shared rate limiter.
 *
 *   POST /publish               multipart: meta = PublishedCreatureInput JSON, image = PNG|WebP (at most 2 MB).
 *                               Optional fields updateId + deleteToken replace the shelf copy in place (same link).
 *   GET  /publish/:id           the public snapshot (PublishedCreature)
 *   GET  /publish/:id/image     the cut-out picture
 *   POST /publish/:id/delete    {"deleteToken":"..."}  unpublish; the token is stored only as a SHA-256 hash
 *
 * What becomes public is exactly PublishedCreatureInput plus the cut-out picture. Ids are 128 random bits, so links
 * cannot be enumerated, but anyone holding one can read it until it is unpublished.
 */
import { sha256Hex } from '../../../shared/cacheKey'
import { PUBLISH_IMAGE_MAX_BYTES, PublishedCreature, PublishedCreatureInput, PublishedId } from '../../../shared/schemas'
import type { PublishResult, SpiritMeta } from '../../../shared/schemas'
import { isPublicDemoProductId } from '../../../shared/whispers/publicDemo'
import type { RateSpec } from '../config'
import type { Env } from '../env'
import { SpiritError } from '../errors'
import { jsonResponse, readJsonBody, zodDetails } from '../http'
import type { BucketDecision } from '../ratelimit'
import { safeEqual } from '../whispers'

export interface PublishDeps {
  cors: Record<string, string>
  requestId: string
  now: () => number
  /** per-address limiter; undefined when rate limiting is disabled */
  rateLimit?: (klass: string, spec: RateSpec) => Promise<BucketDecision>
}

export const PUBLISH_RATE = {
  publish_create: { capacity: 5, refillPerSec: 5 / 3600 },
  publish_delete: { capacity: 10, refillPerSec: 10 / 3600 },
} satisfies Record<string, RateSpec>

/** the picture plus a few KB of fields (twelve facts of 400 characters stay under 10 KB) and the multipart framing */
const MAX_BODY = PUBLISH_IMAGE_MAX_BYTES + 64 * 1024
const META_MAX = 32 * 1024
/** a decoded image above this edge could exhaust a shopper's phone */
const MAX_EDGE = 4096
/** the snapshot is never cached (an unpublish or an update is visible at once); the picture is cached per version, the browser asks for `?v=<createdAt>` */
const IMAGE_CACHE = 'public, max-age=300'

const ROUTE = /^\/publish\/([^/]+)(?:\/(image|delete))?$/
export const jsonKey = (id: string) => `c/v1/${id}.json`
export const imageKey = (id: string) => `c/v1/${id}.img`

export async function handlePublish(req: Request, env: Env, path: string, deps: PublishDeps): Promise<Response> {
  const json = (data: unknown, status = 200, extra: Record<string, string> = {}) => {
    const meta: SpiritMeta = { requestId: deps.requestId, mode: 'live', latencyMs: 0, cached: false }
    return jsonResponse({ ok: true, data, meta }, status, { ...deps.cors, 'x-request-id': deps.requestId, ...extra })
  }
  const method = (allowed: string) => {
    if (!allowed.split(', ').includes(req.method)) throw new SpiritError('METHOD_NOT_ALLOWED', `Use ${allowed}`, { headers: { allow: `${allowed}, OPTIONS` } })
  }
  const limit = async (klass: keyof typeof PUBLISH_RATE, message: string) => {
    const d = await deps.rateLimit?.(klass, PUBLISH_RATE[klass])
    if (d && !d.allowed) throw new SpiritError('RATE_LIMITED', message, { headers: { 'retry-after': String(d.retryAfterSec) } })
  }
  const bucket = env.REELS
  const unavailable = () => new SpiritError('PROVIDER_UNAVAILABLE', 'Publishing is unavailable on this server right now.')
  const gone = () => new SpiritError('NOT_FOUND', 'This creature is no longer on the shelf.')

  if (path === '/publish') {
    method('POST')
    if (!bucket) throw unavailable()
    await limit('publish_create', 'Too many creatures published from this address. Try again later.')
    const up = await readUpload(req)
    const id = up.updateId ?? newId(16)
    // an update keeps the id (so printed codes keep working) and needs the proof that this caller owns it
    let token = up.deleteToken ?? ''
    let delHash: string
    if (up.updateId) {
      const head = await bucket.head(jsonKey(id))
      if (!head) throw gone()
      if (!safeEqual(await sha256Hex(token), head.customMetadata?.del ?? '')) throw new SpiritError('FORBIDDEN', 'This token cannot change that creature')
      delHash = head.customMetadata?.del ?? ''
    } else {
      token = newId(24)
      delHash = await sha256Hex(token)
    }
    const creature: PublishedCreature = {
      ...up.input,
      // the server trusts the picture it received, not the size the browser claimed
      product: { ...up.input.product, cutoutSize: { w: up.image.w, h: up.image.h } },
      id,
      createdAt: new Date(deps.now()).toISOString(),
      image: { contentType: up.image.type, bytes: up.image.bytes.byteLength },
    }
    await bucket.put(imageKey(id), up.image.bytes, { httpMetadata: { contentType: up.image.type, cacheControl: IMAGE_CACHE } })
    try {
      await bucket.put(jsonKey(id), new TextEncoder().encode(JSON.stringify(creature)), {
        httpMetadata: { contentType: 'application/json' },
        customMetadata: { del: delHash },
      })
    } catch (e) {
      if (!up.updateId) await bucket.delete(imageKey(id)).catch(() => undefined)
      throw e
    }
    const body: PublishResult = { creature, path: `/h/${id}`, deleteToken: token }
    return json(body, up.updateId ? 200 : 201)
  }

  const m = ROUTE.exec(path)
  // malformed ids never reach R2
  if (!m || !PublishedId.safeParse(m[1]).success) throw new SpiritError('NOT_FOUND', 'Unknown route')
  const id = m[1]!
  const action = m[2] as 'image' | 'delete' | undefined
  if (!bucket) throw unavailable()

  if (action === 'delete') {
    method('POST')
    await limit('publish_delete', 'Too many unpublish attempts. Try again later.')
    const body = (await readJsonBody(req, 512)) as { deleteToken?: unknown }
    const token = typeof body?.deleteToken === 'string' ? body.deleteToken : ''
    if (!token || token.length > 64) throw new SpiritError('INVALID_INPUT', 'deleteToken is required')
    const head = await bucket.head(jsonKey(id))
    if (!head) throw gone()
    if (!safeEqual(await sha256Hex(token), head.customMetadata?.del ?? '')) throw new SpiritError('FORBIDDEN', 'This token cannot unpublish that creature')
    // the snapshot goes first: from that moment the creature is unpublished, even if the picture delete fails
    await bucket.delete(jsonKey(id))
    await bucket.delete(imageKey(id))
    return json({ deleted: true })
  }

  method('GET, HEAD')
  if (action === 'image') {
    // the snapshot is the source of truth: no snapshot, no picture
    if (!(await bucket.head(jsonKey(id)))) throw gone()
    const obj = await bucket.get(imageKey(id))
    if (!obj) throw gone()
    const type = obj.httpMetadata?.contentType
    return new Response(req.method === 'HEAD' ? null : obj.body, {
      status: 200,
      headers: {
        ...deps.cors,
        'x-request-id': deps.requestId,
        'content-type': type === 'image/png' || type === 'image/webp' ? type : 'application/octet-stream',
        'content-length': String(obj.size),
        'cache-control': IMAGE_CACHE,
        'x-content-type-options': 'nosniff',
        'content-security-policy': "default-src 'none'; sandbox",
        'cross-origin-resource-policy': 'cross-origin',
        etag: obj.httpEtag,
      },
    })
  }

  const obj = await bucket.get(jsonKey(id))
  if (!obj) throw gone()
  let parsed: ReturnType<typeof PublishedCreature.safeParse>
  try {
    parsed = PublishedCreature.safeParse(JSON.parse(await new Response(obj.body).text()))
  } catch {
    throw gone()
  }
  if (!parsed.success || parsed.data.id !== id) throw gone()
  return json(parsed.data, 200)
}

/* ───────────────────────── upload parsing ───────────────────────── */

interface Upload {
  input: PublishedCreatureInput
  image: { bytes: Uint8Array; type: 'image/png' | 'image/webp'; w: number; h: number }
  updateId?: string
  deleteToken?: string
}

/** control and bidi-override characters never reach a public page (they can spoof or hide text) */
const UNSAFE_CHARS = /[\u0000-\u0009\u000b-\u001f\u007f‎‏‪-‮⁦-⁩]/g

export function cleanStrings(v: unknown): unknown {
  if (typeof v === 'string') return v.replace(UNSAFE_CHARS, '')
  if (Array.isArray(v)) return v.map(cleanStrings)
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, cleanStrings(x)]))
  return v
}

async function readUpload(req: Request): Promise<Upload> {
  const ct = req.headers.get('content-type') ?? ''
  if (!/^multipart\/form-data;\s*boundary=/i.test(ct)) throw new SpiritError('UNSUPPORTED_MEDIA_TYPE', 'Send multipart/form-data with the fields meta and image')
  const bytes = await readBytes(req, MAX_BODY)
  let form: FormData
  try {
    form = await new Response(bytes, { headers: { 'content-type': ct } }).formData()
  } catch {
    throw new SpiritError('INVALID_INPUT', 'The upload is not valid multipart form data')
  }

  const metaRaw = form.get('meta')
  if (typeof metaRaw !== 'string' || metaRaw.length === 0 || metaRaw.length > META_MAX) throw new SpiritError('INVALID_INPUT', `meta is required (JSON, at most ${META_MAX} characters)`)
  let value: unknown
  try {
    value = JSON.parse(metaRaw)
  } catch {
    throw new SpiritError('INVALID_INPUT', 'meta is not valid JSON')
  }
  const p = PublishedCreatureInput.safeParse(cleanStrings(value))
  if (!p.success) throw new SpiritError('INVALID_INPUT', 'meta does not match the schema', { details: zodDetails(p.error.issues) })
  // a shelf copy must not aim shopper questions at the public Demo Crypt wall
  if (isPublicDemoProductId(p.data.productId)) throw new SpiritError('INVALID_INPUT', 'A demo product cannot be published')

  const file = form.get('image')
  if (!file || typeof file === 'string') throw new SpiritError('INVALID_INPUT', 'image is required (a PNG or WebP file)')
  if (file.size > PUBLISH_IMAGE_MAX_BYTES) throw new SpiritError('PAYLOAD_TOO_LARGE', `The picture can be at most ${PUBLISH_IMAGE_MAX_BYTES / 1024 / 1024} MB`)
  const img = new Uint8Array(await file.arrayBuffer())
  const info = imageInfo(img)
  if (!info) throw new SpiritError('UNSUPPORTED_MEDIA_TYPE', 'The picture must be a PNG or WebP image')
  if (info.w > MAX_EDGE || info.h > MAX_EDGE) throw new SpiritError('PAYLOAD_TOO_LARGE', `The picture can be at most ${MAX_EDGE} pixels on its longest side`)

  const updateId = form.get('updateId')
  const deleteToken = form.get('deleteToken')
  if (updateId !== null) {
    if (typeof updateId !== 'string' || !PublishedId.safeParse(updateId).success) throw new SpiritError('INVALID_INPUT', 'updateId is not a valid id')
    if (typeof deleteToken !== 'string' || !deleteToken || deleteToken.length > 64) throw new SpiritError('INVALID_INPUT', 'deleteToken is required to update')
  }
  return {
    input: p.data,
    image: { bytes: img, ...info },
    ...(typeof updateId === 'string' ? { updateId } : {}),
    ...(typeof deleteToken === 'string' ? { deleteToken } : {}),
  }
}

/**
 * Type and pixel size from the file header, or null when it is not a PNG or WebP we understand.
 * PNG: IHDR. WebP: VP8 (lossy), VP8L (lossless) or VP8X (extended) chunk.
 */
export function imageInfo(b: Uint8Array): { type: 'image/png' | 'image/webp'; w: number; h: number } | null {
  const u32be = (i: number) => ((b[i]! << 24) | (b[i + 1]! << 16) | (b[i + 2]! << 8) | b[i + 3]!) >>> 0
  const ascii = (i: number, s: string) => [...s].every((c, k) => b[i + k] === c.charCodeAt(0))
  const done = (type: 'image/png' | 'image/webp', w: number, h: number) => (w >= 1 && h >= 1 ? { type, w, h } : null)
  if (b.byteLength >= 24 && b[0] === 0x89 && ascii(1, 'PNG') && ascii(12, 'IHDR')) return done('image/png', u32be(16), u32be(20))
  if (b.byteLength >= 30 && ascii(0, 'RIFF') && ascii(8, 'WEBP')) {
    if (ascii(12, 'VP8X')) return done('image/webp', (b[24]! | (b[25]! << 8) | (b[26]! << 16)) + 1, (b[27]! | (b[28]! << 8) | (b[29]! << 16)) + 1)
    if (ascii(12, 'VP8L') && b[20] === 0x2f) {
      const bits = (b[21]! | (b[22]! << 8) | (b[23]! << 16) | (b[24]! << 24)) >>> 0
      return done('image/webp', (bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1)
    }
    if (ascii(12, 'VP8 ') && b[23] === 0x9d && b[24] === 0x01 && b[25] === 0x2a) return done('image/webp', (b[26]! | (b[27]! << 8)) & 0x3fff, (b[28]! | (b[29]! << 8)) & 0x3fff)
  }
  return null
}

/** streams the body with a hard byte cap (never buffers more than max + one chunk) */
async function readBytes(req: Request, max: number): Promise<Uint8Array<ArrayBuffer>> {
  const tooLarge = () => new SpiritError('PAYLOAD_TOO_LARGE', `The upload can be at most ${Math.round(max / 1024)} KB`)
  const declared = Number(req.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > max) throw tooLarge()
  if (!req.body) throw new SpiritError('INVALID_INPUT', 'The upload body is required')
  const reader = req.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > max) {
      await reader.cancel().catch(() => undefined)
      throw tooLarge()
    }
    chunks.push(value)
  }
  const out = new Uint8Array(total)
  let off = 0
  for (const c of chunks) {
    out.set(c, off)
    off += c.byteLength
  }
  return out
}

/** `n` random bytes as base64url: 16 bytes = a 22 char public id, 24 bytes = a 32 char delete token */
function newId(n: number): string {
  const bytes = crypto.getRandomValues(new Uint8Array(n))
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
