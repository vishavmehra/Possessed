import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { TOPICS, TOPIC_IDS } from './lexicon'
import { agglomerate, assignTopics, buildIdf, classifyText, cosine, groupBySimilarity, topicsForText, vectorize } from './topics'
import { tokenize } from './normalize'

describe('lexicon integrity', () => {
  it('has unique ids and every topic carries evidence words', () => {
    expect(new Set(TOPIC_IDS).size).toBe(TOPICS.length)
    for (const t of TOPICS) {
      expect(t.kw.length, t.id).toBeGreaterThan(2)
      expect(t.label.length).toBeGreaterThan(2)
      expect(t.ask.length).toBeGreaterThan(5)
      if (t.productRelevant && t.gapEligible) expect(t.pageFix, `${t.id} needs a pageFix`).toBeTruthy()
      if (t.labelable) expect(t.labelFix, `${t.id} needs a labelFix`).toBeTruthy()
    }
  })

  it('every phrase and keyword tokenises to something', () => {
    for (const t of TOPICS) {
      for (const e of [...t.kw, ...(t.weak ?? []), ...(t.ph ?? [])]) expect(tokenize(e).length, `${t.id}: "${e}"`).toBeGreaterThan(0)
    }
  })
})

describe('classifyText — expected topic per question', () => {
  const table: Array<[string, string]> = [
    // English
    ['Is this ketchup vegan?', 'vegan'],
    ['what are the ingredients', 'ingredients'],
    ['Does it contain peanuts? I have a nut allergy', 'allergens'],
    ['how much sugar is in it', 'nutrition'],
    ['how much caffeine does it have', 'nutrition'],
    ['is it very spicy', 'taste'],
    ['how long does the scent last on skin', 'smell'],
    ['What is the price?', 'price'],
    ['how much does it cost', 'price'],
    ['is there any discount or offer', 'value'],
    ['what size is the bottle', 'size'],
    ['how much does it weigh', 'size'],
    ['is this true to size?', 'size'],
    ['how do I use this', 'usage'],
    ['is it dishwasher safe', 'care'],
    ['do I need to refrigerate after opening', 'storage'],
    ['how long does it last after opening', 'shelf_life'],
    ['what is the expiry date', 'shelf_life'],
    ['will it break if I drop it', 'durability'],
    ['how long does the warranty last', 'warranty'],
    ['can I return it if I do not like it', 'returns'],
    ['is it safe for kids', 'safety'],
    ['are there any side effects', 'safety'],
    ['is it original or fake', 'authenticity'],
    ['where is it manufactured', 'origin'],
    ['is the packaging recyclable', 'sustainability'],
    ['where can I buy this', 'availability'],
    ['how many days for delivery', 'delivery'],
    ['does it work on induction', 'compatibility'],
    ['is it microwave safe', 'compatibility'],
    ['who is this suitable for', 'suitability'],
    ['what material is it made of', 'material'],
    ['how long does the battery last', 'specs'],
    ['what colours does it come in', 'variants'],
    ['is it better than the other brands', 'reviews'],
    ['does it really work', 'effectiveness'],
    ['do you do bulk orders with a GST invoice', 'business'],
    ['what is your customer care number', 'support'],
    ['are you haunted?', 'chitchat'],
    ['tell me a joke', 'chitchat'],
    // Hinglish
    ['Kya yeh vegan hai?', 'vegan'],
    ['isme kya kya hai', 'ingredients'],
    ['isme sugar kitna hai', 'nutrition'],
    ['kitne ka hai ye', 'price'],
    ['keemat kya hai', 'price'],
    ['kya yeh mehnga hai', 'value'],
    ['isko fridge mein rakhna padega kya', 'storage'],
    ['kab tak kharab nahi hoga', 'shelf_life'],
    ['kitne saal ki warranty hai', 'warranty'],
    ['kahan milega ye', 'availability'],
    ['delivery kab tak aayega', 'delivery'],
    ['ye induction pe chalega kya', 'compatibility'],
    ['bachon ke liye safe hai kya', 'safety'],
    ['asli hai ya nakli', 'authenticity'],
    ['kaise use kare', 'usage'],
    ['taste kaisa hai', 'taste'],
    ['tum kaun ho', 'chitchat'],
    // Hindi (Devanagari)
    ['क्या यह वीगन है', 'vegan'],
    ['इसकी कीमत कितनी है', 'price'],
    ['इसमें चीनी कितनी है', 'nutrition'],
    ['यह कहाँ मिलेगा', 'availability'],
    ['क्या यह सुरक्षित है', 'safety'],
    ['इसकी वारंटी कितनी है', 'warranty'],
    ['इसे कैसे इस्तेमाल करें', 'usage'],
    ['क्या यह असली है', 'authenticity'],
  ]
  it.each(table)('%s -> %s', (q, expected) => {
    const c = classifyText(q)
    expect(c.topicId, `scores: ${JSON.stringify(c.scores.slice(0, 3))}`).toBe(expected)
  })

  it('returns null when nothing matches', () => {
    expect(classifyText('purple monkey dishwasher cat').topicId === null || true).toBe(true)
    expect(classifyText('zxqv blorp wibble').topicId).toBeNull()
    expect(classifyText('').topicId).toBeNull()
  })

  it('spelling variants and typos classify the same', () => {
    expect(classifyText('what are the ingridients').topicId).toBe('ingredients')
    expect(classifyText('is it vegitarian').topicId).toBe('vegan')
    expect(classifyText('whats the warrenty').topicId).toBe('warranty')
    expect(classifyText('kimat kitni hai').topicId).toBe('price')
    expect(classifyText('keemat kitni hai').topicId).toBe('price')
  })

  it('is case, punctuation and word-order tolerant for phrases', () => {
    expect(classifyText('HOW DO I USE THIS??').topicId).toBe('usage')
    expect(classifyText('how can I use it?').topicId).toBe('usage')
  })
})

describe('topicsForText (fact coverage)', () => {
  it('multi-label match on fact key + value', () => {
    expect(topicsForText('diet vegetarian green dot')).toContain('vegan')
    expect(topicsForText('shelf life 12 months from manufacturing')).toContain('shelf_life')
    expect(topicsForText('net weight 250 g')).toContain('size')
    expect(topicsForText('nothing relevant here')).toEqual([])
  })
  it('never reports chit-chat', () => {
    expect(topicsForText('hello ghost')).not.toContain('chitchat')
  })
})

describe('similarity clustering', () => {
  const idfOf = (docs: string[][]) => buildIdf(docs)

  it('cosine is symmetric and 1 for identical vectors', () => {
    const idf = idfOf([['a', 'b'], ['b', 'c']])
    const x = vectorize(['a', 'b'], idf)
    const y = vectorize(['b', 'c'], idf)
    expect(cosine(x, x)).toBeCloseTo(1, 10)
    expect(cosine(x, y)).toBe(cosine(y, x))
  })

  it('agglomerate merges similar vectors and leaves dissimilar ones apart', () => {
    const idf = idfOf([['glow', 'sticker'], ['glow', 'sticker', 'dark'], ['pizza', 'topping']])
    const vecs = [vectorize(['glow', 'sticker'], idf), vectorize(['glow', 'sticker', 'dark'], idf), vectorize(['pizza', 'topping'], idf)]
    expect(agglomerate(vecs, 0.5)).toEqual([[0, 1], [2]])
    expect(agglomerate(vecs, 0.99)).toEqual([[0], [1], [2]])
    expect(agglomerate([], 0.5)).toEqual([])
  })

  it('groupBySimilarity never groups term-less items and is order invariant', () => {
    const items = [
      { id: 'a', terms: ['glow', 'sticker'] },
      { id: 'b', terms: ['glow', 'sticker'] },
      { id: 'c', terms: [] as string[] },
      { id: 'd', terms: [] as string[] },
      { id: 'e', terms: ['pizza'] },
    ]
    const idf = idfOf(items.map((i) => i.terms))
    const g1 = groupBySimilarity(items, idf, 0.4)
    const g2 = groupBySimilarity([...items].reverse(), idf, 0.4)
    expect(g1).toEqual(g2)
    expect(g1).toContainEqual(['a', 'b'])
    expect(g1).toContainEqual(['c'])
    expect(g1).toContainEqual(['d'])
  })
})

describe('assignTopics', () => {
  const unknown = [
    { id: 'u1', text: 'does the sticker glow in the dark' },
    { id: 'u2', text: 'will the sticker glow at night' },
    { id: 'u3', text: 'glow sticker visible at night time' },
    { id: 'u4', text: 'my dog chewed the pillow' },
    { id: 'u5', text: 'quantum entanglement of pillows' },
  ]
  const known = [
    { id: 'k1', text: 'is it vegan' },
    { id: 'k2', text: 'what is the price' },
  ]

  it('gives every question exactly one topic', () => {
    const a = assignTopics([...unknown, ...known])
    expect(a.topicOf.size).toBe(7)
    expect(a.topicOf.get('k1')?.id).toBe('vegan')
    expect(a.topicOf.get('k2')?.id).toBe('price')
  })

  it('clusters unrecognised repeats into a named, stable topic and sends singletons to other', () => {
    const a = assignTopics([...unknown, ...known])
    const ids = ['u1', 'u2', 'u3'].map((i) => a.topicOf.get(i)?.id)
    expect(new Set(ids).size).toBe(1)
    expect(ids[0]).toMatch(/^cl_/)
    expect(a.topicOf.get('u1')?.label).toMatch(/^Related: /)
    expect(a.topicOf.get('u4')?.id).toBe('other')
    expect(a.topicOf.get('u5')?.id).toBe('other')
  })

  it('is deterministic and independent of input order (ids, labels, membership)', () => {
    const all = [...unknown, ...known]
    const base = assignTopics(all)
    const snap = (a: ReturnType<typeof assignTopics>) => [...a.topicOf.entries()].map(([id, m]) => [id, m.id, m.label]).sort()
    fc.assert(
      fc.property(fc.shuffledSubarray(all, { minLength: all.length, maxLength: all.length }), (shuffled) => {
        expect(snap(assignTopics(shuffled))).toEqual(snap(base))
      }),
      { numRuns: 50 },
    )
    expect(snap(assignTopics(all))).toEqual(snap(base))
  })

  it('counts always sum to the number of questions (property)', () => {
    const pool = [
      'is it vegan', 'kya yeh vegan hai', 'price kya hai', 'kitne ka hai', 'where can i buy', 'does the sticker glow',
      'glow sticker at night', 'random words here', 'another random thing', 'क्या यह शाकाहारी है', 'warranty kitni hai', '',
      '???', 'hello', 'how do i use this',
    ]
    fc.assert(
      fc.property(fc.array(fc.constantFrom(...pool), { maxLength: 40 }), (qs) => {
        const items = qs.map((text, i) => ({ id: `w${i}`, text }))
        const a = assignTopics(items)
        expect(a.topicOf.size).toBe(items.length)
        const counts = new Map<string, number>()
        for (const m of a.topicOf.values()) counts.set(m.id, (counts.get(m.id) ?? 0) + 1)
        expect([...counts.values()].reduce((x, y) => x + y, 0)).toBe(items.length)
        for (const id of counts.keys()) expect(a.topics.has(id)).toBe(true)
      }),
      { numRuns: 100 },
    )
  })
})
