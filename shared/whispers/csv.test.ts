import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { INSIGHTS_CSV_HEADER, WHISPERS_CSV_HEADER, csvEscape, insightsToCsv, needsFormulaGuard, parseCsv, toCsv, whispersToCsv } from './csv'
import { summarizeWhispers } from './insights'

/** text rich in the characters CSV and spreadsheets care about */
const nasty = fc.string({
  unit: fc.constantFrom('a', 'b', ' ', '"', ',', '\n', '\r', '=', '+', '-', '@', '\t', "'", 'é', '日', '😀', '1', 'क'),
  maxLength: 12,
})
const guard = (s: string) => (needsFormulaGuard(s) ? `'${s}` : s)

describe('csvEscape', () => {
  it('quotes fields with commas, quotes and line breaks and doubles quotes', () => {
    expect(csvEscape('plain')).toBe('plain')
    expect(csvEscape('a,b')).toBe('"a,b"')
    expect(csvEscape('say "hi"')).toBe('"say ""hi"""')
    expect(csvEscape('two\nlines')).toBe('"two\nlines"')
    expect(csvEscape('cr\rhere')).toBe('"cr\rhere"')
  })

  it('stringifies numbers, booleans, null and undefined', () => {
    expect(csvEscape(42)).toBe('42')
    expect(csvEscape(-3)).toBe('-3') // numbers are not text: no guard
    expect(csvEscape(true)).toBe('true')
    expect(csvEscape(null)).toBe('')
    expect(csvEscape(undefined)).toBe('')
    expect(csvEscape(NaN)).toBe('')
  })

  it('neutralises formula injection (= + - @ TAB CR)', () => {
    expect(csvEscape('=SUM(A1:A9)')).toBe("'=SUM(A1:A9)")
    expect(csvEscape('+91 98765')).toBe("'+91 98765")
    expect(csvEscape('-2+3')).toBe("'-2+3")
    expect(csvEscape('@cmd')).toBe("'@cmd")
    expect(csvEscape('\tcmd')).toBe("'\tcmd")
    expect(csvEscape('\rcmd')).toBe('"\'\rcmd"')
    expect(csvEscape('  =1+1')).toBe("'  =1+1")
    expect(csvEscape('=HYPERLINK("http://x","y"),z')).toBe('"\'=HYPERLINK(""http://x"",""y""),z"')
    expect(csvEscape('safe = text')).toBe('safe = text')
  })
})

describe('toCsv / parseCsv', () => {
  it('writes CRLF records and a UTF-8 BOM by default', () => {
    const out = toCsv([['a', 'b'], [1, 'x,y']])
    expect(out).toBe('﻿a,b\r\n1,"x,y"\r\n')
    expect(toCsv([['a']], { bom: false, eol: '\n' })).toBe('a\n')
    expect(toCsv([])).toBe('﻿')
  })

  it('parses RFC 4180 input including quotes, embedded newlines and LF / CRLF', () => {
    expect(parseCsv('a,b\r\n"x,1","he said ""hi"""\r\n')).toEqual([['a', 'b'], ['x,1', 'he said "hi"']])
    expect(parseCsv('a,b\nc,d')).toEqual([['a', 'b'], ['c', 'd']])
    expect(parseCsv('"multi\nline",z')).toEqual([['multi\nline', 'z']])
    expect(parseCsv('﻿a,b')).toEqual([['a', 'b']])
    expect(parseCsv('')).toEqual([])
    expect(parseCsv('a,\r\n,b')).toEqual([['a', ''], ['', 'b']])
    expect(parseCsv('""')).toEqual([['']])
  })

  it('keeps Hindi / Hinglish / emoji intact', () => {
    const rows = [['क्या यह वीगन है?', 'Kya yeh vegan hai 😀']]
    expect(parseCsv(toCsv(rows))).toEqual(rows)
  })

  it('round-trips arbitrary cells (property): parse(toCsv(x)) == x, with injection-prone cells carrying a leading apostrophe', () => {
    fc.assert(
      fc.property(fc.array(fc.array(nasty, { minLength: 1, maxLength: 5 }), { minLength: 1, maxLength: 6 }), (rows) => {
        const parsed = parseCsv(toCsv(rows))
        expect(parsed).toEqual(rows.map((r) => r.map(guard)))
      }),
      { numRuns: 500 },
    )
  })

  it('round-trips without BOM and with LF terminators too', () => {
    fc.assert(
      fc.property(fc.array(fc.array(nasty, { minLength: 2, maxLength: 4 }), { minLength: 1, maxLength: 4 }), (rows) => {
        expect(parseCsv(toCsv(rows, { bom: false, eol: '\n' }))).toEqual(rows.map((r) => r.map(guard)))
      }),
      { numRuns: 200 },
    )
  })

  it('formula guard: no parsed text cell ever starts with a dangerous character (property)', () => {
    fc.assert(
      fc.property(fc.array(nasty, { minLength: 1, maxLength: 6 }), (cells) => {
        const [row] = parseCsv(toCsv([cells]))
        for (const c of row) expect(/^(?:[\t\r]|\s*[=+\-@])/.test(c)).toBe(false)
      }),
      { numRuns: 500 },
    )
  })

  it('output is well-formed: every record has the same field count (property)', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 5 }), fc.array(fc.array(nasty, { minLength: 5, maxLength: 5 }), { minLength: 1, maxLength: 5 }), (_n, rows) => {
        const parsed = parseCsv(toCsv(rows))
        expect(parsed.length).toBe(rows.length)
        for (const r of parsed) expect(r.length).toBe(5)
      }),
      { numRuns: 200 },
    )
  })
})

describe('Whispers exports', () => {
  const ws = [
    { id: 'a', productId: 'demo_sauce-boss', question: 'Is this vegan? =cmd|"x"', createdAt: '2026-11-01T10:00:00Z', language: 'en', isDemo: true },
    { id: 'b', productId: 'demo_sauce-boss', question: 'kya yeh vegan hai', createdAt: '2026-11-02T10:00:00Z', language: 'hinglish', isDemo: true },
    { id: 'c', productId: 'demo_sauce-boss', question: 'call me on 98765 43210, is it vegan', createdAt: '2026-11-03T10:00:00Z', language: 'en', isDemo: true },
    { id: 'd', productId: 'demo_grandpa-mug', question: 'what is the price', createdAt: '2026-11-03T11:00:00Z', language: 'en', isDemo: true },
  ]

  it('insightsToCsv: header + one row per product x topic, demo rows labelled, PII absent', () => {
    const insights = summarizeWhispers(ws, { 'demo_sauce-boss': [], 'demo_grandpa-mug': [] })
    const rows = parseCsv(insightsToCsv(insights))
    expect(rows[0]).toEqual([...INSIGHTS_CSV_HEADER])
    expect(rows.length).toBe(1 + insights.productTopics.length)
    const vegan = rows.find((r) => r[0] === 'demo_sauce-boss' && r[2] === 'vegan')
    expect(vegan).toBeTruthy()
    expect(vegan?.[3]).toBe('3')
    expect(vegan?.[6]).toBe('missing')
    expect(vegan?.[10]).toBe('demo')
    expect(insightsToCsv(insights)).not.toContain('98765')
    for (const r of rows.slice(1)) for (const cell of r) expect(/^[=+@]/.test(cell)).toBe(false)
  })

  it('whispersToCsv: anonymised questions, topic label, demo flag; no answers or ids', () => {
    const rows = parseCsv(whispersToCsv(ws))
    expect(rows[0]).toEqual([...WHISPERS_CSV_HEADER])
    expect(rows.length).toBe(5)
    expect(rows[3][4]).toContain('[phone]')
    expect(rows[1][4].startsWith("'")).toBe(false) // starts with "Is"
    expect(rows.every((r) => r.length === WHISPERS_CSV_HEADER.length)).toBe(true)
    expect(rows[1][3]).toBe('Vegan / vegetarian / halal')
  })

  it('exports of an empty set are just the header', () => {
    expect(parseCsv(whispersToCsv([]))).toEqual([[...WHISPERS_CSV_HEADER]])
    expect(parseCsv(insightsToCsv(summarizeWhispers([], null)))).toEqual([[...INSIGHTS_CSV_HEADER]])
  })
})
