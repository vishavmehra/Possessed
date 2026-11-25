import { describe, expect, it } from 'vitest'
import { PERSONALITY_IDS } from '@shared/schemas'
import { checkText } from '@shared/guardrails'
import type { GuardrailContext } from '@shared/guardrails'
import { ARENA_LINE_EMOTIONS, ARENA_PERSONALITY_LINES, ARENA_PERSONALITY_SILENT_LINES } from './arenaPersonalityLines'

const SLOT = '{opponent}'
const LONG_NAME = 'N'.repeat(24)

/** no product facts, like the guardrail tests: any claim-shaped sentence would be unsupported */
const ctx: GuardrailContext = { facts: [], language: 'en', mode: 'reply' }

const linesOf = (id: (typeof PERSONALITY_IDS)[number]): string[] => [
  ...ARENA_LINE_EMOTIONS.flatMap((e) => [...ARENA_PERSONALITY_LINES[id][e]]),
  ...ARENA_PERSONALITY_SILENT_LINES[id],
]
const allLines = (): string[] => PERSONALITY_IDS.flatMap(linesOf)

describe('arena personality lines', () => {
  it('covers every personality and nothing else', () => {
    expect(Object.keys(ARENA_PERSONALITY_LINES).sort()).toEqual([...PERSONALITY_IDS].sort())
    expect(Object.keys(ARENA_PERSONALITY_SILENT_LINES).sort()).toEqual([...PERSONALITY_IDS].sort())
  })

  it.each(PERSONALITY_IDS)('%s has 7 emotions with exactly 2 non-empty lines and 1 silent line', (id) => {
    expect(Object.keys(ARENA_PERSONALITY_LINES[id]).sort()).toEqual([...ARENA_LINE_EMOTIONS].sort())
    for (const e of ARENA_LINE_EMOTIONS) {
      const pool = ARENA_PERSONALITY_LINES[id][e]
      expect(pool, `${id}/${e}`).toHaveLength(2)
      for (const l of pool) expect(l.trim().length, `${id}/${e}`).toBeGreaterThan(0)
    }
    expect(ARENA_PERSONALITY_SILENT_LINES[id]).toHaveLength(1)
    expect(ARENA_PERSONALITY_SILENT_LINES[id][0]!.trim().length).toBeGreaterThan(0)
  })

  it('keeps every line within 70 characters, and 100 once a 24 character name is substituted', () => {
    for (const id of PERSONALITY_IDS) {
      for (const l of linesOf(id)) {
        expect(l.length, `${id}: ${l}`).toBeLessThanOrEqual(70)
        expect(l.replaceAll(SLOT, LONG_NAME).length, `${id}: ${l}`).toBeLessThanOrEqual(100)
      }
    }
  })

  it('has no em dash or en dash', () => {
    for (const l of allLines()) expect(l, l).not.toMatch(/[\u2013\u2014]/)
  })

  it('uses braces only for the exact {opponent} token, never in quotes or possessives', () => {
    for (const l of allLines()) {
      expect(l.replaceAll(SLOT, ''), l).not.toMatch(/[{}]/)
      expect(l, l).not.toMatch(/["'\u2018\u2019\u201C\u201D]\{opponent\}|\{opponent\}["'\u2018\u2019\u201C\u201D]/)
    }
  })

  it('has no duplicate line inside one personality', () => {
    for (const id of PERSONALITY_IDS) {
      const lines = linesOf(id)
      expect(new Set(lines).size, id).toBe(lines.length)
    }
  })

  it('mentions {opponent} in at least 30% of all lines', () => {
    const lines = allLines()
    const withSlot = lines.filter((l) => l.includes(SLOT)).length
    expect(withSlot / lines.length).toBeGreaterThanOrEqual(0.3)
  })

  it('keeps every personality distinct: no line is shared between two personalities', () => {
    const lines = allLines()
    expect(new Set(lines).size).toBe(lines.length)
  })

  it('passes the project guardrail checkText with no product facts', () => {
    for (const id of PERSONALITY_IDS) {
      for (const l of linesOf(id)) {
        const text = l.replaceAll(SLOT, 'Zapzilla')
        const r = checkText(text, ctx)
        expect(r.reasons, `${id}: ${text}`).toEqual([])
        expect(r.ok, `${id}: ${text}`).toBe(true)
        expect(r.safeText, `${id}: ${text}`).toBe(text)
      }
    }
  })
})
