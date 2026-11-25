import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { cacheKey, canonicalJson, sha256Hex } from './cacheKey'

/** deep-clone a JSON value reversing key order and padding strings with whitespace */
function scramble(v: unknown, pad: boolean): unknown {
  if (Array.isArray(v)) return v.map((x) => scramble(x, pad))
  if (v && typeof v === 'object') {
    const entries = Object.entries(v as Record<string, unknown>).reverse()
    return Object.fromEntries(entries.map(([k, x]) => [k, scramble(x, pad)]))
  }
  if (typeof v === 'string' && pad) return `  ${v.replace(/ /g, '   ')}\n\t`
  return v
}

describe('canonicalJson', () => {
  it('sorts keys and drops whitespace', () => {
    expect(canonicalJson({ b: 1, a: [2, { d: 1, c: 2 }] })).toBe('{"a":[2,{"c":2,"d":1}],"b":1}')
  })
  it('omits undefined in objects, nulls it in arrays, normalises -0', () => {
    expect(canonicalJson({ a: undefined, b: -0, c: [undefined] })).toBe('{"b":0,"c":[null]}')
  })
  it('rejects non-finite numbers', () => {
    expect(() => canonicalJson({ a: NaN })).toThrow()
    expect(() => canonicalJson({ a: Infinity })).toThrow()
  })
  it('does not normalise very long opaque strings', () => {
    const big = `a  b${' '.repeat(10)}`.repeat(1000)
    expect(canonicalJson(big)).toBe(JSON.stringify(big))
  })
})

describe('sha256Hex', () => {
  it('matches the known empty-string vector', async () => {
    expect(await sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
  })
})

describe('cacheKey properties', () => {
  it('is independent of key order and string whitespace', async () => {
    await fc.assert(
      fc.asyncProperty(fc.jsonValue(), async (v) => {
        const a = await cacheKey('speak', v, { pv: '1' })
        const b = await cacheKey('speak', scramble(v, true), { pv: '1' })
        expect(b).toBe(a)
      }),
      { numRuns: 150 },
    )
  }, 30_000)

  it('is independent of JSON text formatting when re-parsed', async () => {
    await fc.assert(
      fc.asyncProperty(fc.jsonValue(), async (v) => {
        const compact = JSON.parse(JSON.stringify(v))
        const pretty = JSON.parse(JSON.stringify(v, null, 4))
        expect(await cacheKey('ask', pretty)).toBe(await cacheKey('ask', compact))
      }),
      { numRuns: 100 },
    )
  }, 30_000)

  it('differs when the canonical input differs (no accidental collisions)', async () => {
    await fc.assert(
      fc.asyncProperty(fc.jsonValue(), fc.jsonValue(), async (a, b) => {
        fc.pre(canonicalJson(a) !== canonicalJson(b))
        expect(await cacheKey('fuse', a)).not.toBe(await cacheKey('fuse', b))
      }),
      { numRuns: 150 },
    )
  }, 30_000)

  it('namespace, extra (prompt version / model) and input all change the key', async () => {
    const input = { message: 'hello', language: 'en' }
    const base = await cacheKey('speak', input, { pv: '1.0.0', model: 'm1' })
    expect(await cacheKey('ask', input, { pv: '1.0.0', model: 'm1' })).not.toBe(base)
    expect(await cacheKey('speak', input, { pv: '1.0.1', model: 'm1' })).not.toBe(base)
    expect(await cacheKey('speak', input, { pv: '1.0.0', model: 'm2' })).not.toBe(base)
    expect(await cacheKey('speak', { ...input, language: 'hi' }, { pv: '1.0.0', model: 'm1' })).not.toBe(base)
    expect(await cacheKey('speak', input, { pv: '1.0.0', model: 'm1' })).toBe(base)
  })

  it('keys are opaque: no user text leaks into the key', async () => {
    const k = await cacheKey('ask', { question: 'is this vegan?' })
    expect(k).toMatch(/^ask:[0-9a-f]{64}$/)
  })
})
