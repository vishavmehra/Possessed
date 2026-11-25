import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { LANGUAGES, PERSONALITY_IDS } from '../schemas'
import { checkText } from '../guardrails'
import {
  GRAVEYARD,
  GRAVEYARD_LINE_LIMIT,
  GRAVEYARD_NOTICE,
  GhostProduct,
  Graveyard,
  getGhost,
  memoirFor,
} from './index'

/** Real brands, toy lines and companies that must never appear in graveyard copy (word match, case-insensitive). */
const REAL_BRANDS = [
  'coca-cola', 'coke', 'pepsi', 'nestle', 'kelloggs', "kellogg's", 'oreo', 'parle', 'britannia', 'cadbury', 'amul',
  'maggi', 'haldirams', 'tupperware', 'milton', 'cello', 'borosil', 'prestige', 'hawkins', 'philips', 'bajaj',
  'morphy richards', 'casio', 'timex', 'seiko', 'sony', 'walkman', 'nokia', 'samsung', 'apple', 'motorola',
  'lego', 'mattel', 'hasbro', 'barbie', 'fisher-price', 'funskool', 'tamagotchi', 'furby', 'polaroid', 'kodak',
  'ikea', 'wedgwood', 'royal doulton', 'disney', 'nike', 'adidas', 'tata', 'reliance', 'amazon', 'flipkart',
]
const BRAND_RE = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:${REAL_BRANDS.map((b) => b.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?![\\p{L}\\p{N}])`,
  'iu',
)

function englishText(g: GhostProduct): string[] {
  return [g.name, g.productType, g.causeOfDeath, g.epitaph, ...g.memoir.en]
}
function allText(g: GhostProduct): string[] {
  return [...englishText(g), ...(g.memoir.hinglish ?? [])]
}

describe('graveyard dataset', () => {
  it('passes the exported schema', () => {
    const result = Graveyard.safeParse(GRAVEYARD)
    expect(result.success, result.success ? '' : JSON.stringify(result.error.issues, null, 2)).toBe(true)
  })

  it('has eight fictional ghosts with unique ids and known personality ids', () => {
    expect(GRAVEYARD).toHaveLength(8)
    expect(new Set(GRAVEYARD.map((g) => g.id)).size).toBe(GRAVEYARD.length)
    for (const g of GRAVEYARD) {
      expect(g.isFictional).toBe(true)
      expect(PERSONALITY_IDS).toContain(g.personality)
    }
  })

  it('has a Hinglish memoir for at least four ghosts', () => {
    expect(GRAVEYARD.filter((g) => g.memoir.hinglish !== undefined).length).toBeGreaterThanOrEqual(4)
  })

  it('keeps every memoir line non-empty, 3 to 5 lines, under 140 characters', () => {
    for (const g of GRAVEYARD) {
      for (const lines of [g.memoir.en, g.memoir.hinglish].filter((l) => l !== undefined)) {
        expect(lines.length).toBeGreaterThanOrEqual(3)
        expect(lines.length).toBeLessThanOrEqual(5)
        for (const line of lines) {
          expect(line.trim().length, `${g.id}: empty line`).toBeGreaterThan(0)
          expect(line.length, `${g.id}: ${line}`).toBeLessThan(GRAVEYARD_LINE_LIMIT)
        }
      }
    }
  })

  it('mentions no real brand', () => {
    for (const g of GRAVEYARD) {
      for (const text of allText(g)) expect(BRAND_RE.exec(text)?.[0], `${g.id}: ${text}`).toBeUndefined()
    }
  })

  it('uses no em dashes', () => {
    for (const g of GRAVEYARD) for (const text of allText(g)) expect(text, g.id).not.toContain('\u2014')
  })

  it('passes the brand-safety guardrails in marketing mode with no facts', () => {
    const check = (text: string, language: 'en' | 'hinglish') =>
      checkText(text, { facts: [], language, mode: 'marketing' })
    for (const g of GRAVEYARD) {
      for (const text of englishText(g)) {
        const r = check(text, 'en')
        expect(r.ok, `${g.id}: "${text}" -> ${r.reasons.join(', ')}`).toBe(true)
      }
      for (const text of g.memoir.hinglish ?? []) {
        const r = check(text, 'hinglish')
        expect(r.ok, `${g.id}: "${text}" -> ${r.reasons.join(', ')}`).toBe(true)
      }
    }
    expect(check(GRAVEYARD_NOTICE.en, 'en').ok).toBe(true)
    expect(check(GRAVEYARD_NOTICE.hinglish, 'hinglish').ok).toBe(true)
  })
})

describe('schema rejects bad ghosts', () => {
  const base = GRAVEYARD[0]

  it('rejects isFictional false', () => {
    expect(GhostProduct.safeParse({ ...base, isFictional: false }).success).toBe(false)
  })
  it('rejects an unknown personality', () => {
    expect(GhostProduct.safeParse({ ...base, personality: 'evil-twin' }).success).toBe(false)
  })
  it('rejects a reversed or malformed era', () => {
    expect(GhostProduct.safeParse({ ...base, era: '2003-1997' }).success).toBe(false)
    expect(GhostProduct.safeParse({ ...base, era: 'the nineties' }).success).toBe(false)
  })
  it('rejects empty, padded or long lines and short memoirs', () => {
    expect(GhostProduct.safeParse({ ...base, epitaph: '' }).success).toBe(false)
    expect(GhostProduct.safeParse({ ...base, epitaph: ' padded' }).success).toBe(false)
    expect(GhostProduct.safeParse({ ...base, epitaph: 'x'.repeat(GRAVEYARD_LINE_LIMIT) }).success).toBe(false)
    expect(GhostProduct.safeParse({ ...base, memoir: { en: ['one', 'two'] } }).success).toBe(false)
  })
  it('rejects a Hinglish memoir with a different line count', () => {
    const memoir = { en: base.memoir.en, hinglish: base.memoir.en.slice(0, 3) }
    expect(base.memoir.en.length).not.toBe(3)
    expect(GhostProduct.safeParse({ ...base, memoir }).success).toBe(false)
  })
  it('rejects duplicate ids in the dataset', () => {
    expect(Graveyard.safeParse([base, base]).success).toBe(false)
  })
})

describe('lookups', () => {
  it('getGhost finds every ghost and misses unknown ids', () => {
    for (const g of GRAVEYARD) expect(getGhost(g.id)).toBe(g)
    expect(getGhost('ghost_nope')).toBeUndefined()
  })

  it('memoirFor returns the requested language or reports the English fallback', () => {
    fc.assert(
      fc.property(fc.constantFrom(...GRAVEYARD), fc.constantFrom(...LANGUAGES), (g, lang) => {
        const m = memoirFor(g, lang)
        const expected = lang === 'hinglish' && g.memoir.hinglish ? 'hinglish' : 'en'
        expect(m.language).toBe(expected)
        expect(m.lines).toBe(expected === 'hinglish' ? g.memoir.hinglish : g.memoir.en)
      }),
    )
  })
})
