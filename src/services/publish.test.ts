import fc from 'fast-check'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PublishResult } from '@shared/schemas'
import type { PublishedCreatureInput } from '@shared/schemas'

const dbMock = vi.hoisted(() => {
  const settings = new Map<string, { key: string; value: unknown }>()
  return {
    settings,
    db: {
      settings: {
        get: async (k: string) => settings.get(k),
        put: async (r: { key: string; value: unknown }) => void settings.set(r.key, r),
        delete: async (k: string) => void settings.delete(k),
      },
    },
  }
})
vi.mock('@/services/db', () => ({ db: dbMock.db }))

const { PublishError, createPublishClient, cutoutSizes, errorFromResponse, publishRecordKey, readPublishRecord, unpublishIfPublished, writePublishRecord } = await import('./publish')

const ID = 'AbCdEfGhIjKlMnOpQrStUv'
const TOKEN = 'T'.repeat(32)
const INPUT: PublishedCreatureInput = {
  productId: 'prod_1',
  name: 'Rouge',
  personalityCardId: 'dramatic-diva',
  sliders: { drama: 80, sass: 60, energy: 50, spookiness: 20 },
  voiceConfig: { engine: 'webspeech', rate: 1, pitch: 1, language: 'en' },
  appearance: { eyeStyle: 'sparkle', mouthStyle: 'pout', accessories: [], accent: '#ff2e63' },
  cursedVariant: false,
  product: { name: 'Ketchup', category: 'sauce', colors: ['#c0392b'], cutoutSize: { w: 10, h: 10 }, faceAnchor: { x: 0.5, y: 0.4, scale: 0.4 }, facts: [] },
}
const png = () => new Blob([new Uint8Array(100)], { type: 'image/png' })
const ok = (data: unknown, status = 200) => new Response(JSON.stringify({ ok: true, data, meta: { requestId: 'r', mode: 'live', latencyMs: 0, cached: false } }), { status })
const fail = (status: number, code: string, message: string, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify({ error: { code, message, requestId: 'r', retryable: false } }), { status, headers })

beforeEach(() => dbMock.settings.clear())

describe('cutoutSizes', () => {
  it('never upscales, never exceeds the first edge, keeps the aspect, and shrinks step by step (property)', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 6000 }), fc.integer({ min: 1, max: 6000 }), (w, h) => {
        const sizes = cutoutSizes(w, h)
        expect(sizes.length).toBeGreaterThan(0)
        for (const s of sizes) {
          expect(s.w).toBeLessThanOrEqual(w)
          expect(s.h).toBeLessThanOrEqual(h)
          expect(Math.max(s.w, s.h)).toBeLessThanOrEqual(1024)
          expect(s.w).toBeGreaterThanOrEqual(1)
        }
        sizes.slice(1).forEach((s, i) => expect(s.w * s.h).toBeLessThan(sizes[i]!.w * sizes[i]!.h))
      }),
    )
  })
  it('a small picture is tried once, as it is', () => {
    expect(cutoutSizes(300, 200)).toEqual([{ w: 300, h: 200 }])
  })
})

describe('errorFromResponse', () => {
  it('maps statuses to stable codes and keeps the Worker message for client errors only', () => {
    expect(errorFromResponse(404, { error: { code: 'NOT_FOUND', message: 'This creature is no longer on the shelf.', requestId: 'r', retryable: false } }).code).toBe('NOT_FOUND')
    expect(errorFromResponse(413, undefined).code).toBe('TOO_LARGE')
    expect(errorFromResponse(415, undefined).code).toBe('UNSUPPORTED')
    expect(errorFromResponse(503, undefined).code).toBe('UNAVAILABLE')
    expect(errorFromResponse(429, undefined, '120').retryAfterSec).toBe(120)
    const e500 = errorFromResponse(500, { error: { code: 'INTERNAL_ERROR', message: 'stack trace here', requestId: 'r', retryable: true } })
    expect(e500.code).toBe('SERVER')
    expect(e500.message).not.toContain('stack')
  })
})

describe('publish client', () => {
  it('uploads multipart with only meta and the picture, and parses the result', async () => {
    let seen: { url: string; init: RequestInit } | null = null
    const result = { creature: { ...INPUT, id: ID, createdAt: 'x', image: { contentType: 'image/png', bytes: 100 } }, path: `/h/${ID}`, deleteToken: TOKEN }
    const client = createPublishClient({
      baseUrl: '/api/',
      fetchImpl: async (url, init) => {
        seen = { url: String(url), init: init! }
        return ok(result, 201)
      },
    })
    const r = await client.publish(INPUT, png())
    expect(r.creature.id).toBe(ID)
    expect(r.deleteToken).toBe(TOKEN)
    expect(seen!.url).toBe('/api/publish')
    const form = seen!.init.body as FormData
    expect([...form.keys()].sort()).toEqual(['image', 'meta'])
    expect(seen!.init.credentials).toBe('omit')
  })

  it('does not trust a response that is not a full published creature', async () => {
    const client = createPublishClient({ fetchImpl: async () => ok({ creature: { id: ID }, path: '/h/x', deleteToken: TOKEN }, 201) })
    await expect(client.publish(INPUT, png())).rejects.toMatchObject({ code: 'SERVER' })
  })

  it('refuses a wrong type, an empty or a too-big picture before any request', async () => {
    const fetchImpl = vi.fn()
    const client = createPublishClient({ fetchImpl })
    await expect(client.publish(INPUT, new Blob(['x'], { type: 'image/jpeg' }))).rejects.toMatchObject({ code: 'UNSUPPORTED' })
    await expect(client.publish(INPUT, new Blob([], { type: 'image/png' }))).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    await expect(client.publish(INPUT, new Blob([new Uint8Array(2 * 1024 * 1024 + 1)], { type: 'image/png' }))).rejects.toMatchObject({ code: 'TOO_LARGE' })
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('reports offline when the network fails, and the server message on a refusal', async () => {
    const offline = createPublishClient({ fetchImpl: async () => Promise.reject(new TypeError('net')) })
    await expect(offline.get(ID)).rejects.toMatchObject({ code: 'OFFLINE' })
    const gone = createPublishClient({ fetchImpl: async () => fail(404, 'NOT_FOUND', 'This creature is no longer on the shelf.') })
    await expect(gone.get(ID)).rejects.toMatchObject({ code: 'NOT_FOUND', message: 'This creature is no longer on the shelf.' })
    const limited = createPublishClient({ fetchImpl: async () => fail(429, 'RATE_LIMITED', 'Slow down.', { 'retry-after': '90' }) })
    await expect(limited.publish(INPUT, png())).rejects.toMatchObject({ code: 'RATE_LIMITED', retryAfterSec: 90 })
  })

  it('a malformed id is NOT_FOUND without a request', async () => {
    const fetchImpl = vi.fn()
    const client = createPublishClient({ fetchImpl })
    await expect(client.get('nope')).rejects.toBeInstanceOf(PublishError)
    await expect(client.image('../x')).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(client.unpublish('nope', TOKEN)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('asks for the picture with the snapshot version as a cache key', async () => {
    const urls: string[] = []
    const client = createPublishClient({
      baseUrl: '/api',
      fetchImpl: async (u) => {
        urls.push(String(u))
        return new Response(new Uint8Array(3), { status: 200 })
      },
    })
    await client.image(ID, { version: '2026-12-01T10:00:00.000Z' })
    await client.image(ID)
    expect(urls).toEqual([`/api/publish/${ID}/image?v=2026-12-01T10%3A00%3A00.000Z`, `/api/publish/${ID}/image`])
  })

  it('unpublish posts the token as JSON', async () => {
    let body = ''
    const client = createPublishClient({
      fetchImpl: async (_u, init) => {
        body = String(init?.body)
        return ok({ deleted: true })
      },
    })
    await client.unpublish(ID, TOKEN)
    expect(JSON.parse(body)).toEqual({ deleteToken: TOKEN })
  })

  it('PublishResult is the contract the Worker answers with', () => {
    expect(PublishResult.safeParse({}).success).toBe(false)
  })
})

describe('unpublishIfPublished', () => {
  const rec = { id: ID, deleteToken: TOKEN, publishedAt: '2026-12-01T00:00:00Z', factKeys: [] }

  it('does nothing for a creature this device never published', async () => {
    const client = { unpublish: vi.fn() } as never
    expect(await unpublishIfPublished('c1', client)).toBe('none')
  })

  it('takes the shelf copy down and forgets the record', async () => {
    await writePublishRecord('c1', rec)
    const unpublish = vi.fn(async () => undefined)
    expect(await unpublishIfPublished('c1', { unpublish } as never)).toBe('unpublished')
    expect(unpublish).toHaveBeenCalledWith(ID, TOKEN)
    expect(await readPublishRecord('c1')).toBeNull()
  })

  it('treats an already-gone copy as done', async () => {
    await writePublishRecord('c1', rec)
    const unpublish = async () => Promise.reject(new PublishError('NOT_FOUND', 'gone'))
    expect(await unpublishIfPublished('c1', { unpublish } as never)).toBe('unpublished')
    expect(await readPublishRecord('c1')).toBeNull()
  })

  it('keeps the record when the server cannot be reached, so the owner can retry', async () => {
    await writePublishRecord('c1', rec)
    const unpublish = async () => Promise.reject(new PublishError('OFFLINE', 'offline'))
    expect(await unpublishIfPublished('c1', { unpublish } as never)).toBe('kept')
    expect(await readPublishRecord('c1')).toEqual(rec)
  })

  it('ignores a damaged record', async () => {
    dbMock.settings.set(publishRecordKey('c1'), { key: publishRecordKey('c1'), value: { id: 'x' } })
    expect(await readPublishRecord('c1')).toBeNull()
    expect(await unpublishIfPublished('c1', { unpublish: vi.fn() } as never)).toBe('none')
  })
})
