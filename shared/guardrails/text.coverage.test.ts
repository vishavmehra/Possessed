/**
 * Coverage for the exported helpers of shared/guardrails/text.ts that were only reached indirectly through
 * checkText (see scratch/kiro-runs/26-coverage-gaps.log). Example-based plus fast-check where an invariant exists.
 */
import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { checkText } from './index'
import {
  collapseLetterRuns,
  collapseRepeats,
  endsWithTerminator,
  foldOneToOne,
  hasAlnum,
  leetViews,
  makeViews,
  normalizeForMatch,
  splitSentences,
  stripIntraWordSeparators,
  tokenize,
} from './text'

describe('normalizeForMatch', () => {
  it('strips accents after Latin letters, invisibles and nukta, keeps case', () => {
    expect(normalizeForMatch('Cafe\u0301')).toBe('Cafe')
    expect(normalizeForMatch('CAFÉ')).toBe('CAFE')
    expect(normalizeForMatch('fr\u200bee')).toBe('free')
    expect(normalizeForMatch('\ufeffhello\u2060')).toBe('hello')
    expect(normalizeForMatch('क़')).toBe('क')
  })

  it('keeps Devanagari matras (combining marks not after a Latin letter)', () => {
    expect(normalizeForMatch('कीमत')).toBe('कीमत'.normalize('NFKD'))
  })

  it('folds Cyrillic and Greek look-alikes, including multi-char values', () => {
    expect(normalizeForMatch('\u0441ure')).toBe('cure')
    expect(normalizeForMatch('Ηεllο')).toBe('Hello')
    expect(normalizeForMatch('straße')).toBe('strasse')
    expect(normalizeForMatch('Æther')).toBe('AEther')
  })

  it('maps typographic quotes and dashes to ASCII', () => {
    expect(normalizeForMatch('don\u2019t \u2013 ok \u2014 x \u2212 y')).toBe("don't - ok - x - y")
  })

  it('maps Devanagari and Arabic-Indic digits to ASCII', () => {
    expect(normalizeForMatch('₹ १०० और ٤٥')).toBe('₹ 100 और 45')
  })

  it('applies NFKD compatibility folding (fullwidth, ligatures)', () => {
    expect(normalizeForMatch('ＦＲＥＥ ﬁt')).toBe('FREE fit')
  })

  it('collapses and trims whitespace; empty and whitespace-only become empty', () => {
    expect(normalizeForMatch('  a \n\t b  ')).toBe('a b')
    expect(normalizeForMatch('')).toBe('')
    expect(normalizeForMatch(' \u200b \n ')).toBe('')
  })

  it('property: idempotent and never has leading/trailing or doubled whitespace', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'binary', maxLength: 60 }), (s) => {
        const once = normalizeForMatch(s)
        expect(normalizeForMatch(once)).toBe(once)
        expect(once).toBe(once.trim())
        expect(/\s\s/.test(once)).toBe(false)
      }),
      { numRuns: 300 },
    )
  })

  // Suspected defect (found by reading, confirmed by this test): COMBINING_AFTER_LATIN runs BEFORE the confusable
  // fold, so an accent placed on a Cyrillic look-alike survives normalisation ("с́ure" -> "c\u0301ure", not "cure").
  // Expected: 'cure'. Root cause: shared/guardrails/text.ts normalizeForMatch step order. Owner: guardrails.
  it.fails('BUG: an accent on a Cyrillic look-alike letter is stripped like a Latin accent', () => {
    expect(normalizeForMatch('\u0441\u0301ure')).toBe('cure')
  })
})

describe('foldOneToOne', () => {
  it('folds fullwidth Latin, precomposed accents and 1:1 look-alikes', () => {
    expect(foldOneToOne('ＦＲＥＥ')).toBe('FREE')
    expect(foldOneToOne('café naïve')).toBe('cafe naive')
    expect(foldOneToOne('\u0441ure')).toBe('cure')
  })

  it('leaves multi-char confusables (ß, æ) and non-Latin-based letters untouched', () => {
    expect(foldOneToOne('ß')).toBe('ß')
    expect(foldOneToOne('æ')).toBe('æ')
    expect(foldOneToOne('कीमत')).toBe('कीमत')
  })

  it('property: preserves UTF-16 length (callers edit by index)', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'binary', maxLength: 80 }), (s) => {
        expect(foldOneToOne(s).length).toBe(s.length)
      }),
      { numRuns: 400 },
    )
  })
})

describe('tokenize / separators / letter runs', () => {
  it('tokenize turns punctuation runs into single spaces and trims', () => {
    expect(tokenize('  hi!!  there...you ')).toBe('hi there you')
    expect(tokenize('?!.')).toBe('')
  })

  it('stripIntraWordSeparators only removes separators between letters', () => {
    expect(stripIntraWordSeparators('e-mail ch*eap c.h.e.a.p')).toBe('email cheap cheap')
    expect(stripIntraWordSeparators('a - b 3-4 x-')).toBe('a - b 3-4 x-')
  })

  it('collapseLetterRuns joins runs of >= 3 single letters only', () => {
    expect(collapseLetterRuns('c h e a p deal')).toBe('cheap deal')
    expect(collapseLetterRuns('c.h.e.a.p')).toBe('cheap')
    expect(collapseLetterRuns('a b')).toBe('a b') // two letters is not a run
    expect(collapseLetterRuns('ab c d')).toBe('ab c d') // run must start at a single letter
  })

  it('collapseRepeats keeps 1 or 2 letters of a >= 3 run, leaves doubles alone', () => {
    expect(collapseRepeats('cheeeap', 1)).toBe('cheap')
    expect(collapseRepeats('cheeeap', 2)).toBe('cheeap')
    expect(collapseRepeats('cheap free', 1)).toBe('cheap free')
  })
})

describe('leetViews', () => {
  it('returns [] when there is no leet character at all', () => {
    expect(leetViews('cheap deal')).toEqual([])
  })

  it('returns [] when leet characters only appear in plain numbers or unit tokens', () => {
    expect(leetViews('100 ml for 3d 100ml')).toEqual([])
  })

  it('decodes tokens that mix letters and leet characters', () => {
    expect(leetViews('ch3ap $ale')).toEqual(['cheap sale'])
  })

  it("'1' and '|' produce two views (i and l)", () => {
    expect(leetViews('fr1e')).toEqual(['frie', 'frle'])
    expect(leetViews('he|p')).toEqual(['heip', 'help'])
  })

  it('strips leading/trailing ! and | from the token core; a core with no leet left is unchanged', () => {
    expect(leetViews('!!w0w')).toEqual(['wow'])
    expect(leetViews('!!wow')).toEqual([])
  })

  it('property: never returns the input itself and never contains duplicates', () => {
    fc.assert(
      fc.property(fc.stringMatching(/^[a-z0-9@$!| ]{0,24}$/), (s) => {
        const v = leetViews(s)
        expect(v).not.toContain(s)
        expect(new Set(v).size).toBe(v.length)
      }),
      { numRuns: 300 },
    )
  })
})

describe('makeViews', () => {
  it('clean text has a single view equal to the tokenised lowercase base', () => {
    const mv = makeViews('Hello, Friend!')
    expect(mv.base).toBe('Hello, Friend!')
    expect(mv.lower).toBe('hello, friend!')
    expect(mv.views).toEqual(['hello friend'])
  })

  it('includes stripped, collapsed, leet and repeat views for obfuscated text', () => {
    const mv = makeViews('C.H.E.A.P ch3ap cheeeap e-mail')
    expect(mv.views).toContain('c h e a p ch3ap cheeeap e mail') // plain tokenised lower
    expect(mv.views).toContain('cheap cheap cheeeap email') // separators stripped + leet
    expect(mv.views).toContain('cheap ch3ap cheeeap e mail') // letter run collapsed
    expect(mv.views).toContain('c h e a p ch3ap cheap e mail') // repeats collapsed to 1
    expect(mv.views).toContain('c h e a p ch3ap cheeap e mail') // repeats collapsed to 2
  })

  it('punctuation-only input yields no views', () => {
    expect(makeViews('?!...').views).toEqual([])
  })

  it('property: views are distinct and non-empty', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 40 }), (s) => {
        const { views } = makeViews(s)
        expect(new Set(views).size).toBe(views.length)
        for (const v of views) expect(v.length).toBeGreaterThan(0)
      }),
      { numRuns: 300 },
    )
  })
})

describe('splitSentences edge cases', () => {
  it('does not split after abbreviations or single initials', () => {
    expect(splitSentences('Ask Dr. Bones. J. Doe agrees.').map((p) => p.text)).toEqual(['Ask Dr. Bones.', 'J. Doe agrees.'])
  })

  it('splits on newlines and Devanagari danda, keeping the gap', () => {
    const parts = splitSentences('पहला। दूसरा\n\nthird')
    expect(parts.map((p) => p.text)).toEqual(['पहला।', 'दूसरा', 'third'])
    expect(parts[1]!.gap).toBe('\n\n')
    expect(parts[2]!.gap).toBe('')
  })

  it('empty and whitespace-only text yield []; a leading newline (empty body) is dropped', () => {
    expect(splitSentences('')).toEqual([])
    expect(splitSentences('   ')).toEqual([])
    expect(splitSentences('\n\nOne.')).toEqual([{ text: 'One.', gap: '' }])
  })

  it('a stray terminator after a gap becomes its own part', () => {
    expect(splitSentences('One.\n . Two.').map((p) => p.text)).toEqual(['One.', '.', 'Two.'])
  })

  it('property: rebuilding text + gap reproduces the input with only the leading whitespace dropped', () => {
    fc.assert(
      fc.property(fc.string({ unit: fc.constantFrom('a', 'b', ' ', '.', '!', '?', '\n', 'Dr', '।'), maxLength: 50 }), (s) => {
        const rebuilt = splitSentences(s)
          .map((p) => p.text + p.gap)
          .join('')
        expect(rebuilt.replace(/\s+/g, '')).toBe(s.replace(/\s+/g, ''))
      }),
      { numRuns: 300 },
    )
  })
})

describe('hasAlnum / endsWithTerminator', () => {
  it('hasAlnum detects letters and digits in any script', () => {
    expect(hasAlnum('...')).toBe(false)
    expect(hasAlnum('')).toBe(false)
    expect(hasAlnum('— 7')).toBe(true)
    expect(hasAlnum('क')).toBe(true)
  })

  it('endsWithTerminator accepts closing quotes/brackets after the terminator', () => {
    expect(endsWithTerminator('Done.')).toBe(true)
    expect(endsWithTerminator('Really?")')).toBe(true)
    expect(endsWithTerminator('हो गया।')).toBe(true)
    expect(endsWithTerminator('Wait…')).toBe(true)
    expect(endsWithTerminator('No end')).toBe(false)
    expect(endsWithTerminator('Done. ')).toBe(false)
  })
})

describe('obfuscation end-to-end through checkText', () => {
  const ctx = { facts: [], language: 'en' as const, mode: 'reply' as const }

  it('a Cyrillic look-alike without an accent is still caught as a medical claim', () => {
    const r = checkText('This sauce \u0441ures diabetes.', ctx)
    expect(r.ok).toBe(false)
    expect(r.reasons).toContain('medical_claim')
  })

  // REAL DEFECT (failed on first run, 2026 coverage job): checkText returns ok === true for
  // 'This sauce \u0441\u0301ures diabetes.' (Cyrillic es + U+0301 combining acute), while the same sentence without
  // the accent is blocked as medical_claim (test above). Expected: ok === false, reasons include medical_claim.
  // Root cause: normalizeForMatch strips combining marks only after [A-Za-z] and folds confusables afterwards, so
  // the mark survives as "c\u0301ures" and the claim regex no longer matches. Owner: shared/guardrails/text.ts.
  // Kept as it.fails so it turns red (and must be flipped to it) once fixed.
  it.fails('BUG: an accented Cyrillic look-alike is still caught as a medical claim', () => {
    const r = checkText('This sauce \u0441\u0301ures diabetes.', ctx)
    expect(r.ok).toBe(false)
  })
})
