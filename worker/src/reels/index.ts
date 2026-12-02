/**
 * Shareable reels (F31, docs/06 §7.10): public, unlisted reel pages backed by R2. See docs/_handoff/SHARE.md.
 *
 *   POST /reels/upload?meta=<ReelShareInput JSON>   body = the MP4 (Content-Type video/mp4, at most REEL_MAX_BYTES)
 *   GET  /reels/stats                               impressions + plays per format x hook (non-demo reels only)
 *   GET  /reels/:id/meta                            public metadata shown on /r/:id
 *   GET|HEAD /reels/:id/video                       the MP4 (single byte ranges, cache headers)
 *   POST /reels/:id/event   {"type":"view"|"play"}  counted once per address per reel per 30 min
 *   POST /reels/:id/delete  {"deleteToken":"..."}   unshare; the token is stored only as a SHA-256 hash
 *
 * Privacy: nothing is uploaded until the creator presses Share. What becomes public is exactly the video plus the
 * ReelShareInput fields. Ids are 128 random bits, so links cannot be enumerated, but anyone holding one can watch.
 * Counters measure attention (page opened, video started). They are never sales and are never described as such.
 */
import { sha256Hex } from '../../../shared/cacheKey'
import { HOOK_STYLES, REEL_FORMATS, REEL_MAX_BYTES, ReelEventRequest, ReelId, ReelShareInput, ReelShareMeta } from '../../../shared/schemas'
import type { HookStyle, ReelFormat, ReelShareResult, ReelStats, SpiritMeta } from '../../../shared/schemas'
import type { RateSpec } from '../config'
import type { Env, KVNamespace, R2Bucket } from '../env'
import { SpiritError } from '../errors'
import { jsonResponse, readJsonBody, zodDetails } from '../http'
import type { BucketDecision } from '../ratelimit'
import { safeEqual } from '../whispers'

export type CounterKv = Pick<KVNamespace, 'get' | 'put'>

export interface ReelDeps {
  cors: Record<string, string>
  requestId: string
  now: () => number
  /** per-address limiter; undefined when rate limiting is disabled */
  rateLimit?: (klass: string, spec: RateSpec) => Promise<BucketDecision>
  /** counters (SPIRIT_KV when bound, else per-isolate memory) */
  kv: CounterKv
}

export const REEL_RATE = {
  reel_upload: { capacity: 5, refillPerSec: 5 / 3600 },
  reel_delete: { capacity: 10, refillPerSec: 10 / 3600 },
  /** one counted view / play per address per reel per 30 minutes */
  reel_event: { capacity: 1, refillPerSec: 1 / 1800 },
} satisfies Record<string, RateSpec>

/** ponytail: one global KV counter, not atomic (bursts can overshoot slightly); a Durable Object if it ever matters */
export const REELS_DAILY_UPLOADS = 500
const META_PARAM_MAX = 4096
const VIDEO_CACHE = 'public, max-age=3600'
export const STATS_NOTE = 'impressions: the public reel page was opened. plays: its video started. These measure attention, not money.'

const ROUTE = /^\/reels\/([^/]+)\/(meta|video|event|delete)$/

export async function handleReels(req: Request, env: Env, path: string, url: URL, deps: ReelDeps): Promise<Response> {
  const json = (data: unknown, status = 200, extra: Record<string, string> = {}) => {
    const meta: SpiritMeta = { requestId: deps.requestId, mode: 'live', latencyMs: 0, cached: false }
    return jsonResponse({ ok: true, data, meta }, status, { ...deps.cors, 'x-request-id': deps.requestId, ...extra })
  }
  const method = (allowed: string) => {
    if (!allowed.split(', ').includes(req.method)) throw new SpiritError('METHOD_NOT_ALLOWED', `Use ${allowed}`, { headers: { allow: `${allowed}, OPTIONS` } })
  }
  const limit = async (klass: keyof typeof REEL_RATE, message: string) => {
    const d = await deps.rateLimit?.(klass, REEL_RATE[klass])
    if (d && !d.allowed) throw new SpiritError('RATE_LIMITED', message, { headers: { 'retry-after': String(d.retryAfterSec) } })
  }

  if (path === '/reels/stats') {
    method('GET')
    return json(await readStats(deps.kv), 200, { 'cache-control': 'public, max-age=60' })
  }

  const bucket = env.REELS
  const unavailable = () => new SpiritError('PROVIDER_UNAVAILABLE', 'Reel sharing is unavailable on this server right now.')

  if (path === '/reels/upload') {
    method('POST')
    if (!bucket) throw unavailable()
    await limit('reel_upload', 'Too many reels shared from this address. Try again later.')
    const input = parseMetaParam(url.searchParams.get('meta'))
    const ct = (req.headers.get('content-type') ?? '').toLowerCase()
    if (!ct.startsWith('video/mp4')) throw new SpiritError('UNSUPPORTED_MEDIA_TYPE', 'Only MP4 reels can be shared (Content-Type video/mp4)')
    const bytes = await readBytes(req, REEL_MAX_BYTES)
    if (!looksLikeMp4(bytes)) throw new SpiritError('INVALID_INPUT', 'The file is not an MP4 video')
    if (!(await takeDailyUpload(deps.kv, deps.now()))) throw new SpiritError('BUDGET_EXCEEDED', 'Today\'s sharing quota is full. Try again tomorrow.')

    const id = newReelId()
    const deleteToken = randomB64url(24)
    const createdAt = new Date(deps.now()).toISOString()
    await bucket.put(objectKey(id), bytes, {
      httpMetadata: { contentType: 'video/mp4', cacheControl: VIDEO_CACHE },
      customMetadata: storedMetadata({ ...input, createdAt }, await sha256Hex(deleteToken)),
    })
    const reel: ReelShareMeta = { ...input, id, createdAt, bytes: bytes.byteLength }
    const body: ReelShareResult = { reel, path: `/r/${id}`, deleteToken }
    return json(body, 201)
  }

  const m = ROUTE.exec(path)
  // malformed ids never reach R2
  if (!m || !ReelId.safeParse(m[1]).success) throw new SpiritError('NOT_FOUND', 'Unknown route')
  const id = m[1]!
  const action = m[2] as 'meta' | 'video' | 'event' | 'delete'
  if (!bucket) throw unavailable()
  const notFound = () => new SpiritError('NOT_FOUND', 'This reel was not found. It may have been unshared.')

  if (action === 'video') {
    method('GET, HEAD')
    return serveVideo(req, bucket, id, deps)
  }

  if (action === 'meta') {
    method('GET')
    const meta = readMeta(id, await bucket.head(objectKey(id)))
    if (!meta) throw notFound()
    return json(meta, 200, { 'cache-control': 'public, max-age=60' })
  }

  method('POST')
  if (action === 'delete') {
    await limit('reel_delete', 'Too many unshare attempts. Try again later.')
    const body = (await readJsonBody(req, 512)) as { deleteToken?: unknown }
    const token = typeof body?.deleteToken === 'string' ? body.deleteToken : ''
    if (!token || token.length > 64) throw new SpiritError('INVALID_INPUT', 'deleteToken is required')
    const obj = await bucket.head(objectKey(id))
    if (!obj) throw notFound()
    if (!safeEqual(await sha256Hex(token), obj.customMetadata?.del ?? '')) throw new SpiritError('FORBIDDEN', 'This token cannot unshare that reel')
    await bucket.delete(objectKey(id))
    return json({ deleted: true })
  }

  // event
  const p = ReelEventRequest.safeParse(await readJsonBody(req, 256))
  if (!p.success) throw new SpiritError('INVALID_INPUT', 'Request does not match the schema', { details: zodDetails(p.error.issues) })
  const meta = readMeta(id, await bucket.head(objectKey(id)))
  if (!meta) throw notFound()
  if (meta.isDemo) return json({ counted: false, reason: 'demo' })
  const d = await deps.rateLimit?.(`reel_${p.data.type}:${id}`, REEL_RATE.reel_event)
  if (d && !d.allowed) return json({ counted: false, reason: 'repeat' })
  // a counter is best effort: a KV failure (for example the free-tier daily write cap) must not turn a view into a 500
  const counted = await bumpCounter(deps.kv, meta.format, meta.hookStyle, p.data.type === 'view' ? 'impressions' : 'plays').then(() => true, () => false)
  if (!counted) return json({ counted: false, reason: 'store' })
  return json({ counted: true })
}

/* ───────────────────────── video ───────────────────────── */

async function serveVideo(req: Request, bucket: R2Bucket, id: string, deps: ReelDeps): Promise<Response> {
  const key = objectKey(id)
  const base = (etag: string): Record<string, string> => ({
    ...deps.cors,
    'x-request-id': deps.requestId,
    'content-type': 'video/mp4',
    'accept-ranges': 'bytes',
    'cache-control': VIDEO_CACHE,
    'content-disposition': 'inline; filename="possessed-reel.mp4"',
    'x-content-type-options': 'nosniff',
    'cross-origin-resource-policy': 'cross-origin',
    etag,
  })
  const notFound = () => new SpiritError('NOT_FOUND', 'This reel was not found. It may have been unshared.')
  const rangeHeader = req.headers.get('range')

  if (req.method === 'HEAD' || rangeHeader) {
    const head = await bucket.head(key)
    if (!head) throw notFound()
    const range = parseRange(rangeHeader, head.size)
    if (range === 'unsatisfiable') {
      return new Response(null, { status: 416, headers: { ...base(head.httpEtag), 'content-range': `bytes */${head.size}` } })
    }
    const span = range ?? { offset: 0, length: head.size }
    const headers: Record<string, string> = { ...base(head.httpEtag), 'content-length': String(span.length) }
    if (range) headers['content-range'] = `bytes ${span.offset}-${span.offset + span.length - 1}/${head.size}`
    const status = range ? 206 : 200
    if (req.method === 'HEAD') return new Response(null, { status, headers })
    const obj = await bucket.get(key, range ? { range } : undefined)
    if (!obj) throw notFound()
    return new Response(obj.body, { status, headers })
  }

  const obj = await bucket.get(key)
  if (!obj) throw notFound()
  return new Response(obj.body, { status: 200, headers: { ...base(obj.httpEtag), 'content-length': String(obj.size) } })
}

/**
 * One `bytes=` range against an object of `size` bytes (RFC 9110 §14.1.2). null = serve the whole object (no header,
 * a syntax this server ignores, or several ranges); 'unsatisfiable' = answer 416.
 */
export function parseRange(header: string | null, size: number): { offset: number; length: number } | null | 'unsatisfiable' {
  if (!header) return null
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim())
  if (!m || (m[1] === '' && m[2] === '')) return null
  if (m[1] === '') {
    const suffix = Number(m[2])
    if (suffix === 0 || size === 0) return 'unsatisfiable'
    const offset = Math.max(0, size - suffix)
    return { offset, length: size - offset }
  }
  const start = Number(m[1])
  if (start >= size) return 'unsatisfiable'
  const end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1)
  if (end < start) return null
  return { offset: start, length: end - start + 1 }
}

/* ───────────────────────── validation ───────────────────────── */

/** an ISO BMFF file starts with an `ftyp` box: 4-byte size, "ftyp", a printable 4-char major brand, minor version */
export function looksLikeMp4(b: Uint8Array): boolean {
  if (b.byteLength < 16) return false
  const size = ((b[0]! << 24) | (b[1]! << 16) | (b[2]! << 8) | b[3]!) >>> 0
  const isFtyp = b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70
  const brandOk = [b[8], b[9], b[10], b[11]].every((c) => c! >= 0x20 && c! <= 0x7e)
  return isFtyp && brandOk && size >= 16 && size <= b.byteLength
}

/** control and bidi-override characters never reach a public page (they can spoof or hide text) */
const UNSAFE_CHARS = /[\u0000-\u0009\u000b-\u001f\u007f‎‏‪-‮⁦-⁩]/g

export function parseMetaParam(raw: string | null): ReelShareInput {
  if (!raw || raw.length > META_PARAM_MAX) throw new SpiritError('INVALID_INPUT', `The meta query parameter is required (max ${META_PARAM_MAX} chars)`)
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    throw new SpiritError('INVALID_INPUT', 'meta is not valid JSON')
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    value = Object.fromEntries(Object.entries(value).map(([k, v]) => [k, typeof v === 'string' ? v.replace(UNSAFE_CHARS, '') : v]))
  }
  const p = ReelShareInput.safeParse(value)
  if (!p.success) throw new SpiritError('INVALID_INPUT', 'meta does not match the schema', { details: zodDetails(p.error.issues) })
  return p.data
}

/** streams the body with a hard byte cap (never buffers more than max + one chunk) */
async function readBytes(req: Request, max: number): Promise<Uint8Array> {
  const declared = Number(req.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > max) throw new SpiritError('PAYLOAD_TOO_LARGE', `A shared reel can be at most ${max / 1024 / 1024} MB`)
  if (!req.body) throw new SpiritError('INVALID_INPUT', 'The video is required')
  const reader = req.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > max) {
      await reader.cancel().catch(() => undefined)
      throw new SpiritError('PAYLOAD_TOO_LARGE', `A shared reel can be at most ${max / 1024 / 1024} MB`)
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

/* ───────────────────────── storage ───────────────────────── */

export const objectKey = (id: string) => `v1/${id}.mp4`

/** R2 custom metadata (R2 caps it at 2048 bytes; the schema limits keep the worst case well under) */
export function storedMetadata(meta: ReelShareInput & { createdAt: string }, deleteHash: string): Record<string, string> {
  return { meta: JSON.stringify(meta), del: deleteHash }
}

function readMeta(id: string, obj: { size: number; customMetadata?: Record<string, string> } | null): ReelShareMeta | null {
  if (!obj?.customMetadata?.meta) return null
  try {
    const p = ReelShareMeta.safeParse({ ...JSON.parse(obj.customMetadata.meta), id, bytes: obj.size })
    return p.success ? p.data : null
  } catch {
    return null
  }
}

function randomB64url(n: number): string {
  const bytes = crypto.getRandomValues(new Uint8Array(n))
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** new unguessable reel id (22 chars, 128 bits) */
export const newReelId = () => randomB64url(16)

/* ───────────────────────── counters (KV, best effort, not atomic) ───────────────────────── */

type Counts = { impressions: number; plays: number }
const statKey = (format: ReelFormat, hook: HookStyle) => `reelstat:v1:${format}:${hook}`

async function readCounts(kv: CounterKv, key: string): Promise<Counts> {
  try {
    const v = JSON.parse((await kv.get(key)) ?? '{}') as Partial<Counts>
    const n = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? Math.trunc(x) : 0)
    return { impressions: n(v.impressions), plays: n(v.plays) }
  } catch {
    return { impressions: 0, plays: 0 }
  }
}

async function bumpCounter(kv: CounterKv, format: ReelFormat, hook: HookStyle, field: keyof Counts): Promise<void> {
  const key = statKey(format, hook)
  const c = await readCounts(kv, key)
  c[field] += 1
  await kv.put(key, JSON.stringify(c))
}

export async function readStats(kv: CounterKv): Promise<ReelStats> {
  const combos = await Promise.all(
    REEL_FORMATS.flatMap((format) => HOOK_STYLES.map(async (hookStyle) => ({ format, hookStyle, ...(await readCounts(kv, statKey(format, hookStyle))) }))),
  )
  return { combos, note: STATS_NOTE }
}

/** global uploads per UTC day; fails closed when the store breaks */
async function takeDailyUpload(kv: CounterKv, nowMs: number): Promise<boolean> {
  const key = `reelday:${new Date(nowMs).toISOString().slice(0, 10)}`
  try {
    const used = Number((await kv.get(key)) ?? 0) || 0
    if (used >= REELS_DAILY_UPLOADS) return false
    await kv.put(key, String(used + 1), { expirationTtl: 2 * 86_400 })
    return true
  } catch {
    return false
  }
}

/** per-isolate counter store for when SPIRIT_KV is not bound (dev / demo) */
export function memoryKv(): CounterKv {
  const map = new Map<string, string>()
  return {
    get: async (k) => map.get(k) ?? null,
    put: async (k, v) => {
      map.set(k, v)
    },
  }
}
