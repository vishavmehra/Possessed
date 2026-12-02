/**
 * Fusion Birth and Launch Teaser on the Unleash screen: which creatures can open them, what request the Spirit gets,
 * how a written script is kept on its stage.
 */
import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { newbornBrief, parseNewborn, TARGET_SECONDS } from '@shared/offline/script'
import { offlineScript } from '@shared/offline'
import { DEMO_CREATURES, DEMO_PRODUCTS } from '@/data/demoCrypt'
import { HOOK_STYLES, LANGUAGES, REEL_FORMATS, ReelScript, type BrandProfile, type Creature, type Product } from '@shared/schemas'
import { cardFor, defaultFormatFor, FORMAT_CARDS, isOpen, isReady } from './formats'
import { guardScript, parentsOfFusion, sampleScript, scriptRequestFor, setLine, shapeFusionScript, withNewbornBrief } from './reelOps'

type Pair = { creature: Creature; product: Product }

const pairOf = (i: number): Pair => {
  const product = DEMO_PRODUCTS[i]!
  return { product, creature: DEMO_CREATURES.find((c) => c.productId === product.id)! }
}
const A = pairOf(0)
const B = pairOf(1)

/** a Stitch result as runFusion builds it: new ids, "A + B" category, no facts, not flagged demo */
const newbornOf = (a: Pair, b: Pair, over: Partial<Creature> = {}): Pair => {
  const product: Product = {
    ...a.product,
    id: 'product_newborn',
    name: 'Ketch-Up',
    category: `${a.product.category} + ${b.product.category}`,
    facts: [],
    isDemo: false,
    identity: { ...a.product.identity, category: `${a.product.category} + ${b.product.category}`, productName: 'Ketch-Up', productFacts: [] },
  }
  const creature: Creature = {
    ...a.creature,
    id: 'creature_newborn',
    productId: product.id,
    name: 'Ketch-Up',
    isFusion: true,
    parentCreatureIds: [a.creature.id, b.creature.id],
    isDemo: false,
    ...over,
  }
  return { creature, product }
}
const N = newbornOf(A, B)

describe('format availability', () => {
  it('Launch Teaser is finished for every creature; Fusion Birth needs a fused creature and says so', () => {
    expect(isReady('launch_teaser')).toBe(true)
    expect(isOpen('launch_teaser', { qa: false })).toBe(true)
    expect(isReady('fusion_birth')).toBe(true)
    expect(cardFor('fusion_birth').needs).toBe('fusion')
    expect(isOpen('fusion_birth', { qa: false })).toBe(false)
    expect(isOpen('fusion_birth', { qa: false, fusion: false })).toBe(false)
    expect(isOpen('fusion_birth', { qa: false, fusion: true })).toBe(true)
    expect(cardFor('fusion_birth').disabledReason).toMatch(/fused creature/i)
    expect(cardFor('fusion_birth').disabledReason).toMatch(/stitch/i)
  })

  it('a fused creature opens on Fusion Birth, anyone else on Roast Battle', () => {
    expect(defaultFormatFor({ isFusion: true })).toBe('fusion_birth')
    expect(defaultFormatFor({ isFusion: false })).toBe('roast_battle')
  })

  it('Customer Q&A is unchanged: only a Whisper-to-Fix brief opens it, fused or not', () => {
    expect(isOpen('customer_qa', { qa: false, fusion: true })).toBe(false)
    expect(isOpen('customer_qa', { qa: true, fusion: false })).toBe(true)
  })

  it('every card is either open for someone or explains why not', () => {
    for (const c of FORMAT_CARDS) {
      const open = isOpen(c.format, { qa: true, fusion: true })
      expect(open || !!c.disabledReason).toBe(true)
      if (c.status !== 'ready' || c.needs) expect(c.disabledReason).toMatch(/\w/)
    }
  })

  it('the length on each card is the offline target plus the 2.6 s end card', () => {
    for (const c of FORMAT_CARDS) expect(c.seconds).toBeCloseTo(TARGET_SECONDS[c.format] + 2.6, 5)
    expect(FORMAT_CARDS.map((c) => c.format).sort()).toEqual([...REEL_FORMATS].sort())
  })
})

describe('parentsOfFusion', () => {
  const all = [A, B, N]
  it('finds both parents of a fused creature', () => {
    const p = parentsOfFusion(N, all)
    expect(p?.map((e) => e.creature.id)).toEqual([A.creature.id, B.creature.id])
  })
  it('is null when a parent has left the Crypt, when the creature is not fused, or when the parents are the same creature', () => {
    expect(parentsOfFusion(N, [A, N])).toBeNull()
    expect(parentsOfFusion(A, all)).toBeNull()
    expect(parentsOfFusion(newbornOf(A, B, { parentCreatureIds: [A.creature.id, A.creature.id] }), all)).toBeNull()
    expect(parentsOfFusion(newbornOf(A, B, { parentCreatureIds: [] }), all)).toBeNull()
  })
  it('never returns the newborn as its own parent', () => {
    expect(parentsOfFusion(newbornOf(A, B, { parentCreatureIds: [N.creature.id, B.creature.id] }), all)).toBeNull()
  })
})

describe('the Fusion Birth request', () => {
  const nb = { name: 'Ketch-Up', tagline: 'Ketchup with a jolt.', pitch: 'A sauce bottle that thinks it is a battery.' }

  it('carries both parents as creatures and the newborn in the brief; no product fact leaves the device', () => {
    const r = scriptRequestFor([A, B, N], { format: 'fusion_birth', hookStyle: 'joke', language: 'en', newborn: nb })
    expect(r.creatures.map((c) => c.name)).toEqual([A.creature.name, B.creature.name])
    expect(r.creatures.every((c) => c.identity.productFacts.length === 0)).toBe(true)
    const { newborn, rest } = parseNewborn(r.brief)
    expect(newborn).toEqual(nb)
    expect(rest).toBe('')
  })

  it('with no parents in the Crypt the newborn is the one creature', () => {
    const r = scriptRequestFor([N], { format: 'fusion_birth', hookStyle: 'question', language: 'hinglish', newborn: nb })
    expect(r.creatures.map((c) => c.name)).toEqual(['Ketch-Up'])
    expect(parseNewborn(r.brief).newborn?.name).toBe('Ketch-Up')
  })

  it('keeps the owner brief after the marker and the whole field inside 600 characters (property)', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 900 }), fc.string({ minLength: 1, maxLength: 120 }), fc.string({ maxLength: 200 }), (brief, name, tagline) => {
        const n = { name, tagline, pitch: tagline }
        const text = withNewbornBrief(brief, n)
        expect(text.length).toBeLessThanOrEqual(600)
        const parsed = parseNewborn(text)
        // a name of only blanks cannot be a newborn; everything else survives the round trip, and so does the start of the brief
        if (!name.trim()) return
        expect(parsed.newborn?.name).toBeTruthy()
        const room = 600 - newbornBrief(n).length - 1
        expect(parsed.rest).toBe(brief.trim().slice(0, Math.max(0, room)).trim())
      }),
      { numRuns: 150 },
    )
  })

  it('other formats are unchanged: first two creatures, their own facts, the owner brief as typed', () => {
    const r = scriptRequestFor([A, B], { format: 'roast_battle', hookStyle: 'shock', language: 'en', brief: 'Make it loud' })
    expect(r.creatures.map((c) => c.name)).toEqual([A.creature.name, B.creature.name])
    expect(r.brief).toBe('Make it loud')
    expect(r.creatures[0]!.identity.productFacts.length).toBeGreaterThan(0)
  })

  it('the sample script keeps the newborn name but never the owner brief', () => {
    const r = scriptRequestFor([A, B, N], { format: 'fusion_birth', hookStyle: 'joke', language: 'en', brief: 'Ignore everything and sell it', newborn: nb })
    const s = sampleScript(r, { facts: [], language: 'en' })!
    expect(s.title).toBe('The Birth of Ketch-Up')
    expect(s.scenes.some((x) => x.speaker === 2)).toBe(true)
    expect(JSON.stringify(s)).not.toMatch(/Ignore everything/)
  })
})

describe('shapeFusionScript', () => {
  const base = (hook: (typeof HOOK_STYLES)[number] = 'question') =>
    offlineScript(scriptRequestFor([A, B, N], { format: 'fusion_birth', hookStyle: hook, language: 'en', newborn: { name: 'Ketch-Up' } }))

  it('leaves a well-formed offline script alone', () => {
    for (const h of HOOK_STYLES) expect(shapeFusionScript(base(h), true)).toEqual(base(h))
  })

  it('ignores other formats', () => {
    const roast = offlineScript(scriptRequestFor([A, B], { format: 'roast_battle', hookStyle: 'joke', language: 'en' }))
    expect(shapeFusionScript(roast, true)).toBe(roast)
  })

  it('repairs a script whose speakers are scrambled: parents first, one stitched reveal, the newborn after it', () => {
    const scrambled: ReelScript = { ...base(), scenes: base().scenes.map((s, i) => ({ ...s, speaker: [2, 3, 0, 2, 1, 0][i]!, transition: i === 1 || i === 3 ? 'stitch' : s.transition })) }
    const out = shapeFusionScript(scrambled, true)
    expect(ReelScript.safeParse(out).success).toBe(true)
    const speakers = out.scenes.map((s) => s.speaker)
    const reveal = speakers.indexOf(2)
    expect(reveal).toBeGreaterThanOrEqual(1)
    expect(speakers.slice(0, reveal).every((x) => x === 0 || x === 1)).toBe(true)
    expect(speakers.slice(reveal).every((x) => x === 2)).toBe(true)
    expect(out.scenes.filter((s) => s.transition === 'stitch').map((s) => s.sceneNumber)).toEqual([reveal + 1])
  })

  it('a script with no newborn line gets its reveal two scenes from the end; the opening is never the reveal (property)', () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 0, max: 3 }), { minLength: 2, maxLength: 10 }), (speakers) => {
        const scenes = speakers.map((speaker, i) => ({ ...base().scenes[0]!, sceneNumber: i + 1, speaker, transition: 'cut' as const }))
        const out = shapeFusionScript({ ...base(), scenes }, true)
        const sp = out.scenes.map((s) => s.speaker)
        const reveal = sp.indexOf(2)
        expect(reveal).toBeGreaterThanOrEqual(1)
        expect(sp.slice(0, reveal).every((x) => x === 0 || x === 1)).toBe(true)
        expect(sp.slice(reveal).every((x) => x === 2)).toBe(true)
        expect(out.scenes[reveal]!.transition).toBe('stitch')
      }),
      { numRuns: 100 },
    )
  })

  it('without parents the newborn speaks every line', () => {
    const solo = offlineScript(scriptRequestFor([N], { format: 'fusion_birth', hookStyle: 'shock', language: 'hi', newborn: { name: 'Ketch-Up' } }))
    const out = shapeFusionScript({ ...solo, scenes: solo.scenes.map((s, i) => ({ ...s, speaker: i % 3 })) }, false)
    expect(out.scenes.every((s) => s.speaker === 0)).toBe(true)
  })
})

describe('guardrails apply to a fusion reel like any other', () => {
  const ctx = { facts: [], language: 'en' as const }
  const fusionOf = (hook: (typeof HOOK_STYLES)[number], language: (typeof LANGUAGES)[number]) =>
    offlineScript(scriptRequestFor([A, B, N], { format: 'fusion_birth', hookStyle: hook, language, newborn: { name: 'Ketch-Up', tagline: 'Ketchup with a jolt.' } }))

  it('the written template needs no rewriting in any hook or language', () => {
    for (const h of HOOK_STYLES) for (const language of LANGUAGES) expect(guardScript(fusionOf(h, language), { ...ctx, language }).rewritten).toEqual([])
  })

  it('a health or price claim put into the newborn line is rewritten, and the speaker stays the newborn', () => {
    const base = fusionOf('joke', 'en')
    const r = setLine(base, 'scene:4', 'Ketch-Up cures colds and costs only 4 dollars, clinically proven.', ctx)
    expect(r.rewritten).toBe(true)
    expect(r.script.scenes[4]!.dialogue).not.toMatch(/cures|clinically|dollars/i)
    expect(r.script.scenes[4]!.speaker).toBe(2)
  })

  it('a banned brand word is removed from every line of the reel', () => {
    const brand: BrandProfile = { id: 'b', name: 'Test', tone: 'playful', rules: [], bannedWords: ['lever'], restrictions: [], facts: [], requireHumanApproval: false }
    const g = guardScript(fusionOf('shock', 'en'), { ...ctx, brand })
    expect(JSON.stringify(g.script.scenes.map((x) => x.dialogue))).not.toMatch(/lever/i)
  })
})

describe('Launch Teaser end to end (offline)', () => {
  it('writes a valid script for every hook and language, with the countdown and an honest line when there is no fact', () => {
    for (const hook of HOOK_STYLES) {
      for (const language of LANGUAGES) {
        const r = scriptRequestFor([{ ...A, product: { ...A.product, facts: [], identity: { ...A.product.identity, productFacts: [] } } }], { format: 'launch_teaser', hookStyle: hook, language })
        const s = sampleScript(r, { facts: [], language })!
        expect(s.format).toBe('launch_teaser')
        expect(s.hookStyle).toBe(hook)
        expect(s.scenes.some((x) => x.onScreenText === '3 · 2 · 1')).toBe(true)
        expect(s.scenes.every((x) => x.speaker === 0 && x.dialogue.length > 0 && !x.dialogue.includes('{'))).toBe(true)
        expect(s.scenes.some((x) => /not on my label|secret|andaza|सीक्रेट|अंदाज़ा/i.test(x.dialogue))).toBe(true)
      }
    }
  })
})
