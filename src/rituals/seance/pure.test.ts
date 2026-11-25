import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import type { Creature, Product } from '@shared/schemas'
import { createSeance, visibleText } from '@/engine/seance'
import { makeCreature, makeSession } from '@/engine/seance/testkit'
import { COPY, allCopyStrings, beginDisabledReason, endDisabledReason, intentLabel, meantLabel, mouthLabel, roundEndCopy, sourceLabel, statusLabel, tableStatusLine, transportAction, transportLabel, seatedCount, tableLabel, seatAria } from './copy'
import { SLOT_COUNT, emptySlots, occupantSlots, seatBox, seatLayout } from './seatLayout'
import { isInterrupted } from './cutState'
import { DEMO_TRIO, parseRemembered, resolveTable, type CryptLike } from './resolveTable'
import { initialStage, stageReducer, type PopView, type VoiceMeta } from './stageState'
import { transcriptToText } from './transcriptExport'

/* ───────────────────────── copy ───────────────────────── */
describe('copy', () => {
  it('has no em dash or en dash in any UI string', () => {
    const all = [
      ...allCopyStrings(),
      ...(['max-turns', 'cancelled', 'ended', 'not-enough-speakers', 'rate-limited', 'errors', 'transcript-full', 'busy'] as const).map((r) => roundEndCopy(r, 3)),
      COPY.notes.skipped(['a', 'b']),
      COPY.notes.unknownLink(1),
      COPY.notes.unknownLink(3),
      tableStatusLine(3, 4, 'Waiting'),
      meantLabel('flirt'),
      transportLabel('convene', true),
      seatedCount(3),
      tableLabel(3),
      seatAria('X', 'Y', 'speaking'),
      ...(['audio-aligned', 'boundary-anchored', 'estimated'] as const).map((q) => mouthLabel(q, false) ?? ''),
    ]
    expect(all.length).toBeGreaterThan(60)
    for (const s of all) expect(s, s).not.toMatch(/[–—]/)
  })

  it('labels every source honestly (AC10)', () => {
    expect(sourceLabel({ source: 'offline' })).toBe('Offline spirit')
    expect(sourceLabel({ source: 'fallback' })).toBe('Canned line (the spirit failed)')
    expect(sourceLabel({ source: 'refusal' })).toBe('In-character refusal')
    expect(sourceLabel({ source: 'live', moderation: { action: 'rewritten', reasons: [] } })).toBe('Guardrail rewrote this')
    expect(sourceLabel({ source: 'cache' })).toBe('Cached')
    expect(sourceLabel({ source: 'live' })).toBe('Live')
  })

  it('keeps one stable transport action per state', () => {
    expect(transportAction('idle', false)).toBe('begin')
    expect(transportAction('running', false)).toBe('pause')
    expect(transportAction('paused', false)).toBe('resume')
    expect(transportAction('idle', true)).toBe('again')
    expect(transportAction('ended', true)).toBe('convene')
    expect(transportLabel('begin')).toBe('Begin the séance')
    expect(transportLabel('again')).toBe('Light it again')
  })

  it('explains why Begin is disabled', () => {
    expect(beginDisabledReason({ seated: 1, unhushed: 1, status: 'idle' })).toBe(COPY.transport.needTwo)
    expect(beginDisabledReason({ seated: 3, unhushed: 1, status: 'idle' })).toBe(COPY.transport.needTwoVoices)
    expect(beginDisabledReason({ seated: 3, unhushed: 3, status: 'ended' })).toBe(COPY.transport.endedReason)
    expect(beginDisabledReason({ seated: 2, unhushed: 2, status: 'idle' })).toBeUndefined()
  })

  it('labels offline intents as what the line was MEANT to do, never as an outcome (m8)', () => {
    expect(meantLabel('flirt')).toBe('Meant to: flirt')
    expect(meantLabel('agree')).toBe('Meant to: agree')
    expect(meantLabel(undefined)).toBe('')
    for (const i of ['argue', 'flirt', 'roast', 'agree', 'derail', 'open', 'answer'] as const) {
      expect(meantLabel(i)).toBe(`Meant to: ${i}`)
      expect(meantLabel(i)).not.toBe(intentLabel(i))
    }
  })

  it('builds the one-line table status (m11) with a middle dot and no dash', () => {
    expect(tableStatusLine(3, 4, 'Waiting')).toBe('3/4 seated \u00b7 Waiting')
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 4 }), fc.constantFrom('idle', 'running', 'paused', 'ended'), fc.boolean(), (n, status, over) => {
        const s = tableStatusLine(n, 4, statusLabel(status, over))
        expect(s).toMatch(new RegExp(`^${n}/4 seated \\u00b7 `))
        expect(s).not.toMatch(/[–—]/)
      }),
    )
  })

  it('shortens only the convene label and gives End a reason when there is nothing to end (M11, m5)', () => {
    expect(transportLabel('convene', true)).toBe('New séance')
    expect(transportLabel('convene')).toBe('Convene a new séance')
    expect(transportLabel('begin', true)).toBe('Begin')
    expect(transportLabel('again', true)).toBe('Again')
    expect(endDisabledReason('idle', 0)).toBe('Nothing to end yet.')
    expect(endDisabledReason('idle', 1)).toBeUndefined()
    expect(endDisabledReason('running', 0)).toBeUndefined()
    expect(endDisabledReason('paused', 1)).toBeUndefined()
    expect(endDisabledReason('ended', 3)).toBe(COPY.moderator.ended)
  })

  it('says the mouth is paced when it is not audio-synchronised', () => {
    expect(mouthLabel('estimated', false)).toBe('Mouth: paced by text')
    expect(mouthLabel('audio-aligned', false)).toBe('Mouth: audio-aligned')
    expect(mouthLabel('boundary-anchored', false)).toBe('Mouth: word-anchored')
    expect(mouthLabel('estimated', true)).toBe('Captions only')
    expect(mouthLabel(undefined, false)).toBeUndefined()
  })
})

/* ───────────────────────── seat layout ───────────────────────── */
describe('seatLayout', () => {
  const ids = (n: number) => Array.from({ length: n }, (_, i) => `c${i}`)

  it('occupants + empty chairs always fill four slots, without overlap', () => {
    for (let n = 0; n <= 4; n++) {
      const occ = occupantSlots(n)
      const empty = emptySlots(n)
      expect(occ.length).toBe(n)
      expect(new Set([...occ, ...empty]).size).toBe(SLOT_COUNT)
    }
  })

  it('keeps every seat box inside the stage and clear of its neighbours (n=0..4, any active seat, 16:10 to 4:3)', () => {
    for (const aspect of [1.6, 1.33, 2.2]) {
      for (let n = 0; n <= 4; n++) {
        for (const active of [null, ...ids(n)]) {
          const boxes = seatLayout(ids(n), active).map((p) => seatBox(p, aspect))
          for (const b of boxes) {
            expect(b.l).toBeGreaterThanOrEqual(0)
            expect(b.r).toBeLessThanOrEqual(100)
            expect(b.t).toBeGreaterThanOrEqual(0)
            expect(b.b).toBeLessThanOrEqual(100)
          }
          const sorted = [...boxes].sort((x, y) => x.l - y.l)
          for (let i = 1; i < sorted.length; i++) expect(sorted[i]!.l).toBeGreaterThanOrEqual(sorted[i - 1]!.r)
        }
      }
    }
  })

  it('scales the active speaker at least 1.12x the others and lifts it in z', () => {
    const p = seatLayout(ids(4), 'c2')
    const active = p.find((x) => x.id === 'c2')!
    for (const o of p.filter((x) => x.id !== 'c2')) {
      expect(active.scale / o.scale).toBeGreaterThanOrEqual(1.12)
      expect(active.z).toBeGreaterThan(o.z)
      expect(o.opacity).toBeGreaterThanOrEqual(0.85)
    }
    expect(seatLayout(ids(3), null).every((x) => x.scale === 1 && x.opacity === 1)).toBe(true)
  })

  it('leans bubbles inward at the edges', () => {
    const p = seatLayout(ids(4), null)
    expect(p[0]!.align).toBe('left')
    expect(p[3]!.align).toBe('right')
    expect(p[1]!.align).toBe('center')
  })
})

/* ───────────────────────── resolveTable ───────────────────────── */
const fakeCreature = (id: string): Creature => ({ id, productId: `p_${id}`, name: id }) as unknown as Creature
const fakeProduct = (id: string): Product => ({ id: `p_${id}` }) as unknown as Product
const crypt = (ids: string[]): CryptLike => ({ creatures: ids.map(fakeCreature), products: Object.fromEntries(ids.map((i) => [`p_${i}`, fakeProduct(i)])) })

describe('resolveTable', () => {
  const demo = crypt([...DEMO_TRIO, 'a', 'b', 'c', 'd', 'e'])

  it('honours ?with= in order, skips unknown ids with a notice, caps at four', () => {
    const r = resolveTable({ with: 'a,nope,b,c,d,e' }, demo, null)
    expect(r.source).toBe('query')
    expect(r.ids).toEqual(['a', 'b', 'c', 'd'])
    expect(r.notices.join(' ')).toContain('nope')
    expect(r.notices.join(' ')).toContain('seats four')
  })

  it('falls back remembered, then the demo trio, then the first Crypt creatures', () => {
    expect(resolveTable({}, demo, { ids: ['b', 'c'], topic: 'x' }).ids).toEqual(['b', 'c'])
    expect(resolveTable({}, demo, { ids: ['b'] }).source).toBe('demo')
    expect(resolveTable({}, demo, null).ids).toEqual([...DEMO_TRIO])
    expect(resolveTable({}, crypt(['x', 'y', 'z', 'w']), null)).toMatchObject({ source: 'crypt', ids: ['x', 'y', 'z'] })
    expect(resolveTable({}, crypt([]), null).ids).toEqual([])
  })

  it('clamps turns, trims the topic and de-duplicates ids', () => {
    expect(resolveTable({ turns: '99' }, demo, null).turns).toBe(8)
    expect(resolveTable({ turns: '0' }, demo, null).turns).toBe(1)
    expect(resolveTable({ turns: 'x' }, demo, null).turns).toBeUndefined()
    expect(resolveTable({ topic: ' '.repeat(3) + 'a'.repeat(300) }, demo, null).topic.length).toBe(140)
    expect(resolveTable({ with: 'a,a,b' }, demo, null).ids).toEqual(['a', 'b'])
  })

  it('falls back to the demo trio with one honest notice when every linked id is unknown', () => {
    const r = resolveTable({ with: 'nope' }, demo, { ids: ['b', 'c'] })
    expect(r.source).toBe('demo')
    expect(r.ids).toEqual([...DEMO_TRIO])
    expect(r.notices).toEqual(['1 creature from the link is not in your Crypt. The demo table is seated instead.'])
    expect(resolveTable({ with: 'x, y ,x' }, demo, null).notices).toEqual(['2 creatures from the link are not in your Crypt. The demo table is seated instead.'])
    // some good ids: the old per-id notice stays and nothing is replaced
    const mixed = resolveTable({ with: 'nope,a' }, demo, null)
    expect(mixed).toMatchObject({ source: 'query', ids: ['a'] })
    expect(mixed.notices.join(' ')).toContain('nope')
    // no demo trio in the Crypt: first Crypt creatures
    expect(resolveTable({ with: 'nope' }, crypt(['x', 'y', 'z', 'w']), null)).toMatchObject({ source: 'crypt', ids: ['x', 'y', 'z'] })
  })

  it('never echoes unknown ids and never returns a query table without a usable id (property)', () => {
    fc.assert(
      fc.property(fc.array(fc.nat(999).map((n) => `zq_${n}`), { minLength: 1, maxLength: 6 }), (ids) => {
        const r = resolveTable({ with: ids.join(',') }, demo, null)
        expect(r.source).toBe('demo')
        expect(r.ids).toEqual([...DEMO_TRIO])
        expect(r.notices).toHaveLength(1)
        for (const id of ids) expect(r.notices[0]).not.toContain(id)
      }),
    )
  })

  it('parses remembered tables defensively', () => {
    expect(parseRemembered({ ids: ['a'], mode: 'roast' })).toMatchObject({ mode: 'roast' })
    expect(parseRemembered({ ids: 'nope' })).toBeNull()
    expect(parseRemembered(null)).toBeNull()
    expect(parseRemembered({ ids: ['a'], mode: 'chaos' })).toBeNull()
  })
})

/* ───────────────────────── stageState ───────────────────────── */
const meta: VoiceMeta = { engineId: 'silent', sync: 'estimated', voiceLabel: 'x', captionsOnly: true }
const speaking = (id: string, entryId = `e-${id}`) => ({ type: 'speaking' as const, id, bubble: { entryId, speakerId: id, text: 't', cut: false }, emotion: 'happy' as const, meta })
const pop = (id: string, creatureId: string): PopView => ({ id, entryId: 'e', creatureId, creatureName: creatureId, kind: 'gasp', label: 'gasps', emotion: 'surprise' })

describe('stageReducer', () => {
  it('never has two speakers: the latest speaking action replaces the previous one', () => {
    fc.assert(
      fc.property(fc.array(fc.constantFrom('a', 'b', 'c', 'd'), { minLength: 1, maxLength: 12 }), (order) => {
        let s = initialStage()
        for (const id of order) s = stageReducer(s, speaking(id))
        expect(s.speakingId).toBe(order[order.length - 1])
        expect(s.bubble?.speakerId).toBe(order[order.length - 1])
      }),
    )
  })

  it('clears thinking when the thinker speaks or is discarded', () => {
    let s = stageReducer(initialStage(), { type: 'thinking', id: 'a', intent: 'roast' })
    expect(s.thinking.a?.intent).toBe('roast')
    s = stageReducer(s, speaking('a'))
    expect(s.thinking.a).toBeUndefined()
    s = stageReducer(s, { type: 'thinking', id: 'b' })
    s = stageReducer(s, { type: 'cleared', id: 'b' })
    expect(s.thinking.b).toBeUndefined()
  })

  it('shows a reaction face and drops it on expiry; a speaker keeps its line face', () => {
    let s = stageReducer(initialStage(), { type: 'react', pop: pop('p1', 'b') })
    expect(s.emotions.b?.emotion).toBe('surprise')
    s = stageReducer(s, { type: 'expire', id: 'p1' })
    expect(s.emotions.b).toBeUndefined()
    expect(s.pops).toHaveLength(0)
    s = stageReducer(s, speaking('a'))
    s = stageReducer(s, { type: 'react', pop: pop('p2', 'a') })
    expect(s.emotions.a?.emotion).toBe('happy')
    expect(s.pops).toHaveLength(1)
  })

  it('stops speaking on spoke, prunes removed seats and resets', () => {
    let s = stageReducer(initialStage(), speaking('a'))
    s = stageReducer(s, { type: 'spoke', id: 'a', entryId: 'e-a' })
    expect(s.speakingId).toBeNull()
    expect(s.emotions.a).toBeUndefined()
    s = stageReducer(s, speaking('b'))
    s = stageReducer(s, { type: 'seats', ids: ['a', 'c'] })
    expect(s.speakingId).toBeNull()
    expect(s.bubble).toBeNull()
    expect(stageReducer(s, { type: 'reset' })).toEqual(initialStage())
  })

  it('caps pops at four', () => {
    let s = initialStage()
    for (let i = 0; i < 7; i++) s = stageReducer(s, { type: 'react', pop: pop(`p${i}`, 'a') })
    expect(s.pops).toHaveLength(4)
    expect(s.pops[3]!.id).toBe('p6')
  })
})

/* ───────────────────────── transcript export ───────────────────────── */
describe('transcriptToText', () => {
  it('labels every speaker, marks sources and cut lines, and carries no markup', () => {
    const base = makeSession(3)
    const [a, b] = base.creatures
    const long = 'This is a rather long line that will definitely get cut right in the middle of the sentence.'
    const session = {
      ...base,
      topic: 'who is best',
      transcript: [
        { id: 's:0', index: 0, speaker: 'user', speakerName: 'You', text: 'Who started this?', emotion: 'idle' as const, reactions: [], source: 'user' as const, at: 0, targetId: b!.id },
        {
          id: 's:1',
          index: 1,
          speaker: b!.id,
          speakerName: b!.name,
          text: long,
          cutAt: 40,
          emotion: 'anger' as const,
          intent: 'roast' as const,
          targetId: a!.id,
          reactions: [{ id: 'r', entryId: 's:1', creatureId: a!.id, creatureName: a!.name, kind: 'gasp' as const, emotion: 'surprise' as const, label: 'gasps', delayMs: 100, at: 0 }],
          source: 'offline' as const,
          at: 0,
        },
      ],
    }
    const text = transcriptToText(session, new Date('2026-11-25T10:00:00Z'))
    expect(text).toContain('Topic: who is best')
    expect(text).toContain(`You (to ${b!.name}): Who started this?`)
    expect(text).toContain(`${b!.name} (roasts, to ${a!.name}): ${visibleText(session.transcript[1]!)}`)
    expect(text).toContain('[Offline spirit]')
    expect(text).toContain(`* ${a!.name} gasps`)
    expect(text).toContain('Date: 2026-11-25')
    expect(text).not.toMatch(/<[a-z]/i)
    expect(transcriptToText(createSeance({ creatures: [makeCreature('a', 'dramatic-diva')] }), new Date(0))).toContain('At the table: SpookA')
  })
})

describe('isInterrupted', () => {
  it('shows a cut only once the interrupter has a line of its own', () => {
    const planned = { id: 's:0', cutAt: 12 }
    expect(isInterrupted([{}], planned)).toBe(false)
    expect(isInterrupted([{}, { interrupts: 's:0' }], planned)).toBe(true)
    expect(isInterrupted([{ interrupts: 's:0' }], { id: 's:0' })).toBe(false)
    expect(isInterrupted([{ interrupts: 's:9' }], planned)).toBe(false)
  })
})
