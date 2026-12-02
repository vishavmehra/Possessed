/**
 * Offline copy quality: fusion concepts, séance and shopper lines, honest "not on my label" answers.
 * What is checked here is what a jury would notice: determinism, variety, length limits, no unsupported claim of any
 * kind (the deterministic guardrails run over every line), no dash characters, no unfilled slots, and that the lines
 * really react to the other creature, its product and what it said.
 */
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { checkText } from '../guardrails/index'
import { findClaimTerms } from '../personalities'
import { AskRequest, FuseRequest, LANGUAGES, PERSONALITY_IDS, ProductIdentity, SpeakRequest } from '../schemas'
import type { Language, PersonalityId, ProductFact } from '../schemas'
import { MISSING_HX, SEANCE_HX } from './bank.hx'
import { offlineAsk } from './ask'
import { offlineFuse } from './fuse'
import { PAIR_NAMES } from './fuseNames'
import { isCrude } from './portmanteau'
import { KINDS, kindOf } from './kinds'
import { offlineSpeak } from './speak'
import { hookWord, parseSeance } from './seanceParse'
import { INTERRUPT_EN, SEANCE_EN } from './seanceBank.en'
import { SHOPPER_EN } from './shopperBank.en'

/* ───────────────────────── fixtures ───────────────────────── */

const DEMO = [
  { name: 'Madame Squeez', product: 'Sauce Boss Tomato Ketchup', category: 'Ketchup bottle', use: 'Squeezed onto fries, sandwiches and anything that needs more drama.', buyer: 'Households and snack lovers who like a loud condiment.', personality: 'dramatic-diva', kind: 'ketchup' },
  { name: 'Zapzilla', product: 'Zap Can Volt Berry Energy Drink', category: 'Energy drink can', use: 'A cold can to drink when you need a loud pick-me-up.', buyer: 'Adults who want a flavoured energy drink; not for children.', personality: 'hype-monster', kind: 'energy' },
  { name: 'Grandpa Brewster', product: 'Grandpa Mug', category: 'Coffee mug', use: 'Holding a very patient cup of coffee or tea.', buyer: 'Gift buyers and anyone who calls a nap "resting my eyes".', personality: 'sleepy-grandpa', kind: 'mug' },
  { name: 'Deadlift Dave', product: 'Gravehopper High-Top', category: 'High-top sneaker', use: 'Everyday wear and gym days.', buyer: 'Gym-goers and streetwear fans.', personality: 'gym-bro', kind: 'sneaker' },
  { name: 'Baroness Von Spritz', product: 'Eau de Spectre No. 13', category: 'Perfume bottle', use: 'A spritz of fragrance for evenings out.', buyer: 'Fragrance lovers who like a dramatic, dark bottle.', personality: 'royal-snob', kind: 'perfume' },
  { name: 'Raj Seeti', product: 'Dhamaka Deluxe 5L Pressure Cooker', category: 'Pressure cooker', use: 'Cooking rice, dal and curries quickly under pressure.', buyer: 'Home cooks and family kitchens.', personality: 'bollywood-hero', kind: 'cooker' },
  { name: 'Uncle Static', product: 'Telebrick TB-1999', category: 'Old phone', use: 'Calls and texts on a simple candy-bar handset.', buyer: 'Retro-tech fans and people who miss antennas.', personality: 'conspiracy-uncle', kind: 'phone' },
  { name: 'Madame Moonroot', product: 'Moonwell Oracle Planter', category: 'Plant pot', use: 'Growing a snake plant on a shelf or windowsill.', buyer: 'Plant owners who like celestial decor.', personality: 'cosmic-oracle', kind: 'planter' },
  { name: 'Crispin Cruel', product: 'Gloomies Sour Cream & Existential Dread', category: 'Snack packet', use: 'A crunchy sour cream and onion snack.', buyer: 'Snackers who enjoy a bit of attitude.', personality: 'savage-critic', kind: 'snack' },
  { name: 'Wisp', product: 'Dimly Nightlight No. 7', category: 'Table lamp', use: 'A soft glow on a bedside table or shelf.', buyer: 'People who like a warm, quiet room.', personality: 'shy-ghost', kind: 'lamp' },
  { name: 'Captain Grudge', product: "Captain Grudge's Spiced Molasses Syrup", category: 'Spiced syrup bottle', use: 'Poured over pancakes, porridge or ice cream.', buyer: 'Home cooks who like a pirate-themed pantry.', personality: 'grumpy-pirate', kind: 'syrup' },
  { name: 'Nervous Nate', product: 'Stuck-Up Memo Cube', category: 'Sticky note memo cube', use: 'Jotting reminders and sticking them everywhere.', buyer: 'Students, interns and desk workers.', personality: 'nervous-intern', kind: 'memo' },
] as const

const identityOf = (d: (typeof DEMO)[number], facts: Array<[string, string, boolean]> = [['Material', 'Recycled plastic', true]]) =>
  ProductIdentity.parse({
    productName: d.product,
    category: d.category,
    likelyUse: d.use,
    targetBuyer: d.buyer,
    colors: ['#cc2222'],
    visualDescription: d.category,
    productFacts: facts.map(([key, value, verified]) => ({ key, value, source: 'user_provided', confidence: 1, verified })),
    confidence: 0.8,
    faceAnchor: { x: 0.5, y: 0.5, scale: 0.4 },
    defaultPersonality: d.personality,
  })

const side = (d: (typeof DEMO)[number]) => ({ name: d.name, personality: d.personality, identity: identityOf(d) })
const orderedPairs = DEMO.flatMap((a) => DEMO.filter((b) => b !== a).map((b) => FuseRequest.parse({ a: side(a), b: side(b) })))

const sliders = { drama: 70, sass: 60, energy: 60, spookiness: 20 }
const speak = (d: (typeof DEMO)[number], message: string, language: Language = 'en', history: Array<{ role: 'user' | 'creature'; text: string }> = [], facts?: Array<[string, string, boolean]>) =>
  offlineSpeak(SpeakRequest.parse({ creature: { name: d.name, personality: d.personality, sliders, language }, identity: identityOf(d, facts), history, message }))

const INSTR = {
  roast: 'Roast them in character: tease their product and personality only, never anything personal.',
  argue: 'Disagree with them with one punchy argument.',
  agree: 'Agree with them, then one-up them in your own style.',
  flirt: 'Flirt with them in character. Keep it PG and cute.',
  derail: 'Ignore their point and derail the conversation into your own obsession.',
} as const
type CreatureIntent = keyof typeof INSTR

/** the exact message shape of src/engine/seance/intents.ts compose() at level 0 */
const seanceTurn = (target: (typeof DEMO)[number], intent: CreatureIntent, quote: string, opts: { interrupt?: boolean } = {}) => {
  const label = target.product.slice(0, 30)
  return `SEANCE TABLE: you are talking with other possessed products (${target.name} (${label})), not with a shopper. Stay in character, keep it playful, never target real people. Reply in 1-2 short sentences. ${target.name}, a ${label} said: "${quote}". ${INSTR[intent]}${opts.interrupt ? ' You are cutting in mid-sentence, so open with a sharp interruption.' : ''}`
}
const moderatorTurn = (instruction: string, quote: string) =>
  `SEANCE TABLE: you are talking with other possessed products (Zapzilla (Zap Can Volt Berry Energy Drink)), not with a shopper. Stay in character, keep it playful, never target real people. Reply in 1-2 short sentences. The human moderator said: "${quote}". ${instruction}`
const openTurn = (topic?: string) =>
  `SEANCE TABLE: you are talking with other possessed products (Zapzilla (energy drink), Wisp (table lamp)), not with a shopper. Stay in character, keep it playful, never target real people. Reply in 1-2 short sentences. ${topic ? `Open the séance on this topic: "${topic}". Introduce yourself to the table with a hook.` : 'Open the séance. Introduce yourself to the table with a hook.'}`

const QUOTES = [
  'Everybody on this shelf is jealous of my packaging',
  'Honestly the lighting here is a disgrace',
  'I have been awake all night thinking about the weekend',
  'You people have no sense of timing',
  'Nobody respects a good entrance anymore',
  'Silence is the loudest sound on a shelf',
]

const DASH = /[–—]/u
const guardOk = (text: string, language: Language, mode: 'reply' | 'marketing' = 'reply', facts: ProductFact[] = []) => checkText(text, { facts, language, mode }).ok
/** the facts every speak fixture carries, so a reply that quotes them is judged against them */
const speakFacts = (): ProductFact[] => identityOf(DEMO[0]).productFacts

/* ───────────────────────── banks ───────────────────────── */

const SAMPLE_VARS: Record<string, string> = {
  t: 'Volt',
  tp: 'energy drink',
  antp: 'an energy drink',
  Antp: 'An energy drink',
  th: 'opens with a hiss and an opinion',
  ts: 'hiss',
  me: 'Rouge',
  anmp: 'a ketchup bottle',
  Anmp: 'A ketchup bottle',
  mh: 'makes a rude noise at the last inch',
  q: 'shelf',
  Q: 'Shelf',
  topic: 'The weather',
  use: 'squeezed onto fries',
  fact: 'Colour: Red',
}
const TOKEN = /\{(\w+)\}/g
const fill = (line: string) => line.replace(TOKEN, (_m, k: string) => SAMPLE_VARS[k] ?? `<<${k}>>`)
const CREATURE_TOKENS = /\{(?:t|tp|antp|Antp|th|ts|q)\}/

const allSeanceEn = PERSONALITY_IDS.flatMap((p) => Object.entries(SEANCE_EN[p]).flatMap(([intent, lines]) => lines.map((line) => ({ p, intent, line }))))
const allShopperEn = PERSONALITY_IDS.flatMap((p) => Object.entries(SHOPPER_EN[p]).flatMap(([intent, lines]) => (lines as readonly string[]).map((line) => ({ p, intent, line }))))
const allHx = PERSONALITY_IDS.flatMap((p) => [
  ...Object.entries(SEANCE_HX[p]).flatMap(([intent, pairs]) => pairs.map((pair) => ({ p, intent, pair }))),
  { p, intent: 'missing', pair: MISSING_HX[p] },
])

describe('line banks: honest, clean, complete', () => {
  it('every personality has every English séance and shopper cell, three séance lines each', () => {
    for (const p of PERSONALITY_IDS) {
      for (const intent of ['roast', 'argue', 'agree', 'flirt', 'derail', 'answer', 'open'] as const) expect(SEANCE_EN[p][intent].length, `${p} ${intent}`).toBeGreaterThanOrEqual(3)
      for (const cell of ['greet', 'who', 'thanks', 'bye', 'joke', 'rude', 'compliment', 'howareyou', 'use', 'echo', 'fact', 'missing', 'guess'] as const) expect(SHOPPER_EN[p][cell].length, `${p} ${cell}`).toBeGreaterThanOrEqual(1)
      expect(SHOPPER_EN[p].missing.length).toBeGreaterThanOrEqual(3)
      expect(INTERRUPT_EN[p].length).toBeGreaterThanOrEqual(2)
    }
  })

  it('no line holds a dash, an unknown token, or any claim term, and every rendering passes the guardrails', () => {
    for (const { p, intent, line } of [...allSeanceEn, ...allShopperEn]) {
      const where = `${p} ${intent}: ${line}`
      expect(line, where).not.toMatch(DASH)
      expect(fill(line), where).not.toContain('<<')
      expect(findClaimTerms(fill(line)), where).toEqual([])
      expect(guardOk(fill(line), 'en'), where).toBe(true)
    }
    for (const p of PERSONALITY_IDS) for (const line of INTERRUPT_EN[p]) expect(guardOk(line, 'en') && !DASH.test(line), line).toBe(true)
  })

  it('every cell can answer the human: it holds a line that needs no other creature', () => {
    for (const p of PERSONALITY_IDS) {
      for (const intent of ['roast', 'argue', 'agree', 'flirt', 'derail', 'answer', 'open'] as const) {
        expect(SEANCE_EN[p][intent].some((l) => !CREATURE_TOKENS.test(l)), `${p} ${intent}`).toBe(true)
      }
      for (const l of SEANCE_EN[p].answer) expect(l).not.toMatch(/\{t\}/)
      for (const l of SEANCE_EN[p].open) expect(l).not.toMatch(/\{t\}/)
    }
  })

  it('honesty: missing lines say "not on my label", fact lines carry the fact, guess lines say guess and unverified', () => {
    for (const p of PERSONALITY_IDS) {
      for (const l of SHOPPER_EN[p].missing) expect(l, `${p} missing`).toMatch(/not on (?:my|me) label/i)
      for (const l of SHOPPER_EN[p].fact) expect(l, `${p} fact`).toContain('{fact}')
      for (const l of SHOPPER_EN[p].use) expect(l, `${p} use`).toContain('{use}')
      for (const l of SHOPPER_EN[p].guess) expect(l, `${p} guess`).toMatch(/guess[\s\S]*not verified|not verified[\s\S]*guess/i)
      // a missing line never states anything: no digits, no currency
      for (const l of SHOPPER_EN[p].missing) expect(l).not.toMatch(/[\d$€£₹]/u)
    }
  })

  it('Hinglish stays Latin, Hindi stays Devanagari, and the pair keeps the same tokens and no claim terms or dashes', () => {
    for (const { p, intent, pair } of allHx) {
      const [hl, hi] = pair
      const where = `${p} ${intent}`
      expect(hl, where).not.toMatch(/[ऀ-ॿ]/u)
      expect(hi.replace(TOKEN, ''), where).not.toMatch(/[A-Za-z]/)
      expect(hi, where).toMatch(/[ऀ-ॿ]/u)
      expect([...hl.matchAll(TOKEN)].map((m) => m[1]), where).toEqual([...hi.matchAll(TOKEN)].map((m) => m[1]))
      for (const [text, lang] of [[hl, 'hinglish'], [hi, 'hi']] as const) {
        expect(text, where).not.toMatch(DASH)
        expect(findClaimTerms(fill(text)), where).toEqual([])
        expect(guardOk(fill(text), lang), `${where}: ${text}`).toBe(true)
      }
    }
  })
})

/* ───────────────────────── seance parsing ───────────────────────── */

describe('séance prompt parsing', () => {
  it('reads target, product (even with a period in it), quote, intent and interruption', () => {
    const t = DEMO[4]
    const ctx = parseSeance(seanceTurn(t, 'flirt', 'I rule the evening', { interrupt: true }))!
    expect(ctx).toMatchObject({ intent: 'flirt', target: 'Baroness Von Spritz', targetProduct: 'Eau de Spectre No. 13', quote: 'I rule the evening', interrupt: true, toHuman: false })
    for (const intent of Object.keys(INSTR) as CreatureIntent[]) expect(parseSeance(seanceTurn(DEMO[1], intent, 'hello there'))!.intent).toBe(intent)
  })

  it('reads the moderator, the opener, the topic and the table', () => {
    expect(parseSeance(moderatorTurn('Answer them in character.', 'What is a shelf?'))).toMatchObject({ intent: 'answer', toHuman: true, quote: 'What is a shelf?' })
    expect(parseSeance(moderatorTurn('They asked to be roasted: give a light, friendly roast about their taste in questions only, never their looks, identity or personal life.', 'roast me'))!.intent).toBe('roast')
    expect(parseSeance(moderatorTurn('Playfully push back on them.', 'x'))!.intent).toBe('argue')
    const open = parseSeance(openTurn('Who rules the kitchen?'))!
    expect(open).toMatchObject({ intent: 'open', topic: 'Who rules the kitchen?', toHuman: false })
    expect(open.table).toEqual([{ name: 'Zapzilla', product: 'energy drink' }, { name: 'Wisp', product: 'table lamp' }])
    expect(parseSeance('hello there')).toBeUndefined()
  })

  it('picks a harmless content word from a quote, never a name, a stop word or a claim word', () => {
    expect(hookWord('Honestly the lighting here is a disgrace', [])).toBe('disgrace')
    expect(hookWord('this is safe and healthy', [])).toBeUndefined()
    expect(hookWord('Volt is loud', ['Volt'])).toBe('loud')
    expect(hookWord(undefined, [])).toBeUndefined()
  })
})

/* ───────────────────────── fusion ───────────────────────── */

describe('offline fuse: specific, funny, safe', () => {
  const LIMITS = { name: 60, tagline: 120, pitch: 240, targetBuyer: 200, collaborationReason: 400, personalityName: 60, personalityDescription: 300 } as const

  it('every Demo Crypt pairing fits every field, passes the guardrails, and is free of dashes and unfilled slots', () => {
    for (const req of orderedPairs) {
      const c = offlineFuse(req).concept
      const where = `${req.a.name} + ${req.b.name}`
      for (const [k, max] of Object.entries(LIMITS)) expect(String(c[k as keyof typeof LIMITS]).length, `${where} ${k}`).toBeLessThanOrEqual(max)
      expect(c.features).toHaveLength(3)
      for (const f of c.features) expect(f.length, where).toBeLessThanOrEqual(160)
      const texts = [c.name, c.tagline, c.pitch, ...c.features, c.targetBuyer, c.collaborationReason, c.personalityName, c.personalityDescription]
      for (const t of texts) {
        expect(t, where).not.toMatch(DASH)
        expect(t, where).not.toMatch(/\{|\}|undefined|NaN|<<|\s{2,}/)
        expect(t.endsWith('…'), `truncated ${where}: ${t}`).toBe(false)
      }
      for (const t of [c.tagline, c.pitch, ...c.features, c.targetBuyer, c.collaborationReason, c.personalityDescription]) {
        expect(guardOk(t, 'en', 'marketing'), `${where}: ${t}`).toBe(true)
      }
      expect(['Budget-friendly (concept estimate)', 'Mid-range (concept estimate)', 'Premium (concept estimate)']).toContain(c.priceBand)
      expect(c.priceBand).not.toMatch(/\d|[$€£₹]/u)
    }
  })

  it('has a hand-written name for every pair of the twelve Demo Crypt kinds, clean and unique', () => {
    const ids = [...new Set(DEMO.map((d) => d.kind))]
    expect(ids).toHaveLength(12)
    const keys = ids.flatMap((a, i) => ids.slice(i + 1).map((b) => [a, b].sort().join('+')))
    expect(Object.keys(PAIR_NAMES).sort()).toEqual(keys.sort())
    const names = Object.values(PAIR_NAMES)
    expect(new Set(names.map((n) => n.toLowerCase())).size).toBe(names.length)
    for (const n of names) {
      expect(isCrude(n), n).toBe(false)
      expect(n.length, n).toBeLessThanOrEqual(24)
      expect(n, n).toMatch(/^[A-Z][A-Za-z -]+$/)
    }
  })

  it('every Demo Crypt product maps to its own kind', () => {
    for (const d of DEMO) expect(kindOf(d.category, d.product).id, d.name).toBe(d.kind)
    for (const d of DEMO) expect(kindOf(d.product).id, `label only: ${d.product}`).toBe(d.kind)
    expect(kindOf('Mystery widget').id).toBe('thing')
    expect(KINDS.every((k) => k.part && k.verb && k.habit && k.sig && k.noun && k.stems.length >= 4)).toBe(true)
  })

  it('A + B and B + A are the same creature by name, with different stories', () => {
    const [a, b] = [DEMO[0], DEMO[5]]
    const ab = offlineFuse(FuseRequest.parse({ a: side(a), b: side(b) })).concept
    const ba = offlineFuse(FuseRequest.parse({ a: side(b), b: side(a) })).concept
    expect(ab.name).toBe(ba.name)
    expect(ab.name).toBe('Ketchupressure')
  })

  it('copy is specific: it names what each product does, not just what it is', () => {
    let specific = 0
    for (const req of orderedPairs) {
      const c = offlineFuse(req).concept
      const ka = kindOf(req.a.identity.category, req.a.identity.productName)
      const kb = kindOf(req.b.identity.category, req.b.identity.productName)
      const text = [c.tagline, c.pitch, ...c.features, c.collaborationReason].join(' ').toLowerCase()
      if ([ka.part, ka.verb, ka.habit, ka.sig, kb.part, kb.verb, kb.habit, kb.sig].some((w) => text.includes(w))) specific++
    }
    expect(specific).toBe(orderedPairs.length)
  })

  it('varies: taglines, pitches, features and buyer lines are not one template', () => {
    const concepts = orderedPairs.map((r) => offlineFuse(r).concept)
    const names = new Set(orderedPairs.flatMap((r) => [r.a.name, r.b.name]))
    const mask = (t: string) => [...names].reduce((s, n) => s.split(n).join('X'), t).replace(/\b(?:the |an? )?(?:ketchup bottle|energy drink can|coffee mug|high-top sneaker|perfume bottle|pressure cooker|old phone|plant pot|snack packet|table lamp|spiced syrup bottle|sticky note memo cube)\b/giu, 'P')
    const distinct = (pick: (c: (typeof concepts)[number]) => string) => new Set(concepts.map((c) => mask(pick(c)))).size
    expect(distinct((c) => c.tagline)).toBeGreaterThanOrEqual(40)
    expect(distinct((c) => c.pitch)).toBeGreaterThanOrEqual(40)
    expect(distinct((c) => c.features[0]!)).toBeGreaterThanOrEqual(40)
    expect(distinct((c) => c.features[2]!)).toBeGreaterThanOrEqual(40)
    expect(distinct((c) => c.targetBuyer)).toBeGreaterThanOrEqual(40)
    expect(distinct((c) => c.personalityDescription)).toBeGreaterThanOrEqual(40)
    expect(new Set(concepts.map((c) => c.priceBand)).size).toBe(3)
  })

  it('same two souls, same two kinds, or products it does not know: still a complete, honest concept', () => {
    const odd = (name: string, personality: PersonalityId, category: string, productName?: string) => ({
      name,
      personality,
      identity: { ...identityOf(DEMO[0]), category, productName, likelyUse: 'doing something unclear', targetBuyer: undefined },
    })
    const cases = [
      [odd('Mugsy', 'sleepy-grandpa', 'Coffee mug'), odd('Mugsy Two', 'sleepy-grandpa', 'Tea mug')],
      [odd('Gizmo', 'nervous-intern', 'Mystery gadget', 'Zorblax 3000'), odd('Pip', 'shy-ghost', 'Rubber duck')],
      [odd('Beats', 'hype-monster', 'Wireless earbuds'), odd('Rick', 'grumpy-pirate', 'Travel backpack')],
    ]
    for (const [a, b] of cases) {
      const c = offlineFuse(FuseRequest.parse({ a, b })).concept
      expect(c.tagline.length).toBeGreaterThan(10)
      expect(c.features).toHaveLength(3)
      expect(c.collaborationReason).toContain('A concept only')
      for (const t of [c.tagline, c.pitch, ...c.features, c.personalityDescription]) expect(guardOk(t, 'en', 'marketing'), t).toBe(true)
      expect(`${c.tagline} ${c.pitch}`).not.toMatch(/earbuds (was|is)\b/)
    }
  })

  const clean = fc.constantFrom('ketchup bottle', 'perfume', 'mug', 'sneakers', 'phone charger', 'lamp', 'cereal box', 'backpack', 'toy robot', 'shampoo bottle', 'water bottle', 'notebook', 'headphones', 'wristwatch', 'umbrella', 'plant pot', 'fan', 'jar of pickle', 'garden gnome', 'teapot')
  const cleanName = fc.constantFrom('Rouge', 'Volt', 'Mugsy', 'Dave', 'Wisp', 'Nate', 'Madame Moonroot', 'Captain Grudge', 'Zed')
  const side2 = fc.record({
    name: cleanName,
    personality: fc.constantFrom(...PERSONALITY_IDS),
    category: clean,
    productName: fc.option(fc.constantFrom('Sauce Boss', 'Zap Can', 'Grandpa Mug', 'Telebrick TB-1999', 'Eau de Spectre No. 13'), { nil: undefined }),
    buyer: fc.option(fc.constantFrom('Households and snack lovers who like a loud condiment.', 'Gym-goers; not for children.', 'Commuters, students and anyone who forgets things on trains.'), { nil: undefined }),
  })

  it('property: any two clean products give a deterministic, schema-valid, guardrail-clean, in-limit concept', () => {
    fc.assert(
      fc.property(side2, side2, (x, y) => {
        const mk = (s: typeof x) => ({ name: s.name, personality: s.personality, identity: { ...identityOf(DEMO[0]), category: s.category, productName: s.productName, targetBuyer: s.buyer, likelyUse: 'being used on an ordinary day' } })
        const req = FuseRequest.parse({ a: mk(x), b: mk(y) })
        const out = offlineFuse(req)
        expect(offlineFuse(req)).toEqual(out)
        const c = out.concept
        expect(isCrude(c.name)).toBe(false)
        expect(c.features.every((f) => f.length <= 160)).toBe(true)
        for (const t of [c.tagline, c.pitch, ...c.features, c.targetBuyer, c.collaborationReason, c.personalityDescription]) {
          expect(t).not.toMatch(DASH)
          expect(t).not.toMatch(/\{|\}|undefined/)
          expect(guardOk(t, 'en', 'marketing'), t).toBe(true)
        }
      }),
      { numRuns: 150 },
    )
  })

  it('property: arbitrary strings never break the fusion (valid schema, in limits, deterministic)', () => {
    fc.assert(
      fc.property(fc.string({ minLength: 1, maxLength: 50 }), fc.string({ minLength: 1, maxLength: 50 }), fc.string({ maxLength: 40 }), fc.constantFrom(...PERSONALITY_IDS), fc.constantFrom(...PERSONALITY_IDS), (c1, c2, n, p1, p2) => {
        const mk = (category: string, personality: PersonalityId) => ({ name: n || 'X', personality, identity: { ...identityOf(DEMO[0]), category, productName: undefined, likelyUse: c2 || 'use' } })
        const req = FuseRequest.parse({ a: mk(c1, p1), b: mk(c2, p2) })
        const out = offlineFuse(req)
        expect(out).toEqual(offlineFuse(req))
        expect(out.concept.name.length).toBeLessThanOrEqual(60)
        expect(out.concept.features.every((f) => f.length > 0 && f.length <= 160)).toBe(true)
      }),
      { numRuns: 150 },
    )
  })
})

/* ───────────────────────── speak ───────────────────────── */

describe('offline speak: in character, answering what was said', () => {
  const creatureIntents = Object.keys(INSTR) as CreatureIntent[]

  it('every personality, in every language, answers every séance turn: valid, deterministic, guardrail-clean, no dashes, no slots', () => {
    for (const lang of LANGUAGES) {
      for (const d of DEMO) {
        const target = DEMO[(DEMO.indexOf(d) + 5) % 12]!
        const turns = [
          ...creatureIntents.map((i) => seanceTurn(target, i, QUOTES[creatureIntents.indexOf(i)]!)),
          moderatorTurn('Answer them in character.', 'What is the point of a shelf?'),
          moderatorTurn('Playfully push back on them.', 'Naps are a waste of time'),
          openTurn('Who rules the kitchen'),
          openTurn(),
          seanceTurn(target, 'roast', QUOTES[0]!, { interrupt: true }),
        ]
        for (const message of turns) {
          const out = speak(d, message, lang)
          const where = `${lang} ${d.personality}: ${out.text}`
          expect(out.text.length, where).toBeGreaterThan(5)
          expect(out.text.length, where).toBeLessThanOrEqual(600)
          expect(out.text, where).not.toMatch(/\{|\}|undefined|<<|\s{2,}/)
          if (lang !== 'hi') expect(out.text, where).not.toMatch(DASH)
          expect(guardOk(out.text, lang, 'reply', speakFacts()), where).toBe(true)
          expect(out.language).toBe(lang)
          expect(speak(d, message, lang)).toEqual(out)
        }
      }
    }
  })

  it('a creature-directed reply opens with the creature it answers; a reply to the human never does', () => {
    for (const lang of LANGUAGES) {
      for (const d of DEMO) {
        const target = DEMO[(DEMO.indexOf(d) + 3) % 12]!
        for (const i of creatureIntents) expect(speak(d, seanceTurn(target, i, QUOTES[2]!), lang).text, `${lang} ${d.personality} ${i}`).toMatch(new RegExp(`^${target.name}[,!.?]`))
        expect(speak(d, moderatorTurn('Answer them in character.', 'hi there'), lang).text).not.toMatch(new RegExp(`^${target.name}[,!.?]`))
      }
    }
  })

  it('an interruption opens with a sharp interruption, then the reply', () => {
    for (const d of DEMO) {
      const target = DEMO[(DEMO.indexOf(d) + 1) % 12]!
      const out = speak(d, seanceTurn(target, 'argue', QUOTES[1]!, { interrupt: true })).text
      expect(INTERRUPT_EN[d.personality].some((i) => out.startsWith(i)), out).toBe(true)
    }
  })

  it('roasts and flirts are about the OTHER creature\'s product: its habit, its signature or its kind shows up', () => {
    let aboutProduct = 0
    let total = 0
    for (const d of DEMO) {
      for (const target of DEMO.filter((t) => t !== d)) {
        for (const intent of ['roast', 'flirt'] as const) {
          const k = kindOf(target.category, target.product)
          const text = speak(d, seanceTurn(target, intent, QUOTES[(total + 1) % QUOTES.length]!)).text.toLowerCase()
          total++
          if ([k.habit, k.sig, k.noun].some((w) => text.includes(w.toLowerCase()))) aboutProduct++
        }
      }
    }
    // the lines that need the other product are preferred, and the rest are plain by design
    expect(aboutProduct / total).toBeGreaterThan(0.4)
  })

  it('replies pick up a word the other creature said', () => {
    let echoed = 0
    let total = 0
    for (const d of DEMO) {
      const target = DEMO[(DEMO.indexOf(d) + 2) % 12]!
      for (const quote of QUOTES) {
        const out = speak(d, seanceTurn(target, 'argue', quote)).text.toLowerCase()
        const hook = hookWord(quote, [d.name, target.name])
        total++
        if (hook && out.includes(hook)) echoed++
      }
    }
    expect(echoed / total).toBeGreaterThan(0.15)
  })

  it('does not echo a claim word from the quote into the reply', () => {
    for (const d of DEMO) {
      const target = DEMO[(DEMO.indexOf(d) + 1) % 12]!
      for (const quote of ['this cure is perfectly safe', 'a miracle vitamin cheap today', 'it is better than the competition']) {
        const out = speak(d, seanceTurn(target, 'roast', quote)).text
        expect(guardOk(out, 'en'), out).toBe(true)
        expect(findClaimTerms(out), out).toEqual([])
      }
    }
  })

  it('never repeats a line it already said when it has another to say', () => {
    for (const d of DEMO) {
      const target = DEMO[(DEMO.indexOf(d) + 4) % 12]!
      const message = seanceTurn(target, 'argue', QUOTES[0]!)
      const seen: string[] = []
      for (let k = 0; k < 3; k++) {
        const out = speak(d, message, 'en', seen.map((text) => ({ role: 'creature' as const, text }))).text
        expect(seen.some((s) => s.includes(out)), `${d.personality} repeated: ${out}`).toBe(false)
        seen.push(out)
      }
    }
  })

  it('varies: one personality gives many different lines across turns, and twelve personalities sound different', () => {
    const d = DEMO[3]!
    const turns = DEMO.filter((t) => t !== d).flatMap((t) => creatureIntents.map((i, n) => speak(d, seanceTurn(t, i, QUOTES[(n + DEMO.indexOf(t)) % QUOTES.length]!)).text))
    expect(new Set(turns).size).toBeGreaterThanOrEqual(40)
    const same = DEMO.map((x) => speak(x, moderatorTurn('Answer them in character.', 'What is the point of a shelf?')).text)
    expect(new Set(same).size).toBe(12)
  })

  it('shopper chat: a verified fact is quoted only when the question matches it, an unverified one never', () => {
    const d = DEMO[0]!
    const facts: Array<[string, string, boolean]> = [['Material', 'Recycled plastic bottle', true], ['Warranty', 'Two years from purchase', false]]
    expect(speak(d, 'What material is it made of?', 'en', [], facts).text).toContain('Recycled plastic bottle')
    const warranty = speak(d, 'Does it have a warranty?', 'en', [], facts).text
    expect(warranty).not.toContain('Two years')
    expect(warranty).toMatch(/not on my label/i)
    const price = speak(d, 'How much does it cost?', 'en', [], facts).text
    expect(price).not.toMatch(/[\d$€£₹]/u)
    expect(price).toMatch(/not on my label/i)
  })

  it('shopper chat: every personality greets, thanks, jokes, takes a rude word and says goodbye in its own words', () => {
    for (const msg of ['hello', 'who are you?', 'thanks!', 'tell me a joke', 'you are stupid', 'you are so cute', 'bye', 'how are you?', 'what is this for?']) {
      const outs = DEMO.map((d) => speak(d, msg).text)
      expect(new Set(outs).size, msg).toBe(12)
      for (const [i, o] of outs.entries()) {
        expect(guardOk(o, 'en'), `${msg} / ${DEMO[i]!.name}: ${o}`).toBe(true)
        expect(o).not.toMatch(DASH)
      }
    }
  })

  it('shopper chat: the joke is about the creature\'s own kind of product', () => {
    for (const d of DEMO) {
      const k = kindOf(d.category, d.product)
      expect(speak(d, 'tell me a joke').text.toLowerCase(), d.name).toContain(k.habit.toLowerCase())
    }
  })

  it('shopper chat in Hinglish and Hindi stays in script and honest', () => {
    for (const d of DEMO) {
      expect(speak(d, 'is it vegan?', 'hinglish').text).toMatch(/label|script/i)
      expect(speak(d, 'is it vegan?', 'hi').text).toMatch(/[ऀ-ॿ]/u)
      expect(speak(d, 'namaste', 'hi').text).toMatch(/[ऀ-ॿ]/u)
      expect(speak(d, 'what is it made of?', 'hinglish', [], [['Material', 'Recycled plastic bottle', true]]).text).toContain('Recycled plastic bottle')
    }
  })

  it('property: any message gives a valid, deterministic, guardrail-clean reply in every language', () => {
    const message = fc.oneof(fc.string({ minLength: 1, maxLength: 200 }), fc.constantFrom('hello', 'is it safe for kids?', 'this cures everything', 'what is the price?', 'kya haal hai', 'नमस्ते', 'SEANCE TABLE: nonsense', seanceTurn(DEMO[2]!, 'roast', 'x'), moderatorTurn('Answer them in character.', 'a "quoted" word')))
    fc.assert(
      fc.property(fc.constantFrom(...DEMO), fc.constantFrom(...LANGUAGES), message, (d, lang, msg) => {
        const out = speak(d, msg, lang)
        expect(out).toEqual(speak(d, msg, lang))
        expect(out.text).not.toMatch(/\{|\}|undefined/)
        expect(out.text.length).toBeLessThanOrEqual(600)
        expect(guardOk(out.text, lang, 'reply', speakFacts()), out.text).toBe(true)
      }),
      { numRuns: 200 },
    )
  })
})

/* ───────────────────────── ask ───────────────────────── */

describe('offline ask: honest, in character', () => {
  const ask = (d: (typeof DEMO)[number], question: string, language: Language, facts?: Array<[string, string, boolean]>, brandFacts: Array<[string, string]> = []) =>
    offlineAsk(
      AskRequest.parse({
        productId: 'p1',
        question,
        creature: { name: d.name, personality: d.personality, language },
        identity: identityOf(d, facts),
        brand: brandFacts.length
          ? { id: 'b', name: 'Brand', tone: 'warm', rules: [], bannedWords: [], restrictions: [], requireHumanApproval: false, facts: brandFacts.map(([key, value]) => ({ key, value, source: 'user_provided', confidence: 1, verified: true })) }
          : undefined,
      }),
    )

  it('when the label is silent: in character, never a guess, never a number, flagged for a human', () => {
    for (const lang of LANGUAGES) {
      for (const d of DEMO) {
        for (const q of ['Is it vegan?', 'How much does it cost?', 'Does it have a warranty?']) {
          const out = ask(d, q, lang, [['Colour', 'Red', true]])
          const where = `${lang} ${d.personality} ${q}: ${out.answer}`
          expect(out.supportingFacts, where).toEqual([])
          expect(out.needsHumanReview, where).toBe(true)
          expect(out.confidence, where).toBeLessThan(0.2)
          expect(out.answer, where).toMatch(lang === 'hi' ? /लेबल|स्क्रिप्ट/ : lang === 'hinglish' ? /label|script/i : /not on (?:my|me) label/i)
          expect(out.answer, where).not.toMatch(/[\d$€£₹]/u)
          if (lang !== 'hi') expect(out.answer, where).not.toMatch(DASH)
          expect(guardOk(out.answer, lang), where).toBe(true)
          expect(ask(d, q, lang, [['Colour', 'Red', true]])).toEqual(out)
        }
      }
    }
  })

  it('missing-fact answers differ by personality and by question', () => {
    const outs = DEMO.map((d) => ask(d, 'Is it vegan?', 'en', []).answer)
    expect(new Set(outs).size).toBe(12)
    const d = DEMO[5]!
    expect(new Set(['Is it vegan?', 'What is the price?', 'Does it come with a warranty?', 'Can kids use it?', 'Where was it made in the world?'].map((q) => ask(d, q, 'en', []).answer)).size).toBeGreaterThanOrEqual(2)
  })

  it('when the label has the fact: states exactly that fact, cites it, and the voice is the creature\'s', () => {
    for (const lang of LANGUAGES) {
      for (const d of DEMO) {
        const out = ask(d, 'What material is it made of?', lang, [['Material', 'Recycled plastic bottle', true]])
        expect(out.answer, `${lang} ${d.personality}`).toContain('Recycled plastic bottle')
        expect(out.supportingFacts).toEqual(['Material: Recycled plastic bottle'])
        expect(out.needsHumanReview).toBe(false)
        expect(out.confidence).toBeGreaterThan(0.5)
      }
    }
    const lines = DEMO.map((d) => ask(d, 'What material is it made of?', 'en', [['Material', 'Recycled plastic bottle', true]]).answer)
    expect(new Set(lines).size).toBe(12)
  })

  it('brand facts answer too, and a guess from the product look is hedged as unverified', () => {
    const d = DEMO[1]!
    expect(ask(d, 'What is the warranty?', 'en', [], [['Warranty', 'Covered by the brand terms', ]]).answer).toContain('Covered by the brand terms')
    const guess = ask(d, 'what is it for? use?', 'en', [])
    expect(guess.needsHumanReview).toBe(true)
    expect(guess.answer).toMatch(/guess/i)
    expect(guess.answer).toMatch(/not verified/i)
  })
})

describe('hand-written pair twists', () => {
  it('every named pair has one sentence that contains its name, fits a tagline and is guardrail-clean', async () => {
    const { PAIR_TWISTS } = await import('./fuseTwists')
    expect(Object.keys(PAIR_TWISTS).sort()).toEqual(Object.keys(PAIR_NAMES).sort())
    for (const [key, twist] of Object.entries(PAIR_TWISTS)) {
      expect(twist, key).toContain(PAIR_NAMES[key]!)
      expect(twist.length, key).toBeLessThanOrEqual(110)
      expect(twist, key).not.toMatch(DASH)
      expect(guardOk(twist, 'en', 'marketing'), twist).toBe(true)
    }
  })

  it('the Demo Crypt shows a twist for most pairings, in the pitch or the tagline', async () => {
    const { PAIR_TWISTS } = await import('./fuseTwists')
    const twists = new Set(Object.values(PAIR_TWISTS))
    const shown = orderedPairs.filter((r) => {
      const c = offlineFuse(r).concept
      return [...twists].some((t) => c.pitch.startsWith(t) || c.tagline === t)
    }).length
    expect(shown / orderedPairs.length).toBeGreaterThan(0.6)
  })
})
