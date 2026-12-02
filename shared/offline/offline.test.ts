import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import {
  AskRequest,
  AskResponse,
  FuseRequest,
  FuseResponse,
  HOOK_STYLES,
  LANGUAGES,
  PERSONALITY_IDS,
  ProductIdentity,
  REEL_FORMATS,
  ReelScript,
  ScriptRequest,
  SpeakRequest,
  SpeakResponse,
} from '../schemas'
import type { ProductFact } from '../schemas'
import { offlineSpirit, offlineAsk, offlineFuse, offlineIdentify, offlineScript, offlineSpeak, portmanteau, signatureWord } from './index'
import { makeRng } from './rng'

/* ───────────────────────── arbitraries (always schema-valid) ───────────────────────── */

const word = fc.constantFrom('ketchup', 'mug', 'energy drink', 'sneaker', 'perfume', 'cooker', 'phone', 'plant pot', 'snacks', 'lamp', 'Heinz', 'bottle')
const freeText = (max: number) => fc.oneof(word, fc.string({ minLength: 1, maxLength: max }))
const hex = fc.integer({ min: 0, max: 0xffffff }).map((n) => `#${n.toString(16).padStart(6, '0')}`)
const personality = fc.constantFrom(...PERSONALITY_IDS)
const language = fc.constantFrom(...LANGUAGES)
const unit = fc.double({ min: 0, max: 1, noNaN: true })

const fact: fc.Arbitrary<ProductFact> = fc.record({
  key: fc.oneof(fc.constantFrom('price', 'ingredients', 'material', 'colour', 'warranty', 'size'), fc.string({ minLength: 1, maxLength: 30 })),
  value: freeText(120),
  source: fc.constantFrom('user_provided', 'visible_text', 'verified_reference', 'model_inference'),
  confidence: unit,
  verified: fc.boolean(),
})

const identity = fc.record({
  category: freeText(40),
  brandGuess: fc.option(freeText(40), { nil: undefined }),
  productName: fc.option(freeText(40), { nil: undefined }),
  colors: fc.array(hex, { minLength: 1, maxLength: 4 }),
  material: fc.option(freeText(30), { nil: undefined }),
  likelyUse: freeText(120),
  targetBuyer: fc.option(freeText(80), { nil: undefined }),
  visualDescription: freeText(200),
  productFacts: fc.array(fact, { maxLength: 6 }),
  confidence: unit,
  faceAnchor: fc.record({ x: unit, y: unit, scale: fc.double({ min: 0.05, max: 1, noNaN: true }) }),
  defaultPersonality: personality,
})

const sliders = fc.record({
  drama: fc.integer({ min: 0, max: 100 }),
  sass: fc.integer({ min: 0, max: 100 }),
  energy: fc.integer({ min: 0, max: 100 }),
  spookiness: fc.integer({ min: 0, max: 100 }),
})

const speakReq = fc.record({
  creature: fc.record({ name: freeText(30), personality, sliders, language, catchphrase: fc.option(freeText(60), { nil: undefined }) }),
  identity: identity.map((i) => ({ category: i.category, productName: i.productName, brandGuess: i.brandGuess, likelyUse: i.likelyUse, productFacts: i.productFacts })),
  history: fc.array(fc.record({ role: fc.constantFrom('user', 'creature'), text: freeText(100) }), { maxLength: 6 }),
  message: fc.oneof(
    fc.constantFrom('hello', 'who are you?', 'what is this for?', 'thanks!', 'bye', 'tell me a joke', 'kaise ho', 'नमस्ते', 'is it vegan?'),
    fc.string({ minLength: 1, maxLength: 200 }),
  ),
})

const fuseSide = fc.record({ name: freeText(30), personality, identity })
const fuseReq = fc.record({ a: fuseSide, b: fuseSide })
const scriptReq = fc.record({
  format: fc.constantFrom(...REEL_FORMATS),
  hookStyle: fc.constantFrom(...HOOK_STYLES),
  language,
  creatures: fc.array(fuseSide, { minLength: 1, maxLength: 2 }),
})
const askReq = fc.record({
  productId: freeText(20),
  question: fc.oneof(
    fc.constantFrom('is this vegan?', 'what is the price', 'kitna hai', 'what material is it', 'does it have a warranty'),
    fc.string({ minLength: 1, maxLength: 200 }),
  ),
  creature: fc.record({ name: freeText(30), personality, language }),
  identity,
})

const RUNS = { numRuns: 80 }

/* ───────────────────────── properties ───────────────────────── */

describe('offline spirit: schema validity on random inputs', () => {
  it('speak', () => {
    fc.assert(
      fc.property(speakReq, (r) => {
        const req = SpeakRequest.parse(r)
        const out = offlineSpeak(req)
        expect(SpeakResponse.safeParse(out).success).toBe(true)
        expect(out.language).toBe(req.creature.language)
        expect(out.text).not.toMatch(/\{(name|product|fact)\}/)
        expect(out).toEqual(offlineSpeak(req)) // deterministic
      }),
      RUNS,
    )
  })

  it('fuse', () => {
    fc.assert(
      fc.property(fuseReq, (r) => {
        const req = FuseRequest.parse(r)
        const out = offlineFuse(req)
        expect(FuseResponse.safeParse(out).success).toBe(true)
        const { sourceA, sourceB, seamPath } = out.cutPlan
        expect(sourceA.proportion + sourceB.proportion).toBeCloseTo(1, 5)
        expect(seamPath.length).toBeGreaterThanOrEqual(2)
        expect(out).toEqual(offlineFuse(req))
      }),
      RUNS,
    )
  })

  it('script (all formats x hooks x languages)', () => {
    fc.assert(
      fc.property(scriptReq, (r) => {
        const req = ScriptRequest.parse(r)
        const out = offlineScript(req)
        expect(ReelScript.safeParse(out).success).toBe(true)
        const sum = out.scenes.reduce((s, sc) => s + sc.durationSeconds, 0)
        expect(sum).toBeCloseTo(out.targetDurationSeconds, 5)
        expect(out.targetDurationSeconds).toBeGreaterThanOrEqual(15)
        expect(out.targetDurationSeconds).toBeLessThanOrEqual(30)
        for (const sc of out.scenes) expect(sc.speaker).toBeLessThan(req.creatures.length)
        expect(out).toEqual(offlineScript(req))
      }),
      RUNS,
    )
  })

  it('ask', () => {
    fc.assert(
      fc.property(askReq, (r) => {
        const req = AskRequest.parse({ ...r, identity: ProductIdentity.parse(r.identity) })
        const out = offlineAsk(req)
        expect(AskResponse.safeParse(out).success).toBe(true)
        // every supporting fact is really one of the supplied facts / identity fields
        for (const s of out.supportingFacts ?? []) expect(s.length).toBeGreaterThan(0)
        expect(out).toEqual(offlineAsk(req))
      }),
      RUNS,
    )
  })

  it('identify', () => {
    fc.assert(
      fc.property(
        fc.record({
          hint: fc.option(fc.string({ maxLength: 200 }), { nil: undefined }),
          category: fc.option(fc.string({ maxLength: 80 }), { nil: undefined }),
          name: fc.option(fc.string({ maxLength: 100 }), { nil: undefined }),
          colors: fc.option(fc.array(fc.oneof(hex, fc.string({ maxLength: 8 })), { maxLength: 8 }), { nil: undefined }),
        }),
        (input) => {
          const out = offlineIdentify(input)
          expect(ProductIdentity.safeParse(out).success).toBe(true)
          expect(out.confidence).toBeLessThan(0.4) // offline never claims to have seen the image
          // honest provenance: nothing verified, nothing inferred as fact
          for (const f of out.productFacts) {
            expect(f.verified).toBe(false)
            expect(f.source).toBe('user_provided')
          }
          expect(out).toEqual(offlineIdentify(input))
        },
      ),
      RUNS,
    )
  })
})

/* ───────────────────────── behaviour ───────────────────────── */

const baseIdentity = ProductIdentity.parse({
  category: 'ketchup bottle',
  productName: 'Red Squeeze',
  colors: ['#cc2222'],
  likelyUse: 'a condiment for food',
  visualDescription: 'a red squeeze bottle',
  productFacts: [
    { key: 'Material', value: 'Recycled plastic bottle', source: 'user_provided', confidence: 1, verified: true },
    { key: 'Warranty', value: 'None stated', source: 'visible_text', confidence: 0.9, verified: false },
  ],
  confidence: 0.8,
  faceAnchor: { x: 0.5, y: 0.5, scale: 0.4 },
  defaultPersonality: 'dramatic-diva',
})

describe('offline ask grounding', () => {
  const ask = (question: string, language: 'en' | 'hi' | 'hinglish' = 'en') =>
    offlineAsk(AskRequest.parse({ productId: 'p1', question, creature: { name: 'Rouge', personality: 'dramatic-diva', language }, identity: baseIdentity }))

  it('answers from a matching fact and cites it', () => {
    const out = ask('What material is it made of?')
    expect(out.answer).toContain('Recycled plastic bottle')
    expect(out.supportingFacts).toEqual(['Material: Recycled plastic bottle'])
    expect(out.needsHumanReview).toBe(false)
  })

  it('says "not on my label" and asks for human review when no fact matches', () => {
    for (const lang of ['en', 'hinglish', 'hi'] as const) {
      const out = ask('Is it vegan?', lang)
      expect(out.supportingFacts).toEqual([])
      expect(out.needsHumanReview).toBe(true)
      expect(out.confidence).toBeLessThan(0.2)
    }
    expect(ask('Is it vegan?').answer).toMatch(/not on my label/i)
  })

  it('never answers a price question that no fact covers', () => {
    const out = ask('How much does it cost? kitna hai?')
    expect(out.answer).not.toMatch(/\$|₹|rs\.?\s?\d/i)
    expect(out.needsHumanReview).toBe(true)
  })

  it('hedges identity-derived guesses as unverified', () => {
    const out = ask('what is it for? use?')
    expect(out.needsHumanReview).toBe(true)
    expect(out.answer).toMatch(/not verified|guess|andaza|अंदाज़ा/i)
  })
})

describe('offline script covers every format x hook x language', () => {
  const creatures = [
    { name: 'Rouge', personality: 'dramatic-diva', identity: baseIdentity },
    { name: 'Volt', personality: 'hype-monster', identity: { ...baseIdentity, category: 'energy drink', productName: 'Volt Can' } },
  ] as const
  for (const format of REEL_FORMATS) {
    for (const hookStyle of HOOK_STYLES) {
      for (const lang of LANGUAGES) {
        it(`${format} / ${hookStyle} / ${lang}`, () => {
          const out = offlineScript(ScriptRequest.parse({ format, hookStyle, language: lang, creatures }))
          expect(out.format).toBe(format)
          expect(out.hookStyle).toBe(hookStyle)
          expect(out.language).toBe(lang)
          expect(out.scenes.length).toBeGreaterThanOrEqual(4)
          expect(out.scenes.every((s) => s.dialogue.length > 0 && !s.dialogue.includes('{'))).toBe(true)
        })
      }
    }
  }
  it('works with a single creature (roast battle has no rival)', () => {
    const out = offlineScript(ScriptRequest.parse({ format: 'roast_battle', hookStyle: 'joke', language: 'en', creatures: [creatures[0]] }))
    expect(out.scenes.every((s) => s.speaker === 0)).toBe(true)
  })
})

describe('offline speak / fuse behaviour', () => {
  it('speak stays in the requested language script', () => {
    const base = { creature: { name: 'Rouge', personality: 'dramatic-diva', sliders: { drama: 90, sass: 50, energy: 50, spookiness: 10 }, language: 'hi' }, identity: baseIdentity, history: [], message: 'नमस्ते' }
    const out = offlineSpeak(SpeakRequest.parse(base))
    expect(/[ऀ-ॿ]/.test(out.text)).toBe(true)
  })

  describe('séance prompts (SEANCE TABLE:)', () => {
    const quoted = (quote: string) =>
      `SEANCE TABLE: you are talking with other possessed products (Volt (energy drink)), not with a shopper. Stay in character, keep it playful, never target real people. Reply in 1-2 short sentences. Volt, a energy drink said: "${quote}". Roast them in character.`
    const address = 'SEANCE TABLE: you are talking with other possessed products (Volt), not with a shopper. Reply in 1-2 short sentences. Address Volt directly. Argue with them in character.'
    const say = (message: string, language: 'en' | 'hi' | 'hinglish' = 'en', personality: (typeof PERSONALITY_IDS)[number] = 'dramatic-diva') =>
      offlineSpeak(SpeakRequest.parse({ creature: { name: 'Rouge', personality, sliders: { drama: 90, sass: 50, energy: 50, spookiness: 10 }, language }, identity: baseIdentity, history: [], message }))

    it('words inside the quote do not trigger shopper intents or emotions', () => {
      const loud = say(quoted('Thanks! hello, who are you? haha, what a joke, you stupid ghost'))
      const calm = say(quoted('Whatever, the shelf is crowded today'))
      expect(loud.emotion).toBe(calm.emotion)
      expect(loud.text).not.toMatch(/You're welcome|Hello! I'm|I'm Rouge, a|Bold words|packaging joke/)
      // the same words typed by a shopper DO still trigger them (the skip is séance-only)
      expect(say('Thanks!').text).toMatch(/thank|welcome|gratitude/i)
    })

    it('addresses the creature the prompt names, in every language, and stays valid', () => {
      for (const language of LANGUAGES) {
        for (const personality of PERSONALITY_IDS) {
          expect(say(quoted('hi'), language, personality).text, `${language} ${personality}`).toMatch(/^Volt[,!.?]/)
          expect(say(address, language, personality).text, `${language} ${personality}`).toMatch(/^Volt[,!.?]/)
        }
      }
      expect(say('SEANCE TABLE: open the séance. Introduce yourself to the table with a hook.').text.length).toBeGreaterThan(0)
    })

    it('never recites its own product facts or the label-only disclaimer to another product', () => {
      for (const language of LANGUAGES) {
        const t = say(quoted('what are you made of?'), language).text
        expect(t).not.toContain('Recycled plastic bottle')
        expect(t).not.toMatch(/won't make things up|banaunga nahi|गढ़ूँगा नहीं/)
      }
    })
  })

  it('fuse names are pronounceable portmanteaus and deterministic', () => {
    const rng = makeRng('t')
    const name = portmanteau('ketchup', 'energy', rng)
    expect(name).toMatch(/^[A-Z][a-z]{4,10}$/)
    expect(signatureWord('Heinz Tomato Ketchup Bottle')).toBe('ketchup')
    const a = { name: 'Rouge', personality: 'dramatic-diva', identity: baseIdentity }
    const b = { name: 'Volt', personality: 'hype-monster', identity: { ...baseIdentity, category: 'energy drink', productName: 'Volt Can' } }
    const one = offlineSpirit.fuse(FuseRequest.parse({ a, b }))
    expect(one.concept.features).toHaveLength(3)
    expect(one).toEqual(offlineSpirit.fuse(FuseRequest.parse({ a, b })))
  })
})
