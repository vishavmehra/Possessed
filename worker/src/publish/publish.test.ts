import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { PUBLISH_IMAGE_MAX_BYTES, PublishResult, PublishedCreature } from '../../../shared/schemas'
import type { PublishedCreatureInput } from '../../../shared/schemas'
import type { Env, KVNamespace, R2Bucket, R2Object, R2ObjectBody } from '../env'
import { createSpiritHandler } from '../index'
import { cleanStrings, imageInfo, imageKey, jsonKey } from './index'

/* ───────────── fakes ───────────── */

function fakeR2(): R2Bucket & { store: Map<string, { bytes: Uint8Array; meta: R2Object }>; ops: string[] } {
  const store = new Map<string, { bytes: Uint8Array; meta: R2Object }>()
  const ops: string[] = []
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
    async get(key) {
      ops.push(`get ${key}`)
      const o = store.get(key)
      return o ? ({ ...o.meta, body: new Response(o.bytes as BodyInit).body! } satisfies R2ObjectBody) : null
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

/** a KV namespace that records every write, to prove publishing writes none */
function spyKv(): KVNamespace & { puts: string[] } {
  const puts: string[] = []
  return {
    puts,
    get: async () => null,
    put: async (k) => void puts.push(k),
    delete: async () => undefined,
    list: async () => ({ keys: [], list_complete: true }),
  }
}

/** a PNG header (signature + IHDR) padded to `size` bytes: enough for the Worker, which never decodes pixels */
function png(w = 640, h = 480, size = 2000): Uint8Array {
  const out = new Uint8Array(size)
  out.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52])
  new DataView(out.buffer).setUint32(16, w)
  new DataView(out.buffer).setUint32(20, h)
  return out
}

/** a lossless WebP header (RIFF, WEBP, VP8L) */
function webpLossless(w: number, h: number, size = 400): Uint8Array {
  const out = new Uint8Array(size)
  out.set([...'RIFF'].map((c) => c.charCodeAt(0)))
  out.set([...'WEBPVP8L'].map((c) => c.charCodeAt(0)), 8)
  out[20] = 0x2f
  new DataView(out.buffer).setUint32(21, ((w - 1) & 0x3fff) | (((h - 1) & 0x3fff) << 14), true)
  return out
}

const INPUT: PublishedCreatureInput = {
  productId: 'prod_abc123',
  name: 'Rouge',
  personalityCardId: 'dramatic-diva',
  catchphrase: 'Ketchup is a lifestyle.',
  sliders: { drama: 80, sass: 60, energy: 50, spookiness: 20 },
  voiceConfig: { engine: 'webspeech', rate: 1, pitch: 1.1, language: 'en' },
  appearance: { eyeStyle: 'sparkle', mouthStyle: 'pout', accessories: ['crown'], accent: '#ff2e63' },
  cursedVariant: false,
  product: {
    name: 'Tomato ketchup 500 g',
    category: 'sauce',
    colors: ['#c0392b'],
    cutoutSize: { w: 10, h: 10 },
    faceAnchor: { x: 0.5, y: 0.4, scale: 0.4 },
    facts: [{ key: 'Net weight', value: '500 g', source: 'visible_text', confidence: 0.9, verified: true }],
  },
}

function setup(env: Env = {}) {
  const bucket = fakeR2()
  const handle = createSpiritHandler({ now: () => 1_700_000_000_000, log: () => undefined })
  const fullEnv: Env = { REELS: bucket, ...env }
  const req = (method: string, path: string, init: { body?: BodyInit; headers?: Record<string, string>; ip?: string } = {}) =>
    handle(new Request(`http://localhost:8787${path}`, { method, body: init.body, headers: { 'cf-connecting-ip': init.ip ?? '203.0.113.7', ...init.headers } }), fullEnv)
  const form = (o: { meta?: unknown; image?: Uint8Array | null; type?: string; updateId?: string; deleteToken?: string } = {}) => {
    const f = new FormData()
    f.set('meta', typeof o.meta === 'string' ? o.meta : JSON.stringify(o.meta ?? INPUT))
    if (o.image !== null) f.set('image', new Blob([(o.image ?? png()) as BlobPart], { type: o.type ?? 'image/png' }), 'cutout.png')
    if (o.updateId) f.set('updateId', o.updateId)
    if (o.deleteToken) f.set('deleteToken', o.deleteToken)
    return f
  }
  const publish = (o: Parameters<typeof form>[0] = {}, ip?: string) => req('POST', '/publish', { body: form(o), ip })
  const unpublish = (id: string, token: string) =>
    req('POST', `/publish/${id}/delete`, { body: JSON.stringify({ deleteToken: token }), headers: { 'content-type': 'application/json' } })
  return { bucket, req, publish, unpublish }
}

async function published(s: ReturnType<typeof setup>, o: Parameters<ReturnType<typeof setup>['publish']>[0] = {}) {
  const res = await s.publish(o)
  expect(res.status).toBe(201)
  return PublishResult.parse(((await res.json()) as { data: unknown }).data)
}
const code = async (res: Response) => ((await res.json()) as { error: { code: string } }).error.code

/* ───────────── publish ───────────── */

describe('POST /publish', () => {
  it('stores the snapshot and picture under c/v1/ behind an unguessable id and returns the link path and a delete token', async () => {
    const s = setup()
    const r = await published(s)
    expect(r.creature.id).toMatch(/^[A-Za-z0-9_-]{22}$/)
    expect(r.path).toBe(`/h/${r.creature.id}`)
    expect(r.deleteToken.length).toBeGreaterThanOrEqual(20)
    expect([...s.bucket.store.keys()].sort()).toEqual([imageKey(r.creature.id), jsonKey(r.creature.id)].sort())
    // reel objects live under v1/, never mixed with the shelf
    expect([...s.bucket.store.keys()].every((k) => k.startsWith('c/v1/'))).toBe(true)
  })

  it('never stores the delete token, only its hash', async () => {
    const s = setup()
    const r = await published(s)
    const stored = s.bucket.store.get(jsonKey(r.creature.id))!
    expect(new TextDecoder().decode(stored.bytes)).not.toContain(r.deleteToken)
    expect(stored.meta.customMetadata?.del).toMatch(/^[0-9a-f]{64}$/)
  })

  it('trusts the size of the picture it received, not the size the browser claimed', async () => {
    const s = setup()
    const r = await published(s, { image: png(321, 123) })
    expect(r.creature.product.cutoutSize).toEqual({ w: 321, h: 123 })
  })

  it('accepts a WebP picture', async () => {
    const s = setup()
    const res = await s.publish({ image: webpLossless(512, 256), type: 'image/webp' })
    expect(res.status).toBe(201)
    const r = PublishResult.parse(((await res.json()) as { data: unknown }).data)
    expect(r.creature.image.contentType).toBe('image/webp')
    expect(r.creature.product.cutoutSize).toEqual({ w: 512, h: 256 })
  })

  it('writes no KV key when the limiter is off (R2 only)', async () => {
    const kv = spyKv()
    const s = setup({ SPIRIT_KV: kv, RATE_LIMIT_ENABLED: 'false' })
    await published(s)
    expect(kv.puts).toEqual([])
  })

  it('writes only limiter keys to KV when the limiter is on', async () => {
    const kv = spyKv()
    const s = setup({ SPIRIT_KV: kv })
    await published(s)
    expect(kv.puts.length).toBeGreaterThan(0)
    expect(kv.puts.every((k) => k.startsWith('rl:'))).toBe(true)
  })

  it('strips control and bidi characters from public text', async () => {
    const s = setup()
    const r = await published(s, { meta: { ...INPUT, name: 'Ro‮uge\u0007' } })
    expect(r.creature.name).toBe('Rouge')
  })

  it('rejects a fact that is not verified', async () => {
    const s = setup()
    const bad = { ...INPUT, product: { ...INPUT.product, facts: [{ ...INPUT.product.facts[0]!, verified: false }] } }
    const res = await s.publish({ meta: bad })
    expect(res.status).toBe(400)
    expect(await code(res)).toBe('INVALID_INPUT')
    expect(s.bucket.store.size).toBe(0)
  })

  it('refuses to publish a Demo Crypt product (its questions are public)', async () => {
    const s = setup()
    const res = await s.publish({ meta: { ...INPUT, productId: 'demo_sauce-boss' } })
    expect(res.status).toBe(400)
    expect(s.bucket.store.size).toBe(0)
  })

  it('rejects a body that does not match the schema, with value-free details', async () => {
    const s = setup()
    const res = await s.publish({ meta: { ...INPUT, personalityCardId: 'not-a-card', name: 'SECRET-NAME', extra: 1 } })
    expect(res.status).toBe(400)
    expect(JSON.stringify(await res.json())).not.toContain('SECRET-NAME')
  })

  it('rejects invalid JSON in meta and a missing picture', async () => {
    const s = setup()
    expect((await s.publish({ meta: '{nope' })).status).toBe(400)
    expect((await s.publish({ image: null })).status).toBe(400)
  })

  it('rejects a picture that is not a PNG or WebP (415), whatever it claims to be', async () => {
    const s = setup()
    const jpeg = new Uint8Array(500)
    jpeg.set([0xff, 0xd8, 0xff, 0xe0])
    const res = await s.publish({ image: jpeg, type: 'image/png' })
    expect(res.status).toBe(415)
    expect(s.bucket.store.size).toBe(0)
  })

  it('rejects a picture over 2 MB (413)', async () => {
    const s = setup()
    const res = await s.publish({ image: png(640, 480, PUBLISH_IMAGE_MAX_BYTES + 1) })
    expect(res.status).toBe(413)
    expect(s.bucket.store.size).toBe(0)
  })

  it('accepts a picture of exactly 2 MB', async () => {
    const s = setup()
    const res = await s.publish({ image: png(640, 480, PUBLISH_IMAGE_MAX_BYTES) })
    expect(res.status).toBe(201)
  })

  it('rejects a picture whose pixel size could exhaust a phone (413)', async () => {
    const s = setup()
    expect((await s.publish({ image: png(30000, 30000) })).status).toBe(413)
  })

  it('rejects a body over the cap from its content-length alone, and a non-multipart body', async () => {
    const s = setup()
    const big = await s.req('POST', '/publish', { body: 'x', headers: { 'content-type': 'multipart/form-data; boundary=x', 'content-length': String(PUBLISH_IMAGE_MAX_BYTES + 200_000) } })
    expect(big.status).toBe(413)
    const json = await s.req('POST', '/publish', { body: '{}', headers: { 'content-type': 'application/json' } })
    expect(json.status).toBe(415)
  })

  it('rate limits per address (5 an hour) without blocking others', async () => {
    const s = setup()
    for (let i = 0; i < 5; i++) expect((await s.publish({}, '198.51.100.1')).status).toBe(201)
    const sixth = await s.publish({}, '198.51.100.1')
    expect(sixth.status).toBe(429)
    expect(Number(sixth.headers.get('retry-after'))).toBeGreaterThan(0)
    expect((await s.publish({}, '198.51.100.2')).status).toBe(201)
  })

  it('answers 503 when the bucket is not bound', async () => {
    const handle = createSpiritHandler({ log: () => undefined })
    const res = await handle(new Request('http://localhost:8787/publish', { method: 'POST', body: new FormData() }), {})
    expect(res.status).toBe(503)
  })

  it('answers 405 to other methods', async () => {
    const s = setup()
    expect((await s.req('GET', '/publish')).status).toBe(405)
  })
})

/* ───────────── read ───────────── */

describe('GET /publish/:id', () => {
  it('serves the public snapshot, which contains exactly the published fields', async () => {
    const s = setup()
    const r = await published(s)
    const res = await s.req('GET', `/publish/${r.creature.id}`)
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('no-store')
    const data = PublishedCreature.parse(((await res.json()) as { data: unknown }).data)
    expect(data.name).toBe('Rouge')
    expect(data.product.facts).toHaveLength(1)
    expect(Object.keys(data).sort()).toEqual(
      ['appearance', 'catchphrase', 'createdAt', 'cursedVariant', 'id', 'image', 'name', 'personalityCardId', 'product', 'productId', 'sliders', 'voiceConfig'].sort(),
    )
  })

  it('serves the picture with a safe content type and no sniffing', async () => {
    const s = setup()
    const r = await published(s, { image: png(100, 100, 777) })
    const res = await s.req('GET', `/publish/${r.creature.id}/image`)
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/png')
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
    expect(res.headers.get('content-security-policy')).toContain("default-src 'none'")
    expect((await res.arrayBuffer()).byteLength).toBe(777)
  })

  it('serves the picture for a versioned url too (the version is only a cache key)', async () => {
    const s = setup()
    const r = await published(s)
    const res = await s.req('GET', `/publish/${r.creature.id}/image?v=${encodeURIComponent(r.creature.createdAt)}`)
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toContain('max-age=300')
  })

  it('malformed or unknown ids are 404 and malformed ones never reach R2', async () => {
    const s = setup()
    expect((await s.req('GET', '/publish/short')).status).toBe(404)
    expect((await s.req('GET', `/publish/${'a'.repeat(22)}`)).status).toBe(404)
    expect((await s.req('GET', `/publish/${'a'.repeat(22)}/image`)).status).toBe(404)
    expect(s.bucket.ops.filter((o) => o.includes('short'))).toEqual([])
  })
})

/* ───────────── unpublish ───────────── */

describe('POST /publish/:id/delete', () => {
  it('removes the snapshot and the picture, after which both answer 404', async () => {
    const s = setup()
    const r = await published(s)
    const res = await s.unpublish(r.creature.id, r.deleteToken)
    expect(res.status).toBe(200)
    expect(s.bucket.store.size).toBe(0)
    expect((await s.req('GET', `/publish/${r.creature.id}`)).status).toBe(404)
    expect((await s.req('GET', `/publish/${r.creature.id}/image`)).status).toBe(404)
  })

  it('refuses a wrong token (403) and keeps the creature published', async () => {
    const s = setup()
    const r = await published(s)
    const res = await s.unpublish(r.creature.id, 'x'.repeat(32))
    expect(res.status).toBe(403)
    expect(s.bucket.store.size).toBe(2)
  })

  it('one creature token cannot unpublish another creature', async () => {
    const s = setup()
    const a = await published(s)
    const b = await published(s)
    expect((await s.unpublish(b.creature.id, a.deleteToken)).status).toBe(403)
    expect(s.bucket.store.has(jsonKey(b.creature.id))).toBe(true)
  })

  it('unknown creature is 404; a missing token is 400', async () => {
    const s = setup()
    expect((await s.unpublish('b'.repeat(22), 'x'.repeat(32))).status).toBe(404)
    const r = await published(s)
    const res = await s.req('POST', `/publish/${r.creature.id}/delete`, { body: '{}', headers: { 'content-type': 'application/json' } })
    expect(res.status).toBe(400)
  })

  it('does not serve the picture once the snapshot is gone, even if the picture delete never ran', async () => {
    const s = setup()
    const r = await published(s)
    s.bucket.store.delete(jsonKey(r.creature.id))
    expect((await s.req('GET', `/publish/${r.creature.id}/image`)).status).toBe(404)
  })
})

/* ───────────── update in place ───────────── */

describe('POST /publish with updateId', () => {
  it('replaces the shelf copy under the same id and the same token', async () => {
    const s = setup()
    const r = await published(s)
    const res = await s.publish({ meta: { ...INPUT, name: 'Rouge II' }, updateId: r.creature.id, deleteToken: r.deleteToken })
    expect(res.status).toBe(200)
    const u = PublishResult.parse(((await res.json()) as { data: unknown }).data)
    expect(u.creature.id).toBe(r.creature.id)
    expect(u.deleteToken).toBe(r.deleteToken)
    const now = PublishedCreature.parse(((await (await s.req('GET', `/publish/${r.creature.id}`)).json()) as { data: unknown }).data)
    expect(now.name).toBe('Rouge II')
    expect((await s.unpublish(r.creature.id, r.deleteToken)).status).toBe(200)
  })

  it('needs the right token (403) and an existing creature (404)', async () => {
    const s = setup()
    const r = await published(s)
    expect((await s.publish({ updateId: r.creature.id, deleteToken: 'x'.repeat(32) })).status).toBe(403)
    expect((await s.publish({ updateId: 'c'.repeat(22), deleteToken: r.deleteToken })).status).toBe(404)
    expect((await s.publish({ updateId: r.creature.id })).status).toBe(400)
  })
})

/* ───────────── helpers ───────────── */

describe('imageInfo', () => {
  it('reads PNG dimensions for any size', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 8000 }), fc.integer({ min: 1, max: 8000 }), (w, h) => {
        expect(imageInfo(png(w, h))).toEqual({ type: 'image/png', w, h })
      }),
    )
  })

  it('reads lossless WebP dimensions for any size', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 16384 }), fc.integer({ min: 1, max: 16384 }), (w, h) => {
        expect(imageInfo(webpLossless(w, h))).toEqual({ type: 'image/webp', w, h })
      }),
    )
  })

  it('reads extended and lossy WebP headers', () => {
    const x = new Uint8Array(40)
    x.set([...'RIFF'].map((c) => c.charCodeAt(0)))
    x.set([...'WEBPVP8X'].map((c) => c.charCodeAt(0)), 8)
    x.set([1199 & 255, 1199 >> 8, 0, 799 & 255, 799 >> 8, 0], 24)
    expect(imageInfo(x)).toEqual({ type: 'image/webp', w: 1200, h: 800 })
    const l = new Uint8Array(40)
    l.set([...'RIFF'].map((c) => c.charCodeAt(0)))
    l.set([...'WEBPVP8 '].map((c) => c.charCodeAt(0)), 8)
    l.set([0x9d, 0x01, 0x2a, 640 & 255, 640 >> 8, 480 & 255, 480 >> 8], 23)
    expect(imageInfo(l)).toEqual({ type: 'image/webp', w: 640, h: 480 })
  })

  it('refuses anything else, including truncated files and zero-sized images', () => {
    expect(imageInfo(new Uint8Array(0))).toBeNull()
    expect(imageInfo(png().slice(0, 20))).toBeNull()
    expect(imageInfo(png(0, 10))).toBeNull()
    expect(imageInfo(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>'.padEnd(64)))).toBeNull()
    fc.assert(fc.property(fc.uint8Array({ maxLength: 64 }), (b) => void imageInfo(b)))
  })
})

describe('cleanStrings', () => {
  it('removes control and bidi characters at any depth and leaves everything else alone', () => {
    expect(cleanStrings({ a: ['x\u0000y', { b: 'ok‮' }], n: 3, t: true, u: null })).toEqual({ a: ['xy', { b: 'ok' }], n: 3, t: true, u: null })
    expect(cleanStrings('line\nbreak and ünïcode ✓')).toBe('line\nbreak and ünïcode ✓')
  })
})
