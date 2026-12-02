import { describe, expect, it } from 'vitest'
import { REEL_MAX_BYTES, ReelId, ReelShareMeta, ReelShareResult, ReelStats } from '../../../shared/schemas'
import type { ReelShareInput } from '../../../shared/schemas'
import type { Env, R2Bucket, R2Object, R2ObjectBody } from '../env'
import { SpiritError } from '../errors'
import { createSpiritHandler } from '../index'
import { handleReels, looksLikeMp4, memoryKv, newReelId, parseRange, REELS_DAILY_UPLOADS, storedMetadata } from './index'

/* ───────────── fakes ───────────── */

function fakeR2(): R2Bucket & { store: Map<string, { bytes: Uint8Array; meta: R2Object }>; ops: string[] } {
  const store = new Map<string, { bytes: Uint8Array; meta: R2Object }>()
  const ops: string[] = []
  const stream = (b: Uint8Array) => new Response(b).body!
  return {
    store,
    ops,
    async put(key, value, options) {
      ops.push(`put ${key}`)
      const bytes = value instanceof Uint8Array ? value : new Uint8Array(value)
      const meta: R2Object = { key, size: bytes.byteLength, httpEtag: `"e-${key}"`, uploaded: new Date(0), customMetadata: options?.customMetadata, httpMetadata: options?.httpMetadata }
      store.set(key, { bytes, meta })
      return meta
    },
    async get(key, options) {
      ops.push(`get ${key}`)
      const o = store.get(key)
      if (!o) return null
      const r = options?.range
      const bytes = r ? o.bytes.slice(r.offset, r.offset + r.length) : o.bytes
      return { ...o.meta, body: stream(bytes) } satisfies R2ObjectBody
    },
    async head(key) {
      ops.push(`head ${key}`)
      return store.get(key)?.meta ?? null
    },
    async delete(key) {
      ops.push(`delete ${key}`)
      store.delete(key)
    },
  }
}

const MP4 = (() => {
  const head = [0, 0, 0, 0x18, ...'ftypisom'.split('').map((c) => c.charCodeAt(0)), 0, 0, 2, 0, ...'isomiso2'.split('').map((c) => c.charCodeAt(0))]
  const out = new Uint8Array(200)
  out.set(head)
  for (let i = head.length; i < out.length; i++) out[i] = i % 251
  return out
})()

const INPUT: ReelShareInput = {
  creatureName: 'Rouge',
  personality: 'dramatic-diva',
  caption: 'I am NOT just a condiment.',
  format: 'roast_battle',
  hookStyle: 'joke',
  language: 'en',
  isDemo: false,
}

function setup(env: Env = {}) {
  const bucket = fakeR2()
  const handle = createSpiritHandler({ now: () => 1_700_000_000_000, log: () => undefined })
  const fullEnv: Env = { REELS: bucket, ...env }
  const req = (method: string, path: string, init: { body?: BodyInit; headers?: Record<string, string>; ip?: string } = {}) =>
    handle(new Request(`http://localhost:8787${path}`, { method, body: init.body, headers: { 'cf-connecting-ip': init.ip ?? '203.0.113.7', ...init.headers } }), fullEnv)
  const upload = (input: unknown = INPUT, body: BodyInit = MP4, headers: Record<string, string> = { 'content-type': 'video/mp4' }, ip?: string) =>
    req('POST', `/reels/upload?meta=${encodeURIComponent(typeof input === 'string' ? input : JSON.stringify(input))}`, { body, headers, ip })
  const event = (id: string, type: string, ip?: string) =>
    req('POST', `/reels/${id}/event`, { body: JSON.stringify({ type }), headers: { 'content-type': 'application/json' }, ip })
  return { bucket, req, upload, event }
}

async function shared(s: ReturnType<typeof setup>, input: unknown = INPUT) {
  const res = await s.upload(input)
  expect(res.status).toBe(201)
  return ReelShareResult.parse(((await res.json()) as { data: unknown }).data)
}

const code = async (res: Response) => ((await res.json()) as { error: { code: string } }).error.code

/* ───────────── upload ───────────── */

describe('POST /reels/upload', () => {
  it('stores the MP4 under an unguessable id and returns the public path and a delete token', async () => {
    const s = setup()
    const r = await shared(s)
    expect(ReelId.safeParse(r.reel.id).success).toBe(true)
    expect(r.path).toBe(`/r/${r.reel.id}`)
    expect(r.reel).toMatchObject({ ...INPUT, bytes: MP4.byteLength, createdAt: new Date(1_700_000_000_000).toISOString() })
    const stored = s.bucket.store.get(`v1/${r.reel.id}.mp4`)!
    expect(stored.meta.httpMetadata?.contentType).toBe('video/mp4')
    expect(stored.bytes).toEqual(MP4)
    // the token itself is never stored, only its hash
    expect(JSON.stringify(stored.meta.customMetadata)).not.toContain(r.deleteToken)
  })

  it('rejects the wrong content type, non-MP4 bytes and oversize bodies', async () => {
    const s = setup()
    expect((await s.upload(INPUT, MP4, { 'content-type': 'video/webm' })).status).toBe(415)
    expect((await s.upload(INPUT, new Uint8Array(64).fill(7), { 'content-type': 'video/mp4' }, '198.51.100.1')).status).toBe(400)
    expect((await s.upload(INPUT, MP4, { 'content-type': 'video/mp4', 'content-length': String(REEL_MAX_BYTES + 1) }, '198.51.100.2')).status).toBe(413)
    const big = new Uint8Array(REEL_MAX_BYTES + 1)
    big.set(MP4)
    expect((await s.upload(INPUT, big, { 'content-type': 'video/mp4' }, '198.51.100.3')).status).toBe(413)
    expect(s.bucket.store.size).toBe(0)
  })

  it('validates the metadata and strips control and bidi characters', async () => {
    const s = setup()
    const ips = ['10.0.0.1', '10.0.0.2', '10.0.0.3', '10.0.0.4']
    const bad = async (meta: unknown, ip: string) => {
      const res = await s.upload(meta, MP4, { 'content-type': 'video/mp4' }, ip)
      expect(res.status).toBe(400)
      expect(await code(res)).toBe('INVALID_INPUT')
    }
    await bad('{not json', ips[0]!)
    await bad({ ...INPUT, personality: 'evil-overlord' }, ips[1]!)
    await bad({ ...INPUT, caption: 'x'.repeat(301) }, ips[2]!)
    await bad({ ...INPUT, creatureName: '‮\u0007' }, ips[3]!)
    const r = await shared(s, { ...INPUT, caption: 'hi‮there\u0000!' })
    expect(r.reel.caption).toBe('hithere!')
  })

  it('answers 503 when the R2 binding is missing', async () => {
    const handle = createSpiritHandler({ log: () => undefined })
    const res = await handle(new Request(`http://localhost/reels/upload?meta=${encodeURIComponent(JSON.stringify(INPUT))}`, { method: 'POST', body: MP4, headers: { 'content-type': 'video/mp4' } }), {})
    expect(res.status).toBe(503)
  })

  it('rate-limits uploads per address', async () => {
    const s = setup()
    for (let i = 0; i < 5; i++) expect((await s.upload()).status).toBe(201)
    const res = await s.upload()
    expect(res.status).toBe(429)
    expect(res.headers.get('retry-after')).toBeTruthy()
    expect((await s.upload(INPUT, MP4, { 'content-type': 'video/mp4' }, '192.0.2.99')).status).toBe(201)
  })

  it('refuses once the global daily quota is used', async () => {
    const kv = memoryKv()
    await kv.put(`reelday:${new Date(0).toISOString().slice(0, 10)}`, String(REELS_DAILY_UPLOADS))
    const req = new Request(`http://x/reels/upload?meta=${encodeURIComponent(JSON.stringify(INPUT))}`, { method: 'POST', body: MP4, headers: { 'content-type': 'video/mp4' } })
    const err = await handleReels(req, { REELS: fakeR2() }, '/reels/upload', new URL(req.url), { cors: {}, requestId: 'r', now: () => 0, kv }).catch((e) => e)
    expect(err).toBeInstanceOf(SpiritError)
    expect((err as SpiritError).code).toBe('BUDGET_EXCEEDED')
  })
})

/* ───────────── read ───────────── */

describe('GET /reels/:id/meta and /video', () => {
  it('serves the public metadata with a short cache', async () => {
    const s = setup()
    const r = await shared(s)
    const res = await s.req('GET', `/reels/${r.reel.id}/meta`)
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('public, max-age=60')
    expect(ReelShareMeta.parse(((await res.json()) as { data: unknown }).data)).toEqual(r.reel)
  })

  it('serves the whole video, byte ranges, suffix ranges, HEAD and 416', async () => {
    const s = setup()
    const { reel } = await shared(s)
    const full = await s.req('GET', `/reels/${reel.id}/video`)
    expect(full.status).toBe(200)
    expect(full.headers.get('content-type')).toBe('video/mp4')
    expect(full.headers.get('accept-ranges')).toBe('bytes')
    expect(full.headers.get('cache-control')).toMatch(/^public, max-age=\d+$/)
    expect(full.headers.get('content-length')).toBe(String(MP4.byteLength))
    expect(new Uint8Array(await full.arrayBuffer())).toEqual(MP4)

    const part = await s.req('GET', `/reels/${reel.id}/video`, { headers: { range: 'bytes=10-19' } })
    expect(part.status).toBe(206)
    expect(part.headers.get('content-range')).toBe(`bytes 10-19/${MP4.byteLength}`)
    expect(part.headers.get('content-length')).toBe('10')
    expect(new Uint8Array(await part.arrayBuffer())).toEqual(MP4.slice(10, 20))

    const tail = await s.req('GET', `/reels/${reel.id}/video`, { headers: { range: 'bytes=-5' } })
    expect(tail.status).toBe(206)
    expect(new Uint8Array(await tail.arrayBuffer())).toEqual(MP4.slice(-5))

    const head = await s.req('HEAD', `/reels/${reel.id}/video`)
    expect(head.status).toBe(200)
    expect(head.headers.get('content-length')).toBe(String(MP4.byteLength))

    const bad = await s.req('GET', `/reels/${reel.id}/video`, { headers: { range: `bytes=${MP4.byteLength}-` } })
    expect(bad.status).toBe(416)
    expect(bad.headers.get('content-range')).toBe(`bytes */${MP4.byteLength}`)
  })

  it('answers 404 for unknown and malformed ids without touching R2 for the malformed ones', async () => {
    const s = setup()
    expect((await s.req('GET', `/reels/${newReelId()}/meta`)).status).toBe(404)
    expect((await s.req('GET', `/reels/${newReelId()}/video`)).status).toBe(404)
    const before = s.bucket.ops.length
    for (const id of ['short', '../../etc/passwd', 'a'.repeat(23), '%2e%2e']) expect((await s.req('GET', `/reels/${id}/meta`)).status).toBe(404)
    expect(s.bucket.ops.length).toBe(before)
  })
})

/* ───────────── counters ───────────── */

describe('events and stats (Reels That Learn)', () => {
  const statsFor = async (s: ReturnType<typeof setup>) => {
    const res = await s.req('GET', '/reels/stats')
    expect(res.status).toBe(200)
    const data = ReelStats.parse(((await res.json()) as { data: unknown }).data)
    return { data, row: data.combos.find((c) => c.format === 'roast_battle' && c.hookStyle === 'joke')! }
  }

  it('counts a view and a play once per address per reel, per format and hook', async () => {
    const s = setup()
    const { reel } = await shared(s)
    const counted = async (res: Response) => ((await res.json()) as { data: { counted: boolean } }).data.counted
    expect(await counted(await s.event(reel.id, 'view'))).toBe(true)
    expect(await counted(await s.event(reel.id, 'view'))).toBe(false)
    expect(await counted(await s.event(reel.id, 'play'))).toBe(true)
    expect(await counted(await s.event(reel.id, 'view', '198.51.100.20'))).toBe(true)
    const { data, row } = await statsFor(s)
    expect(row).toMatchObject({ impressions: 2, plays: 1 })
    expect(data.combos).toHaveLength(15)
    expect(data.combos.filter((c) => c !== row).every((c) => c.impressions === 0 && c.plays === 0)).toBe(true)
    expect(data.note).not.toMatch(/\b(sale|sales|sold|purchase|revenue|order|conversion)s?\b/i)
  })

  it('never counts demo reels and rejects unknown event types', async () => {
    const s = setup()
    const { reel } = await shared(s, { ...INPUT, isDemo: true })
    const res = await s.event(reel.id, 'view')
    expect(((await res.json()) as { data: { counted: boolean; reason: string } }).data).toEqual({ counted: false, reason: 'demo' })
    expect((await s.event(reel.id, 'purchase')).status).toBe(400)
    expect((await statsFor(s)).row).toMatchObject({ impressions: 0, plays: 0 })
  })
})

/* ───────────── unshare ───────────── */

describe('POST /reels/:id/delete', () => {
  it('needs the matching token, then the reel is gone', async () => {
    const s = setup()
    const r = await shared(s)
    const del = (token: string) => s.req('POST', `/reels/${r.reel.id}/delete`, { body: JSON.stringify({ deleteToken: token }), headers: { 'content-type': 'application/json' } })
    expect((await del('x'.repeat(32))).status).toBe(403)
    expect((await del(r.deleteToken)).status).toBe(200)
    expect((await s.req('GET', `/reels/${r.reel.id}/meta`)).status).toBe(404)
    expect((await s.req('GET', `/reels/${r.reel.id}/video`)).status).toBe(404)
  })
})

/* ───────────── pure helpers ───────────── */

describe('reel helpers', () => {
  it('parseRange follows RFC 9110 for one range', () => {
    expect(parseRange(null, 100)).toBeNull()
    expect(parseRange('bytes=0-0', 100)).toEqual({ offset: 0, length: 1 })
    expect(parseRange('bytes=90-', 100)).toEqual({ offset: 90, length: 10 })
    expect(parseRange('bytes=90-500', 100)).toEqual({ offset: 90, length: 10 })
    expect(parseRange('bytes=-10', 100)).toEqual({ offset: 90, length: 10 })
    expect(parseRange('bytes=-500', 100)).toEqual({ offset: 0, length: 100 })
    expect(parseRange('bytes=100-', 100)).toBe('unsatisfiable')
    expect(parseRange('bytes=-0', 100)).toBe('unsatisfiable')
    expect(parseRange('bytes=5-1', 100)).toBeNull()
    expect(parseRange('bytes=0-1,5-6', 100)).toBeNull()
    expect(parseRange('items=0-1', 100)).toBeNull()
  })

  it('looksLikeMp4 needs an ftyp box with a printable brand', () => {
    expect(looksLikeMp4(MP4)).toBe(true)
    expect(looksLikeMp4(MP4.slice(0, 15))).toBe(false)
    const webm = new Uint8Array(32)
    webm.set([0x1a, 0x45, 0xdf, 0xa3])
    expect(looksLikeMp4(webm)).toBe(false)
    const badBrand = MP4.slice()
    badBrand[8] = 0
    expect(looksLikeMp4(badBrand)).toBe(false)
    const lyingSize = MP4.slice(0, 20)
    lyingSize[3] = 0xff
    expect(looksLikeMp4(lyingSize)).toBe(false)
  })

  it('reel ids are 22-char base64url and do not repeat', () => {
    const ids = new Set(Array.from({ length: 2000 }, newReelId))
    expect(ids.size).toBe(2000)
    for (const id of ids) expect(ReelId.safeParse(id).success).toBe(true)
  })

  it('worst-case custom metadata fits R2\'s 2048-byte limit', () => {
    const wide = (n: number) => 'ई'.repeat(n) // 3 UTF-8 bytes per UTF-16 unit, the worst case JSON.stringify keeps
    const meta = { ...INPUT, creatureName: wide(60), caption: wide(300), brandName: wide(60), personality: 'conspiracy-uncle' as const, format: 'product_confession' as const, language: 'hinglish' as const, createdAt: new Date().toISOString() }
    const md = storedMetadata(meta, 'f'.repeat(64))
    const bytes = Object.entries(md).reduce((n, [k, v]) => n + new TextEncoder().encode(k + v).byteLength, 0)
    expect(bytes).toBeLessThanOrEqual(2048)
  })
})
