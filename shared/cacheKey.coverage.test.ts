/**
 * Coverage for the error and edge paths of shared/cacheKey.ts not reached by cacheKey.test.ts.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import fc from 'fast-check'
import { CACHE_KEY_VERSION, cacheKey, canonicalJson, sha256Hex } from './cacheKey'

function nest(depth: number): unknown {
  let v: unknown = 0
  for (let i = 0; i < depth; i++) v = [v]
  return v
}

describe('canonicalJson error paths', () => {
  it('rejects bigint with a TypeError', () => {
    expect(() => canonicalJson({ a: 1n })).toThrow(TypeError)
    expect(() => canonicalJson(1n)).toThrow(/bigint/)
  })

  it('rejects -Infinity inside arrays', () => {
    expect(() => canonicalJson([1, -Infinity])).toThrow(/non-finite/)
  })

  it('accepts 64 levels of nesting and rejects deeper input', () => {
    expect(() => canonicalJson(nest(64))).not.toThrow()
    expect(() => canonicalJson(nest(65))).toThrow(/nesting too deep/)
  })

  it('a cyclic object throws (depth guard) instead of overflowing the stack', () => {
    const a: Record<string, unknown> = {}
    a.self = a
    expect(() => canonicalJson(a)).toThrow(/nesting too deep/)
  })
})

describe('canonicalJson edge values', () => {
  it('top-level primitives', () => {
    expect(canonicalJson(null)).toBe('null')
    expect(canonicalJson(true)).toBe('true')
    expect(canonicalJson(false)).toBe('false')
    expect(canonicalJson(1.5)).toBe('1.5')
    expect(canonicalJson(undefined)).toBe('null')
  })

  it('functions and symbols become null in arrays and are omitted in objects', () => {
    const f = (): number => 1
    const s = Symbol('x')
    expect(canonicalJson([f, s, 1])).toBe('[null,null,1]')
    expect(canonicalJson({ f, s, k: 1 })).toBe('{"k":1}')
  })

  it('uses toJSON (Date) like JSON.stringify', () => {
    const d = new Date(Date.UTC(2026, 9, 31))
    expect(canonicalJson({ d })).toBe(`{"d":${JSON.stringify(d.toISOString())}}`)
    expect(canonicalJson({ x: { toJSON: () => ({ b: 2, a: 1 }) } })).toBe('{"x":{"a":1,"b":2}}')
  })

  it('normalises strings by default (NFC, trim, collapse) and keeps them verbatim when disabled', () => {
    const decomposed = '  Cafe\u0301 \n\t bar '
    expect(canonicalJson(decomposed)).toBe('"Café bar"')
    expect(canonicalJson(decomposed, { normalizeStrings: false })).toBe(JSON.stringify(decomposed))
  })

  it('does not normalise object keys (keys are data, not prose)', () => {
    expect(canonicalJson({ ' a ': 1 })).toBe('{" a ":1}')
  })

  it('a string of exactly 4096 chars is normalised, 4097 is not', () => {
    const at = `${' '.repeat(2)}${'x'.repeat(4094)}`
    const over = `${' '.repeat(2)}${'x'.repeat(4095)}`
    expect(canonicalJson(at)).toBe(JSON.stringify('x'.repeat(4094)))
    expect(canonicalJson(over)).toBe(JSON.stringify(over))
  })

  it('property: output always parses as JSON and is stable (canonical of parsed == itself)', () => {
    fc.assert(
      fc.property(fc.jsonValue(), (v) => {
        const c = canonicalJson(v)
        expect(canonicalJson(JSON.parse(c))).toBe(c)
      }),
      { numRuns: 200 },
    )
  })

  // Note: JSON.stringify always emits integer-like keys first ({"0":..,"":..}), so it cannot be the oracle here;
  // canonicalJson sorts by UTF-16 code unit. The lossless round trip is the invariant.
  it('property: with normalizeStrings false the output round-trips to the same JSON value', () => {
    fc.assert(
      fc.property(fc.jsonValue(), (v) => {
        const parsed = JSON.parse(JSON.stringify(v)) as unknown // drops -0 quirks
        expect(JSON.parse(canonicalJson(parsed, { normalizeStrings: false }))).toEqual(parsed)
      }),
      { numRuns: 200 },
    )
  })

  it('integer-like keys are sorted as strings, not hoisted like JSON.stringify does', () => {
    expect(canonicalJson({ '0': null, '': '' })).toBe('{"":"","0":null}')
    expect(canonicalJson({ '10': 1, '9': 2, a: 3 })).toBe('{"10":1,"9":2,"a":3}')
  })
})

describe('sha256Hex', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('matches the "abc" NIST vector and hashes UTF-8 (not UTF-16)', async () => {
    expect(await sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
    const h = await sha256Hex('कीमत')
    expect(h).toMatch(/^[0-9a-f]{64}$/)
  })

  it('throws a clear error when Web Crypto is unavailable', async () => {
    vi.stubGlobal('crypto', undefined)
    await expect(sha256Hex('x')).rejects.toThrow(/crypto\.subtle/)
  })

  it('cacheKey propagates the Web Crypto failure instead of returning a bad key', async () => {
    vi.stubGlobal('crypto', {})
    await expect(cacheKey('ask', { q: 'x' })).rejects.toThrow(/unavailable/)
  })
})

describe('cacheKey', () => {
  it('rejects un-hashable input (provider body with NaN) rather than caching it', async () => {
    await expect(cacheKey('speak', { pitch: NaN })).rejects.toThrow(TypeError)
  })

  it('hashes exactly the canonical {ns, v, extra, input} envelope', async () => {
    const input = { q: 'is it vegan?' }
    const expected = await sha256Hex(canonicalJson({ ns: 'ask', v: CACHE_KEY_VERSION, extra: {}, input }))
    expect(await cacheKey('ask', input)).toBe(`ask:${expected}`)
  })

  it('omitted extra equals an empty extra; undefined fields equal missing fields', async () => {
    expect(await cacheKey('fuse', { a: 1 })).toBe(await cacheKey('fuse', { a: 1 }, {}))
    expect(await cacheKey('fuse', { a: 1, b: undefined })).toBe(await cacheKey('fuse', { a: 1 }))
  })
})
