/**
 * GET /whispers: the Demo Crypt products are public to read, every other product keeps the bearer token.
 * Shopper questions are anonymous, but a real brand's whispers must stay private (docs/16).
 */
import { describe, expect, it } from 'vitest'
import { spiritEnvelope, SpiritErrorBody, WhisperListResponse } from '../../shared/schemas'
import type { Whisper } from '../../shared/schemas'
import { PUBLIC_DEMO_PRODUCT_IDS } from '../../shared/whispers/publicDemo'
import type { BucketState } from './ratelimit'
import { harness, READ_TOKEN } from './testkit'
import type { WhisperStore } from './whispers'

const PROD = { ENVIRONMENT: 'production', WHISPERS_READ_TOKEN: READ_TOKEN } as const
const DEMO = 'demo_sauce-boss'
const OWN = 'product_a1b2c3d4e5f6'
const T0 = 1_700_000_000_000

const ask = (productId: string, question: string, extra: Record<string, unknown> = {}) => ({ productId, question, language: 'en', ...extra })
const list = async (res: Response) => spiritEnvelope(WhisperListResponse).parse(await res.json()).data

describe('GET /whispers: public Demo Crypt reads', () => {
  it('a Demo Crypt product is readable with no token, in production, and shows what shoppers asked', async () => {
    const h = harness({ env: PROD })
    expect((await h.post('/whispers', ask(DEMO, 'Is this ketchup vegan?'))).status).toBe(200)
    const res = await h.send('GET', `/whispers?productId=${DEMO}`)
    expect(res.status).toBe(200)
    const out = await list(res)
    expect(out.count).toBe(1)
    expect(out.whispers[0]!.question).toBe('Is this ketchup vegan?')
    expect(out.whispers[0]!.isDemo).toBe(false)
  })

  it('every id on the shared list is readable without a token', async () => {
    const h = harness({ env: PROD })
    for (const id of PUBLIC_DEMO_PRODUCT_IDS) expect((await h.send('GET', `/whispers?productId=${id}`)).status).toBe(200)
  })

  it('any other product still needs the token: 401 without it, 401 with a wrong one, 200 with the right one', async () => {
    const h = harness({ env: PROD })
    await h.post('/whispers', ask(OWN, 'Private brand question'))
    const none = await h.send('GET', `/whispers?productId=${OWN}`)
    expect(none.status).toBe(401)
    expect(none.headers.get('www-authenticate')).toBe('Bearer')
    expect(SpiritErrorBody.parse(await none.json()).error.code).toBe('UNAUTHENTICATED')
    expect((await h.send('GET', `/whispers?productId=${OWN}`, undefined, { authorization: 'Bearer wrong-token-value-1234' })).status).toBe(401)
    const ok = await h.send('GET', `/whispers?productId=${OWN}`, undefined, { authorization: `Bearer ${READ_TOKEN}` })
    expect((await list(ok)).count).toBe(1)
  })

  it('look-alike ids are not public: a demo_ prefix, a creature id, a different case or a padded id', async () => {
    const h = harness({ env: PROD })
    for (const id of ['demo_', 'demo_anything', 'demo_creature_sauce-boss', 'DEMO_SAUCE-BOSS', `${DEMO} `, `${DEMO}x`, 'demo_sauce-boss/../x', 'product_demo_sauce-boss']) {
      const res = await h.send('GET', `/whispers?productId=${encodeURIComponent(id)}`)
      expect(res.status, id).toBe(401)
    }
  })

  it('production without a configured token: demo products still readable, everything else closed (403)', async () => {
    const h = harness({ env: { ENVIRONMENT: 'production' } })
    await h.post('/whispers', ask(DEMO, 'Does it stain?'))
    expect((await list(await h.send('GET', `/whispers?productId=${DEMO}`))).count).toBe(1)
    expect((await h.send('GET', `/whispers?productId=${OWN}`)).status).toBe(403)
  })

  it('a missing productId is still 400 when open, 401 when a token is configured (the answer does not depend on public ids)', async () => {
    expect((await harness({ env: {} }).send('GET', '/whispers')).status).toBe(400)
    expect((await harness({ env: PROD }).send('GET', '/whispers')).status).toBe(401)
  })

  it('honours ?limit and says when more exist', async () => {
    const h = harness({ env: PROD })
    for (const q of ['one?', 'two?', 'three?']) await h.post('/whispers', ask(DEMO, q), { 'cf-connecting-ip': '198.51.100.1' })
    const two = await list(await h.send('GET', `/whispers?productId=${DEMO}&limit=2`))
    expect(two.count).toBe(2)
    expect(two.truncated).toBe(true)
    expect((await list(await h.send('GET', `/whispers?productId=${DEMO}`))).count).toBe(3)
  })
})

describe('GET /whispers: a public read carries no personal data', () => {
  const dirty = {
    id: 'w_dirty0000000001',
    productId: DEMO,
    question: 'Is it vegan? Call me on +91 98765 43210 or mail jane.doe@example.com',
    answer: 'ANSWER-SHOULD-NOT-LEAK',
    language: 'en',
    topicId: 'ingredients.vegan',
    isDemo: false,
    createdAt: '2026-12-01T10:00:00.000Z',
    // things a row must never hold, planted to prove the public read drops them anyway
    ip: '203.0.113.5',
    ipHash: 'abcd1234',
    userAgent: 'UA-SECRET',
    cookie: 'sid=COOKIE-SECRET',
    authorization: 'Bearer TOKEN-SECRET',
  }
  const store = (rows: unknown[]): WhisperStore => ({ kind: 'memory', add: async () => undefined, list: async () => ({ whispers: rows as Whisper[], truncated: false }) })

  it('returns only the contract fields: no answer, ip, user agent, cookie or token, and the question is scrubbed again', async () => {
    const h = harness({ env: PROD, deps: { whispers: store([dirty, { question: 'row with no id' }]) } })
    const res = await h.send('GET', `/whispers?productId=${DEMO}`, undefined, { cookie: 'sid=REQUEST-COOKIE', 'user-agent': 'UA-REQUEST', 'cf-connecting-ip': '203.0.113.9' })
    const text = await res.text()
    expect(res.status).toBe(200)
    const out = spiritEnvelope(WhisperListResponse).parse(JSON.parse(text)).data
    expect(out.count).toBe(1) // the malformed row is dropped, not passed through
    expect(Object.keys(out.whispers[0]!).sort()).toEqual(['createdAt', 'id', 'isDemo', 'language', 'productId', 'question', 'topicId'])
    for (const s of ['ANSWER-SHOULD-NOT-LEAK', '203.0.113', 'abcd1234', 'UA-SECRET', 'UA-REQUEST', 'COOKIE-SECRET', 'REQUEST-COOKIE', 'TOKEN-SECRET', 'jane.doe@example.com', '98765']) {
      expect(text, s).not.toContain(s)
    }
    expect(JSON.stringify(h.logs)).not.toContain('203.0.113')
  })

  it('what a shopper posts is stored without network identifiers, so the public list has none', async () => {
    const h = harness({ env: PROD })
    await h.post('/whispers', ask(DEMO, 'My email is a.b@example.org, is it safe?', { answer: 'caller-written answer' }), { 'cf-connecting-ip': '198.51.100.77', 'user-agent': 'UA-POST', cookie: 'sid=POST-COOKIE' })
    const text = await (await h.send('GET', `/whispers?productId=${DEMO}`)).text()
    for (const s of ['198.51.100.77', 'UA-POST', 'POST-COOKIE', 'a.b@example.org', 'caller-written answer']) expect(text, s).not.toContain(s)
    expect(JSON.parse(text).data.whispers).toHaveLength(1)
  })
})

describe('GET /whispers: public reads and the rate limit', () => {
  /** a bucket store that can be switched to "exhausted" (no tokens left for any address) */
  function switchable(now: () => number = () => T0) {
    const state = { exhausted: false }
    const buckets = {
      kind: 'memory' as const,
      get: async (): Promise<BucketState | null> => (state.exhausted ? { tokens: 0, ts: now() } : null),
      put: async () => undefined,
    }
    return { state, buckets }
  }

  it('the whisper_get limit still applies to a public read that reaches the store (429 with Retry-After)', async () => {
    const { state, buckets } = switchable()
    state.exhausted = true
    const h = harness({ env: PROD, deps: { buckets } })
    const res = await h.send('GET', `/whispers?productId=${DEMO}`)
    expect(res.status).toBe(429)
    expect(Number(res.headers.get('retry-after'))).toBeGreaterThanOrEqual(1)
  })

  it('a read answered from the 15 s memo does no store work and is not limited; after the TTL it is limited again', async () => {
    let t = T0
    const { state, buckets } = switchable(() => t)
    let lists = 0
    const rows: Whisper[] = [{ id: 'w_1', productId: DEMO, question: 'Is it vegan?', language: 'en', isDemo: false, createdAt: '2026-12-01T10:00:00.000Z' }]
    const whispers: WhisperStore = { kind: 'memory', add: async () => undefined, list: async () => (lists++, { whispers: rows, truncated: false }) }
    const h = harness({ env: PROD, deps: { buckets, whispers, now: () => t } })
    expect((await h.send('GET', `/whispers?productId=${DEMO}`)).status).toBe(200)
    state.exhausted = true
    t += 14_000
    expect((await list(await h.send('GET', `/whispers?productId=${DEMO}`))).count).toBe(1)
    expect(lists).toBe(1)
    t += 2_000
    expect((await h.send('GET', `/whispers?productId=${DEMO}`)).status).toBe(429)
    expect(lists).toBe(1)
  })

  it('a new question is on the very next read (the memo is dropped on POST), and the memo is per product', async () => {
    const h = harness({ env: PROD })
    await h.post('/whispers', ask(DEMO, 'first?'))
    expect((await list(await h.send('GET', `/whispers?productId=${DEMO}`))).count).toBe(1)
    await h.post('/whispers', ask(DEMO, 'second?'))
    const again = await list(await h.send('GET', `/whispers?productId=${DEMO}`))
    expect(again.whispers.map((w) => w.question)).toEqual(['second?', 'first?'])
    expect((await list(await h.send('GET', '/whispers?productId=demo_zap-can'))).count).toBe(0)
  })

  it('the memo never serves a private product: the token check runs on every read of one', async () => {
    const h = harness({ env: PROD })
    await h.post('/whispers', ask(OWN, 'private'))
    const withToken = { authorization: `Bearer ${READ_TOKEN}` }
    expect((await h.send('GET', `/whispers?productId=${OWN}`, undefined, withToken)).status).toBe(200)
    expect((await h.send('GET', `/whispers?productId=${OWN}`)).status).toBe(401)
  })
})
