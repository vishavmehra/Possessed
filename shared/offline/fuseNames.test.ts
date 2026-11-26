import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { FuseRequest } from '../schemas'
import type { PersonalityId } from '../schemas'
import { CRUDE_FRAGMENTS, isCrude, offlineFuse, portmanteau } from './fuse'
import { makeRng } from './rng'

/** the Demo Crypt line-up (product label, category, personality), copied so shared/ never imports from src/ */
const DEMO: { name: string; product: string; category: string; use: string; buyer: string; personality: PersonalityId }[] = [
  { name: 'Madame Squeez', product: 'Sauce Boss Tomato Ketchup', category: 'Ketchup bottle', use: 'Squeezed onto fries, sandwiches and anything that needs more drama.', buyer: 'Households and snack lovers who like a loud condiment.', personality: 'dramatic-diva' },
  { name: 'Zapzilla', product: 'Zap Can Volt Berry Energy Drink', category: 'Energy drink can', use: 'A cold can to drink when you need a loud pick-me-up.', buyer: 'Adults who want a flavoured energy drink; not for children.', personality: 'hype-monster' },
  { name: 'Grandpa Brewster', product: 'Grandpa Mug', category: 'Coffee mug', use: 'Holding a very patient cup of coffee or tea.', buyer: 'Gift buyers and anyone who calls a nap "resting my eyes".', personality: 'sleepy-grandpa' },
  { name: 'Deadlift Dave', product: 'Gravehopper High-Top', category: 'High-top sneaker', use: 'Everyday wear and gym days.', buyer: 'Gym-goers and streetwear fans.', personality: 'gym-bro' },
  { name: 'Baroness Von Spritz', product: 'Eau de Spectre No. 13', category: 'Perfume bottle', use: 'A spritz of fragrance for evenings out.', buyer: 'Fragrance lovers who like a dramatic, dark bottle.', personality: 'royal-snob' },
  { name: 'Raj Seeti', product: 'Dhamaka Deluxe 5L Pressure Cooker', category: 'Pressure cooker', use: 'Cooking rice, dal and curries quickly under pressure.', buyer: 'Home cooks and family kitchens.', personality: 'bollywood-hero' },
  { name: 'Uncle Static', product: 'Telebrick TB-1999', category: 'Old phone', use: 'Calls and texts on a simple candy-bar handset.', buyer: 'Retro-tech fans and people who miss antennas.', personality: 'conspiracy-uncle' },
  { name: 'Madame Moonroot', product: 'Moonwell Oracle Planter', category: 'Plant pot', use: 'Growing a snake plant on a shelf or windowsill.', buyer: 'Plant owners who like celestial decor.', personality: 'cosmic-oracle' },
  { name: 'Crispin Cruel', product: 'Gloomies Sour Cream & Existential Dread', category: 'Snack packet', use: 'A crunchy sour cream and onion snack.', buyer: 'Snackers who enjoy a bit of attitude.', personality: 'savage-critic' },
  { name: 'Wisp', product: 'Dimly Nightlight No. 7', category: 'Table lamp', use: 'A soft glow on a bedside table or shelf.', buyer: 'People who like a warm, quiet room.', personality: 'shy-ghost' },
  { name: 'Captain Grudge', product: "Captain Grudge's Spiced Molasses Syrup", category: 'Spiced syrup bottle', use: 'Poured over pancakes, porridge or ice cream.', buyer: 'Home cooks who like a pirate-themed pantry.', personality: 'grumpy-pirate' },
  { name: 'Nervous Nate', product: 'Stuck-Up Memo Cube', category: 'Sticky note memo cube', use: 'Jotting reminders and sticking them everywhere.', buyer: 'Students, interns and desk workers.', personality: 'nervous-intern' },
]

const side = (d: (typeof DEMO)[number]) => ({
  name: d.name,
  personality: d.personality,
  identity: {
    productName: d.product,
    category: d.category,
    likelyUse: d.use,
    targetBuyer: d.buyer,
    colors: ['#cc2222'],
    visualDescription: d.category,
    productFacts: [],
    confidence: 0.8,
    faceAnchor: { x: 0.5, y: 0.5, scale: 0.4 },
    defaultPersonality: d.personality,
  },
})

const allPairs = () => DEMO.flatMap((a) => DEMO.filter((b) => b !== a).map((b) => FuseRequest.parse({ a: side(a), b: side(b) })))

describe('offline fuse names and concept copy over the Demo Crypt', () => {
  it('no generated name contains a crude fragment, in either slot order', () => {
    for (const req of allPairs()) {
      const { name } = offlineFuse(req).concept
      expect(isCrude(name), `${req.a.name} + ${req.b.name} -> ${name}`).toBe(false)
    }
  })

  it('the denylist catches the blends that shipped before it existed', () => {
    for (const bad of ['Ketasses', 'Nigandpa', 'Grandick', 'Granduck', 'Grasses']) expect(isCrude(bad)).toBe(true)
    for (const ok of ['Ketcergy', 'Specight', 'Ketchell', 'Gralight']) expect(isCrude(ok)).toBe(false)
    expect(CRUDE_FRAGMENTS.every((f) => f === f.toLowerCase())).toBe(true)
  })

  it('portmanteau never returns a crude name for any pair of letters', () => {
    const word = fc.stringMatching(/^[a-z]{3,12}$/)
    fc.assert(
      fc.property(word, word, fc.string(), (x, y, seed) => {
        expect(isCrude(portmanteau(x, y, makeRng('names', seed)))).toBe(false)
      }),
      { numRuns: 400 },
    )
  })

  it('concept copy reads cleanly: no dashes, no ". and" joins, no empty or doubled spaces, no unfilled slots', () => {
    for (const req of allPairs()) {
      const c = offlineFuse(req).concept
      const texts = [c.name, c.tagline, c.pitch, ...c.features, c.targetBuyer, c.collaborationReason, c.personalityName, c.personalityDescription]
      for (const t of texts) {
        expect(t, t).not.toMatch(/[\u2013\u2014]/u)
        expect(t, t).not.toMatch(/\. and\b|undefined|\{|\}|\s{2,}|\.\.|,,/u)
        expect(t.length).toBeGreaterThan(0)
        expect(t.endsWith('\u2026'), `truncated: ${t}`).toBe(false)
      }
      expect(c.collaborationReason).toContain('A concept only')
    }
  })

  it('the demo pairs get a spread of taglines, pitches and buyer lines, not one template', () => {
    const concepts = allPairs().map((r) => offlineFuse(r).concept)
    const distinct = (pick: (c: (typeof concepts)[number]) => string) => new Set(concepts.map((c) => pick(c).replace(/[A-Z][\w' -]+/gu, 'X'))).size
    expect(distinct((c) => c.tagline)).toBeGreaterThanOrEqual(8)
    expect(distinct((c) => c.pitch)).toBeGreaterThanOrEqual(5)
    expect(distinct((c) => c.features[2])).toBeGreaterThanOrEqual(5)
    expect(distinct((c) => c.targetBuyer)).toBeGreaterThanOrEqual(4)
  })

  it('articles agree, the seam joke is rationed, and a "; not for" clause never survives', () => {
    for (const req of allPairs()) {
      const c = offlineFuse(req).concept
      const fields = [c.tagline, c.pitch, ...c.features, c.targetBuyer, c.collaborationReason, c.personalityDescription]
      for (const t of fields) {
        expect(t, t).not.toMatch(/\ba [aeiou]/iu)
        expect(t, t).not.toContain(';')
      }
      const seams = [c.tagline, c.pitch, c.features[2], c.collaborationReason, c.personalityDescription].filter((t) => /seam/iu.test(t))
      expect(seams.length, `${c.name}: ${seams.join(' | ')}`).toBeLessThanOrEqual(2)
    }
  })

  it('names stay varied and avoid the safe-constant fallback for the Demo Crypt', () => {
    const names = allPairs().map((r) => offlineFuse(r).concept.name)
    expect(new Set(names).size).toBeGreaterThanOrEqual(100)
    expect(names.filter((n) => n === 'Hexling').length).toBeLessThanOrEqual(2)
    expect(names.filter((n) => /ses$/iu.test(n))).toEqual([])
    // only pairs where BOTH parent words hold a crude fragment (nightlight, molasses, stuck) reach the "ling" fallback
    expect(names.filter((n) => /ling$/iu.test(n)).length).toBeLessThanOrEqual(10)
  })

  it('is deterministic for the same pair', () => {
    const [req] = allPairs()
    expect(offlineFuse(req!)).toEqual(offlineFuse(req!))
  })
})
