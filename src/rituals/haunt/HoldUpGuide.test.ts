import { describe, expect, it } from 'vitest'
import { mirrorNote } from './HoldUpGuide'

describe('mirrorNote', () => {
  it('says the truth for each picture: mirrored follows the hand, unmirrored is the opposite', () => {
    expect(mirrorNote(true)).toMatch(/^Mirrored/)
    expect(mirrorNote(false)).toMatch(/^Not mirrored/)
    expect(mirrorNote(true)).not.toBe(mirrorNote(false))
  })
  it('keeps the old always-unmirrored claim out of the mirrored copy, and has no em dashes', () => {
    expect(mirrorNote(true)).not.toMatch(/not mirrored/i)
    for (const m of [true, false]) expect(mirrorNote(m)).not.toMatch(/—/)
  })
})
