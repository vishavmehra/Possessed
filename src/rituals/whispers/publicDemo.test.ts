/**
 * The public Demo Crypt wall: which products are public, which wall a scope belongs to, that no key is sent for a
 * public product, and that the public list keeps what was already shared.
 */
import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import type { Whisper } from '@shared/schemas'
import type { LiveArrival } from '@shared/whispers/live'
import { demoCreatureIdFor, isPublicDemoProductId, PUBLIC_DEMO_PRODUCT_IDS } from '@shared/whispers/publicDemo'
import { DEMO_CREATURES, DEMO_PRODUCTS } from '@/data/demoCrypt'
import { C } from './copy'
import { keyFor, mergePublicRows, wallScope } from './view'

describe('the public product list', () => {
  it('is exactly the Demo Crypt products: a new demo product must be added to shared/whispers/publicDemo.ts', () => {
    expect([...PUBLIC_DEMO_PRODUCT_IDS].sort()).toEqual(DEMO_PRODUCTS.map((p) => p.id).sort())
  })
  it('maps every demo product to its Haunt creature, and nothing else', () => {
    for (const c of DEMO_CREATURES) expect(demoCreatureIdFor(c.productId)).toBe(c.id)
    expect(demoCreatureIdFor('product_a1b2c3d4e5f6')).toBeNull()
    expect(demoCreatureIdFor('demo_anything')).toBeNull()
  })
  it('does not treat look-alikes as public (a prefix would let any invented id through)', () => {
    for (const id of ['', 'demo_', 'demo_anything', 'demo_creature_sauce-boss', 'DEMO_SAUCE-BOSS', 'demo_sauce-boss ', 'product_a1b2c3d4e5f6', '__proto__', 'constructor']) {
      expect(isPublicDemoProductId(id), id).toBe(false)
    }
    fc.assert(
      fc.property(fc.oneof(fc.string(), fc.constantFrom(...PUBLIC_DEMO_PRODUCT_IDS)), (s) => {
        expect(isPublicDemoProductId(s)).toBe(PUBLIC_DEMO_PRODUCT_IDS.includes(s))
      }),
    )
  })
})

describe('wallScope: which wall a scope belongs to', () => {
  const own = ['product_aaaaaaaaaaaa', 'product_bbbbbbbbbbbb']
  const all = [...PUBLIC_DEMO_PRODUCT_IDS, ...own]

  it('the demo source is always the public wall, over every Demo Crypt product, never over a private one', () => {
    const s = wallScope('demo', undefined, all)
    expect(s.publicScope).toBe(true)
    expect(s.publicIds).toEqual([...PUBLIC_DEMO_PRODUCT_IDS])
    expect(s.privateIds).toEqual(own)
  })
  it('a demo product picked in the demo source narrows the public wall to it', () => {
    expect(wallScope('demo', 'demo_zap-can', all)).toMatchObject({ publicScope: true, publicIds: ['demo_zap-can'], privateIds: [] })
  })
  it('the live source with products of your own is the private wall, and never lists a demo product', () => {
    const s = wallScope('live', undefined, all)
    expect(s.publicScope).toBe(false)
    expect(s.privateIds).toEqual(own)
    expect(wallScope('live', own[0], all)).toMatchObject({ publicScope: false, privateIds: [own[0]] })
  })
  it('the live source with nothing of your own (or a demo product picked) falls to the public wall instead of a key prompt', () => {
    expect(wallScope('live', undefined, [...PUBLIC_DEMO_PRODUCT_IDS]).publicScope).toBe(true)
    expect(wallScope('live', 'demo_sauce-boss', all)).toMatchObject({ publicScope: true, publicIds: ['demo_sauce-boss'], privateIds: [] })
  })
  it('never lets a public id into the private list or a private id into the public list', () => {
    fc.assert(
      fc.property(fc.constantFrom('live' as const, 'demo' as const), fc.option(fc.constantFrom(...all), { nil: undefined }), fc.subarray(all), (dataset, pid, ids) => {
        const s = wallScope(dataset, pid, ids)
        expect(s.privateIds.every((id) => !isPublicDemoProductId(id))).toBe(true)
        expect(s.publicIds.every(isPublicDemoProductId)).toBe(true)
        expect(s.publicIds.length).toBeGreaterThan(0)
      }),
    )
  })
})

describe('keyFor: the router key goes only where it is needed', () => {
  it('no key for the public wall or for any Demo Crypt product, whatever was typed', () => {
    expect(keyFor('public', 'demo_sauce-boss', 'sekret')).toBeUndefined()
    expect(keyFor('public', 'product_a1b2c3d4e5f6', 'sekret')).toBeUndefined()
    expect(keyFor('private', 'demo_sauce-boss', 'sekret')).toBeUndefined()
  })
  it('the private wall sends what was typed for a product of your own', () => {
    expect(keyFor('private', 'product_a1b2c3d4e5f6', 'sekret')).toBe('sekret')
    expect(keyFor('private', 'product_a1b2c3d4e5f6', undefined)).toBeUndefined()
  })
})

describe('mergePublicRows: the public wall keeps what was already shared', () => {
  const w = (id: string, createdAt: string): Whisper => ({ id, productId: 'demo_sauce-boss', question: `q ${id}`, language: 'en', isDemo: false, createdAt })
  const arrival = (id: string, arrivedAtMs: number): LiveArrival => ({ id, productId: 'demo_sauce-boss', question: `q ${id}`, language: 'en', createdAt: '2026-12-01T10:00:00.000Z', arrivedAtMs, poll: 2 })

  it('lists backlog rows (not only arrivals) newest-asked first', () => {
    const out = mergePublicRows([], [w('a', '2026-12-01T09:00:00.000Z'), w('b', '2026-12-01T11:00:00.000Z')], [], 5_000, 40)
    expect(out.map((r) => r.id)).toEqual(['b', 'a'])
    expect(out[0]!.poll).toBe(0)
  })
  it('a new arrival keeps its arrival time and sorts above older rows', () => {
    const now = Date.parse('2026-12-02T00:00:00.000Z')
    const out = mergePublicRows([], [w('old', '2026-12-01T09:00:00.000Z'), w('new', '2026-12-01T10:00:00.000Z')], [arrival('new', now)], now, 40)
    expect(out.map((r) => r.id)).toEqual(['new', 'old'])
    expect(out[0]!.arrivedAtMs).toBe(now)
  })
  it('is idempotent, never duplicates an id and never exceeds the cap', () => {
    fc.assert(
      fc.property(fc.array(fc.nat(30), { maxLength: 40 }), fc.integer({ min: 1, max: 12 }), (ns, keep) => {
        const rows = ns.map((n) => w(`w${n}`, new Date(Date.UTC(2026, 11, 1, 0, 0, n)).toISOString()))
        const once = mergePublicRows([], rows, [], 0, keep)
        const twice = mergePublicRows(once, rows, [], 0, keep)
        expect(new Set(once.map((r) => r.id)).size).toBe(once.length)
        expect(once.length).toBeLessThanOrEqual(keep)
        expect(twice.map((r) => r.id)).toEqual(once.map((r) => r.id))
      }),
    )
  })
})

describe('public wall copy is honest', () => {
  it('says the demo products are public and that your own need the key', () => {
    expect(C.live.subPublic).toContain('Demo products are public so anyone can watch questions arrive; your own products need the router key.')
    expect(C.live.keyScope).toMatch(/never need a key/)
    expect(C.live.askHintPublic).toMatch(/Ask and share anonymously/)
  })
  it('the public copy has no em dash', () => {
    for (const s of [C.live.subPublic, C.live.publicTag, C.live.waitingPublic, C.live.publicBlocked, C.live.keyScope, C.live.askPublic, C.live.askHintPublic, C.live.countsPublic(2, 1), C.live.sampleApart(3), C.router.disabledPublic]) {
      expect(s).not.toContain('—')
    }
  })
})
