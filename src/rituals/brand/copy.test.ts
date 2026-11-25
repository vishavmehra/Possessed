import { describe, expect, it } from 'vitest'
import { plainDashes } from './copy'

describe('plainDashes', () => {
  it('turns an em dash into a sentence break and capitalises the next word', () => {
    expect(plainDashes("I can't promise that \u2014 check the label.")).toBe("I can't promise that. Check the label.")
  })
  it('leaves text without an em dash untouched', () => {
    expect(plainDashes('Fresh from the vat. It is a sauce - really.')).toBe('Fresh from the vat. It is a sauce - really.')
  })
  it('uses the danda after Devanagari text', () => {
    expect(plainDashes('\u092F\u0939 \u0928\u0939\u0940\u0902 \u2014 \u0932\u0947\u092C\u0932 \u0926\u0947\u0916\u0947\u0902')).toBe('\u092F\u0939 \u0928\u0939\u0940\u0902\u0964 \u0932\u0947\u092C\u0932 \u0926\u0947\u0916\u0947\u0902')
  })
  it('never leaves an em dash in the output', () => {
    expect(plainDashes('a \u2014 b \u2014 c')).not.toContain('\u2014')
  })
})
