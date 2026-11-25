import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import {
  BOARD,
  BOARD_VIEWBOX,
  DIGITS,
  MAX_TARGETS_PER_EDIT,
  REST,
  ROW_ONE,
  ROW_TWO,
  diffInput,
  normalizeKeyChar,
  specialForWord,
  targetForChar,
  targetForSubmit,
  targetsForInput,
  wordBefore,
} from './ouija'

const keys = (ts: { key: string }[]) => ts.map((t) => t.key)

describe('board layout', () => {
  it('has exactly 26 letters, 10 digits and YES / NO / GOODBYE, all inside the board', () => {
    expect(BOARD.size).toBe(26 + 10 + 3)
    for (const c of ROW_ONE + ROW_TWO + DIGITS) expect(BOARD.has(c)).toBe(true)
    for (const s of ['YES', 'NO', 'GOODBYE']) expect(BOARD.get(s)?.kind).toBe('special')
    for (const t of BOARD.values()) {
      expect(t.x).toBeGreaterThan(0)
      expect(t.x).toBeLessThan(1)
      expect(t.y).toBeGreaterThan(0)
      expect(t.y).toBeLessThan(1)
    }
  })

  it('reads like a real board: A..M left to right above N..Z, digits below, YES/NO top corners, GOODBYE bottom centre', () => {
    const x = (k: string) => BOARD.get(k)!.x
    const y = (k: string) => BOARD.get(k)!.y
    for (const row of [ROW_ONE, ROW_TWO]) for (let i = 1; i < row.length; i++) expect(x(row[i])).toBeGreaterThan(x(row[i - 1]))
    for (let i = 1; i < DIGITS.length; i++) expect(x(DIGITS[i])).toBeGreaterThan(x(DIGITS[i - 1]))
    expect(y('A')).toBeLessThan(y('N'))
    expect(y('N')).toBeLessThan(y('1'))
    expect(y('YES')).toBeLessThan(y('A'))
    expect(x('YES')).toBeLessThan(0.5)
    expect(x('NO')).toBeGreaterThan(0.5)
    expect(y('GOODBYE')).toBeGreaterThan(y('1'))
    expect(x('GOODBYE')).toBeCloseTo(0.5, 10)
    expect(y('G')).toBeLessThan(y('A')) // the arc rises toward the middle of a row
  })

  it('no two keys share a position', () => {
    const seen = new Set<string>()
    for (const t of BOARD.values()) {
      const k = `${t.x.toFixed(4)},${t.y.toFixed(4)}`
      expect(seen.has(k)).toBe(false)
      seen.add(k)
    }
  })

  it('REST sits between the two letter rows', () => {
    expect(REST.y).toBeGreaterThan(BOARD.get('G')!.y)
    expect(REST.y).toBeLessThan(BOARD.get('T')!.y)
  })

  it('the resting lens does not sit on any key (nearest key is clear of the 4.5 unit lens)', () => {
    for (const t of BOARD.values()) {
      const d = Math.hypot((t.x - REST.x) * BOARD_VIEWBOX.width, (t.y - REST.y) * BOARD_VIEWBOX.height)
      expect(d).toBeGreaterThan(8)
    }
  })
})

describe('char -> position', () => {
  it('maps letters case-insensitively and digits', () => {
    expect(targetForChar('a')).toEqual(BOARD.get('A'))
    expect(targetForChar('A')).toEqual(BOARD.get('A'))
    expect(targetForChar('z')?.key).toBe('Z')
    expect(targetForChar('7')?.key).toBe('7')
    expect(targetForChar('0')?.kind).toBe('digit')
  })
  it('strips accents', () => {
    expect(normalizeKeyChar('é')).toBe('E')
    expect(normalizeKeyChar('Ñ')).toBe('N')
    expect(normalizeKeyChar('ü')).toBe('U')
  })
  it('returns null for spaces, punctuation, emoji, Devanagari and the empty string', () => {
    for (const c of [' ', '\n', '.', '!', '-', '😈', 'क', 'ß', '']) expect(targetForChar(c)).toBeNull()
  })
  it('property: every ASCII letter and digit has a position; nothing else does', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 127 }), (code) => {
        const ch = String.fromCharCode(code)
        expect(targetForChar(ch) !== null).toBe(/[A-Za-z0-9]/.test(ch))
      }),
    )
  })
})

describe('special phrases', () => {
  it('recognises yes / no / goodbye and a few synonyms, ignoring case and padding', () => {
    expect(specialForWord('yes')).toBe('YES')
    expect(specialForWord('  Yeah ')).toBe('YES')
    expect(specialForWord('NO')).toBe('NO')
    expect(specialForWord('nope')).toBe('NO')
    expect(specialForWord('Goodbye')).toBe('GOODBYE')
    expect(specialForWord('bye')).toBe('GOODBYE')
  })
  it('does not fire for look-alikes', () => {
    for (const w of ['yesterday', 'nothing', 'now', 'byes', 'y', '']) expect(specialForWord(w)).toBeNull()
  })
  it('wordBefore extracts the run of letters ending at an index', () => {
    expect(wordBefore('say yes now', 7)).toBe('yes')
    expect(wordBefore('hello', 5)).toBe('hello')
    expect(wordBefore('a, b', 2)).toBe('')
  })
})

describe('diffInput', () => {
  it('finds the single edit between two strings', () => {
    expect(diffInput('hel', 'hell')).toEqual({ start: 3, inserted: 'l', removed: 0 })
    expect(diffInput('hello', 'hell')).toEqual({ start: 4, inserted: '', removed: 1 })
    expect(diffInput('hello', 'hxllo')).toEqual({ start: 1, inserted: 'x', removed: 1 })
    expect(diffInput('', 'abc')).toEqual({ start: 0, inserted: 'abc', removed: 0 })
    expect(diffInput('abc', '')).toEqual({ start: 0, inserted: '', removed: 3 })
    expect(diffInput('same', 'same')).toEqual({ start: 4, inserted: '', removed: 0 })
  })
  it('property: applying the diff to prev reproduces next', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 30 }), fc.string({ maxLength: 30 }), (a, b) => {
        const d = diffInput(a, b)
        expect(a.slice(0, d.start) + d.inserted + a.slice(d.start + d.removed)).toBe(b)
      }),
    )
  })
})

describe('targetsForInput', () => {
  it('typing one character points at that letter', () => {
    expect(keys(targetsForInput('', 'h'))).toEqual(['H'])
    expect(keys(targetsForInput('he', 'hel'))).toEqual(['L'])
    expect(keys(targetsForInput('call 9', 'call 91'))).toEqual(['1'])
  })
  it('spaces and unmappable characters do not move the planchette', () => {
    expect(targetsForInput('hi', 'hi ')).toEqual([])
    expect(targetsForInput('hi', 'hi!')).toEqual([])
    expect(targetsForInput('hi', 'hi😈')).toEqual([])
    expect(targetsForInput('same', 'same')).toEqual([])
  })
  it('hops to a corner when a delimiter completes yes / no / goodbye', () => {
    expect(keys(targetsForInput('yes', 'yes '))).toEqual(['YES'])
    expect(keys(targetsForInput('say no', 'say no.'))).toEqual(['NO'])
    expect(keys(targetsForInput('goodbye', 'goodbye!'))).toEqual(['GOODBYE'])
    expect(keys(targetsForInput('yesterday', 'yesterday '))).toEqual([]) // not the word "yes"
    expect(keys(targetsForInput('ye', 'yes'))).toEqual(['S']) // not complete until a delimiter
  })
  it('deleting points at the character now before the caret, or rests when empty', () => {
    expect(keys(targetsForInput('hello', 'hell'))).toEqual(['L'])
    expect(keys(targetsForInput('a', ''))).toEqual(['REST'])
    expect(keys(targetsForInput('hi there', ''))).toEqual(['REST'])
    expect(keys(targetsForInput('ab c', 'ab '))).toEqual(['B']) // skips the space
    expect(keys(targetsForInput('   ', ' '))).toEqual(['REST'])
  })
  it('paste visits at most the last MAX_TARGETS_PER_EDIT mappable characters', () => {
    const pasted = 'the quick brown fox jumps over the lazy dog'
    const t = targetsForInput('', pasted)
    expect(t).toHaveLength(MAX_TARGETS_PER_EDIT)
    expect(keys(t)).toEqual(['A', 'Z', 'Y', 'D', 'O', 'G']) // the tail of 'lazy dog'
  })
  it('paste in the middle only diffs the inserted run', () => {
    expect(keys(targetsForInput('ab', 'axb'))).toEqual(['X'])
  })
  it('property: never more than max targets; every target is on the board; never throws', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 60 }), fc.string({ maxLength: 60 }), fc.integer({ min: 1, max: 10 }), (a, b, max) => {
        const t = targetsForInput(a, b, max)
        expect(t.length).toBeLessThanOrEqual(max)
        for (const x of t) {
          expect(x.key === 'REST' || BOARD.has(x.key)).toBe(true)
          expect(x.x).toBeGreaterThanOrEqual(0)
          expect(x.x).toBeLessThanOrEqual(1)
        }
      }),
    )
  })
})

describe('targetForSubmit', () => {
  it('points at the corner for a closing yes / no / goodbye, even with trailing punctuation', () => {
    expect(targetForSubmit('thanks, goodbye')?.key).toBe('GOODBYE')
    expect(targetForSubmit('Goodbye!!')?.key).toBe('GOODBYE')
    expect(targetForSubmit('is it haunted? yes. ')?.key).toBe('YES')
    expect(targetForSubmit('make a reel')).toBeNull()
    expect(targetForSubmit('')).toBeNull()
  })
})
