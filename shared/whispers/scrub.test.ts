import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { scrubForStorage, scrubPII } from './scrub'

const t = (s: string) => scrubPII(s).text

describe('scrubPII — e-mail, links, handles', () => {
  it('redacts e-mail addresses', () => {
    expect(t('write to rahul.sharma+shop@gmail.com please')).toBe('write to [email] please')
    expect(t('My mail: PRIYA_99@Example.CO.IN.')).toBe('My mail: [email].')
    expect(t('a@b.io and c@d.org')).toBe('[email] and [email]')
  })

  it('redacts obfuscated e-mail', () => {
    expect(t('reach me at rahul (at) gmail (dot) com')).toContain('[email]')
    expect(t('rahul[at]gmail[dot]com')).toBe('[email]')
  })

  it('redacts whole URLs including tokens and query strings', () => {
    expect(t('see https://shop.example.com/order?id=42&token=abc123XYZ for details')).toBe('see [link] for details')
    expect(t('open www.mybrand.in/track/9f8e7d6c5b4a now')).toBe('open [link] now')
    expect(t('link: http://x.co/a?b=c).')).toBe('link: [link]).')
  })

  it('redacts bare domains with a common TLD', () => {
    expect(t('is it on amazon.in or flipkart.com/p/123?')).toBe('is it on [link] or [link]?')
  })

  it('redacts @handles but not lone @ signs', () => {
    expect(t('dm me @rahul_s on insta')).toBe('dm me [handle] on insta')
    expect(t('follow @brand.official!')).toBe('follow [handle]!')
    expect(t('price @ 499')).toBe('price @ 499')
  })

  it('redacts UPI ids', () => {
    expect(t('pay to rahul@okaxis')).toBe('pay to [id]')
    expect(t('9876543210@ybl')).not.toMatch(/9876543210/)
  })
})

describe('scrubPII — phone numbers', () => {
  const phones = [
    '9876543210',
    '98765 43210',
    '98765-43210',
    '+91 98765 43210',
    '+91-9876543210',
    '+919876543210',
    '919876543210',
    '09876543210',
    '(+91) 98765 43210',
    '+1 (415) 555-2671',
    '415-555-2671',
    '(415) 555-2671',
    '+44 20 7946 0958',
    '011-23456789',
    '022 2345 6789',
    '1800 123 4567',
  ]
  it.each(phones)('redacts %s', (p) => {
    const out = t(`call me on ${p} tomorrow`)
    expect(out).not.toMatch(/\d{4}/)
    expect(out).toMatch(/\[(phone|number)\]/)
    expect(out.startsWith('call me on ')).toBe(true)
    expect(out.endsWith(' tomorrow')).toBe(true)
  })

  it('redacts Devanagari-digit phone numbers', () => {
    const out = t('मेरा नंबर ९८७६५४३२१० है')
    expect(out).toContain('[phone]')
    expect(out).not.toMatch(/[०-९]{5}/)
  })

  it('classifies mobile numbers as phone', () => {
    expect(scrubPII('98765 43210').redactions.phone).toBe(1)
  })
})

describe('scrubPII — long digit runs and ids', () => {
  it('redacts card / Aadhaar-like and order-number digit runs', () => {
    expect(t('card 4111 1111 1111 1111 expired')).toBe('card [number] expired')
    expect(t('aadhaar 1234 5678 9012')).toContain('[')
    expect(t('order 123456789012345 missing')).toBe('order [number] missing')
    expect(t('OD123456789 not delivered')).toBe('OD[number] not delivered')
  })

  it('redacts PAN and IP addresses', () => {
    expect(t('PAN ABCDE1234F here')).toBe('PAN [id] here')
    expect(t('from 192.168.1.20 today')).toBe('from [ip] today')
  })

  it('redacts pin codes and "my address is" phrases', () => {
    expect(t('deliver to pincode 560001 please')).toBe('deliver to pincode [address] please')
    expect(t('my address is 12 MG Road, Bangalore')).toBe('my address is [address]')
  })
})

describe('scrubPII — self-introductions', () => {
  it('redacts "my name is X"', () => {
    expect(t('My name is Rahul Sharma and I want to know if this is vegan')).toBe('My name is [name] and I want to know if this is vegan')
    expect(t('my name is rahul, does it have sugar?')).toBe('my name is [name], does it have sugar?')
    expect(t("my name's Priya")).toBe("my name's [name]")
  })

  it('redacts Hinglish and Hindi introductions', () => {
    expect(t('mera naam Rahul hai, kya yeh vegan hai?')).toBe('mera naam [name] hai, kya yeh vegan hai?')
    expect(t('Mera naam hai Priya Singh')).toBe('Mera naam hai [name]')
    expect(t('मेरा नाम प्रिया है क्या यह वीगन है')).toBe('मेरा नाम [name] है क्या यह वीगन है')
  })

  it('redacts "hello, I am X" / "call me X" only when the name is capitalised', () => {
    expect(t('Hello, I am Priya from Pune. Is it safe?')).toBe('Hello, I am [name] from Pune. Is it safe?')
    expect(t('call me Ravi')).toBe('call me [name]')
    expect(t('hi I am allergic to nuts')).toBe('hi I am allergic to nuts')
    expect(t('call me back later')).toBe('call me back later')
  })

  it('redacts "this is X speaking"', () => {
    expect(t('this is Anil Kumar speaking, price?')).toBe('this is [name] speaking, price?')
    expect(t('this is great here')).toBe('this is great here')
  })
})

describe('scrubPII — leaves normal questions alone', () => {
  const benign = [
    'Is this vegan?',
    'Does it contain 500 ml or 1 litre?',
    'What is the MRP, Rs. 1,299 or ₹499?',
    'SPF 50+ and 100% cotton, is it true?',
    'Is the 2 pack cheaper than 12 x 250ml?',
    'I am allergic to peanuts, is it safe',
    'Kya yeh sugar free hai? 30 din ki warranty hai?',
    'क्या यह शाकाहारी है?',
    'Made in 2026 on 2026-11-18, shelf life 12 months',
    'is the battery 5000 mAh and charging 65 W',
  ]
  it.each(benign)('keeps %s', (q) => {
    const r = scrubPII(q)
    expect(r.text).toBe(q)
    expect(r.redacted).toBe(false)
  })
})

describe('scrubPII — result shape and robustness', () => {
  it('counts redactions per kind', () => {
    const r = scrubPII('mail a@b.com or a@c.com, call 9876543210, see www.x.in')
    expect(r.redactions.email).toBe(2)
    expect(r.redactions.phone).toBe(1)
    expect(r.redactions.url).toBe(1)
    expect(r.count).toBe(4)
    expect(r.redacted).toBe(true)
  })

  it('handles empty and huge input', () => {
    expect(scrubPII('')).toEqual({ text: '', redactions: {}, count: 0, redacted: false })
    const big = 'a'.repeat(50_000)
    expect(scrubPII(big).text.length).toBeLessThanOrEqual(10_000)
  })

  it('scrubForStorage collapses whitespace and clamps without leaving half placeholders', () => {
    expect(scrubForStorage('  is   it\n vegan?  ').text).toBe('is it vegan?')
    const long = 'x '.repeat(30) + 'mail me a@b.com now'
    const cut = scrubForStorage(long, 66).text
    expect(cut.length).toBeLessThanOrEqual(66)
    expect(cut).not.toMatch(/\[[a-z]*$/)
    expect(scrubForStorage('hello a@b.com', 8).text).not.toMatch(/\[/)
  })
})

describe('scrubPII — properties', () => {
  it('never lets a generated e-mail address through', () => {
    fc.assert(
      fc.property(fc.emailAddress(), (email) => {
        const out = t(`please write to ${email} thanks`)
        expect(out).not.toContain(email)
        expect(out).toContain('[email]')
      }),
      { numRuns: 300 },
    )
  })

  it('never lets an Indian mobile number through, in any common format', () => {
    const digits = fc.stringMatching(/^[6-9][0-9]{9}$/)
    const fmt = fc.constantFrom(
      (n: string) => n,
      (n: string) => `${n.slice(0, 5)} ${n.slice(5)}`,
      (n: string) => `${n.slice(0, 5)}-${n.slice(5)}`,
      (n: string) => `+91 ${n}`,
      (n: string) => `+91-${n}`,
      (n: string) => `+91 ${n.slice(0, 5)} ${n.slice(5)}`,
      (n: string) => `0${n}`,
    )
    fc.assert(
      fc.property(digits, fmt, (n, f) => {
        const out = t(`ping ${f(n)} now`)
        expect(out).not.toMatch(/\d{5}/)
        expect(out).toMatch(/\[(phone|number)\]/)
      }),
      { numRuns: 300 },
    )
  })

  it('is idempotent on arbitrary mixtures of PII-ish and ordinary tokens', () => {
    const tok = fc.constantFrom(
      'hello',
      'is',
      'vegan?',
      '98765 43210',
      '+91 99999 88888',
      'a@b.com',
      'https://x.com/?t=1',
      '@handle',
      '4111 1111 1111 1111',
      'my name is Rahul',
      'mera naam Priya hai',
      '१२३४५६७८९०१',
      'pincode 560001',
      'ABCDE1234F',
      '10.0.0.1',
      '500 ml',
      '[phone]',
      '[name]',
    )
    fc.assert(
      fc.property(fc.array(tok, { maxLength: 8 }), (parts) => {
        const once = t(parts.join(' '))
        expect(t(once)).toBe(once)
      }),
      { numRuns: 400 },
    )
  })

  it('never throws on arbitrary unicode', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'binary', maxLength: 200 }), (s) => {
        expect(typeof scrubPII(s).text).toBe('string')
      }),
      { numRuns: 300 },
    )
  })
})
